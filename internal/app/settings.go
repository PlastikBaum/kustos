package app

import (
	"errors"
	"fmt"

	"kustos/internal/domain"
	"kustos/internal/engine/policy"
	"kustos/internal/engine/protect"
	scanengine "kustos/internal/engine/scan"
	"kustos/internal/platform/local"
	"kustos/internal/store"
)

// PolicyRule is the rule-level view used by the local Regelwerk management UI.
type PolicyRule struct {
	PresetID       string          `json:"presetId"`
	PresetName     string          `json:"presetName"`
	PresetVersion  string          `json:"presetVersion"`
	RuleID         string          `json:"ruleId"`
	RuleName       string          `json:"ruleName"`
	Description    string          `json:"description,omitempty"`
	Category       string          `json:"category,omitempty"`
	Scope          domain.Scope    `json:"scope"`
	Risk           domain.Risk     `json:"risk"`
	DefaultRisk    domain.Risk     `json:"defaultRisk"`
	Enabled        bool            `json:"enabled"`
	DefaultEnabled bool            `json:"defaultEnabled"`
	Requires       domain.Requires `json:"requires"`
}

// PolicySettings is the complete current local policy view.
type PolicySettings struct {
	DataDir           string                 `json:"dataDir,omitempty"`
	Version           int                    `json:"version"`
	RuleOverrideCount int                    `json:"ruleOverrideCount"`
	Rules             []PolicyRule           `json:"rules"`
	Versions          []domain.PresetVersion `json:"versions,omitempty"`
}

// GetPolicySettings returns all installed rules with the user's effective
// overrides applied. Disabled rules remain visible so they can be re-enabled.
func (s *Service) GetPolicySettings() (PolicySettings, error) {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	return s.policySettingsLocked()
}

func (s *Service) policySettingsLocked() (PolicySettings, error) {
	statuses, versions, err := s.policyResolver.EffectiveRules(s.settings.RuleOverrides)
	if err != nil {
		return PolicySettings{}, err
	}
	rules := make([]PolicyRule, 0, len(statuses))
	for _, status := range statuses {
		rules = append(rules, PolicyRule{
			PresetID:       status.PresetID,
			PresetName:     status.PresetName,
			PresetVersion:  status.PresetVersion,
			RuleID:         status.Rule.ID,
			RuleName:       status.Rule.Name,
			Description:    status.Rule.Description,
			Category:       status.Rule.Category,
			Scope:          status.Rule.Scope,
			Risk:           status.Rule.Risk,
			DefaultRisk:    status.DefaultRisk,
			Enabled:        status.Enabled,
			DefaultEnabled: status.DefaultEnabled,
			Requires:       status.Rule.Requires,
		})
	}
	dataDir := ""
	if s.settingsStore != nil {
		dataDir = s.settingsStore.Dir()
	}
	return PolicySettings{
		DataDir:           dataDir,
		Version:           s.settings.Version,
		RuleOverrideCount: len(s.settings.RuleOverrides),
		Rules:             rules,
		Versions:          versions,
	}, nil
}

// SetRuleEnabled toggles one rule while preserving any risk override for that
// rule. The change is resolved, persisted and applied to future scans only.
func (s *Service) SetRuleEnabled(presetID, ruleID string, enabled bool) (PolicySettings, error) {
	if presetID == "" || ruleID == "" {
		return PolicySettings{}, errors.New("presetId and ruleId are required")
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	defaultEnabled, err := s.defaultRuleEnabled(presetID, ruleID)
	if err != nil {
		return PolicySettings{}, err
	}
	next := s.settings.Clone()
	next.RuleOverrides = mergeEnabledOverride(next.RuleOverrides, presetID, ruleID, enabled, defaultEnabled)
	resolved, err := s.policyResolver.Resolve(next.RuleOverrides)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.commitSettingsLocked(next, resolved); err != nil {
		return PolicySettings{}, err
	}
	return s.policySettingsLocked()
}

// ResetRuleOverrides removes all persisted user rule overrides.
func (s *Service) ResetRuleOverrides() (PolicySettings, error) {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	next := store.DefaultSettings()
	resolved, err := s.policyResolver.Resolve(nil)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.commitSettingsLocked(next, resolved); err != nil {
		return PolicySettings{}, err
	}
	return s.policySettingsLocked()
}

func (s *Service) defaultRuleEnabled(presetID, ruleID string) (bool, error) {
	for _, preset := range s.presets {
		if preset.ID != presetID {
			continue
		}
		for _, rule := range preset.Rules {
			if rule.ID == ruleID {
				return rule.EnabledByDefault, nil
			}
		}
	}
	return false, fmt.Errorf("rule %s/%s was not found", presetID, ruleID)
}

func mergeEnabledOverride(overrides []domain.RuleOverride, presetID, ruleID string, enabled, defaultEnabled bool) []domain.RuleOverride {
	next := make([]domain.RuleOverride, 0, len(overrides)+1)
	found := false
	for _, override := range overrides {
		if override.PresetID != presetID || override.RuleID != ruleID {
			next = append(next, override)
			continue
		}
		found = true
		if enabled == defaultEnabled {
			override.Enabled = nil
		} else {
			value := enabled
			override.Enabled = &value
		}
		if override.Enabled == nil && override.Risk == nil {
			continue
		}
		next = append(next, override)
	}
	if !found && enabled != defaultEnabled {
		value := enabled
		next = append(next, domain.RuleOverride{
			PresetID: presetID,
			RuleID:   ruleID,
			Enabled:  &value,
		})
	}
	return next
}

func (s *Service) commitSettingsLocked(settings store.Settings, resolved policy.Snapshot) error {
	if s.settingsStore != nil {
		if err := s.settingsStore.SaveSettings(settings); err != nil {
			return fmt.Errorf("persist settings: %w", err)
		}
	}
	signature, err := policySignature(resolved)
	if err != nil {
		return err
	}
	scanner := scanengine.New(local.FileSystem{}, local.SystemClock{}, resolved.Presets, protect.Default())
	s.scans.SetScannerAndPolicy(scanner, resolved.Versions, signature)
	s.settings = settings
	s.policySnapshot = resolved
	s.policySignature = signature
	return nil
}
