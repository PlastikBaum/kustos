package main

import (
	"strings"
	"testing"

	"kustos/internal/app"
)

func TestExecutionSummaryLine(t *testing.T) {
	line := executionSummaryLine(app.ExecutionSummary{
		ID: "exec_cli", Status: app.ExecutionStatusCompleted, Strategy: "quarantine",
		Applied: 2, Recycled: 1, Restored: 1, Skipped: 3, Failed: 4, Purged: 5,
	})
	for _, want := range []string{"Execution: exec_cli", "Status: completed", "Strategy: quarantine", "Applied: 2", "Recycled: 1", "Restored: 1", "Skipped: 3", "Failed: 4", "Purged: 5"} {
		if !strings.Contains(line, want) {
			t.Fatalf("summary line = %q, missing %q", line, want)
		}
	}
}

func TestRunRejectsElevatedHelperWithoutJob(t *testing.T) {
	if err := run([]string{"--elevated-job", "../bad"}); err == nil {
		t.Fatal("run() accepted an invalid elevated job id")
	}
}

func TestStringListSet(t *testing.T) {
	var list stringList
	if err := list.Set(" builtin.core "); err != nil {
		t.Fatalf("Set() error = %v", err)
	}
	if err := list.Set("builtin.dev"); err != nil {
		t.Fatalf("Set() error = %v", err)
	}
	if len(list) != 2 || list[0] != "builtin.core" || list[1] != "builtin.dev" {
		t.Fatalf("list = %v", list)
	}
	if list.String() != "builtin.core,builtin.dev" {
		t.Fatalf("String() = %q", list.String())
	}
	if err := list.Set("   "); err == nil {
		t.Fatal("Set() accepted an empty preset id")
	}
}
