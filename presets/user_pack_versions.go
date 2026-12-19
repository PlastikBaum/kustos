package presets

import (
	"fmt"
	"sort"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/store"
)

const (
	userPackHistoryDir = "packs/history"
	packPinFile        = "pack-pins.json"
)

type packPinState struct {
	Pinned []string `json:"pinned"`
}

// UserPackVersion describes one retained version of a local user pack.
type UserPackVersion struct {
	ID        string `json:"id"`
	Version   string `json:"version"`
	Current   bool   `json:"current"`
	Pinned    bool   `json:"pinned"`
	RuleCount int    `json:"ruleCount"`
}

func userPackCurrentPath(id string) string {
	return userPackDir + "/" + id + ".json"
}

func userPackHistoryPath(id, version string) string {
	return userPackHistoryDir + "/" + id + "/" + version + ".json"
}

func readStoredUserPack(st *store.Store, path string) (domain.Preset, bool, error) {
	var preset domain.Preset
	found, err := st.ReadJSON(path, &preset)
	if err != nil || !found {
		return domain.Preset{}, found, err
	}
	if err := Validate(preset); err != nil {
		return domain.Preset{}, false, fmt.Errorf("user pack %s: %w", path, err)
	}
	return preset, true, nil
}

func archiveUserPack(st *store.Store, preset domain.Preset) error {
	if err := st.WriteJSON(userPackHistoryPath(preset.ID, preset.Version), preset); err != nil {
		return fmt.Errorf("archive user pack version: %w", err)
	}
	return nil
}

func loadPackPins(st *store.Store) (map[string]bool, error) {
	var state packPinState
	found, err := st.ReadJSON(packPinFile, &state)
	if err != nil {
		return nil, fmt.Errorf("read user pack pins: %w", err)
	}
	result := make(map[string]bool, len(state.Pinned))
	if !found {
		return result, nil
	}
	for _, id := range state.Pinned {
		result[id] = true
	}
	return result, nil
}

func savePackPins(st *store.Store, pins map[string]bool) error {
	state := packPinState{Pinned: make([]string, 0, len(pins))}
	for id, pinned := range pins {
		if pinned {
			state.Pinned = append(state.Pinned, id)
		}
	}
	sort.Strings(state.Pinned)
	if err := st.WriteJSON(packPinFile, state); err != nil {
		return fmt.Errorf("write user pack pins: %w", err)
	}
	return nil
}

// UserPackPinned reports whether a user pack is pinned against updates.
func UserPackPinned(st *store.Store, presetID string) (bool, error) {
	pins, err := loadPackPins(st)
	if err != nil {
		return false, err
	}
	return pins[presetID], nil
}

// SetUserPackPinned pins or unpins a local user pack.
func SetUserPackPinned(st *store.Store, presetID string, pinned bool) error {
	if _, found, err := readStoredUserPack(st, userPackCurrentPath(presetID)); err != nil {
		return err
	} else if !found {
		return fmt.Errorf("user preset %q is not installed", presetID)
	}
	pins, err := loadPackPins(st)
	if err != nil {
		return err
	}
	if pinned {
		pins[presetID] = true
	} else {
		delete(pins, presetID)
	}
	return savePackPins(st, pins)
}

// ListUserPackVersions returns the current version plus retained history.
func ListUserPackVersions(st *store.Store, presetID string) ([]UserPackVersion, error) {
	current, found, err := readStoredUserPack(st, userPackCurrentPath(presetID))
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, fmt.Errorf("user preset %q is not installed", presetID)
	}
	pinned, err := UserPackPinned(st, presetID)
	if err != nil {
		return nil, err
	}
	result := []UserPackVersion{{
		ID:        current.ID,
		Version:   current.Version,
		Current:   true,
		Pinned:    pinned,
		RuleCount: len(current.Rules),
	}}
	names, err := st.ListFiles(userPackHistoryDir + "/" + presetID)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{current.Version: true}
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		version := strings.TrimSuffix(name, ".json")
		if seen[version] {
			continue
		}
		preset, found, err := readStoredUserPack(st, userPackHistoryDir+"/"+presetID+"/"+name)
		if err != nil {
			return nil, err
		}
		if !found || preset.ID != presetID || preset.Version != version {
			return nil, fmt.Errorf("history file %s does not match preset %q", name, presetID)
		}
		seen[version] = true
		result = append(result, UserPackVersion{
			ID:        preset.ID,
			Version:   preset.Version,
			Pinned:    pinned,
			RuleCount: len(preset.Rules),
		})
	}
	sort.SliceStable(result[1:], func(i, j int) bool {
		return result[1+i].Version > result[1+j].Version
	})
	return result, nil
}

// RollbackUserPack activates a retained version and archives the current one.
func RollbackUserPack(st *store.Store, presetID, version string) (domain.Preset, error) {
	current, found, err := readStoredUserPack(st, userPackCurrentPath(presetID))
	if err != nil {
		return domain.Preset{}, err
	}
	if !found {
		return domain.Preset{}, fmt.Errorf("user preset %q is not installed", presetID)
	}
	pinned, err := UserPackPinned(st, presetID)
	if err != nil {
		return domain.Preset{}, err
	}
	if pinned {
		return domain.Preset{}, fmt.Errorf("preset %q is pinned; unpin before rollback", presetID)
	}
	if current.Version == version {
		return domain.Preset{}, fmt.Errorf("version %q is already active", version)
	}
	target, found, err := readStoredUserPack(st, userPackHistoryPath(presetID, version))
	if err != nil {
		return domain.Preset{}, err
	}
	if !found {
		return domain.Preset{}, fmt.Errorf("preset version %q is not retained", version)
	}
	if target.ID != presetID || target.Version != version {
		return domain.Preset{}, fmt.Errorf("retained file does not match preset %q version %q", presetID, version)
	}
	if err := archiveUserPack(st, current); err != nil {
		return domain.Preset{}, err
	}
	if _, err := ImportedPackFile(st, target); err != nil {
		return domain.Preset{}, err
	}
	return target, nil
}
