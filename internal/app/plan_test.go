package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/platform/fake"
)

func planCandidates() []domain.Candidate {
	return []domain.Candidate{
		{ID: "c2", Path: "C:\\temp\\b", Scope: domain.ScopeFile, Size: 20, Files: 1, Risk: domain.RiskCaution, Requires: domain.Requires{Elevation: true}, RuleIDs: []string{"rule.b"}, Evidence: []string{"pack/rule.b"}},
		{ID: "c1", Path: "C:\\temp\\a", Scope: domain.ScopeFile, Size: 10, Files: 1, Risk: domain.RiskSafe, RuleIDs: []string{"rule.a"}, Evidence: []string{"pack/rule.a"}},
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

func testPlanManager(scanManager *ScanManager, store PlanStore, planID string) *PlanManager {
	return NewPlanManager(scanManager, store, fake.Clock{NowTime: time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)}, func() (string, error) { return planID, nil })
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
