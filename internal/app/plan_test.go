package app

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/protect"
	"kustos/internal/platform/fake"
)

func planCandidates() []domain.Candidate {
	return []domain.Candidate{
		{ID: "c2", Path: filepath.Join("temp", "b"), Scope: domain.ScopeFile, Size: 20, Files: 1, Risk: domain.RiskCaution, Requires: domain.Requires{Elevation: true}, RuleIDs: []string{"rule.b"}, Evidence: []string{"pack/rule.b"}},
		{ID: "c1", Path: filepath.Join("temp", "a"), Scope: domain.ScopeFile, Size: 10, Files: 1, Risk: domain.RiskSafe, RuleIDs: []string{"rule.a"}, Evidence: []string{"pack/rule.a"}},
	}
}

func testPlanEnvironment(candidates []domain.Candidate) PlanEnvironment {
	entries := make([]domain.FileEntry, 0, len(candidates))
	for index, candidate := range candidates {
		entries = append(entries, domain.FileEntry{
			Path:      candidate.Path,
			Name:      filepath.Base(candidate.Path),
			Size:      candidate.Size,
			ModTime:   candidate.Modified,
			IsDir:     candidate.Scope == domain.ScopeTree,
			FileID:    "file-" + string(rune('a'+index)),
			LinkCount: 1,
		})
	}
	return PlanEnvironment{
		FS:         &fake.FileSystem{Entries: entries},
		Process:    fake.Processes{},
		Protection: protect.New(nil, nil, nil),
	}
}

func completedScan(t *testing.T, candidates []domain.Candidate, presetIDs []string, versions []domain.PresetVersion) (*ScanManager, string) {
	t.Helper()
	manager := newTestManager(t, staticScanner{candidates: candidates}, "scan_plan")
	manager.SetPolicyVersions(versions)
	result, err := manager.Start(ScanStartRequest{PresetIDs: presetIDs})
	if err != nil {
		t.Fatal(err)
	}
	waitForScan(t, manager, result.ScanID)
	return manager, result.ScanID
}

func testPlanManager(scanManager *ScanManager, store PlanStore, planID string, environments ...PlanEnvironment) *PlanManager {
	environment := PlanEnvironment{}
	if len(environments) > 0 {
		environment = environments[0]
	} else {
		environment = testPlanEnvironment(planCandidates())
	}
	return NewPlanManager(scanManager, store, fake.Clock{NowTime: time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)}, func() (string, error) { return planID, nil }, environment)
}

func TestPlanManagerBuildsFrozenPlan(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	versions := []domain.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 3}}
	scanManager, scanID := completedScan(t, planCandidates(), []string{"builtin.core"}, versions)
	store := NewMemoryPlanStore()
	manager := testPlanManager(scanManager, store, "plan_fixed")
	plan, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c2", "c1"}})
	if err != nil {
		t.Fatalf("Build() error = %v", err)
	}
	if plan.ID != "plan_fixed" || plan.Hash == "" {
		t.Fatalf("plan identity = %+v", plan)
	}
	if plan.ScanID != scanID || plan.CreatedAt != now {
		t.Fatalf("plan freeze fields = %+v", plan)
	}
	if len(plan.Candidates) != 2 || plan.Candidates[0].ID != "c1" || plan.Candidates[1].ID != "c2" {
		t.Fatalf("plan candidates are not sorted: %+v", plan.Candidates)
	}
	if plan.Risk != domain.RiskCaution || !plan.RequiresRoot {
		t.Fatalf("plan risk/root = %q / %v", plan.Risk, plan.RequiresRoot)
	}
	if len(plan.PresetIDs) != 1 || plan.PresetIDs[0] != "builtin.core" {
		t.Fatalf("plan preset IDs = %v", plan.PresetIDs)
	}
	if len(plan.PolicyVersions) != 1 || plan.PolicyVersions[0].ID != "builtin.core" {
		t.Fatalf("plan policy versions = %+v", plan.PolicyVersions)
	}

	stored, err := store.Get(plan.ID)
	if err != nil {
		t.Fatalf("store.Get() error = %v", err)
	}
	if stored.Hash != plan.Hash {
		t.Fatalf("stored hash = %q, want %q", stored.Hash, plan.Hash)
	}

	// The returned plan must be a copy, not the store's internal value.
	plan.Candidates[0].Path = "mutated"
	again, err := manager.store.Get(stored.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.Candidates[0].Path == "mutated" {
		t.Fatal("mutating the returned plan changed the stored plan")
	}
}

