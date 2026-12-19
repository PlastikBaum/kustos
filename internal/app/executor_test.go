package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/protect"
	"kustos/internal/platform/fake"
	"kustos/internal/platform/local"
	"kustos/internal/store"
)

const executorPolicySignature = "executor-policy-signature"

type executorFixture struct {
	executor   *QuarantineExecutor
	authorizer *Authorizer
	journal    *FileJournal
	token      string
	store      *store.Store
	clock      *fake.Clock
}

type fakeExecutorActions struct {
	recycled []string
}

func (f *fakeExecutorActions) Move(context.Context, string, string) error {
	return errors.New("fake actions does not implement quarantine moves")
}

func (f *fakeExecutorActions) Recycle(_ context.Context, source string) error {
	f.recycled = append(f.recycled, source)
	return os.RemoveAll(source)
}

func (f *fakeExecutorActions) PermanentDelete(_ context.Context, source string) error {
	return os.RemoveAll(source)
}

func newExecutorFixture(t *testing.T, candidate domain.Candidate, precondition domain.CandidatePrecondition, process fake.Processes) executorFixture {
	t.Helper()
	return newExecutorFixtureWith(t, candidate, precondition, process, local.FileActions{}, "")
}

func newExecutorFixtureWith(t *testing.T, candidate domain.Candidate, precondition domain.CandidatePrecondition, process fake.Processes, actions engine.FileActions, strategy string) executorFixture {
	t.Helper()
	plan := domain.Plan{
		ID:              "plan_exec",
		ScanID:          "scan_exec",
		PresetIDs:       []string{"builtin.core"},
		PolicySignature: executorPolicySignature,
		CreatedAt:       time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
		Risk:            domain.RiskSafe,
		Candidates:      []domain.Candidate{candidate},
		Preconditions:   []domain.CandidatePrecondition{precondition},
	}
	plan.Hash, _ = PlanHash(plan)
	plans := NewMemoryPlanStore()
	if err := plans.Save(plan); err != nil {
		t.Fatalf("save plan: %v", err)
	}
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	clock := &fake.Clock{NowTime: now}
	authorizer := NewAuthorizer(plans, clock, nil)
	challenge, err := authorizer.Challenge(context.Background(), plan.ID)
	if err != nil {
		t.Fatalf("Challenge() error = %v", err)
	}
	token, err := authorizer.Confirm(context.Background(), plan.ID, challenge)
	if err != nil {
		t.Fatalf("Confirm() error = %v", err)
	}
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	journal := NewFileJournal(st)
	executor, err := NewQuarantineExecutor(QuarantineExecutorOptions{
		Plans:           plans,
		Authorizer:      authorizer,
		FS:              local.FileSystem{},
		Process:         process,
		Actions:         actions,
		Journal:         journal,
		Clock:           clock,
		Protection:      func() *protect.Policy { return protect.New(nil, nil, nil) },
		PolicySignature: func() string { return executorPolicySignature },
		Strategy:        func() string { return strategy },
		QuarantineRoot:  filepath.Join(st.Dir(), "quarantine"),
		IDGenerator:     func() (string, error) { return "exec_test", nil },
	})
	if err != nil {
		t.Fatalf("NewQuarantineExecutor() error = %v", err)
	}
	return executorFixture{executor: executor, authorizer: authorizer, journal: journal, token: token, store: st, clock: clock}
}

func fileExecutorFixture(t *testing.T, process fake.Processes, requires domain.Requires) (domain.Candidate, domain.CandidatePrecondition, executorFixture) {
	t.Helper()
	return fileExecutorFixtureWith(t, process, requires, local.FileActions{}, "")
}

