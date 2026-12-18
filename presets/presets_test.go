package presets

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLoadBuiltin(t *testing.T) {
	loaded, err := LoadBuiltin()
	if err != nil {
		t.Fatalf("LoadBuiltin() error = %v", err)
	}
	if len(loaded) != 3 {
		t.Fatalf("LoadBuiltin() loaded %d presets, want 3", len(loaded))
	}
	ids := map[string]bool{}
	for _, preset := range loaded {
		if ids[preset.ID] {
			t.Fatalf("duplicate preset id %q", preset.ID)
		}
		ids[preset.ID] = true
		if len(preset.Rules) == 0 {
			t.Errorf("preset %q has no rules", preset.ID)
		}
		for _, rule := range preset.Rules {
			if rule.Source.Kind == "" {
				t.Errorf("rule %q has no source kind", rule.ID)
			}
			if rule.Revision < 1 {
				t.Errorf("rule %q has revision %d", rule.ID, rule.Revision)
			}
		}
	}
	for _, id := range []string{"builtin.core", "builtin.office", "builtin.dev"} {
		if !ids[id] {
			t.Errorf("missing built-in preset %q", id)
		}
	}
}

func TestParseDuration(t *testing.T) {
	tests := []struct {
		input string
		want  time.Duration
	}{
		{"24h", 24 * time.Hour},
		{"7d", 7 * 24 * time.Hour},
		{"2w", 14 * 24 * time.Hour},
		{"30m", 30 * time.Minute},
	}
	for _, test := range tests {
		got, err := ParseDuration(test.input)
		if err != nil {
			t.Errorf("ParseDuration(%q) error = %v", test.input, err)
			continue
		}
		if got != test.want {
			t.Errorf("ParseDuration(%q) = %v, want %v", test.input, got, test.want)
		}
	}
	for _, input := range []string{"", "-1h", "7x", "d"} {
		if _, err := ParseDuration(input); err == nil {
			t.Errorf("ParseDuration(%q) succeeded, want error", input)
		}
	}
}

func TestDecodePresetRejectsUnsafePath(t *testing.T) {
	document := `{
		"schemaVersion": 1,
		"id": "community.example",
		"name": "Example",
		"version": "0.1.0",
		"rules": [
			{
				"id": "example.unsafe",
				"revision": 1,
				"name": "Unsafe",
				"scope": "tree",
				"paths": ["%LOCALAPPDATA%\\..\\Windows"],
				"risk": "caution",
				"suggestedAction": "recycle",
				"source": {"kind": "community"}
			}
		]
	}`
	_, err := DecodePreset([]byte(document))
	if err == nil {
		t.Fatal("DecodePreset() succeeded for a parent-directory traversal")
	}
	if !strings.Contains(err.Error(), "parent directory traversal") {
		t.Fatalf("DecodePreset() error = %v, want traversal error", err)
	}
}

func TestDecodePresetRejectsDuplicateRuleIDs(t *testing.T) {
	document := `{
		"schemaVersion": 1,
		"id": "community.example",
		"name": "Example",
		"version": "0.1.0",
		"rules": [
			{
				"id": "example.cache",
				"revision": 1,
				"name": "Cache",
				"scope": "tree",
				"paths": ["%TEMP%"],
				"risk": "caution",
				"suggestedAction": "recycle",
				"source": {"kind": "community"}
			},
			{
				"id": "example.cache",
				"revision": 2,
				"name": "Cache again",
				"scope": "tree",
				"paths": ["%TEMP%"],
				"risk": "caution",
				"suggestedAction": "recycle",
				"source": {"kind": "community"}
			}
		]
	}`
	_, err := DecodePreset([]byte(document))
	if err == nil {
		t.Fatal("DecodePreset() succeeded for duplicate rule ids")
	}
	if !strings.Contains(err.Error(), "duplicate rule id") {
		t.Fatalf("DecodePreset() error = %v, want duplicate rule id error", err)
	}
}

func TestLoadDirRejectsDuplicatePresetIDs(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"one", "two"} {
		path := filepath.Join(dir, name, "preset.json")
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		document := `{
			"schemaVersion": 1,
			"id": "community.duplicate",
			"name": "Duplicate",
			"version": "0.1.0",
			"rules": [
				{
					"id": "` + name + `.cache",
					"revision": 1,
					"name": "Cache",
					"scope": "tree",
					"paths": ["%TEMP%"],
					"risk": "caution",
					"suggestedAction": "recycle",
					"source": {"kind": "community"}
				}
			]
		}`
		if err := os.WriteFile(path, []byte(document), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := LoadDir(dir); err == nil {
		t.Fatal("LoadDir() succeeded for duplicate preset ids")
	}
}
