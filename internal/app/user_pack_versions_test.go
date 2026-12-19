package app

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func writeAppUserPack(t *testing.T, id, version string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "preset.json")
	body := `{
  "schemaVersion": 1,
  "id": "` + id + `",
  "name": "Community Version Test",
  "version": "` + version + `",
  "license": "MIT",
  "rules": [{
    "id": "community.version-test.temp",
    "revision": 1,
    "name": "Version test temp",
    "scope": "file",
    "paths": ["%TEMP%"],
    "conditions": {},
    "risk": "safe",
    "requires": {},
    "suggestedAction": "recycle",
    "enabledByDefault": true,
    "source": {"kind": "community", "reviewed": true}
  }]
}`
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestServiceUserPackPinAndRollback(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.ImportUserPreset(writeAppUserPack(t, "community.version-test", "1.0.0")); err != nil {
		t.Fatal(err)
	}
	if _, err := service.ImportUserPreset(writeAppUserPack(t, "community.version-test", "2.0.0")); err != nil {
		t.Fatal(err)
	}
	versions, err := service.ListUserPackVersions("community.version-test")
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 2 || !versions[0].Current || versions[0].Version != "2.0.0" || versions[1].Version != "1.0.0" {
		t.Fatalf("versions = %+v", versions)
	}
	plan := persistencePlan("plan_version_test", service.currentPolicySignature())
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	if err := service.SetUserPackPinned("community.version-test", true); err != nil {
		t.Fatal(err)
	}
	if _, err := service.RollbackUserPack("community.version-test", "1.0.0"); err == nil {
		t.Fatal("RollbackUserPack() allowed a pinned pack")
	}
	if err := service.SetUserPackPinned("community.version-test", false); err != nil {
		t.Fatal(err)
	}
	if _, err := service.RollbackUserPack("community.version-test", "1.0.0"); err != nil {
		t.Fatalf("RollbackUserPack() error = %v", err)
	}
	versions, err = service.ListUserPackVersions("community.version-test")
	if err != nil {
		t.Fatal(err)
	}
	if !versions[0].Current || versions[0].Version != "1.0.0" {
		t.Fatalf("versions after rollback = %+v", versions)
	}
	found := false
	for _, preset := range service.ListPresets() {
		if preset.ID == "community.version-test" && preset.Version == "1.0.0" {
			found = true
		}
	}
	if !found {
		t.Fatal("rolled-back version is not active in ListPresets")
	}
	if _, err := service.GetPlan(plan.ID); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("plan after rollback = %v, want ErrPlanStale", err)
	}
}
