package app

import (
	"fmt"

	"kustos/presets"
)

// UserPackRuleChange is an added or removed rule in a version diff.
type UserPackRuleChange struct {
	RuleID string `json:"ruleId"`
	Name   string `json:"name"`
	Risk   string `json:"risk"`
}

// UserPackRuleDiff describes changes to one retained rule.
type UserPackRuleDiff struct {
	RuleID  string   `json:"ruleId"`
	Name    string   `json:"name"`
	Changes []string `json:"changes"`
}

// UserPackDiff compares two retained versions of a local user pack.
type UserPackDiff struct {
	PresetID    string               `json:"presetId"`
	FromVersion string               `json:"fromVersion"`
	ToVersion   string               `json:"toVersion"`
	PackChanges []string             `json:"packChanges,omitempty"`
	Added       []UserPackRuleChange `json:"added,omitempty"`
	Removed     []UserPackRuleChange `json:"removed,omitempty"`
	Changed     []UserPackRuleDiff   `json:"changed,omitempty"`
}

// DiffUserPackVersions compares two retained versions of a user pack.
func (s *Service) DiffUserPackVersions(presetID, fromVersion, toVersion string) (UserPackDiff, error) {
	if s.settingsStore == nil {
		return UserPackDiff{}, ErrExecutionUnavailable
	}
	if presetID == "" || fromVersion == "" || toVersion == "" {
		return UserPackDiff{}, fmt.Errorf("presetId, fromVersion and toVersion are required")
	}
	diff, err := presets.DiffUserPackVersions(s.settingsStore, presetID, fromVersion, toVersion)
	if err != nil {
		return UserPackDiff{}, err
	}
	result := UserPackDiff{
		PresetID:    diff.PresetID,
		FromVersion: diff.FromVersion,
		ToVersion:   diff.ToVersion,
		PackChanges: append([]string(nil), diff.PackChanges...),
	}
	for _, added := range diff.Added {
		result.Added = append(result.Added, UserPackRuleChange{
			RuleID: added.RuleID,
			Name:   added.Name,
			Risk:   added.Risk,
		})
	}
	for _, removed := range diff.Removed {
		result.Removed = append(result.Removed, UserPackRuleChange{
			RuleID: removed.RuleID,
			Name:   removed.Name,
			Risk:   removed.Risk,
		})
	}
	for _, changed := range diff.Changed {
		result.Changed = append(result.Changed, UserPackRuleDiff{
			RuleID:  changed.RuleID,
			Name:    changed.Name,
			Changes: append([]string(nil), changed.Changes...),
		})
	}
	return result, nil
}
