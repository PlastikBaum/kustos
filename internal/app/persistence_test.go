package app

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/store"
)

func persistencePlan(id, signature string) domain.Plan {
	plan := domain.Plan{
		ID:              id,
		ScanID:          "scan_saved",
		PresetIDs:       []string{"builtin.core"},
		PolicyVersions:  []domain.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 4}},
		PolicySignature: signature,
		CreatedAt:       time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
		Risk:            domain.RiskSafe,
		Candidates: []domain.Candidate{{
			ID: "c1", Path: filepath.Join("temp", "a"), Scope: domain.ScopeFile,
			Size: 10, Files: 1, Risk: domain.RiskSafe, RuleIDs: []string{"rule.a"},
			Evidence: []string{"pack/rule.a"},
		}},
		Preconditions: []domain.CandidatePrecondition{{
			CandidateID: "c1", Path: filepath.Join("temp", "a"), Size: 10,
			Modified: time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC),
		}},
	}
	plan.Hash, _ = PlanHash(plan)
	return plan
}

func TestFilePlanStorePersistsVerifiesAndLists(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	signature := "sig-a"
	plans := NewFilePlanStore(st, func() string { return signature })
	plan := persistencePlan("plan_file", signature)
	if err := plans.Save(plan); err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	if err := plans.Save(plan); !errors.Is(err, ErrPlanExists) {
		t.Fatalf("duplicate Save() error = %v, want ErrPlanExists", err)
	}

	reopened, err := store.Open(st.Dir())
	if err != nil {
		t.Fatal(err)
	}
	reloadedPlans := NewFilePlanStore(reopened, func() string { return signature })
	got, err := reloadedPlans.Get(plan.ID)
	if err != nil {
		t.Fatalf("Get() error = %v", err)
	}
	if got.Hash != plan.Hash || got.Candidates[0].ID != "c1" {
		t.Fatalf("unexpected reloaded plan: %+v", got)
	}
	list, err := reloadedPlans.List()
	if err != nil || len(list) != 1 || list[0].ID != plan.ID {
		t.Fatalf("List() = %+v, error = %v", list, err)
	}

	signature = "sig-b"
	if _, err := reloadedPlans.Get(plan.ID); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("Get() stale error = %v, want ErrPlanStale", err)
	}
	list, err = reloadedPlans.List()
	if err != nil || len(list) != 0 {
		t.Fatalf("stale List() = %+v, error = %v", list, err)
	}
}

func TestFilePlanStoreRejectsTamperedPlan(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	plans := NewFilePlanStore(st, func() string { return "sig-a" })
	plan := persistencePlan("plan_tamper", "sig-a")
	if err := plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	plan.Candidates[0].Path = filepath.Join("temp", "changed")
	if err := plans.Save(plan); !errors.Is(err, ErrPlanIntegrity) {
		t.Fatalf("tampered Save() error = %v, want ErrPlanIntegrity", err)
	}
}

func TestScanArchivePersistsAndRestoresCompletedSession(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	archive := newFileScanArchive(st)
	versions := []domain.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 3}}
	summary := engine.ScanSummary{Candidates: 3, Files: 6, Dirs: 2, Bytes: 60, Warnings: []string{"one warning"}}

	manager := newTestManager(t, staticScanner{candidates: testCandidates(), summary: summary}, "scan_archive")
	manager.SetPolicyVersions(versions)
	manager.policySignature = "sig-archive"
	manager.SetArchive(archive)
	result, err := manager.Start(ScanStartRequest{PresetIDs: []string{"builtin.core"}})
	if err != nil {
		t.Fatal(err)
	}
	waitForScan(t, manager, result.ScanID)

	records, err := archive.LoadAll()
	if err != nil {
		t.Fatalf("LoadAll() error = %v", err)
	}
	if len(records) != 1 || records[0].ScanID != "scan_archive" {
		t.Fatalf("archive records = %+v", records)
	}
	if records[0].PolicySignature != "sig-archive" || len(records[0].Candidates) != 3 {
		t.Fatalf("archived record = %+v", records[0])
	}

	restored := newTestManager(t, staticScanner{}, "scan_unused")
	restored.SetArchive(archive)
	if err := restored.Restore(records); err != nil {
		t.Fatalf("Restore() error = %v", err)
	}
	page, err := restored.GetPage(ScanPageRequest{ScanID: "scan_archive", Limit: 100})
	if err != nil {
		t.Fatalf("restored GetPage() error = %v", err)
	}
	if page.Status != ScanStatusCompleted || page.Total != 3 || page.CandidateSummary.Candidates != 3 {
		t.Fatalf("restored page = %+v", page)
	}
	if page.PolicySignature != "sig-archive" || len(page.PolicyVersions) != 1 {
		t.Fatalf("restored policy identity = %+v", page)
	}
	entries := restored.List()
	if len(entries) != 1 || entries[0].ScanID != "scan_archive" || entries[0].Total != 3 {
		t.Fatalf("restored List() = %+v", entries)
	}
}

