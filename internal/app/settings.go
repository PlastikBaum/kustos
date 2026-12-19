package app

import (
	"errors"
	"fmt"
	"sort"

	"kustos/internal/domain"
	"kustos/internal/engine/paths"
	"kustos/internal/engine/policy"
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
	DataDir                 string                 `json:"dataDir,omitempty"`
	Version                 int                    `json:"version"`
	Profile                 string                 `json:"profile"`
	ConfirmationLevel       string                 `json:"confirmationLevel"`
	ExecutionStrategy       string                 `json:"executionStrategy"`
	QuarantineRetentionDays int                    `json:"quarantineRetentionDays"`
	DefaultPresetIDs        []string               `json:"defaultPresetIds,omitempty"`
	ScanRoots               []string               `json:"scanRoots,omitempty"`
	ProtectedExtensions     []string               `json:"protectedExtensions,omitempty"`
	RuleOverrideCount       int                    `json:"ruleOverrideCount"`
	Rules                   []PolicyRule           `json:"rules"`
	Versions                []domain.PresetVersion `json:"versions,omitempty"`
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
		DataDir:                 dataDir,
		Version:                 s.settings.Version,
		Profile:                 s.settings.Profile,
		ConfirmationLevel:       s.currentConfirmationLevelLocked(),
		ExecutionStrategy:       s.currentExecutionStrategyLocked(),
		QuarantineRetentionDays: s.settings.QuarantineRetentionDays,
		DefaultPresetIDs:        defaultPresetIDsForProfile(s.settings.Profile, s.presets),
		ScanRoots:               append([]string(nil), s.settings.ScanRoots...),
		ProtectedExtensions:     append([]string(nil), s.settings.ProtectedExtensions...),
		RuleOverrideCount:       len(s.settings.RuleOverrides),
		Rules:                   rules,
		Versions:                versions,
	}, nil
}

func (s *Service) currentConfirmationLevelLocked() string {
	if s.settings.ConfirmationLevel == "" {
		return store.ConfirmationStandard
	}
	return s.settings.ConfirmationLevel
}

func (s *Service) currentExecutionStrategyLocked() string {
	if s.settings.ExecutionStrategy == "" {
		return store.ExecutionStrategyQuarantine
	}
	return s.settings.ExecutionStrategy
}

