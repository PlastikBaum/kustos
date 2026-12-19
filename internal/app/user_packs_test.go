package app

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestImportUserPresetReloadsPolicyAndInvalidatesPlans(t *testing.T) {
	service, st := newSettingsService(t)
	plan := persistencePlan("plan_user_pack", service.currentPolicySignature())
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "preset.json")
	if err := os.WriteFile(path, []byte(`{
  "schemaVersion": 1,
  "id": "community.apptest",
  "name": "Community App Test",
  "version": "1.0.0",
  "license": "MIT",
  "rules": [{
    "id": "community.apptest.temp",
    "revision": 1,
    "name": "Community temp",
    "scope": "file",
    "paths": ["%TEMP%"],
    "conditions": {},
    "risk": "safe",
    "requires": {},
    "suggestedAction": "recycle",
    "enabledByDefault": true,
    "source": {"kind": "community", "reviewed": false}
  }]
}`), 0o600); err != nil {
		t.Fatal(err)
	}
	preview, err := service.ImportUserPreset(path)
	if err != nil {
		t.Fatalf("ImportUserPreset() error = %v", err)
	}
	if preview.ID != "community.apptest" || !preview.CanImport || preview.Rules[0].EnabledByDefault {
		t.Fatalf("preview = %+v", preview)
	}
	found := false
	for _, item := range service.ListPresets() {
		if item.ID == "community.apptest" {
			found = true
			break
		}
	}
	if !found {
		t.Fatal("imported pack was not added to ListPresets")
	}
	rule := findPolicyRule(t, mustPolicySettings(t, service), "community.apptest", "community.apptest.temp")
	if rule.Enabled {
		t.Fatal("imported rule was enabled")
	}
	if _, err := service.GetPlan(plan.ID); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("plan after pack import = %v, want ErrPlanStale", err)
	}
	_ = st
}

func mustPolicySettings(t *testing.T, service *Service) PolicySettings {
	t.Helper()
	settings, err := service.GetPolicySettings()
	if err != nil {
		t.Fatal(err)
	}
	return settings
}