func TestNewWithStoreRestoresScansAndPlans(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	first, err := NewWithStore(st)
	if err != nil {
		t.Fatal(err)
	}
	signature := first.currentPolicySignature()
	plan := persistencePlan("plan_restore", signature)
	if err := first.plans.Save(plan); err != nil {
		t.Fatalf("save plan: %v", err)
	}
	archive := newFileScanArchive(st)
	if err := archive.Save(scanRecord{
		Version: scanFileVersion, ScanID: "scan_restore", Status: ScanStatusCompleted,
		Candidates: testCandidates(), Summary: engine.ScanSummary{Candidates: 3, Warnings: []string{"saved"}},
		PolicyVersions:  []domain.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 4}},
		PolicySignature: signature,
		StartedAt:       time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
		CompletedAt:     time.Date(2026, 12, 19, 12, 1, 0, 0, time.UTC),
	}); err != nil {
		t.Fatalf("save scan record: %v", err)
	}

	restored, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore() error = %v", err)
	}
	scans := restored.ListScans()
	if len(scans) != 1 || scans[0].ScanID != "scan_restore" || scans[0].Total != 3 {
		t.Fatalf("ListScans() = %+v", scans)
	}
	plans, err := restored.ListPlans()
	if err != nil || len(plans) != 1 || plans[0].ID != "plan_restore" {
		t.Fatalf("ListPlans() = %+v, error = %v", plans, err)
	}
	if _, err := restored.GetPlan("plan_restore"); err != nil {
		t.Fatalf("GetPlan() restored error = %v", err)
	}
}

func TestPolicyChangeInvalidatesPersistedPlanButKeepsScan(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	service, err := NewWithStore(st)
	if err != nil {
		t.Fatal(err)
	}
	signature := service.currentPolicySignature()
	plan := persistencePlan("plan_invalidate", signature)
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	archive := newFileScanArchive(st)
	if err := archive.Save(scanRecord{
		Version: scanFileVersion, ScanID: "scan_invalidate", Status: ScanStatusCompleted,
		Candidates: testCandidates(), PolicySignature: signature,
		StartedAt: time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatal(err)
	}

	reloaded, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore() error = %v", err)
	}
	if _, err := reloaded.SetRuleEnabled("builtin.core", "core.user-temp", false); err != nil {
		t.Fatalf("SetRuleEnabled() error = %v", err)
	}
	if _, err := reloaded.GetPlan("plan_invalidate"); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("GetPlan() after policy change = %v, want ErrPlanStale", err)
	}
	plans, err := reloaded.ListPlans()
	if err != nil || len(plans) != 0 {
		t.Fatalf("ListPlans() after policy change = %+v, error = %v", plans, err)
	}
	scans := reloaded.ListScans()
	if len(scans) != 1 || scans[0].ScanID != "scan_invalidate" {
		t.Fatalf("scan history must survive policy change: %+v", scans)
	}
}

func TestPlanBuildRejectsScanFromDifferentPolicy(t *testing.T) {
	fresh := newTestManager(t, staticScanner{candidates: planCandidates()}, "scan_policy_fresh")
	fresh.policySignature = "old-signature"
	fresh.SetPolicyVersions([]domain.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 4}})
	result, err := fresh.Start(ScanStartRequest{PresetIDs: []string{"builtin.core"}})
	if err != nil {
		t.Fatal(err)
	}
	waitForScan(t, fresh, result.ScanID)
	environment := testPlanEnvironment(planCandidates())
	environment.PolicySignature = func() string { return "new-signature" }
	planManager := NewPlanManager(fresh, NewMemoryPlanStore(), nil, func() (string, error) { return "plan_stale_policy", nil }, environment)
	if _, err := planManager.Build(context.Background(), engine.PlanRequest{ScanID: result.ScanID, Selected: []string{"c1"}}); !errors.Is(err, ErrPlanStale) {
		t.Fatalf("Build() error = %v, want ErrPlanStale", err)
	}
}
