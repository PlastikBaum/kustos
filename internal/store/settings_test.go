package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"kustos/internal/domain"
)

func boolPointer(value bool) *bool               { return &value }
func riskPointer(value domain.Risk) *domain.Risk { return &value }

func TestLoadSettingsMissingFileReturnsDefaults(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	settings, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if settings.Version != SettingsVersion || len(settings.RuleOverrides) != 0 ||
		settings.ConfirmationLevel != ConfirmationStandard || settings.ExecutionStrategy != ExecutionStrategyQuarantine ||
		settings.QuarantineRetentionDays != 0 {
		t.Fatalf("unexpected defaults: %+v", settings)
	}
}

func TestSaveLoadSettingsRoundTrip(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	settings := Settings{
		RuleOverrides: []domain.RuleOverride{
			{PresetID: "builtin.core", RuleID: "core.user-temp", Enabled: boolPointer(false)},
			{PresetID: "builtin.dev", RuleID: "dev.npm-cache", Risk: riskPointer(domain.RiskDangerous)},
		},
	}
	if err := st.SaveSettings(settings); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}

	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || len(loaded.RuleOverrides) != 2 {
		t.Fatalf("unexpected loaded settings: %+v", loaded)
	}
	if loaded.RuleOverrides[0].Enabled == nil || *loaded.RuleOverrides[0].Enabled {
		t.Fatalf("enable override was not preserved: %+v", loaded.RuleOverrides[0])
	}
	if loaded.RuleOverrides[1].Risk == nil || *loaded.RuleOverrides[1].Risk != domain.RiskDangerous {
		t.Fatalf("risk override was not preserved: %+v", loaded.RuleOverrides[1])
	}

	entries, err := os.ReadDir(st.Dir())
	if err != nil {
		t.Fatalf("ReadDir() error = %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != settingsFile {
		t.Fatalf("unexpected files after atomic save: %v", entries)
	}
}