func fileExecutorFixtureWith(t *testing.T, process fake.Processes, requires domain.Requires, actions engine.FileActions, strategy string) (domain.Candidate, domain.CandidatePrecondition, executorFixture) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "report.txt")
	if err := os.WriteFile(path, []byte("payload"), 0o600); err != nil {
		t.Fatal(err)
	}
	stat, err := (local.FileSystem{}).Stat(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	candidate := domain.Candidate{
		ID: "cand_file", Path: path, Scope: domain.ScopeFile, Size: stat.Size, Files: 1,
		Risk: domain.RiskSafe, Requires: requires,
	}
	precondition := domain.CandidatePrecondition{
		CandidateID: candidate.ID, Path: path, FileID: stat.FileID, Size: stat.Size,
		Modified: stat.ModTime, LinkCount: stat.LinkCount, AppClosed: append([]string(nil), requires.AppClosed...),
	}
	fixture := newExecutorFixtureWith(t, candidate, precondition, process, actions, strategy)
	return candidate, precondition, fixture
}

func TestQuarantineExecutorMovesFileAndConsumesToken(t *testing.T) {
	candidate, precondition, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	var progress []engine.ExecutionProgress
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, func(update engine.ExecutionProgress) {
		progress = append(progress, update)
	}); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); !os.IsNotExist(err) {
		t.Fatalf("source still exists: %v", err)
	}
	destination := filepath.Join(fixture.store.Dir(), "quarantine", "exec_test", candidate.ID)
	if _, err := os.Stat(destination); err != nil {
		t.Fatalf("quarantined file missing: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 4 || entries[0].Status != JournalExecutionStarted || entries[1].Status != JournalIntent || entries[2].Status != JournalApplied || entries[3].Status != JournalExecutionCompleted {
		t.Fatalf("journal entries = %+v", entries)
	}
	if entries[1].Source != candidate.Path || entries[1].Destination != destination || entries[1].Size != precondition.Size {
		t.Fatalf("journal intent = %+v", entries[1])
	}
	if len(progress) != 1 || progress[0].Processed != 1 || progress[0].Total != 1 || progress[0].Message != "quarantined" {
		t.Fatalf("progress = %+v", progress)
	}
	if _, err := fixture.authorizer.Consume(context.Background(), fixture.token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("token reuse error = %v, want ErrTokenNotFound", err)
	}
}