func TestPlanManagerRecordsPreconditionsAndRunningApps(t *testing.T) {
	candidates := planCandidates()
	candidates[1].Requires.AppClosed = []string{"code.exe"}
	scanManager, scanID := completedScan(t, candidates, nil, nil)
	environment := testPlanEnvironment(candidates)
	environment.Process = fake.Processes{Names: []string{"code.exe"}}
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_preconditions", environment)
	plan, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1", "c2"}})
	if err != nil {
		t.Fatalf("Build() error = %v", err)
	}
	if len(plan.Preconditions) != 2 {
		t.Fatalf("preconditions = %+v", plan.Preconditions)
	}
	first := plan.Preconditions[0]
	if first.CandidateID != "c1" || first.FileID == "" || first.LinkCount != 1 || first.Elevation {
		t.Fatalf("first precondition = %+v", first)
	}
	if len(first.RunningApps) != 1 || first.RunningApps[0] != "code.exe" {
		t.Fatalf("running apps = %+v", first.RunningApps)
	}
	if len(first.Warnings) == 0 || len(plan.Warnings) == 0 {
		t.Fatalf("expected running-app warnings: precondition=%v plan=%v", first.Warnings, plan.Warnings)
	}
	if plan.Preconditions[1].CandidateID != "c2" || !plan.Preconditions[1].Elevation {
		t.Fatalf("second precondition = %+v", plan.Preconditions[1])
	}
}

func TestPlanManagerRejectsOverlappingSelection(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	tree := domain.Candidate{ID: "tree", Path: "cache", Scope: domain.ScopeTree, Size: 100, Files: 2, Risk: domain.RiskSafe, Modified: now, RuleIDs: []string{"rule.tree"}}
	file := domain.Candidate{ID: "file", Path: filepath.Join("cache", "a.tmp"), Scope: domain.ScopeFile, Size: 10, Files: 1, Risk: domain.RiskSafe, Modified: now, RuleIDs: []string{"rule.file"}}
	scanManager, scanID := completedScan(t, []domain.Candidate{tree, file}, nil, nil)
	environment := testPlanEnvironment([]domain.Candidate{tree, file})
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_overlap", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"tree", "file"}}); err == nil || !strings.Contains(err.Error(), "overlap") {
		t.Fatalf("Build() error = %v, want overlap error", err)
	}
}

func TestPlanManagerRejectsHardLinkedSelection(t *testing.T) {
	candidates := planCandidates()
	scanManager, scanID := completedScan(t, candidates, nil, nil)
	environment := testPlanEnvironment(candidates)
	entries := make([]domain.FileEntry, 0, 2)
	for _, candidate := range candidates {
		entries = append(entries, domain.FileEntry{
			Path:      candidate.Path,
			Name:      filepath.Base(candidate.Path),
			Size:      candidate.Size,
			ModTime:   candidate.Modified,
			FileID:    "shared-file",
			LinkCount: 2,
		})
	}
	environment.FS = &fake.FileSystem{Entries: entries}
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_hardlink", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1", "c2"}}); err == nil || !strings.Contains(err.Error(), "same file identity") {
		t.Fatalf("Build() error = %v, want file-identity error", err)
	}
}

func TestPlanManagerRejectsStaleAndProtectedPaths(t *testing.T) {
	candidates := planCandidates()
	scanManager, scanID := completedScan(t, candidates, nil, nil)
	environment := testPlanEnvironment(candidates)
	environment.FS = &fake.FileSystem{Entries: []domain.FileEntry{
		{Path: candidates[1].Path, Name: filepath.Base(candidates[1].Path), Size: candidates[1].Size + 1, ModTime: candidates[1].Modified, FileID: "file-a", LinkCount: 1},
		{Path: candidates[0].Path, Name: filepath.Base(candidates[0].Path), Size: candidates[0].Size, ModTime: candidates[0].Modified, FileID: "file-b", LinkCount: 1},
	}}
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_stale", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}}); err == nil || !strings.Contains(err.Error(), "changed since the scan") {
		t.Fatalf("Build() error = %v, want stale error", err)
	}

	environment = testPlanEnvironment(candidates)
	environment.Protection = protect.New([]string{filepath.Join("temp", "a")}, nil, nil)
	manager = testPlanManager(scanManager, NewMemoryPlanStore(), "plan_protected_path", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}}); err == nil || !strings.Contains(err.Error(), "protected path") {
		t.Fatalf("Build() error = %v, want protected-path error", err)
	}

	environment = testPlanEnvironment(candidates)
	environment.FS = &fake.FileSystem{}
	manager = testPlanManager(scanManager, NewMemoryPlanStore(), "plan_missing", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}}); err == nil || !strings.Contains(err.Error(), "stat candidate") {
		t.Fatalf("Build() error = %v, want missing-file error", err)
	}

	environment = testPlanEnvironment(candidates)
	fs := environment.FS.(*fake.FileSystem)
	for index := range fs.Entries {
		if fs.Entries[index].Path == candidates[1].Path {
			fs.Entries[index].ModTime = fs.Entries[index].ModTime.Add(time.Second)
		}
	}
	manager = testPlanManager(scanManager, NewMemoryPlanStore(), "plan_stale_time", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}}); err == nil || !strings.Contains(err.Error(), "changed since the scan") {
		t.Fatalf("Build() error = %v, want stale-time error", err)
	}
}

