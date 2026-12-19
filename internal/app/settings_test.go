package app

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"kustos/internal/domain"
	"kustos/internal/engine/policy"
	"kustos/internal/store"
)

func newSettingsService(t *testing.T) (*Service, *store.Store) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open() error = %v", err)
	}
	service, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore() error = %v", err)
	}
	return service, st
}

func findPolicyRule(t *testing.T, settings PolicySettings, presetID, ruleID string) PolicyRule {
	t.Helper()
	for _, rule := range settings.Rules {
		if rule.PresetID == presetID && rule.RuleID == ruleID {
			return rule
		}
	}
	t.Fatalf("rule %s/%s not found in policy settings", presetID, ruleID)
	return PolicyRule{}
}

func TestNewWithStoreLoadsPersistedRuleOverride(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open() error = %v", err)
	}
	disabled := false
	if err := st.SaveSettings(store.Settings{
		RuleOverrides: []domain.RuleOverride{{
			PresetID: "builtin.core",
			RuleID:   "core.user-temp",
			Enabled:  &disabled,
		}},
	}); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}

	service, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore() error = %v", err)
	}
	settings, err := service.GetPolicySettings()
	if err != nil {
		t.Fatalf("GetPolicySettings() error = %v", err)
	}
	rule := findPolicyRule(t, settings, "builtin.core", "core.user-temp")
	if rule.Enabled || !rule.DefaultEnabled {
		t.Fatalf("persisted disabled override not applied: %+v", rule)
	}
	if settings.RuleOverrideCount != 1 || settings.DataDir == "" {
		t.Fatalf("unexpected settings metadata: %+v", settings)
	}
}

func TestSetRuleEnabledPersistsAndRoundTrips(t *testing.T) {
	service, st := newSettingsService(t)
	settings, err := service.SetRuleEnabled("builtin.core", "core.user-temp", false)
	if err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	if rule := findPolicyRule(t, settings, "builtin.core", "core.user-temp"); rule.Enabled {
		t.Fatalf("rule should be disabled: %+v", rule)
	}
	if settings.RuleOverrideCount != 1 {
		t.Fatalf("rule override count = %d, want 1", settings.RuleOverrideCount)
	}

	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if len(loaded.RuleOverrides) != 1 || loaded.RuleOverrides[0].Enabled == nil || *loaded.RuleOverrides[0].Enabled {
		t.Fatalf("override was not persisted: %+v", loaded.RuleOverrides)
	}

	reloaded, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore() error = %v", err)
	}
	reloadedSettings, err := reloaded.GetPolicySettings()
	if err != nil {
		t.Fatalf("GetPolicySettings() error = %v", err)
	}
	if findPolicyRule(t, reloadedSettings, "builtin.core", "core.user-temp").Enabled {
		t.Fatal("reloaded service did not apply the persisted override")
	}
}

func TestSetPackEnabledTogglesAllRulesAndPreservesRisk(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetRuleRisk("builtin.core", "core.user-temp", domain.RiskDangerous); err != nil {
		t.Fatalf("SetRuleRisk() error = %v", err)
	}
	settings, err := service.SetPackEnabled("builtin.core", false)
	if err != nil {
		t.Fatalf("SetPackEnabled(false) error = %v", err)
	}
	for _, rule := range settings.Rules {
		if rule.PresetID == "builtin.core" && rule.Enabled {
			t.Fatalf("rule should be disabled after pack disable: %+v", rule)
		}
	}
	settings, err = service.SetPackEnabled("builtin.core", true)
	if err != nil {
		t.Fatalf("SetPackEnabled(true) error = %v", err)
	}
	for _, rule := range settings.Rules {
		if rule.PresetID == "builtin.core" && !rule.Enabled {
			t.Fatalf("rule should be enabled after pack enable: %+v", rule)
		}
	}
	rule := findPolicyRule(t, settings, "builtin.core", "core.user-temp")
	if rule.Risk != domain.RiskDangerous {
		t.Fatalf("pack enable did not preserve risk override: %+v", rule)
	}
}

