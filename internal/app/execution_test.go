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
	"kustos/internal/platform/local"
)

func executionPlanFixture(t *testing.T, service *Service, path string) domain.Plan {
	t.Helper()
	stat, err := (local.FileSystem{}).Stat(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	candidate := domain.Candidate{
		ID: "cand_service", Path: path, Scope: domain.ScopeFile, Size: stat.Size, Files: 1, Risk: domain.RiskSafe,
	}
	plan := domain.Plan{
		ID:              "plan_service",
		ScanID:          "scan_service",
		PresetIDs:       []string{"builtin.core"},
		PolicySignature: service.currentPolicySignature(),
		CreatedAt:       time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC),
		Risk:            domain.RiskSafe,
		Candidates:      []domain.Candidate{candidate},
		Preconditions: []domain.CandidatePrecondition{{
			CandidateID: candidate.ID, Path: path, FileID: stat.FileID, Size: stat.Size,
			Modified: stat.ModTime, LinkCount: stat.LinkCount,
		}},
	}
	plan.Hash, err = PlanHash(plan)
	if err != nil {
		t.Fatal(err)
	}
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	return plan
}

func TestServiceExecutesListsAndUndoesPlan(t *testing.T) {
	service, st := newSettingsService(t)
	path := filepath.Join(t.TempDir(), "report.txt")
	if err := os.WriteFile(path, []byte("service execution"), 0o600); err != nil {
		t.Fatal(err)
	}
	plan := executionPlanFixture(t, service, path)
	challenge, err := service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatalf("PlanChallenge() error = %v", err)
	}
	token, err := service.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatalf("ConfirmPlan() error = %v", err)
	}

	var progress []engine.ExecutionProgress
	summary, err := service.ExecutePlanWithProgress(plan.ID, token, func(update engine.ExecutionProgress) {
		progress = append(progress, update)
	})
	if err != nil {
		t.Fatalf("ExecutePlanWithProgress() error = %v", err)
	}
	if len(progress) != 1 || progress[0].Processed != 1 || progress[0].Total != 1 || progress[0].Message != "quarantined" {
		t.Fatalf("progress = %+v", progress)
	}
	if summary.Status != ExecutionStatusCompleted || summary.CandidateCount != 1 || summary.Applied != 1 {
		t.Fatalf("summary = %+v", summary)
	}
	if summary.ID == "" || summary.PlanID != plan.ID || summary.Risk != domain.RiskSafe {
		t.Fatalf("summary identity = %+v", summary)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("source still exists after service execution: %v", err)
	}
	quarantined := filepath.Join(st.Dir(), "quarantine", summary.ID, "cand_service")
	if _, err := os.Stat(quarantined); err != nil {
		t.Fatalf("quarantined file missing: %v", err)
	}

	list, err := service.ListExecutions()
	if err != nil {
		t.Fatalf("ListExecutions() error = %v", err)
	}
	if len(list) != 1 || list[0].ID != summary.ID || list[0].Applied != 1 {
		t.Fatalf("ListExecutions() = %+v", list)
	}
	detail, err := service.GetExecution(summary.ID)
	if err != nil {
		t.Fatalf("GetExecution() error = %v", err)
	}
	if len(detail.Items) != 1 || detail.Items[0].CandidateID != "cand_service" || detail.Items[0].Status != JournalApplied {
		t.Fatalf("detail = %+v", detail)
	}
	if len(detail.Events) != 4 || detail.Events[0].Status != JournalExecutionStarted || detail.Events[3].Status != JournalExecutionCompleted {
		t.Fatalf("detail events = %+v", detail.Events)
	}

	undone, err := service.UndoExecution(summary.ID)
	if err != nil {
		t.Fatalf("UndoExecution() error = %v", err)
	}
	if undone.Status != ExecutionStatusCompleted || undone.Restored != 1 || undone.Applied != 0 {
		t.Fatalf("undone summary = %+v", undone)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("file was not restored: %v", err)
	}
	detail, err = service.GetExecution(summary.ID)
	if err != nil {
		t.Fatal(err)
	}
	if detail.Items[0].Status != JournalRolledBack {
		t.Fatalf("item status after undo = %+v", detail.Items[0])
	}
}

func TestServiceQuarantineCleanupWithNoExpiredItems(t *testing.T) {
	service, _ := newSettingsService(t)
	if _, err := service.SetQuarantineRetentionDays(30); err != nil {
		t.Fatal(err)
	}
	preview, err := service.PreviewQuarantineCleanup()
	if err != nil {
		t.Fatalf("PreviewQuarantineCleanup() error = %v", err)
	}
	if preview.Total != 0 || preview.Phrase != "" {
		t.Fatalf("preview = %+v", preview)
	}
	if _, err := service.PurgeExpiredQuarantine(""); !errors.Is(err, ErrNoExpiredQuarantine) {
		t.Fatalf("PurgeExpiredQuarantine() error = %v, want ErrNoExpiredQuarantine", err)
	}
}

func TestServiceExecutionUnavailableWithoutStore(t *testing.T) {
	service, err := New()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.ExecutePlan("plan_missing", "token"); !errors.Is(err, ErrExecutionUnavailable) {
		t.Fatalf("ExecutePlan() error = %v, want ErrExecutionUnavailable", err)
	}
	list, err := service.ListExecutions()
	if err != nil || len(list) != 0 {
		t.Fatalf("ListExecutions() = %+v, error = %v", list, err)
	}
	if _, err := service.GetExecution("exec_missing"); !errors.Is(err, ErrExecutionUnavailable) {
		t.Fatalf("GetExecution() error = %v, want ErrExecutionUnavailable", err)
	}
}
