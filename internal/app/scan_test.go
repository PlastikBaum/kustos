package app

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/policy"
	"kustos/internal/platform/fake"
)

type blockingScanner struct {
	started chan struct{}
	once    sync.Once
	summary engine.ScanSummary
	err     error
}

func (s *blockingScanner) Scan(ctx context.Context, _ engine.ScanRequest, _ engine.CandidateSink) (engine.ScanSummary, error) {
	if s.started != nil {
		s.once.Do(func() { close(s.started) })
	}
	<-ctx.Done()
	return s.summary, ctx.Err()
}

type staticScanner struct {
	candidates []domain.Candidate
	summary    engine.ScanSummary
	err        error
}

func (s staticScanner) Scan(_ context.Context, _ engine.ScanRequest, sink engine.CandidateSink) (engine.ScanSummary, error) {
	for _, candidate := range s.candidates {
		if err := sink(candidate); err != nil {
			return s.summary, err
		}
	}
	return s.summary, s.err
}

func testCandidates() []domain.Candidate {
	return []domain.Candidate{
		{ID: "c1", Path: "C:\\temp\\a", Scope: domain.ScopeFile, Size: 10, Files: 1, Risk: domain.RiskSafe, Requires: domain.Requires{AppClosed: []string{"chrome.exe"}}, RuleIDs: []string{"rule.a"}, Evidence: []string{"pack/rule.a"}},
		{ID: "c2", Path: "C:\\temp\\b", Scope: domain.ScopeFile, Size: 20, Files: 1, Risk: domain.RiskCaution, RuleIDs: []string{"rule.b"}, Evidence: []string{"pack/rule.b"}},
		{ID: "c3", Path: "C:\\temp\\c", Scope: domain.ScopeTree, Size: 30, Files: 2, Risk: domain.RiskSafe, RuleIDs: []string{"rule.c"}, Evidence: []string{"pack/rule.c"}},
	}
}

func newTestManager(t *testing.T, scanner engine.Scanner, ids ...string) *ScanManager {
	t.Helper()
	index := 0
	manager := NewScanManager(scanner, fake.Clock{NowTime: time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)}, func() (string, error) {
		if index < len(ids) {
			id := ids[index]
			index++
			return id, nil
		}
		return fmt.Sprintf("scan_%d", index+1), nil
	})
	return manager
}

func waitForScan(t *testing.T, manager *ScanManager, scanID string) ScanPage {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := manager.Wait(ctx, scanID); err != nil {
		t.Fatalf("Wait() error = %v", err)
	}
	page, err := manager.GetPage(ScanPageRequest{ScanID: scanID, Limit: 100})
	if err != nil {
		t.Fatalf("GetPage() error = %v", err)
	}
	return page
}

func TestScanManagerCompletesAndPagesCandidates(t *testing.T) {
	manager := newTestManager(t, staticScanner{
		candidates: testCandidates(),
		summary:    engine.ScanSummary{Candidates: 3, Warnings: []string{"one warning"}},
	}, "scan_fixed")
	result, err := manager.Start(ScanStartRequest{PresetIDs: []string{"builtin.core"}})
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if result.ScanID != "scan_fixed" || result.Status != ScanStatusRunning {
		t.Fatalf("Start() = %+v", result)
	}

	page := waitForScan(t, manager, result.ScanID)
	if page.Status != ScanStatusCompleted {
		t.Fatalf("status = %q, want completed (error: %s)", page.Status, page.Error)
	}
	if page.Total != 3 || len(page.Candidates) != 3 {
		t.Fatalf("page total = %d, candidates = %d", page.Total, len(page.Candidates))
	}
	if len(page.Summary.Warnings) != 1 || page.Summary.Warnings[0] != "one warning" {
		t.Fatalf("summary = %+v", page.Summary)
	}
	summary := page.CandidateSummary
	if summary.Candidates != 3 || summary.Bytes != 60 || summary.FileCandidates != 2 || summary.TreeCandidates != 1 {
		t.Fatalf("candidate summary = %+v", summary)
	}
	if summary.RiskSafe != 2 || summary.RiskCaution != 1 || summary.RiskDangerous != 0 || summary.RiskProtected != 0 {
		t.Fatalf("candidate risk summary = %+v", summary)
	}
	if page.StartedAt.IsZero() || page.CompletedAt.IsZero() {
		t.Fatalf("timestamps missing: %+v", page)
	}

	first, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID, Offset: 0, Limit: 2})
	if err != nil {
		t.Fatalf("GetPage() first error = %v", err)
	}
	if len(first.Candidates) != 2 || first.Offset != 0 || first.Limit != 2 || first.Total != 3 {
		t.Fatalf("first page = %+v", first)
	}
	last, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID, Offset: 2, Limit: 2})
	if err != nil {
		t.Fatalf("GetPage() last error = %v", err)
	}
	if len(last.Candidates) != 1 || last.Candidates[0].ID != "c3" {
		t.Fatalf("last page = %+v", last)
	}
}