func TestSetRuleEnabledRemovesDefaultNoopOverride(t *testing.T) {
	service, st := newSettingsService(t)
	if _, err := service.SetRuleEnabled("builtin.core", "core.user-temp", true); err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if len(loaded.RuleOverrides) != 0 {
		t.Fatalf("default no-op should not persist an override: %+v", loaded.RuleOverrides)
	}
}

func TestSetRuleEnabledPreservesRiskOverride(t *testing.T) {
	service, _ := newSettingsService(t)
	raised := domain.RiskDangerous
	service.settingsMu.Lock()
	service.settings.RuleOverrides = []domain.RuleOverride{{
		PresetID: "builtin.core",
		RuleID:   "core.user-temp",
		Risk:     &raised,
	}}
	service.settingsMu.Unlock()

	settings, err := service.SetRuleEnabled("builtin.core", "core.user-temp", false)
	if err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	rule := findPolicyRule(t, settings, "builtin.core", "core.user-temp")
	if rule.Enabled {
		t.Fatalf("rule should be disabled: %+v", rule)
	}
	if rule.Risk != domain.RiskDangerous {
		t.Fatalf("risk override was not preserved: %+v", rule)
	}
	service.settingsMu.RLock()
	defer service.settingsMu.RUnlock()
	if len(service.settings.RuleOverrides) != 1 || service.settings.RuleOverrides[0].Enabled == nil || *service.settings.RuleOverrides[0].Enabled {
		t.Fatalf("unexpected merged overrides: %+v", service.settings.RuleOverrides)
	}
}

