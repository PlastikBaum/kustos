package presets

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"kustos/internal/store"
)

func writeUserPreset(t *testing.T, id, license string) string {
	t.Helper()
	return writeUserPresetVersion(t, id, "1.0.0", license)
}

func writeUserPresetVersion(t *testing.T, id, version, license string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "preset.json")
	body := `{
  "schemaVersion": 1,
  "id": "` + id + `",
  "name": "Community Test",
  "version": "` + version + `",
  "license": "` + license + `",
  "rules": [{
    "id": "community.test.rule",
    "revision": 1,
    "name": "Community test rule",
    "scope": "file",
    "paths": ["%TEMP%"],
    "conditions": {},
    "risk": "safe",
    "requires": {},
    "suggestedAction": "recycle",
    "enabledByDefault": true,
    "source": {"kind": "community", "reviewed": false}
  }]
}`
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestImportUserPackDisablesRulesAndLoadsWithBuiltin(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := writeUserPreset(t, "community.test", "MIT")
	imported, err := ImportUserPack(st, path)
	if err != nil {
		t.Fatalf("ImportUserPack() error = %v", err)
	}
	if imported.Rules[0].EnabledByDefault {
		t.Fatal("imported rule remained enabled by default")
	}
	loaded, err := LoadUserPacks(st)
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded) != 1 || loaded[0].ID != "community.test" || loaded[0].Rules[0].EnabledByDefault {
		t.Fatalf("loaded user packs = %+v", loaded)
	}
	all, err := LoadWithUser(st)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 4 {
		t.Fatalf("LoadWithUser() returned %d presets, want 4", len(all))
	}
}

func TestUserPackUpdatePinAndRollback(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, version := range []string{"1.0.0", "2.0.0"} {
		if _, err := ImportUserPack(st, writeUserPresetVersion(t, "community.versioned", version, "MIT")); err != nil {
			t.Fatalf("import %s: %v", version, err)
		}
	}
	versions, err := ListUserPackVersions(st, "community.versioned")
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 2 || versions[0].Version != "2.0.0" || !versions[0].Current || versions[1].Version != "1.0.0" {
		t.Fatalf("versions = %+v", versions)
	}
	if err := SetUserPackPinned(st, "community.versioned", true); err != nil {
		t.Fatal(err)
	}
	if _, err := ImportUserPack(st, writeUserPresetVersion(t, "community.versioned", "3.0.0", "MIT")); err == nil || !strings.Contains(err.Error(), "pinned") {
		t.Fatalf("pinned update error = %v", err)
	}
	if err := SetUserPackPinned(st, "community.versioned", false); err != nil {
		t.Fatal(err)
	}
	if _, err := ImportUserPack(st, writeUserPresetVersion(t, "community.versioned", "3.0.0", "MIT")); err != nil {
		t.Fatalf("unpinned update: %v", err)
	}
	rolledBack, err := RollbackUserPack(st, "community.versioned", "2.0.0")
	if err != nil {
		t.Fatalf("rollback: %v", err)
	}
	if rolledBack.Version != "2.0.0" {
		t.Fatalf("rolled back to %s", rolledBack.Version)
	}
	loaded, err := LoadUserPacks(st)
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded) != 1 || loaded[0].Version != "2.0.0" {
		t.Fatalf("loaded packs after rollback = %+v", loaded)
	}
}

func TestImportUserPackRejectsDuplicatesReservedIDsAndMissingLicense(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := writeUserPreset(t, "community.test", "MIT")
	if _, err := ImportUserPack(st, path); err != nil {
		t.Fatal(err)
	}
	if _, err := ImportUserPack(st, path); err == nil || !strings.Contains(err.Error(), "already imported") {
		t.Fatalf("duplicate import error = %v", err)
	}
	reserved := writeUserPreset(t, "builtin.core", "MIT")
	if _, err := ImportUserPack(st, reserved); err == nil || !strings.Contains(err.Error(), "reserved") {
		t.Fatalf("reserved import error = %v", err)
	}
	missingLicense := writeUserPreset(t, "community.no-license", "")
	if _, err := ImportUserPack(st, missingLicense); err == nil || !strings.Contains(err.Error(), "license") {
		t.Fatalf("missing-license import error = %v", err)
	}
}