func TestQuarantineCleanupPreviewAndPurge(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	fixture.clock.NowTime = fixture.clock.NowTime.Add(48 * time.Hour)

	empty, err := fixture.executor.PreviewQuarantineCleanup(0)
	if err != nil || empty.Total != 0 {
		t.Fatalf("retention-0 preview = %+v, error = %v", empty, err)
	}
	preview, err := fixture.executor.PreviewQuarantineCleanup(1)
	if err != nil {
		t.Fatalf("PreviewQuarantineCleanup() error = %v", err)
	}
	if preview.Total != 1 || preview.Items[0].CandidateID != candidate.ID || preview.Phrase == "" {
		t.Fatalf("preview = %+v", preview)
	}
	if _, err := fixture.executor.PurgeExpiredQuarantine(context.Background(), "wrong", 1); !errors.Is(err, ErrCleanupPhrase) {
		t.Fatalf("Purge(wrong phrase) error = %v, want ErrCleanupPhrase", err)
	}
	destination := preview.Items[0].Destination
	if _, err := os.Stat(destination); err != nil {
		t.Fatalf("wrong phrase removed quarantined item: %v", err)
	}
	result, err := fixture.executor.PurgeExpiredQuarantine(context.Background(), preview.Phrase, 1)
	if err != nil {
		t.Fatalf("Purge() error = %v", err)
	}
	if result.Purged != 1 || result.Failed != 0 {
		t.Fatalf("purge result = %+v", result)
	}
	if _, err := os.Stat(destination); !os.IsNotExist(err) {
		t.Fatalf("quarantine item still exists after purge: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	summary, _ := summarizeExecution(entries)
	if summary.Purged != 1 || summary.Restorable != 0 || summary.Applied != 0 {
		t.Fatalf("summary after purge = %+v", summary)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("Undo() after purge error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); !os.IsNotExist(err) {
		t.Fatalf("Undo() restored a purged item: %v", err)
	}
	after, err := fixture.executor.PreviewQuarantineCleanup(1)
	if err != nil || after.Total != 0 {
		t.Fatalf("preview after purge = %+v, error = %v", after, err)
	}
}

func TestExecutorRefusesElevatedPlanWithoutConsumingToken(t *testing.T) {
	_, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	base, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	rootPlan := base
	rootPlan.ID = "plan_root"
	rootPlan.RequiresRoot = true
	rootPlan.Hash, err = PlanHash(rootPlan)
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.plans.Save(rootPlan); err != nil {
		t.Fatal(err)
	}
	challenge, err := fixture.authorizer.Challenge(context.Background(), rootPlan.ID)
	if err != nil {
		t.Fatal(err)
	}
	token, err := fixture.authorizer.Confirm(context.Background(), rootPlan.ID, challenge)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.executor.ExecuteWithID(context.Background(), rootPlan, token, nil); !errors.Is(err, ErrElevationRequired) {
		t.Fatalf("ExecuteWithID() error = %v, want ErrElevationRequired", err)
	}
	if _, err := fixture.authorizer.Consume(context.Background(), token); err != nil {
		t.Fatalf("token was consumed despite elevation refusal: %v", err)
	}
}

func TestExecutorUsesRecycleBinStrategyAndDoesNotOfferUndo(t *testing.T) {
	actions := &fakeExecutorActions{}
	candidate, _, fixture := fileExecutorFixtureWith(t, fake.Processes{}, domain.Requires{}, actions, store.ExecutionStrategyRecycleBin)
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if len(actions.recycled) != 1 || actions.recycled[0] != candidate.Path {
		t.Fatalf("recycled paths = %+v", actions.recycled)
	}
	if _, err := os.Stat(candidate.Path); !os.IsNotExist(err) {
		t.Fatalf("source still exists after recycle: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 4 || entries[1].Action != store.ExecutionStrategyRecycleBin || entries[2].Status != JournalApplied {
		t.Fatalf("journal entries = %+v", entries)
	}
	summary, _ := summarizeExecution(entries)
	if summary.Strategy != store.ExecutionStrategyRecycleBin || summary.Recycled != 1 || summary.Restorable != 0 || summary.Applied != 1 {
		t.Fatalf("summary = %+v", summary)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("Undo() error = %v", err)
	}
	after, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != len(entries) {
		t.Fatalf("Undo() appended restore records for a recycle-bin execution: %+v", after)
	}
}

func TestQuarantineExecutorUndoRestoresFileAndIsIdempotent(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("Undo() error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); err != nil {
		t.Fatalf("restored file missing: %v", err)
	}
	destination := filepath.Join(fixture.store.Dir(), "quarantine", "exec_test", candidate.ID)
	if _, err := os.Stat(destination); !os.IsNotExist(err) {
		t.Fatalf("quarantine file still exists after undo: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 6 || entries[4].Status != JournalRollbackIntent || entries[5].Status != JournalRolledBack {
		t.Fatalf("journal entries = %+v", entries)
	}
	if entries[4].Source != destination || entries[4].Destination != candidate.Path {
		t.Fatalf("rollback entry = %+v", entries[4])
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("second Undo() error = %v", err)
	}
	after, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != len(entries) {
		t.Fatalf("idempotent Undo() appended entries: %+v", after)
	}
}

func TestQuarantineExecutorUndoRefusesSourceCollision(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if err := os.WriteFile(candidate.Path, []byte("new file"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("Undo() error = %v", err)
	}
	data, err := os.ReadFile(candidate.Path)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "new file" {
		t.Fatalf("source collision was overwritten: %q", data)
	}
	destination := filepath.Join(fixture.store.Dir(), "quarantine", "exec_test", candidate.ID)
	if _, err := os.Stat(destination); err != nil {
		t.Fatalf("quarantined file disappeared after refused undo: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 5 || entries[4].Status != JournalRollbackFailed {
		t.Fatalf("journal entries = %+v", entries)
	}
	if err := os.Remove(candidate.Path); err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("retry Undo() error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); err != nil {
		t.Fatalf("retried undo did not restore file: %v", err)
	}
}

func TestQuarantineExecutorSkipsChangedFile(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(candidate.Path, []byte("changed payload"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); err != nil {
		t.Fatalf("changed file should not be moved: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 3 || entries[0].Status != JournalExecutionStarted || entries[1].Status != JournalSkipped || entries[1].Error == "" || entries[2].Status != JournalExecutionCompleted {
		t.Fatalf("journal entries = %+v", entries)
	}
}

func TestQuarantineExecutorSkipsRunningApplication(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{Names: []string{"code.exe"}}, domain.Requires{AppClosed: []string{"code.exe"}})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if _, err := os.Stat(candidate.Path); err != nil {
		t.Fatalf("running-app candidate should not be moved: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 3 || entries[1].Status != JournalSkipped {
		t.Fatalf("journal entries = %+v", entries)
	}
}

func TestQuarantineExecutorRejectsInvalidToken(t *testing.T) {
	candidate, _, fixture := fileExecutorFixture(t, fake.Processes{}, domain.Requires{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, "tok_invalid", nil); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("Execute() invalid token error = %v, want ErrTokenNotFound", err)
	}
	if _, err := os.Stat(candidate.Path); err != nil {
		t.Fatalf("invalid token moved the file: %v", err)
	}
}

func TestQuarantineExecutorQuarantinesTree(t *testing.T) {
	dir := t.TempDir()
	tree := filepath.Join(dir, "cache")
	if err := os.MkdirAll(tree, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tree, "a.bin"), []byte("12345"), 0o600); err != nil {
		t.Fatal(err)
	}
	stat, err := (local.FileSystem{}).Stat(context.Background(), tree)
	if err != nil {
		t.Fatal(err)
	}
	candidate := domain.Candidate{
		ID: "cand_tree", Path: tree, Scope: domain.ScopeTree, Size: 5, Files: 1,
		Risk: domain.RiskCaution,
	}
	precondition := domain.CandidatePrecondition{
		CandidateID: candidate.ID, Path: tree, FileID: stat.FileID, Size: stat.Size,
		Modified: stat.ModTime, LinkCount: stat.LinkCount,
	}
	fixture := newExecutorFixture(t, candidate, precondition, fake.Processes{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if _, err := os.Stat(tree); !os.IsNotExist(err) {
		t.Fatalf("tree source still exists: %v", err)
	}
	destination := filepath.Join(fixture.store.Dir(), "quarantine", "exec_test", candidate.ID)
	if _, err := os.Stat(filepath.Join(destination, "a.bin")); err != nil {
		t.Fatalf("quarantined tree missing content: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 4 || entries[2].Status != JournalApplied {
		t.Fatalf("journal entries = %+v", entries)
	}
	if err := fixture.executor.Undo(context.Background(), "exec_test", nil); err != nil {
		t.Fatalf("Undo() error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(tree, "a.bin")); err != nil {
		t.Fatalf("restored tree missing content: %v", err)
	}
}

func TestQuarantineExecutorSkipsChangedTree(t *testing.T) {
	dir := t.TempDir()
	tree := filepath.Join(dir, "cache")
	if err := os.MkdirAll(tree, 0o700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(tree, "a.bin")
	if err := os.WriteFile(file, []byte("12345"), 0o600); err != nil {
		t.Fatal(err)
	}
	stat, err := (local.FileSystem{}).Stat(context.Background(), tree)
	if err != nil {
		t.Fatal(err)
	}
	candidate := domain.Candidate{
		ID: "cand_tree_changed", Path: tree, Scope: domain.ScopeTree, Size: 5, Files: 1,
		Risk: domain.RiskCaution,
	}
	precondition := domain.CandidatePrecondition{
		CandidateID: candidate.ID, Path: tree, FileID: stat.FileID, Size: stat.Size,
		Modified: stat.ModTime, LinkCount: stat.LinkCount,
	}
	fixture := newExecutorFixture(t, candidate, precondition, fake.Processes{})
	plan, err := fixture.executor.plans.Get("plan_exec")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tree, "new.bin"), []byte("new"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := fixture.executor.Execute(context.Background(), plan, fixture.token, nil); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if _, err := os.Stat(tree); err != nil {
		t.Fatalf("changed tree should not be moved: %v", err)
	}
	entries, err := fixture.journal.Read("exec_test")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 3 || entries[1].Status != JournalSkipped {
		t.Fatalf("journal entries = %+v", entries)
	}
}
