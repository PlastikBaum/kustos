package app

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"kustos/internal/store"
)

func TestFileJournalAppendsReadsAndLists(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	journal := NewFileJournal(st)
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	if err := journal.Append(JournalEntry{
		ExecutionID: "exec_one", PlanID: "plan_one", CandidateID: "c1", Action: "quarantine",
		Source: "C:\\temp\\a.txt", Destination: "C:\\data\\quarantine\\c1",
		Status: JournalIntent, Timestamp: now,
	}); err != nil {
		t.Fatalf("Append(intent) error = %v", err)
	}
	if err := journal.Append(JournalEntry{
		ExecutionID: "exec_one", PlanID: "plan_one", CandidateID: "c1", Action: "quarantine",
		Status: JournalApplied, Timestamp: now.Add(time.Second),
	}); err != nil {
		t.Fatalf("Append(applied) error = %v", err)
	}

	reopened, err := store.Open(st.Dir())
	if err != nil {
		t.Fatal(err)
	}
	reloaded := NewFileJournal(reopened)
	entries, err := reloaded.Read("exec_one")
	if err != nil {
		t.Fatalf("Read() error = %v", err)
	}
	if len(entries) != 2 || entries[0].Status != JournalIntent || entries[1].Status != JournalApplied {
		t.Fatalf("entries = %+v", entries)
	}
	list, err := reloaded.List()
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(list) != 2 || list[0].ExecutionID != "exec_one" {
		t.Fatalf("List() = %+v", list)
	}
}

func TestFileJournalRejectsInvalidIDAndCorruptLine(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	journal := NewFileJournal(st)
	if err := journal.Append(JournalEntry{ExecutionID: "../bad", Status: JournalIntent}); err == nil {
		t.Fatal("Append() accepted an invalid execution id")
	}
	if _, err := journal.Read("missing"); err != nil {
		t.Fatalf("Read() missing execution error = %v", err)
	}

	dir := filepath.Join(st.Dir(), "executions")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "exec_bad.jsonl"), []byte("{bad\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := journal.Read("exec_bad"); err == nil || !errors.Is(err, store.ErrCorrupt) {
		t.Fatalf("Read() corrupt error = %v, want store.ErrCorrupt", err)
	}
}
