package app

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/store"
)

func openTestService(t *testing.T) *Service {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	svc, err := NewWithStore(st)
	if err != nil {
		t.Fatalf("NewWithStore: %v", err)
	}
	return svc
}

func TestCustomRuleDryRunMatchesFilesReadOnly(t *testing.T) {
	svc := openTestService(t)

	targetDir := filepath.Join(t.TempDir(), "app-logs")
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	logFile := filepath.Join(targetDir, "old.log")
	if err := os.WriteFile(logFile, []byte("hello world log data"), 0o600); err != nil {
		t.Fatalf("write log: %v", err)
	}
	oldTime := time.Now().Add(-72 * time.Hour)
	_ = os.Chtimes(logFile, oldTime, oldTime)

	res, err := svc.TestCustomRule(CustomRuleInput{
		Name:       "Test logs",
		Scope:      domain.ScopeFile,
		Paths:      []string{targetDir},
		Extensions: []string{".log"},
		MinAge:     "24h",
		Risk:       domain.RiskSafe,
	})
	if err != nil {
		t.Fatalf("TestCustomRule: %v", err)
	}
	if res.MatchedCount != 1 {
		t.Fatalf("expected 1 match, got %d (warnings=%v)", res.MatchedCount, res.Warnings)
	}
	if len(res.SamplePaths) != 1 || res.SamplePaths[0] != logFile {
		t.Fatalf("unexpected sample paths: %v", res.SamplePaths)
	}
	// Strictly read-only: file must still exist untouched.
	if _, err := os.Stat(logFile); err != nil {
		t.Fatalf("log file should still exist after dry-run: %v", err)
	}
}

func TestProfileBundleExportAndImportRoundTrip(t *testing.T) {
	svc1 := openTestService(t)

	if _, err := svc1.SetProfile(store.ProfileDeveloper); err != nil {
		t.Fatalf("SetProfile: %v", err)
	}
	if _, err := svc1.SetAppearance(AppearanceDTO{
		Mode:           "blush",
		FontSize:       "large",
		Accent:         "#d4547c",
		WallpaperScrim: 0.72,
	}); err != nil {
		t.Fatalf("SetAppearance: %v", err)
	}
	if _, err := svc1.SaveCustomRule(CustomRuleInput{
		Name:       "MyApp logs",
		Scope:      domain.ScopeFile,
		Paths:      []string{filepath.Join(t.TempDir(), "logs")},
		Extensions: []string{".log"},
		Risk:       domain.RiskSafe,
		Enabled:    true,
		AutoTags:   []string{"scope", "risk"},
	}); err != nil {
		t.Fatalf("SaveCustomRule: %v", err)
	}

	bundlePath := filepath.Join(t.TempDir(), "kustos-profile.json")
	exported, err := svc1.ExportProfileBundle(bundlePath)
	if err != nil {
		t.Fatalf("ExportProfileBundle: %v", err)
	}
	if exported.Profile != store.ProfileDeveloper || exported.CustomRules != 1 || exported.AppearanceMode != "blush" {
		t.Fatalf("unexpected export summary: %+v", exported)
	}

	svc2 := openTestService(t)
	imported, err := svc2.ImportProfileBundle(bundlePath)
	if err != nil {
		t.Fatalf("ImportProfileBundle: %v", err)
	}
	if imported.Profile != store.ProfileDeveloper || imported.CustomRules != 1 || imported.AppearanceMode != "blush" {
		t.Fatalf("unexpected import summary: %+v", imported)
	}
	gotApp := svc2.GetAppearance()
	if gotApp.Mode != "blush" || gotApp.FontSize != "large" {
		t.Fatalf("imported appearance mismatch: %+v", gotApp)
	}
	gotRules, err := svc2.ListCustomRules()
	if err != nil || len(gotRules) != 1 || gotRules[0].Name != "MyApp logs" {
		t.Fatalf("imported custom rules mismatch: %+v err=%v", gotRules, err)
	}
}

func TestQuarantineSummaryAndUndoSingleItem(t *testing.T) {
	svc := openTestService(t)

	// Empty quarantine summary on fresh store.
	qEmpty, err := svc.QuarantineSummary()
	if err != nil {
		t.Fatalf("QuarantineSummary empty: %v", err)
	}
	if qEmpty.Items != 0 || qEmpty.Bytes != 0 {
		t.Fatalf("expected empty quarantine, got %+v", qEmpty)
	}

	// Create 2 temp files and a custom rule to scan + execute them.
	workDir := filepath.Join(t.TempDir(), "cache-work")
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	fileA := filepath.Join(workDir, "a.tmp")
	fileB := filepath.Join(workDir, "b.tmp")
	_ = os.WriteFile(fileA, []byte("aaaa1111"), 0o600)
	_ = os.WriteFile(fileB, []byte("bbbb2222"), 0o600)

	if _, err := svc.SaveCustomRule(CustomRuleInput{
		Name:       "Work tmp",
		Scope:      domain.ScopeFile,
		Paths:      []string{workDir},
		Extensions: []string{".tmp"},
		Risk:       domain.RiskSafe,
		Enabled:    true,
	}); err != nil {
		t.Fatalf("SaveCustomRule: %v", err)
	}

	started, err := svc.StartScan(ScanStartRequest{PresetIDs: []string{CustomPresetID}})
	if err != nil {
		t.Fatalf("StartScan: %v", err)
	}
	var page ScanPage
	for i := 0; i < 60; i++ {
		page, err = svc.GetScanPage(ScanPageRequest{ScanID: started.ScanID, Limit: 20})
		if err != nil {
			t.Fatalf("GetScanPage: %v", err)
		}
		if page.Status == ScanStatusCompleted {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if len(page.Candidates) != 2 {
		t.Fatalf("expected 2 candidates, got %d", len(page.Candidates))
	}

	ids := []string{page.Candidates[0].ID, page.Candidates[1].ID}
	plan, err := svc.BuildPlan(engine.PlanRequest{ScanID: started.ScanID, Selected: ids})
	if err != nil {
		t.Fatalf("BuildPlan: %v", err)
	}
	challenge, err := svc.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatalf("PlanChallenge: %v", err)
	}
	token, err := svc.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatalf("ConfirmPlan: %v", err)
	}
	execSummary, err := svc.ExecutePlan(plan.ID, token)
	if err != nil {
		t.Fatalf("ExecutePlan: %v", err)
	}
	if execSummary.Applied != 2 {
		t.Fatalf("expected 2 applied, got %+v", execSummary)
	}

	qAfter, err := svc.QuarantineSummary()
	if err != nil {
		t.Fatalf("QuarantineSummary after execute: %v", err)
	}
	if qAfter.Items != 2 || qAfter.Executions != 1 || qAfter.Bytes != 16 {
		t.Fatalf("unexpected quarantine summary: %+v", qAfter)
	}

	// Restore ONLY candidate 0.
	detail, err := svc.UndoExecutionItem(execSummary.ID, ids[0])
	if err != nil {
		t.Fatalf("UndoExecutionItem: %v", err)
	}
	if detail.Summary.Restored != 1 || detail.Summary.Restorable != 1 {
		t.Fatalf("expected 1 restored and 1 still restorable, got %+v", detail.Summary)
	}

	qFinal, err := svc.QuarantineSummary()
	if err != nil {
		t.Fatalf("QuarantineSummary after single restore: %v", err)
	}
	if qFinal.Items != 1 || qFinal.Bytes != 8 {
		t.Fatalf("expected 1 item / 8 bytes left in quarantine, got %+v", qFinal)
	}
}
