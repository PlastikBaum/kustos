package presets

import (
	"errors"
	"fmt"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/store"
)

const userPackDir = "packs"

// LoadWithUser loads built-in presets plus validated local user packs. A
// duplicate id or an invalid stored pack fails loudly rather than silently
// changing policy.
func LoadWithUser(st *store.Store) ([]domain.Preset, error) {
	builtin, err := LoadBuiltin()
	if err != nil {
		return nil, err
	}
	user, err := LoadUserPacks(st)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]string, len(builtin)+len(user))
	for _, preset := range builtin {
		seen[preset.ID] = "built-in"
	}
	result := append(append([]domain.Preset(nil), builtin...), user...)
	for _, preset := range user {
		if previous, ok := seen[preset.ID]; ok {
			return nil, fmt.Errorf("duplicate preset id %q in %s and local user packs", preset.ID, previous)
		}
		seen[preset.ID] = "local user pack"
	}
	return result, nil
}

// LoadUserPacks reads validated local user packs from packs/*.json.
func LoadUserPacks(st *store.Store) ([]domain.Preset, error) {
	if st == nil {
		return nil, nil
	}
	names, err := st.ListFiles(userPackDir)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]bool, len(names))
	result := make([]domain.Preset, 0, len(names))
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		var preset domain.Preset
		found, err := st.ReadJSON(userPackDir+"/"+name, &preset)
		if err != nil {
			return nil, fmt.Errorf("read user pack %s: %w", name, err)
		}
		if !found {
			continue
		}
		if err := Validate(preset); err != nil {
			return nil, fmt.Errorf("user pack %s: %w", name, err)
		}
		if name != preset.ID+".json" {
			return nil, fmt.Errorf("user pack file %s does not match preset id %q", name, preset.ID)
		}
		if seen[preset.ID] {
			return nil, fmt.Errorf("duplicate user preset id %q", preset.ID)
		}
		seen[preset.ID] = true
		result = append(result, preset)
	}
	return result, nil
}

// UserPackInspection is a read-only import preview.
type UserPackInspection struct {
	Preset    domain.Preset
	Warnings  []string
	CanImport bool
	Signed    bool
	Publisher string
}

// InspectUserPack validates one preset file and reports blocking/non-blocking
// import warnings without writing anything.
func InspectUserPack(st *store.Store, path string) (UserPackInspection, error) {
	if st == nil {
		return UserPackInspection{}, errors.New("user pack store is required")
	}
	loaded, err := LoadFile(path)
	if err != nil {
		return UserPackInspection{}, err
	}
	if len(loaded) != 1 {
		return UserPackInspection{}, errors.New("import requires exactly one preset")
	}
	preset := loaded[0]
	inspection := UserPackInspection{Preset: preset, CanImport: true}
	block := func(message string) {
		inspection.Warnings = append(inspection.Warnings, message)
		inspection.CanImport = false
	}
	if strings.HasPrefix(preset.ID, "builtin.") {
		block(fmt.Sprintf("preset id %q is reserved for built-in packs", preset.ID))
	}
	if strings.TrimSpace(preset.License) == "" {
		block("license is required before import")
	}
	builtin, err := LoadBuiltin()
	if err != nil {
		return UserPackInspection{}, err
	}
	for _, item := range builtin {
		if item.ID == preset.ID {
			block(fmt.Sprintf("preset id %q already exists as a built-in pack", preset.ID))
			break
		}
	}
	existing, err := LoadUserPacks(st)
	if err != nil {
		return UserPackInspection{}, err
	}
	for _, item := range existing {
		if item.ID != preset.ID {
			continue
		}
		if item.Version == preset.Version {
			block(fmt.Sprintf("preset id %q version %q is already imported", preset.ID, preset.Version))
		} else {
			inspection.Warnings = append(inspection.Warnings, fmt.Sprintf("import replaces version %s with %s", item.Version, preset.Version))
			pinned, err := UserPackPinned(st, preset.ID)
			if err != nil {
				return UserPackInspection{}, err
			}
			if pinned {
				block(fmt.Sprintf("preset %q is pinned; unpin before updating", preset.ID))
			}
		}
		break
	}
	for _, rule := range preset.Rules {
		if !rule.Source.Reviewed {
			inspection.Warnings = append(inspection.Warnings, fmt.Sprintf("rule %s has not been marked reviewed", rule.ID))
		}
	}
	trusted, err := LoadTrustedKeys(st)
	if err != nil {
		return UserPackInspection{}, err
	}
	publisher, signed, signatureErr := VerifyPresetSignature(preset, trusted)
	if signatureErr != nil {
		block(signatureErr.Error())
	} else if signed {
		inspection.Signed = true
		inspection.Publisher = publisher
	} else {
		inspection.Warnings = append(inspection.Warnings, "pack is unsigned; no publisher signature")
	}
	return inspection, nil
}

// ImportUserPack validates one preset file and copies it into the local user
// pack store. Imported rules are disabled by default; the user must explicitly
// enable rules through local overrides. Signing is not yet enforced.
func ImportUserPack(st *store.Store, path string) (domain.Preset, error) {
	if st == nil {
		return domain.Preset{}, errors.New("user pack store is required")
	}
	inspection, err := InspectUserPack(st, path)
	if err != nil {
		return domain.Preset{}, err
	}
	if !inspection.CanImport {
		return domain.Preset{}, fmt.Errorf("preset %q cannot be imported: %s", inspection.Preset.ID, strings.Join(inspection.Warnings, "; "))
	}
	preset := inspection.Preset
	for index := range preset.Rules {
		preset.Rules[index].EnabledByDefault = false
	}
	current, found, err := readStoredUserPack(st, userPackCurrentPath(preset.ID))
	if err != nil {
		return domain.Preset{}, err
	}
	if found {
		if current.Version == preset.Version {
			return domain.Preset{}, fmt.Errorf("preset %q version %q is already imported", preset.ID, preset.Version)
		}
		if err := archiveUserPack(st, current); err != nil {
			return domain.Preset{}, err
		}
	}
	if _, err := ImportedPackFile(st, preset); err != nil {
		return domain.Preset{}, err
	}
	return preset, nil
}

// ImportedPackFile writes a validated user pack copy to the local pack store.
func ImportedPackFile(st *store.Store, preset domain.Preset) (string, error) {
	path := userPackDir + "/" + preset.ID + ".json"
	if err := st.WriteJSON(path, preset); err != nil {
		return "", fmt.Errorf("write user pack: %w", err)
	}
	return path, nil
}
