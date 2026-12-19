package app

import (
	"fmt"

	"kustos/presets"
)

// UserPackVersion is the UI view of one retained version of a local pack.
type UserPackVersion struct {
	ID        string `json:"id"`
	Version   string `json:"version"`
	Current   bool   `json:"current"`
	Pinned    bool   `json:"pinned"`
	RuleCount int    `json:"ruleCount"`
}

// ListUserPackVersions returns the current version and retained history.
func (s *Service) ListUserPackVersions(presetID string) ([]UserPackVersion, error) {
	if s.settingsStore == nil {
		return nil, ErrExecutionUnavailable
	}
	if presetID == "" {
		return nil, fmt.Errorf("presetId is required")
	}
	versions, err := presets.ListUserPackVersions(s.settingsStore, presetID)
	if err != nil {
		return nil, err
	}
	result := make([]UserPackVersion, 0, len(versions))
	for _, version := range versions {
		result = append(result, UserPackVersion{
			ID:        version.ID,
			Version:   version.Version,
			Current:   version.Current,
			Pinned:    version.Pinned,
			RuleCount: version.RuleCount,
		})
	}
	return result, nil
}

// SetUserPackPinned pins or unpins a local user pack.
func (s *Service) SetUserPackPinned(presetID string, pinned bool) error {
	if s.settingsStore == nil {
		return ErrExecutionUnavailable
	}
	if presetID == "" {
		return fmt.Errorf("presetId is required")
	}
	return presets.SetUserPackPinned(s.settingsStore, presetID, pinned)
}

// RollbackUserPack activates a retained version and reloads the live policy.
// Existing plans become stale because the policy signature changes.
func (s *Service) RollbackUserPack(presetID, version string) (PolicySettings, error) {
	if s.settingsStore == nil {
		return PolicySettings{}, ErrExecutionUnavailable
	}
	if presetID == "" || version == "" {
		return PolicySettings{}, fmt.Errorf("presetId and version are required")
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if _, err := presets.RollbackUserPack(s.settingsStore, presetID, version); err != nil {
		return PolicySettings{}, err
	}
	loaded, err := presets.LoadWithUser(s.settingsStore)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.rebuildPolicyLocked(loaded); err != nil {
		return PolicySettings{}, err
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return s.policySettingsLocked()
}