func TestResetRuleOverridesClearsPolicy(t *testing.T) {
	service, st := newSettingsService(t)
	if _, err := service.SetRuleEnabled("builtin.office", "office.office-file-cache", false); err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	settings, err := service.ResetRuleOverrides()
	if err != nil {
		t.Fatalf("ResetRuleOverrides() error = %v", err)
	}
	if settings.RuleOverrideCount != 0 {
		t.Fatalf("rule override count = %d, want 0", settings.RuleOverrideCount)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if len(loaded.RuleOverrides) != 0 {
		t.Fatalf("reset did not persist: %+v", loaded.RuleOverrides)
	}
}

func TestSetProfilePersistsAndComputesDefaultPresets(t *testing.T) {
	service, st := newSettingsService(t)
	settings, err := service.SetProfile("office")
	if err != nil {
		t.Fatalf("SetProfile() error = %v", err)
	}
	if settings.Profile != "office" {
		t.Fatalf("profile = %q, want office", settings.Profile)
	}
	if len(settings.DefaultPresetIDs) != 2 || settings.DefaultPresetIDs[0] != "builtin.core" || settings.DefaultPresetIDs[1] != "builtin.office" {
		t.Fatalf("default presets = %v", settings.DefaultPresetIDs)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Profile != "office" {
		t.Fatalf("profile was not persisted: %+v", loaded)
	}

	developer, err := service.SetProfile("developer")
	if err != nil {
		t.Fatalf("SetProfile(developer) error = %v", err)
	}
	if len(developer.DefaultPresetIDs) != 2 || developer.DefaultPresetIDs[0] != "builtin.core" || developer.DefaultPresetIDs[1] != "builtin.dev" {
		t.Fatalf("developer presets = %v", developer.DefaultPresetIDs)
	}
	if _, err := service.SetProfile("invalid"); err == nil {
		t.Fatal("SetProfile() accepted an invalid profile")
	}
}

func TestSetRuleRiskRaisesPersistsAndResets(t *testing.T) {
	service, st := newSettingsService(t)
	settings, err := service.SetRuleRisk("builtin.core", "core.user-temp", domain.RiskDangerous)
	if err != nil {
		t.Fatalf("SetRuleRisk() error = %v", err)
	}
	rule := findPolicyRule(t, settings, "builtin.core", "core.user-temp")
	if rule.Risk != domain.RiskDangerous || rule.DefaultRisk != domain.RiskSafe {
		t.Fatalf("risk override was not applied: %+v", rule)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded.RuleOverrides) != 1 || loaded.RuleOverrides[0].Risk == nil || *loaded.RuleOverrides[0].Risk != domain.RiskDangerous {
		t.Fatalf("risk override was not persisted: %+v", loaded.RuleOverrides)
	}

	reset, err := service.SetRuleRisk("builtin.core", "core.user-temp", domain.RiskSafe)
	if err != nil {
		t.Fatalf("reset SetRuleRisk() error = %v", err)
	}
	if rule := findPolicyRule(t, reset, "builtin.core", "core.user-temp"); rule.Risk != domain.RiskSafe {
		t.Fatalf("risk reset failed: %+v", rule)
	}
	loaded, err = st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded.RuleOverrides) != 0 {
		t.Fatalf("default risk left an override behind: %+v", loaded.RuleOverrides)
	}
}

func TestSetRuleRiskRejectsLoweringAndPreservesEnableOverride(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetRuleEnabled("builtin.core", "core.browser-chrome-cache", false); err != nil {
		t.Fatal(err)
	}
	if _, err := service.SetRuleRisk("builtin.core", "core.browser-chrome-cache", domain.RiskSafe); err == nil {
		t.Fatal("SetRuleRisk() accepted lowering risk")
	}
	settings, err := service.SetRuleRisk("builtin.core", "core.browser-chrome-cache", domain.RiskDangerous)
	if err != nil {
		t.Fatalf("SetRuleRisk() error = %v", err)
	}
	rule := findPolicyRule(t, settings, "builtin.core", "core.browser-chrome-cache")
	if rule.Enabled || rule.Risk != domain.RiskDangerous {
		t.Fatalf("enable/risk merge failed: %+v", rule)
	}
	service.settingsMu.RLock()
	defer service.settingsMu.RUnlock()
	if len(service.settings.RuleOverrides) != 1 || service.settings.RuleOverrides[0].Enabled == nil || *service.settings.RuleOverrides[0].Enabled || service.settings.RuleOverrides[0].Risk == nil {
		t.Fatalf("merged override = %+v", service.settings.RuleOverrides)
	}
}

func TestSetConfirmationLevelPersistsAndClearsAuthorization(t *testing.T) {
	service, st := newSettingsService(t)
	plan := persistencePlan("plan_confirmation", service.currentPolicySignature())
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	challenge, err := service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(challenge, "CONFIRM ") {
		t.Fatalf("standard safe challenge = %q", challenge)
	}
	token, err := service.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatal(err)
	}

	settings, err := service.SetConfirmationLevel(store.ConfirmationStrict)
	if err != nil {
		t.Fatalf("SetConfirmationLevel() error = %v", err)
	}
	if settings.ConfirmationLevel != store.ConfirmationStrict {
		t.Fatalf("confirmation level = %q", settings.ConfirmationLevel)
	}
	if _, err := service.authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("old token Consume() = %v, want ErrTokenNotFound", err)
	}
	if _, err := service.GetPlan(plan.ID); err != nil {
		t.Fatalf("confirmation level invalidated the plan: %v", err)
	}
	challenge, err = service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(challenge, "I CONFIRM DANGEROUS ") {
		t.Fatalf("strict challenge = %q", challenge)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if loaded.ConfirmationLevel != store.ConfirmationStrict {
		t.Fatalf("persisted confirmation level = %q", loaded.ConfirmationLevel)
	}
}

func TestSetConfirmationLevelRejectsUnknown(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetConfirmationLevel("relaxed"); err == nil {
		t.Fatal("SetConfirmationLevel() accepted an unknown level")
	}
}

func TestSetExecutionStrategyPersistsAndInvalidatesPlans(t *testing.T) {
	service, st := newSettingsService(t)
	oldSignature := service.currentPolicySignature()
	plan := persistencePlan("plan_strategy", oldSignature)
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	challenge, err := service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatal(err)
	}
	token, err := service.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatal(err)
	}

	settings, err := service.SetExecutionStrategy(store.ExecutionStrategyRecycleBin)
	if err != nil {
		t.Fatalf("SetExecutionStrategy() error = %v", err)
	}
	if settings.ExecutionStrategy != store.ExecutionStrategyRecycleBin {
		t.Fatalf("execution strategy = %q", settings.ExecutionStrategy)
	}
	if service.currentPolicySignature() == oldSignature {
		t.Fatal("execution strategy change did not change the policy signature")
	}
	if _, err := service.GetPlan(plan.ID); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("GetPlan() after strategy change = %v, want ErrPlanStale", err)
	}
	if _, err := service.authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("old token Consume() = %v, want ErrTokenNotFound", err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if loaded.ExecutionStrategy != store.ExecutionStrategyRecycleBin {
		t.Fatalf("persisted strategy = %q", loaded.ExecutionStrategy)
	}
}