func TestSaveSettingsReplacesExistingFile(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	first := Settings{RuleOverrides: []domain.RuleOverride{
		{PresetID: "builtin.core", RuleID: "core.user-temp", Enabled: boolPointer(false)},
	}}
	second := Settings{RuleOverrides: []domain.RuleOverride{
		{PresetID: "builtin.office", RuleID: "office.office-file-cache", Enabled: boolPointer(false)},
	}}
	if err := st.SaveSettings(first); err != nil {
		t.Fatalf("first SaveSettings() error = %v", err)
	}
	if err := st.SaveSettings(second); err != nil {
		t.Fatalf("second SaveSettings() error = %v", err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if len(loaded.RuleOverrides) != 1 || loaded.RuleOverrides[0].PresetID != "builtin.office" {
		t.Fatalf("settings were not replaced: %+v", loaded)
	}
}

func TestLoadSettingsRejectsCorruptFile(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), []byte("{not-json"), 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = st.LoadSettings()
	if err == nil || !errors.Is(err, ErrSettingsCorrupt) {
		t.Fatalf("LoadSettings() error = %v, want ErrSettingsCorrupt", err)
	}
}

func TestLoadSettingsRejectsFutureVersion(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	data, err := json.Marshal(Settings{Version: SettingsVersion + 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), data, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := st.LoadSettings(); err == nil {
		t.Fatal("LoadSettings() accepted a future version")
	}
}

func TestSettingsValidateRejectsDuplicateAndInvalidRisk(t *testing.T) {
	duplicate := Settings{RuleOverrides: []domain.RuleOverride{
		{PresetID: "builtin.core", RuleID: "core.user-temp"},
		{PresetID: "builtin.core", RuleID: "core.user-temp"},
	}}
	if err := duplicate.Validate(); err == nil {
		t.Fatal("duplicate override was accepted")
	}

	invalid := Settings{RuleOverrides: []domain.RuleOverride{
		{PresetID: "builtin.core", RuleID: "core.user-temp", Risk: riskPointer(domain.Risk("invalid"))},
	}}
	if err := invalid.Validate(); err == nil {
		t.Fatal("invalid risk was accepted")
	}
}

func TestLoadLegacySettingsMigratesToProfileDefaults(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), []byte(`{"version":1,"ruleOverrides":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || loaded.Profile != ProfileBoth {
		t.Fatalf("legacy settings migrated incorrectly: %+v", loaded)
	}
}

func TestSettingsRejectUnknownProfile(t *testing.T) {
	settings := DefaultSettings()
	settings.Profile = "unknown"
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted an unknown profile")
	}
}

func TestLoadVersion2SettingsMigratesAndNormalizesScope(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	legacy := `{"version":2,"profile":"office","scanRoots":[" %TEMP% ",""],"protectedExtensions":["DOCX"," .XLSX "]}`
	if err := os.WriteFile(st.SettingsPath(), []byte(legacy), 0o600); err != nil {
		t.Fatal(err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || loaded.Profile != ProfileOffice {
		t.Fatalf("v2 settings migration failed: %+v", loaded)
	}
	if len(loaded.ScanRoots) != 1 || loaded.ScanRoots[0] != "%TEMP%" {
		t.Fatalf("scan roots not normalized: %+v", loaded.ScanRoots)
	}
	if len(loaded.ProtectedExtensions) != 2 || loaded.ProtectedExtensions[0] != ".docx" || loaded.ProtectedExtensions[1] != ".xlsx" {
		t.Fatalf("protected extensions not normalized: %+v", loaded.ProtectedExtensions)
	}
}

func TestLoadVersion3SettingsMigratesConfirmationLevel(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), []byte(`{"version":3,"profile":"office"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || loaded.ConfirmationLevel != ConfirmationStandard {
		t.Fatalf("v3 settings migration failed: %+v", loaded)
	}
}

func TestLoadVersion4SettingsMigratesExecutionStrategy(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), []byte(`{"version":4,"profile":"office","confirmationLevel":"strict"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || loaded.ExecutionStrategy != ExecutionStrategyQuarantine || loaded.ConfirmationLevel != ConfirmationStrict {
		t.Fatalf("v4 settings migration failed: %+v", loaded)
	}
}

func TestLoadVersion5SettingsMigratesRetentionDefault(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(st.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(st.SettingsPath(), []byte(`{"version":5,"profile":"developer","executionStrategy":"recycle-bin"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	loaded, err := st.LoadSettings()
	if err != nil {
		t.Fatalf("LoadSettings() error = %v", err)
	}
	if loaded.Version != SettingsVersion || loaded.QuarantineRetentionDays != 0 || loaded.ExecutionStrategy != ExecutionStrategyRecycleBin {
		t.Fatalf("v5 settings migration failed: %+v", loaded)
	}
}

func TestSettingsRejectInvalidQuarantineRetention(t *testing.T) {
	settings := DefaultSettings()
	settings.QuarantineRetentionDays = -1
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted negative retention")
	}
	settings.QuarantineRetentionDays = 366
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted out-of-range retention")
	}
}

func TestSettingsRejectUnknownExecutionStrategy(t *testing.T) {
	settings := DefaultSettings()
	settings.ExecutionStrategy = "permanent-delete"
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted an unknown execution strategy")
	}
}

func TestSettingsRejectUnknownConfirmationLevel(t *testing.T) {
	settings := DefaultSettings()
	settings.ConfirmationLevel = "relaxed"
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted an unknown confirmation level")
	}
}

func TestSettingsValidateRejectsInvalidProtectedExtension(t *testing.T) {
	settings := DefaultSettings()
	settings.ProtectedExtensions = []string{"*.docx"}
	if err := settings.Validate(); err == nil {
		t.Fatal("Validate() accepted a wildcard extension")
	}
}

func TestDefaultDataDirHonoursOverride(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "custom-data")
	t.Setenv("KUSTOS_DATA_DIR", dir)
	got, err := DefaultDataDir()
	if err != nil {
		t.Fatalf("DefaultDataDir() error = %v", err)
	}
	want, err := filepath.Abs(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("DefaultDataDir() = %q, want %q", got, want)
	}
}
