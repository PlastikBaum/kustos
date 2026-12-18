package policy

import (
	"strings"
	"testing"

	"kustos/internal/domain"
)

func boolPtr(value bool) *bool               { return &value }
func riskPtr(value domain.Risk) *domain.Risk { return &value }

func testPresets() []domain.Preset {
	return []domain.Preset{
		{
			ID:      "builtin.one",
			Version: "1.0.0",
			Rules: []domain.Rule{
				{ID: "one.enabled", Name: "Enabled", EnabledByDefault: true, Risk: domain.RiskSafe, Paths: []string{"%TEMP%"}, Scope: domain.ScopeFile, SuggestedAction: domain.ActionRecycle},
				{ID: "one.disabled", Name: "Disabled", EnabledByDefault: false, Risk: domain.RiskCaution, Paths: []string{"%TEMP%"}, Scope: domain.ScopeFile, SuggestedAction: domain.ActionRecycle},
			},
		},
		{
			ID:      "builtin.two",
			Version: "2.0.0",
			Rules: []domain.Rule{
				{ID: "two.enabled", Name: "Two", EnabledByDefault: true, Risk: domain.RiskDangerous, Paths: []string{"%TEMP%"}, Scope: domain.ScopeFile, SuggestedAction: domain.ActionRecycle},
			},
		},
	}
}

func TestResolveAppliesDefaults(t *testing.T) {
	resolver := New(testPresets())
	snapshot, err := resolver.Resolve(nil)
	if err != nil {
		t.Fatalf("Resolve() error = %v", err)
	}
	if len(snapshot.Presets) != 2 {
		t.Fatalf("presets = %d, want 2", len(snapshot.Presets))
	}
	if len(snapshot.Presets[0].Rules) != 1 || snapshot.Presets[0].Rules[0].ID != "one.enabled" {
		t.Fatalf("first preset rules = %+v", snapshot.Presets[0].Rules)
	}
	if len(snapshot.Presets[1].Rules) != 1 || snapshot.Presets[1].Rules[0].ID != "two.enabled" {
		t.Fatalf("second preset rules = %+v", snapshot.Presets[1].Rules)
	}
	if len(snapshot.Versions) != 2 || snapshot.Versions[0].ID != "builtin.one" || snapshot.Versions[0].EnabledRules != 1 {
		t.Fatalf("versions = %+v", snapshot.Versions)
	}
}

func TestEffectiveRulesIncludesDisabledAndAppliesDefaults(t *testing.T) {
	resolver := New(testPresets())
	statuses, versions, err := resolver.EffectiveRules(nil)
	if err != nil {
		t.Fatalf("EffectiveRules() error = %v", err)
	}
	if len(statuses) != 3 {
		t.Fatalf("statuses = %d, want 3 (including default-disabled)", len(statuses))
	}
	disabled := statuses[1]
	if disabled.Rule.ID != "one.disabled" || disabled.Enabled || disabled.DefaultEnabled {
		t.Fatalf("unexpected disabled status: %+v", disabled)
	}
	if disabled.DefaultRisk != domain.RiskCaution || disabled.Rule.Risk != domain.RiskCaution {
		t.Fatalf("unexpected default/effective risk: %+v", disabled)
	}
	if len(versions) != 2 || versions[0].EnabledRules != 1 || versions[1].EnabledRules != 1 {
		t.Fatalf("versions = %+v", versions)
	}
}

func TestEffectiveRulesAppliesEnableAndRiskOverrides(t *testing.T) {
	resolver := New(testPresets())
	statuses, versions, err := resolver.EffectiveRules([]RuleOverride{
		{PresetID: "builtin.one", RuleID: "one.enabled", Enabled: boolPtr(false)},
		{PresetID: "builtin.one", RuleID: "one.disabled", Enabled: boolPtr(true), Risk: riskPtr(domain.RiskDangerous)},
	})
	if err != nil {
		t.Fatalf("EffectiveRules() error = %v", err)
	}
	if statuses[0].Enabled || !statuses[0].DefaultEnabled {
		t.Fatalf("enabled-by-default rule should be disabled by override: %+v", statuses[0])
	}
	if !statuses[1].Enabled || statuses[1].DefaultEnabled {
		t.Fatalf("disabled-by-default rule should be enabled by override: %+v", statuses[1])
	}
	if statuses[1].Rule.Risk != domain.RiskDangerous || statuses[1].DefaultRisk != domain.RiskCaution {
		t.Fatalf("risk override not represented: %+v", statuses[1])
	}
	if versions[0].EnabledRules != 1 {
		t.Fatalf("versions = %+v", versions)
	}
}