// SetConfirmationLevel changes the phrase rules for future challenges and
// clears outstanding challenges/tokens. Existing plans remain valid.
func (s *Service) SetConfirmationLevel(level string) (PolicySettings, error) {
	if !store.ValidConfirmationLevel(level) {
		return PolicySettings{}, fmt.Errorf("invalid confirmation level %q", level)
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	if s.settings.ConfirmationLevel == level {
		return s.policySettingsLocked()
	}
	next := s.settings.Clone()
	next.ConfirmationLevel = level
	next.Version = store.SettingsVersion
	if s.settingsStore != nil {
		if err := s.settingsStore.SaveSettings(next); err != nil {
			return PolicySettings{}, fmt.Errorf("persist settings: %w", err)
		}
	}
	s.settings = next
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return s.policySettingsLocked()
}

// SetScanScope changes the allow-list of scan roots and user-added protected
// file extensions. Invalid roots fail before persistence; extensions are
// lowercased and dot-prefixed. Both affect future scans and invalidate plans
// through the policy signature.
func (s *Service) SetScanScope(roots, extensions []string) (PolicySettings, error) {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	next := s.settings.Clone()
	next.ScanRoots = roots
	next.ProtectedExtensions = extensions
	next = store.NormalizeSettings(next)
	if err := next.Validate(); err != nil {
		return PolicySettings{}, err
	}
	for _, root := range next.ScanRoots {
		if _, err := paths.Expand(root); err != nil {
			return PolicySettings{}, fmt.Errorf("scan root %q: %w", root, err)
		}
	}
	resolved, err := s.policyResolver.Resolve(next.RuleOverrides)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.commitSettingsLocked(next, resolved); err != nil {
		return PolicySettings{}, err
	}
	return s.policySettingsLocked()
}

// SetExecutionStrategy changes how future confirmed plans are executed. The
// strategy participates in the policy signature, so existing plans become
// stale; outstanding challenges and tokens are cleared.
func (s *Service) SetExecutionStrategy(strategy string) (PolicySettings, error) {
	if !store.ValidExecutionStrategy(strategy) {
		return PolicySettings{}, fmt.Errorf("invalid execution strategy %q", strategy)
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	if s.settings.ExecutionStrategy == strategy {
		return s.policySettingsLocked()
	}
	next := s.settings.Clone()
	next.ExecutionStrategy = strategy
	next.Version = store.SettingsVersion
	resolved, err := s.policyResolver.Resolve(next.RuleOverrides)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.commitSettingsLocked(next, resolved); err != nil {
		return PolicySettings{}, err
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return s.policySettingsLocked()
}

// SetQuarantineRetentionDays configures the expiry threshold for explicit
// quarantine cleanup. Zero means keep forever; no item is deleted automatically.
func (s *Service) SetQuarantineRetentionDays(days int) (PolicySettings, error) {
	if days < 0 || days > 365 {
		return PolicySettings{}, fmt.Errorf("invalid quarantine retention days %d", days)
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if s.settings.QuarantineRetentionDays == days {
		return s.policySettingsLocked()
	}
	next := s.settings.Clone()
	next.QuarantineRetentionDays = days
	next.Version = store.SettingsVersion
	if s.settingsStore != nil {
		if err := s.settingsStore.SaveSettings(next); err != nil {
			return PolicySettings{}, fmt.Errorf("persist settings: %w", err)
		}
	}
	s.settings = next
	return s.policySettingsLocked()
}

// SetProfile changes the default scan preset profile and persists it. It does
// not change the effective rule policy or invalidate existing plans.
func (s *Service) SetProfile(profile string) (PolicySettings, error) {
	if !store.ValidProfile(profile) {
		return PolicySettings{}, fmt.Errorf("invalid scan profile %q", profile)
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	if s.settings.Profile == profile {
		return s.policySettingsLocked()
	}
	next := s.settings.Clone()
	next.Profile = profile
	next.Version = store.SettingsVersion
	if s.settingsStore != nil {
		if err := s.settingsStore.SaveSettings(next); err != nil {
			return PolicySettings{}, fmt.Errorf("persist settings: %w", err)
		}
	}
	s.settings = next
	return s.policySettingsLocked()
}

// SetRuleEnabled toggles one rule while preserving any risk override for that
// rule. The change is resolved, persisted and applied to future scans only.
func (s *Service) SetRuleEnabled(presetID, ruleID string, enabled bool) (PolicySettings, error) {
	if presetID == "" || ruleID == "" {
		return PolicySettings{}, errors.New("presetId and ruleId are required")
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	defaultEnabled, _, err := s.defaultRule(presetID, ruleID)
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

// SetPackEnabled toggles every rule in one preset while preserving each rule's
// risk override. Imported user-pack rules remain disabled by default until this
// explicit action or an individual rule override enables them.
func (s *Service) SetPackEnabled(presetID string, enabled bool) (PolicySettings, error) {
	if presetID == "" {
		return PolicySettings{}, errors.New("presetId is required")
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	var preset *domain.Preset
	for index := range s.presets {
		if s.presets[index].ID == presetID {
			preset = &s.presets[index]
			break
		}
	}
	if preset == nil {
		return PolicySettings{}, fmt.Errorf("preset %q was not found", presetID)
	}
	next := s.settings.Clone()
	for _, rule := range preset.Rules {
		next.RuleOverrides = mergeEnabledOverride(
			next.RuleOverrides,
			presetID,
			rule.ID,
			enabled,
			rule.EnabledByDefault,
		)
	}
	resolved, err := s.policyResolver.Resolve(next.RuleOverrides)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.commitSettingsLocked(next, resolved); err != nil {
		return PolicySettings{}, err
	}
	return s.policySettingsLocked()
}

// SetRuleRisk raises (or resets) one rule's effective risk. Lowering below the
// rule's default is rejected by the policy resolver.
func (s *Service) SetRuleRisk(presetID, ruleID string, risk domain.Risk) (PolicySettings, error) {
	if presetID == "" || ruleID == "" {
		return PolicySettings{}, errors.New("presetId and ruleId are required")
	}
	if !risk.Valid() {
		return PolicySettings{}, fmt.Errorf("invalid risk %q", risk)
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	_, defaultRisk, err := s.defaultRule(presetID, ruleID)
	if err != nil {
		return PolicySettings{}, err
	}
	next := s.settings.Clone()
	next.RuleOverrides = mergeRiskOverride(next.RuleOverrides, presetID, ruleID, risk, defaultRisk)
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

func (s *Service) defaultRule(presetID, ruleID string) (bool, domain.Risk, error) {
	for _, preset := range s.presets {
		if preset.ID != presetID {
			continue
		}
		for _, rule := range preset.Rules {
			if rule.ID == ruleID {
				return rule.EnabledByDefault, rule.Risk, nil
			}
		}
	}
	return false, "", fmt.Errorf("rule %s/%s was not found", presetID, ruleID)
}

func defaultPresetIDsForProfile(profile string, presets []domain.Preset) []string {
	wanted := map[string]bool{}
	switch profile {
	case store.ProfileOffice:
		wanted["builtin.core"] = true
		wanted["builtin.office"] = true
	case store.ProfileDeveloper:
		wanted["builtin.core"] = true
		wanted["builtin.dev"] = true
	default:
		for _, preset := range presets {
			wanted[preset.ID] = true
		}
	}
	result := make([]string, 0, len(wanted))
	for _, preset := range presets {
		if wanted[preset.ID] {
			result = append(result, preset.ID)
		}
	}
	sort.Strings(result)
	return result
}

func mergeRiskOverride(overrides []domain.RuleOverride, presetID, ruleID string, risk, defaultRisk domain.Risk) []domain.RuleOverride {
	next := make([]domain.RuleOverride, 0, len(overrides)+1)
	found := false
	for _, override := range overrides {
		if override.PresetID != presetID || override.RuleID != ruleID {
			next = append(next, override)
			continue
		}
		found = true
		if risk == defaultRisk {
			override.Risk = nil
		} else {
			value := risk
			override.Risk = &value
		}
		if override.Enabled == nil && override.Risk == nil {
			continue
		}
		next = append(next, override)
	}
	if !found && risk != defaultRisk {
		value := risk
		next = append(next, domain.RuleOverride{
			PresetID: presetID,
			RuleID:   ruleID,
			Risk:     &value,
		})
	}
	return next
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
	signature, err := policySignature(resolved, settings)
	if err != nil {
		return err
	}
	scanner := scannerForSettings(settings, resolved)
	s.scans.SetScannerAndPolicy(scanner, resolved.Versions, signature)
	s.settings = settings
	s.policySnapshot = resolved
	s.policySignature = signature
	return nil
}
