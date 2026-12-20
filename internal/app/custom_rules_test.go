package app

import (
	"testing"

	"kustos/internal/domain"
	"kustos/internal/store"
)

func TestCustomRuleCreateUpdateAndDelete(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	svc, err := NewWithStore(st)
	if err != nil {
		t.Fatal(err)
	}

	policy, err := svc.SaveCustomRule(CustomRuleInput{
		Name:        "Old project logs",
		Description: "Clean old .log files from D:\\Projects.",
		Scope:       domain.ScopeFile,
		Paths:       []string{`D:\Projects\logs`},
		MinAge:      "14d",
		Extensions:  []string{"log", ".tmp"},
		Risk:        domain.RiskSafe,
		Enabled:     true,
		AutoTags:    []string{"scope", "minAge"},
	})
	if err != nil {
		t.Fatalf("SaveCustomRule create failed: %v", err)
	}
	if policy.RuleOverrideCount == 0 {
		t.Fatalf("expected custom rule override to be recorded")
	}

	rules, err := svc.ListCustomRules()
	if err != nil {
		t.Fatalf("ListCustomRules failed: %v", err)
	}
	if len(rules) != 1 || rules[0].ID != "custom.old-project-logs" || !rules[0].Enabled {
		t.Fatalf("unexpected custom rules: %+v", rules)
	}
	if len(rules[0].AutoTags) != 2 || rules[0].AutoTags[0] != "scope" {
		t.Fatalf("expected persisted autoTags, got %+v", rules[0].AutoTags)
	}
	if len(rules[0].Extensions) != 2 || rules[0].Extensions[0] != ".log" {
		t.Fatalf("expected normalised extensions, got %+v", rules[0].Extensions)
	}

	// Update existing rule.
	if _, err := svc.SaveCustomRule(CustomRuleInput{
		ID:      rules[0].ID,
		Name:    "Old project logs (updated)",
		Scope:   domain.ScopeFile,
		Paths:   []string{`D:\Projects\logs`},
		MinAge:  "30d",
		Risk:    domain.RiskCaution,
		Enabled: false,
	}); err != nil {
		t.Fatalf("SaveCustomRule update failed: %v", err)
	}
	rules, err = svc.ListCustomRules()
	if err != nil {
		t.Fatal(err)
	}
	if len(rules) != 1 || rules[0].Name != "Old project logs (updated)" || rules[0].Enabled {
		t.Fatalf("expected updated disabled rule, got %+v", rules)
	}

	// Delete last custom rule removes user.custom cleanly.
	if _, err := svc.DeleteCustomRule(rules[0].ID); err != nil {
		t.Fatalf("DeleteCustomRule failed: %v", err)
	}
	rules, err = svc.ListCustomRules()
	if err != nil {
		t.Fatal(err)
	}
	if len(rules) != 0 {
		t.Fatalf("expected 0 custom rules after deletion, got %d", len(rules))
	}
}

func TestGenerateCustomRuleDraftInfersDefaultsAndTags(t *testing.T) {
	svc, err := New()
	if err != nil {
		t.Fatal(err)
	}

	draft, err := svc.GenerateCustomRuleDraft(CustomRuleInput{
		Paths: []string{`D:\Projects\MyApp\logs`},
	})
	if err != nil {
		t.Fatalf("GenerateCustomRuleDraft failed: %v", err)
	}
	if draft.Rule.Scope != domain.ScopeFile || draft.Rule.Risk != domain.RiskSafe || draft.Rule.MinAge != "14d" {
		t.Fatalf("unexpected inferred logs rule: %+v", draft.Rule)
	}
	if len(draft.Rule.Extensions) != 1 || draft.Rule.Extensions[0] != ".log" {
		t.Fatalf("expected .log extension, got %+v", draft.Rule.Extensions)
	}
	if len(draft.AutoTags) == 0 || draft.RawJSON == "" {
		t.Fatalf("expected autoTags and rawJson to be populated: %+v", draft)
	}

	cacheDraft, err := svc.GenerateCustomRuleDraft(CustomRuleInput{
		Paths: []string{`D:\Apps\DemoApp\Cache`},
	})
	if err != nil {
		t.Fatalf("GenerateCustomRuleDraft cache failed: %v", err)
	}
	if cacheDraft.Rule.Scope != domain.ScopeTree || cacheDraft.Rule.Risk != domain.RiskCaution {
		t.Fatalf("expected tree/caution for Cache dir, got %+v", cacheDraft.Rule)
	}
}