func TestResolveAppliesEnableDisableAndRiskOverrides(t *testing.T) {
	resolver := New(testPresets())
	snapshot, err := resolver.Resolve([]RuleOverride{
		{PresetID: "builtin.one", RuleID: "one.enabled", Enabled: boolPtr(false)},
		{PresetID: "builtin.one", RuleID: "one.disabled", Enabled: boolPtr(true), Risk: riskPtr(domain.RiskDangerous)},
	})
	if err != nil {
		t.Fatalf("Resolve() error = %v", err)
	}
	if len(snapshot.Presets) != 2 {
		t.Fatalf("presets = %d, want 2", len(snapshot.Presets))
	}
	if snapshot.Presets[0].Rules[0].ID != "one.disabled" {
		t.Fatalf("first preset rules = %+v", snapshot.Presets[0].Rules)
	}
	if snapshot.Presets[0].Rules[0].Risk != domain.RiskDangerous {
		t.Fatalf("risk = %q, want dangerous", snapshot.Presets[0].Rules[0].Risk)
	}
}

func TestResolveRejectsRiskLowering(t *testing.T) {
	resolver := New(testPresets())
	_, err := resolver.Resolve([]RuleOverride{
		{PresetID: "builtin.two", RuleID: "two.enabled", Risk: riskPtr(domain.RiskSafe)},
	})
	if err == nil || !strings.Contains(err.Error(), "lower risk") {
		t.Fatalf("Resolve() error = %v, want risk-lowering error", err)
	}
}

func TestResolveRejectsUnknownAndDuplicateOverrides(t *testing.T) {
	resolver := New(testPresets())
	for name, overrides := range map[string][]RuleOverride{
		"unknown preset": {{PresetID: "missing", RuleID: "one.enabled", Enabled: boolPtr(false)}},
		"unknown rule":   {{PresetID: "builtin.one", RuleID: "missing", Enabled: boolPtr(false)}},
		"duplicate": {
			{PresetID: "builtin.one", RuleID: "one.enabled", Enabled: boolPtr(false)},
			{PresetID: "builtin.one", RuleID: "one.enabled", Enabled: boolPtr(true)},
		},
		"invalid risk": {{PresetID: "builtin.one", RuleID: "one.enabled", Risk: riskPtr(domain.Risk("invalid"))}},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := resolver.Resolve(overrides); err == nil {
				t.Fatal("Resolve() accepted an invalid override")
			}
		})
	}
}

func TestSnapshotIsDeepCopied(t *testing.T) {
	presets := testPresets()
	resolver := New(presets)
	snapshot, err := resolver.Resolve(nil)
	if err != nil {
		t.Fatal(err)
	}
	snapshot.Presets[0].Rules[0].Paths[0] = "mutated"
	snapshot.Presets[0].Rules[0].Requires.AppClosed = append(snapshot.Presets[0].Rules[0].Requires.AppClosed, "evil")

	again, err := resolver.Resolve(nil)
	if err != nil {
		t.Fatal(err)
	}
	if again.Presets[0].Rules[0].Paths[0] != "%TEMP%" {
		t.Fatalf("resolver input was mutated: %+v", again.Presets[0].Rules[0].Paths)
	}
	if len(presets[0].Rules[0].Requires.AppClosed) != 0 {
		t.Fatalf("source preset was mutated: %+v", presets[0].Rules[0].Requires)
	}
}

func TestResolveKeepsRulesFromDifferentPresetsAdditive(t *testing.T) {
	presets := []domain.Preset{
		{ID: "a", Version: "1.0.0", Rules: []domain.Rule{{ID: "same.rule", EnabledByDefault: true, Risk: domain.RiskSafe, Paths: []string{"%TEMP%"}, Scope: domain.ScopeFile, SuggestedAction: domain.ActionRecycle}}},
		{ID: "b", Version: "1.0.0", Rules: []domain.Rule{{ID: "same.rule", EnabledByDefault: true, Risk: domain.RiskDangerous, Paths: []string{"%TEMP%"}, Scope: domain.ScopeFile, SuggestedAction: domain.ActionRecycle}}},
	}
	snapshot, err := New(presets).Resolve(nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Presets) != 2 {
		t.Fatalf("cross-pack rules were collapsed: %+v", snapshot.Presets)
	}
}
