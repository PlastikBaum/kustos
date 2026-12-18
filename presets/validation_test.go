package presets

import (
	"os"
	"path/filepath"
	"testing"
)

func validPresetJSON() string {
	return `{
		"schemaVersion": 1,
		"id": "community.example",
		"name": "Example",
		"version": "1.0.0",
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
			}
		]
	}`
}

func TestLoadFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "preset.json")
	if err := os.WriteFile(path, []byte(validPresetJSON()), 0o644); err != nil {
		t.Fatal(err)
	}
	loaded, err := LoadFile(path)
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if len(loaded) != 1 || loaded[0].ID != "community.example" {
		t.Fatalf("loaded = %+v", loaded)
	}
}

func TestLoadDirFindsNestedPresets(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"one", "two"} {
		path := filepath.Join(dir, name, "preset.json")
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		document := `{
			"schemaVersion": 1,
			"id": "community.` + name + `",
			"name": "` + name + `",
			"version": "1.0.0",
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
	loaded, err := LoadDir(dir)
	if err != nil {
		t.Fatalf("LoadDir() error = %v", err)
	}
	if len(loaded) != 2 {
		t.Fatalf("LoadDir() returned %d presets, want 2", len(loaded))
	}
}

func TestValidateRejectsBrokenDocument(t *testing.T) {
	tests := []struct {
		name     string
		document string
	}{
		{"bad schema", `{"schemaVersion":2,"id":"a","name":"A","version":"1.0.0","rules":[{"id":"a.r","revision":1,"name":"R","scope":"tree","paths":["%TEMP%"],"risk":"caution","suggestedAction":"recycle","source":{"kind":"x"}}]}`},
		{"bad version", `{"schemaVersion":1,"id":"a","name":"A","version":"v1","rules":[{"id":"a.r","revision":1,"name":"R","scope":"tree","paths":["%TEMP%"],"risk":"caution","suggestedAction":"recycle","source":{"kind":"x"}}]}`},
		{"bad risk", `{"schemaVersion":1,"id":"a","name":"A","version":"1.0.0","rules":[{"id":"a.r","revision":1,"name":"R","scope":"tree","paths":["%TEMP%"],"risk":"maybe","suggestedAction":"recycle","source":{"kind":"x"}}]}`},
		{"bad action", `{"schemaVersion":1,"id":"a","name":"A","version":"1.0.0","rules":[{"id":"a.r","revision":1,"name":"R","scope":"tree","paths":["%TEMP%"],"risk":"caution","suggestedAction":"shell","source":{"kind":"x"}}]}`},
		{"missing source", `{"schemaVersion":1,"id":"a","name":"A","version":"1.0.0","rules":[{"id":"a.r","revision":1,"name":"R","scope":"tree","paths":["%TEMP%"],"risk":"caution","suggestedAction":"recycle"}]}`},
		{"bad age range", `{"schemaVersion":1,"id":"a","name":"A","version":"1.0.0","rules":[{"id":"a.r","revision":1,"name":"R","scope":"file","paths":["%TEMP%"],"conditions":{"minAge":"7d","maxAge":"1d"},"risk":"caution","suggestedAction":"recycle","source":{"kind":"x"}}]}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if _, err := DecodePreset([]byte(test.document)); err == nil {
				t.Fatalf("DecodePreset() succeeded for %s", test.name)
			}
		})
	}
}