func TestPlanManagerRejectsInvalidSelections(t *testing.T) {
	scanManager, scanID := completedScan(t, planCandidates(), nil, nil)
	cases := []struct {
		name     string
		selected []string
	}{
		{"empty", nil},
		{"duplicate", []string{"c1", "c1"}},
		{"unknown", []string{"missing"}},
		{"empty id", []string{""}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_bad")
			if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: test.selected}); err == nil {
				t.Fatal("Build() accepted an invalid selection")
			}
		})
	}
}

func TestPlanManagerRejectsExtensionProtectedCandidate(t *testing.T) {
	candidates := []domain.Candidate{{
		ID: "doc", Path: filepath.Join("temp", "report.docx"), Scope: domain.ScopeFile,
		Size: 10, Files: 1, Risk: domain.RiskSafe,
	}}
	scanManager, scanID := completedScan(t, candidates, nil, nil)
	environment := testPlanEnvironment(candidates)
	environment.Protection = protect.Default().WithExtensions([]string{".docx"})
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_extension", environment)
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"doc"}}); err == nil || !strings.Contains(err.Error(), "protected path") {
		t.Fatalf("Build() error = %v, want protected-path error", err)
	}
}

func TestPlanManagerRejectsProtectedCandidate(t *testing.T) {
	candidates := planCandidates()
	candidates[0].Protected = true
	scanManager, scanID := completedScan(t, candidates, nil, nil)
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_protected")
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c2"}}); err == nil {
		t.Fatal("Build() accepted a protected candidate")
	}
}

func TestPlanManagerRequiresCompletedScan(t *testing.T) {
	started := make(chan struct{})
	scanManager := newTestManager(t, &blockingScanner{started: started}, "scan_running")
	result, err := scanManager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	startedDone := false
	for !startedDone {
		select {
		case <-started:
			startedDone = true
		case <-time.After(2 * time.Second):
			t.Fatal("scanner did not start")
		}
	}
	manager := testPlanManager(scanManager, NewMemoryPlanStore(), "plan_running")
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: result.ScanID, Selected: []string{"c1"}}); err == nil {
		t.Fatal("Build() accepted a running scan")
	}
	if err := scanManager.Cancel(result.ScanID); err != nil {
		t.Fatal(err)
	}
	waitForScan(t, scanManager, result.ScanID)
}

func TestPlanStoreRejectsTamperingAndDuplicates(t *testing.T) {
	scanManager, scanID := completedScan(t, planCandidates(), nil, nil)
	store := NewMemoryPlanStore()
	manager := testPlanManager(scanManager, store, "plan_integrity")
	plan, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}})
	if err != nil {
		t.Fatal(err)
	}
	tampered := clonePlan(plan)
	tampered.ID = "plan_tampered"
	tampered.Candidates[0].Path = "C:\\temp\\evil"
	if err := store.Save(tampered); !errors.Is(err, ErrPlanIntegrity) {
		t.Fatalf("Save(tampered) error = %v, want ErrPlanIntegrity", err)
	}

	// A second build with the same IDs/content/time must collide with the
	// already-stored plan.
	manager.idGenerator = func() (string, error) { return "plan_integrity", nil }
	if _, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}}); !errors.Is(err, ErrPlanExists) {
		t.Fatalf("second Build error = %v, want ErrPlanExists", err)
	}
	if _, err := store.Get("missing"); !errors.Is(err, ErrPlanNotFound) {
		t.Fatalf("Get(missing) error = %v, want ErrPlanNotFound", err)
	}
}

func TestPlanHashIsCanonicalAndContentSensitive(t *testing.T) {
	plan := domain.Plan{
		ID:        "ignored",
		ScanID:    "scan",
		PresetIDs: []string{"b", "a"},
		CreatedAt: time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
		Risk:      domain.RiskSafe,
		Candidates: []domain.Candidate{
			{ID: "c1", Scope: domain.ScopeFile, Risk: domain.RiskSafe, RuleIDs: []string{"b", "a"}, Evidence: []string{"pkg/b", "pkg/a"}, Requires: domain.Requires{AppClosed: []string{"b.exe", "a.exe"}}},
		},
	}
	first, err := PlanHash(plan)
	if err != nil {
		t.Fatal(err)
	}
	reordered := clonePlan(plan)
	reordered.PresetIDs = []string{"a", "b"}
	reordered.Candidates[0].RuleIDs = []string{"a", "b"}
	reordered.Candidates[0].Evidence = []string{"pkg/a", "pkg/b"}
	reordered.Candidates[0].Requires.AppClosed = []string{"a.exe", "b.exe"}
	second, err := PlanHash(reordered)
	if err != nil {
		t.Fatal(err)
	}
	if first != second {
		t.Fatalf("canonical hash differs: %q != %q", first, second)
	}
	changed := clonePlan(reordered)
	changed.Candidates[0].Path = "C:\\different"
	third, err := PlanHash(changed)
	if err != nil {
		t.Fatal(err)
	}
	if third == first {
		t.Fatal("changing plan content did not change the hash")
	}
}