func TestScanManagerPageCopyDoesNotExposeInternalSlices(t *testing.T) {
	manager := newTestManager(t, staticScanner{candidates: testCandidates()}, "scan_copy")
	result, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	page := waitForScan(t, manager, result.ScanID)
	page.Candidates[0].RuleIDs[0] = "mutated"
	page.Candidates[0].Requires.AppClosed[0] = "evil.exe"

	again, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID, Limit: 1})
	if err != nil {
		t.Fatal(err)
	}
	if again.Candidates[0].RuleIDs[0] != "rule.a" {
		t.Fatalf("internal candidate was mutated through page copy: %+v", again.Candidates[0])
	}
	if again.Candidates[0].Requires.AppClosed[0] != "chrome.exe" {
		t.Fatalf("internal requires were mutated through page copy: %+v", again.Candidates[0].Requires)
	}
}

func TestScanManagerPagesEmptyBeyondEndAndRejectsNegativeOffset(t *testing.T) {
	manager := newTestManager(t, staticScanner{candidates: testCandidates()}, "scan_bounds")
	result, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	waitForScan(t, manager, result.ScanID)

	empty, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID, Offset: 10, Limit: 2})
	if err != nil {
		t.Fatalf("GetPage() error = %v", err)
	}
	if len(empty.Candidates) != 0 || empty.Total != 3 {
		t.Fatalf("empty page = %+v", empty)
	}
	if _, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID, Offset: -1}); err == nil {
		t.Fatal("GetPage() accepted a negative offset")
	}
}

func TestScanManagerReportsUnknownSession(t *testing.T) {
	manager := newTestManager(t, staticScanner{}, "scan_unknown")
	if _, err := manager.GetPage(ScanPageRequest{ScanID: "missing"}); !errors.Is(err, ErrScanNotFound) {
		t.Fatalf("GetPage() error = %v, want ErrScanNotFound", err)
	}
	if err := manager.Cancel("missing"); !errors.Is(err, ErrScanNotFound) {
		t.Fatalf("Cancel() error = %v, want ErrScanNotFound", err)
	}
	if err := manager.Wait(context.Background(), "missing"); !errors.Is(err, ErrScanNotFound) {
		t.Fatalf("Wait() error = %v, want ErrScanNotFound", err)
	}
}

func TestScanManagerFailsLikeTheScanner(t *testing.T) {
	manager := newTestManager(t, staticScanner{err: errors.New("scanner broke")}, "scan_fail")
	result, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	page := waitForScan(t, manager, result.ScanID)
	if page.Status != ScanStatusFailed {
		t.Fatalf("status = %q, want failed", page.Status)
	}
	if page.Error == "" {
		t.Fatal("failed scan did not expose an error message")
	}
}

func TestScanManagerCancelStopsRunningScan(t *testing.T) {
	started := make(chan struct{})
	scanner := &blockingScanner{started: started}
	manager := newTestManager(t, scanner, "scan_cancel")
	result, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("scanner did not start")
	}
	page, err := manager.GetPage(ScanPageRequest{ScanID: result.ScanID})
	if err != nil {
		t.Fatal(err)
	}
	if page.Status != ScanStatusRunning {
		t.Fatalf("status before cancel = %q, want running", page.Status)
	}
	if err := manager.Cancel(result.ScanID); err != nil {
		t.Fatalf("Cancel() error = %v", err)
	}
	page = waitForScan(t, manager, result.ScanID)
	if page.Status != ScanStatusCancelled {
		t.Fatalf("status after cancel = %q, want cancelled", page.Status)
	}
}

func TestScanManagerRecordsPolicyVersionsPerSession(t *testing.T) {
	manager := newTestManager(t, staticScanner{}, "scan_policy_one", "scan_policy_two")
	manager.SetPolicyVersions([]policy.PresetVersion{{ID: "builtin.core", Version: "0.1.0", Rules: 4, EnabledRules: 4}})
	first, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	manager.SetPolicyVersions([]policy.PresetVersion{{ID: "builtin.dev", Version: "0.2.0", Rules: 8, EnabledRules: 6}})
	second, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}

	firstPage := waitForScan(t, manager, first.ScanID)
	secondPage := waitForScan(t, manager, second.ScanID)
	if len(firstPage.PolicyVersions) != 1 || firstPage.PolicyVersions[0].ID != "builtin.core" {
		t.Fatalf("first session policy = %+v", firstPage.PolicyVersions)
	}
	if len(secondPage.PolicyVersions) != 1 || secondPage.PolicyVersions[0].ID != "builtin.dev" || secondPage.PolicyVersions[0].EnabledRules != 6 {
		t.Fatalf("second session policy = %+v", secondPage.PolicyVersions)
	}
}

func TestScanManagerUsesDistinctIDs(t *testing.T) {
	manager := newTestManager(t, staticScanner{}, "scan_one", "scan_two")
	first, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	second, err := manager.Start(ScanStartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if first.ScanID == second.ScanID {
		t.Fatalf("two scans received the same ID: %q", first.ScanID)
	}
	waitForScan(t, manager, first.ScanID)
	waitForScan(t, manager, second.ScanID)
}