func TestSetExecutionStrategyRejectsUnknown(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetExecutionStrategy("permanent-delete"); err == nil {
		t.Fatal("SetExecutionStrategy() accepted an unknown strategy")
	}
}

func TestSetQuarantineRetentionDaysPersists(t *testing.T) {
	service, st := newSettingsService(t)
	if settings, err := service.GetPolicySettings(); err != nil || settings.QuarantineRetentionDays != 0 {
		t.Fatalf("default retention = %d, error = %v", settings.QuarantineRetentionDays, err)
	}
	settings, err := service.SetQuarantineRetentionDays(30)
	if err != nil {
		t.Fatalf("SetQuarantineRetentionDays() error = %v", err)
	}
	if settings.QuarantineRetentionDays != 30 {
		t.Fatalf("retention = %d", settings.QuarantineRetentionDays)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if loaded.QuarantineRetentionDays != 30 {
		t.Fatalf("persisted retention = %d", loaded.QuarantineRetentionDays)
	}
	if _, err := service.SetQuarantineRetentionDays(366); err == nil {
		t.Fatal("SetQuarantineRetentionDays() accepted an out-of-range value")
	}
}

func TestSetScanScopePersistsAndInvalidatesPlans(t *testing.T) {
	service, st := newSettingsService(t)
	oldSignature := service.currentPolicySignature()
	plan := persistencePlan("plan_scope", oldSignature)
	if err := service.plans.Save(plan); err != nil {
		t.Fatalf("save plan: %v", err)
	}

	root := t.TempDir()
	settings, err := service.SetScanScope([]string{root}, []string{"DOCX"})
	if err != nil {
		t.Fatalf("SetScanScope() error = %v", err)
	}
	if len(settings.ScanRoots) != 1 || settings.ScanRoots[0] != root {
		t.Fatalf("scan roots = %+v", settings.ScanRoots)
	}
	if len(settings.ProtectedExtensions) != 1 || settings.ProtectedExtensions[0] != ".docx" {
		t.Fatalf("extensions = %+v", settings.ProtectedExtensions)
	}
	if service.currentPolicySignature() == oldSignature {
		t.Fatal("scan scope change did not change the policy signature")
	}
	if _, err := service.GetPlan(plan.ID); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("GetPlan() after scope change = %v, want ErrPlanStale", err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded.ScanRoots) != 1 || len(loaded.ProtectedExtensions) != 1 {
		t.Fatalf("scope was not persisted: %+v", loaded)
	}
}

func TestSetScanScopeRejectsInvalidRoot(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetScanScope([]string{filepath.Join("..", "outside")}, nil); err == nil {
		t.Fatal("SetScanScope() accepted a parent-traversal root")
	}
}

func TestSetRuleEnabledRejectsUnknownRule(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetRuleEnabled("builtin.core", "missing", false); err == nil {
		t.Fatal("SetRuleEnabled() accepted an unknown rule")
	}
}

func TestSetRuleEnabledChangesFuturePolicySnapshot(t *testing.T) {
	service, _ := newSettingsService(t)
	before := totalEnabledRules(service.policySnapshot)
	if _, err := service.SetRuleEnabled("builtin.core", "core.user-temp", false); err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	after := totalEnabledRules(service.policySnapshot)
	if after != before-1 {
		t.Fatalf("enabled rules = %d, want %d", after, before-1)
	}
}

func totalEnabledRules(snapshot policy.Snapshot) int {
	// Kept as a helper so the test asserts policy-level effect without starting
	// a real filesystem scan.
	enabled := 0
	for _, preset := range snapshot.Presets {
		enabled += len(preset.Rules)
	}
	return enabled
}
