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

// ImportUserPack validates one preset file and copies it into the local user
// pack store. Imported rules are disabled by default; the user must explicitly
// enable rules through local overrides. Signing is not yet enforced.
func ImportUserPack(st *store.Store, path string) (domain.Preset, error) {
	if st == nil {
		return domain.Preset{}, errors.New("user pack store is required")
	}
	loaded, err := LoadFile(path)
	if err != nil {
		return domain.Preset{}, err
	}
	if len(loaded) != 1 {
		return domain.Preset{}, errors.New("import requires exactly one preset")
	}
	preset := loaded[0]
	if strings.HasPrefix(preset.ID, "builtin.") {
		return domain.Preset{}, fmt.Errorf("preset id %q is reserved for built-in packs", preset.ID)
	}
	if strings.TrimSpace(preset.License) == "" {
		return domain.Preset{}, fmt.Errorf("preset %q must declare a license before import", preset.ID)
	}
	builtin, err := LoadBuiltin()
	if err != nil {
		return domain.Preset{}, err
	}
	for _, item := range builtin {
		if item.ID == preset.ID {
			return domain.Preset{}, fmt.Errorf("preset id %q already exists as a built-in pack", preset.ID)
		}
	}
	existing, err := LoadUserPacks(st)
	if err != nil {
		return domain.Preset{}, err
	}
	for _, item := range existing {
		if item.ID == preset.ID {
			return domain.Preset{}, fmt.Errorf("preset id %q is already imported", preset.ID)
		}
	}
	for index := range preset.Rules {
		preset.Rules[index].EnabledByDefault = false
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
