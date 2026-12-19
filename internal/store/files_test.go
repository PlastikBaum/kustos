package store

import (
	"encoding/json"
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

func TestAppendAndReadJSONLines(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := st.AppendJSONLine("executions/exec_one.jsonl", map[string]any{"seq": 1, "status": "intent"}); err != nil {
		t.Fatalf("AppendJSONLine() error = %v", err)
	}
	if err := st.AppendJSONLine("executions/exec_one.jsonl", map[string]any{"seq": 2, "status": "applied"}); err != nil {
		t.Fatalf("AppendJSONLine() second error = %v", err)
	}
	var lines []map[string]any
	if err := st.ReadJSONLines("executions/exec_one.jsonl", func(line []byte) error {
		var value map[string]any
		if err := json.Unmarshal(line, &value); err != nil {
			return err
		}
		lines = append(lines, value)
		return nil
	}); err != nil {
		t.Fatalf("ReadJSONLines() error = %v", err)
	}
	if len(lines) != 2 || lines[0]["status"] != "intent" || lines[1]["status"] != "applied" {
		t.Fatalf("lines = %+v", lines)
	}
	if err := st.ReadJSONLines("executions/missing.jsonl", func([]byte) error { return nil }); err != nil {
		t.Fatalf("missing ReadJSONLines() error = %v", err)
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
