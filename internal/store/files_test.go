package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestWriteReadJSONRoundTripAndList(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	value := map[string]any{"id": "test", "count": 2}
	if err := st.WriteJSON("plans/plan_test.json", value); err != nil {
		t.Fatalf("WriteJSON() error = %v", err)
	}
	var loaded map[string]any
	found, err := st.ReadJSON("plans/plan_test.json", &loaded)
	if err != nil || !found {
		t.Fatalf("ReadJSON() found=%v error=%v", found, err)
	}
	if loaded["id"] != "test" {
		t.Fatalf("loaded = %+v", loaded)
	}
	names, err := st.ListFiles("plans")
	if err != nil {
		t.Fatal(err)
	}
	if len(names) != 1 || names[0] != "plan_test.json" {
		t.Fatalf("ListFiles() = %v", names)
	}
}

func TestReadJSONMissingReturnsNotFound(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var loaded map[string]any
	found, err := st.ReadJSON("plans/missing.json", &loaded)
	if err != nil || found {
		t.Fatalf("ReadJSON() found=%v error=%v", found, err)
	}
}

func TestStoreRejectsTraversal(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, relative := range []string{"../escape.json", "plans/../../escape.json", filepath.Join("C:", "escape.json")} {
		if err := st.WriteJSON(relative, map[string]string{"x": "y"}); err == nil {
			t.Fatalf("WriteJSON(%q) accepted an escape path", relative)
		}
	}
}

func TestReadJSONRejectsCorrupt(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(st.Dir(), "plans"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(st.Dir(), "plans", "bad.json"), []byte("{bad"), 0o600); err != nil {
		t.Fatal(err)
	}
	var loaded map[string]any
	if _, err := st.ReadJSON("plans/bad.json", &loaded); err == nil || !errors.Is(err, ErrCorrupt) {
		t.Fatalf("ReadJSON() error = %v, want ErrCorrupt", err)
	}
}
