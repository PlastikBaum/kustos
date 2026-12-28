package app

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	windowsplatform "kustos/internal/platform/windows"
	"kustos/internal/store"
)

var (
	// ErrExecutionUnavailable is returned when the service was created without
	// a local data store, so there is nowhere to keep a quarantine or journal.
	ErrExecutionUnavailable = errors.New("execution requires a local data store")
	// ErrExecutionNotFound is returned when no journal exists for an execution.
	ErrExecutionNotFound = errors.New("execution not found")
)

const (
	ExecutionStatusIncomplete = "incomplete"
	ExecutionStatusCompleted  = "completed"
	ExecutionStatusFailed     = "failed"
)

// ExecutionSummary is the durable, list-friendly state of one execution.
type ExecutionSummary struct {
	ID             string      `json:"id"`
	PlanID         string      `json:"planId"`
	PlanHash       string      `json:"planHash"`
	Risk           domain.Risk `json:"risk"`
	RequiresRoot   bool        `json:"requiresRoot"`
	Strategy       string      `json:"strategy"`
	Status         string      `json:"status"`
	StartedAt      time.Time   `json:"startedAt"`
	CompletedAt    time.Time   `json:"completedAt,omitempty"`
	CandidateCount int         `json:"candidateCount"`
	Applied        int         `json:"applied"`
	Recycled       int         `json:"recycled"`
	Restorable     int         `json:"restorable"`
	Skipped        int         `json:"skipped"`
	Failed         int         `json:"failed"`
	Restored       int         `json:"restored"`
	RollbackFailed int         `json:"rollbackFailed"`
	Purged         int         `json:"purged"`
	EstimatedBytes int64       `json:"estimatedBytes,omitempty"`
	ReclaimedBytes int64       `json:"reclaimedBytes,omitempty"`
}

// ExecutionItem is the current state of one candidate in an execution.
type ExecutionItem struct {
	CandidateID string `json:"candidateId"`
	Path        string `json:"path"`
	Status      string `json:"status"`
	Error       string `json:"error,omitempty"`
}

// ExecutionEvent is one append-only journal record for audit display.
type ExecutionEvent struct {
	Timestamp   time.Time `json:"timestamp"`
	Status      string    `json:"status"`
	Action      string    `json:"action,omitempty"`
	CandidateID string    `json:"candidateId,omitempty"`
	Path        string    `json:"path,omitempty"`
	Destination string    `json:"destination,omitempty"`
	Error       string    `json:"error,omitempty"`
}

// ExecutionDetail combines the summary with the per-candidate results and
// the append-only journal events.
type ExecutionDetail struct {
	Summary ExecutionSummary `json:"summary"`
	Items   []ExecutionItem  `json:"items"`
	Events  []ExecutionEvent `json:"events,omitempty"`
}

// ExecutePlan runs a confirmed plan through the quarantine executor. It is
// available only for services with a local data store.
func (s *Service) ExecutePlan(planID, token string) (ExecutionSummary, error) {
	return s.ExecutePlanWithProgress(planID, token, nil)
}

// CancelExecution requests cooperative cancellation of the currently running
// plan execution, if any. In-flight atomic moves finish cleanly before stopping.
func (s *Service) CancelExecution() error {
	if s.cancels != nil {
		s.cancels.Cancel("execution")
	}
	return nil
}

// ExecutePlanWithProgress is ExecutePlan plus per-candidate progress callbacks
// for hosts that can stream progress to their UI.
func (s *Service) ExecutePlanWithProgress(planID, token string, progress func(engine.ExecutionProgress)) (ExecutionSummary, error) {
	if s.executor == nil || s.journal == nil {
		return ExecutionSummary{}, ErrExecutionUnavailable
	}
	plan, err := s.plans.Get(planID)
	if err != nil {
		return ExecutionSummary{}, err
	}

	beforeFree := samplePlanVolumesFree(plan.Candidates)

	ctx, cleanup := s.cancels.Register(context.Background(), "execution")
	defer cleanup()

	wrappedProgress := func(p engine.ExecutionProgress) {
		s.emitEvent("kustos:execution-progress", p)
		if progress != nil {
			progress(p)
		}
	}

	executionID, err := s.executor.ExecuteWithID(ctx, plan, token, wrappedProgress)
	afterFree := samplePlanVolumesFree(plan.Candidates)
	reclaimedDelta := computeReclaimedDelta(beforeFree, afterFree)

	if err != nil {
		if executionID != "" {
			if summary, summaryErr := s.executionSummary(executionID); summaryErr == nil {
				summary.ReclaimedBytes = reclaimedDelta
				return summary, err
			}
		}
		return ExecutionSummary{}, err
	}
	summary, sumErr := s.executionSummary(executionID)
	if sumErr != nil {
		return ExecutionSummary{}, sumErr
	}
	summary.ReclaimedBytes = reclaimedDelta
	// Immediately reset disk analysis cache and remove applied items from the
	// source scan snapshot so stale pre-cleanup entries never linger.
	affectedPaths := make([]string, 0, len(plan.Candidates))
	for _, c := range plan.Candidates {
		affectedPaths = append(affectedPaths, c.Path)
	}
	if detail, detailErr := s.GetExecution(executionID); detailErr == nil {
		cleanedIDs := make([]string, 0, len(detail.Items))
		for _, item := range detail.Items {
			if item.Status == "applied" || item.Status == "recycled" {
				cleanedIDs = append(cleanedIDs, item.CandidateID)
			}
		}
		if len(cleanedIDs) > 0 && plan.ScanID != "" {
			s.scans.RemoveCandidates(plan.ScanID, cleanedIDs)
		}
	}
	s.InvalidateDiskAnalysisCache(affectedPaths...)
	return summary, nil
}

func samplePlanVolumesFree(candidates []domain.Candidate) map[string]uint64 {
	result := make(map[string]uint64)
	for _, c := range candidates {
		vol := strings.ToUpper(filepath.VolumeName(filepath.Clean(c.Path)))
		if vol == "" {
			continue
		}
		if _, seen := result[vol]; seen {
			continue
		}
		if free, err := windowsplatform.VolumeFreeBytes(c.Path); err == nil {
			result[vol] = free
		}
	}
	return result
}

func computeReclaimedDelta(before, after map[string]uint64) int64 {
	var total int64
	for vol, beforeBytes := range before {
		afterBytes, ok := after[vol]
		if !ok || afterBytes <= beforeBytes {
			continue
		}
		total += int64(afterBytes - beforeBytes)
	}
	return total
}

// PreviewQuarantineCleanup lists quarantine items older than the configured
// retention window. It is read-only.
func (s *Service) PreviewQuarantineCleanup() (QuarantineCleanupPreview, error) {
	if s.executor == nil {
		return QuarantineCleanupPreview{}, ErrExecutionUnavailable
	}
	return s.executor.PreviewQuarantineCleanup(s.currentQuarantineRetentionDays())
}

// PurgeExpiredQuarantine permanently removes expired Kustos quarantine items
// after the caller types the exact preview phrase. Recycle Bin items are never
// part of this operation.
func (s *Service) PurgeExpiredQuarantine(phrase string) (QuarantineCleanupResult, error) {
	if s.executor == nil {
		return QuarantineCleanupResult{}, ErrExecutionUnavailable
	}
	res, err := s.executor.PurgeExpiredQuarantineWithProgress(
		context.Background(),
		phrase,
		s.currentQuarantineRetentionDays(),
		func(p QuarantineCleanupProgress) {
			s.emitEvent("kustos:quarantine-cleanup-progress", p)
		},
	)
	if err == nil {
		s.InvalidateDiskAnalysisCache()
	}
	return res, err
}

// PreviewAllQuarantineCleanup lists every active Kustos quarantine item so the
// user can explicitly empty quarantine after typing the confirmation phrase.
func (s *Service) PreviewAllQuarantineCleanup() (QuarantineCleanupPreview, error) {
	if s.executor == nil {
		return QuarantineCleanupPreview{}, ErrExecutionUnavailable
	}
	return s.executor.PreviewAllQuarantineCleanup()
}

// PurgeAllQuarantine permanently deletes all active Kustos quarantine items
// after the caller types the exact preview phrase.
func (s *Service) PurgeAllQuarantine(phrase string) (QuarantineCleanupResult, error) {
	if s.executor == nil {
		return QuarantineCleanupResult{}, ErrExecutionUnavailable
	}
	res, err := s.executor.PurgeAllQuarantineWithProgress(
		context.Background(),
		phrase,
		func(p QuarantineCleanupProgress) {
			s.emitEvent("kustos:quarantine-cleanup-progress", p)
		},
	)
	if err == nil {
		s.InvalidateDiskAnalysisCache()
	}
	return res, err
}

// UndoExecution restores applied quarantine items and returns the updated
// summary. Source collisions are reported inside the summary as rollback
// failures rather than being overwritten.
func (s *Service) UndoExecution(executionID string) (ExecutionSummary, error) {
	if s.executor == nil || s.journal == nil {
		return ExecutionSummary{}, ErrExecutionUnavailable
	}
	if err := s.executor.Undo(context.Background(), executionID, nil); err != nil {
		return ExecutionSummary{}, err
	}
	s.InvalidateDiskAnalysisCache()
	return s.executionSummary(executionID)
}

// ListExecutions returns durable execution summaries, newest first.
func (s *Service) ListExecutions() ([]ExecutionSummary, error) {
	if s.journal == nil {
		return []ExecutionSummary{}, nil
	}
	entries, err := s.journal.List()
	if err != nil {
		return nil, err
	}
	seen := make(map[string]bool)
	summaries := make([]ExecutionSummary, 0)
	for _, entry := range entries {
		if seen[entry.ExecutionID] {
			continue
		}
		seen[entry.ExecutionID] = true
		executionEntries, err := s.journal.Read(entry.ExecutionID)
		if err != nil {
			return nil, err
		}
		summary, _ := summarizeExecution(executionEntries)
		summaries = append(summaries, summary)
	}
	sort.Slice(summaries, func(i, j int) bool {
		if summaries[i].StartedAt.Equal(summaries[j].StartedAt) {
			return summaries[i].ID > summaries[j].ID
		}
		return summaries[i].StartedAt.After(summaries[j].StartedAt)
	})
	return summaries, nil
}

// QuarantineSummary returns live counts and total bytes currently held inside
// Kustos quarantine across all executions.
func (s *Service) QuarantineSummary() (QuarantineSummary, error) {
	if s.executor == nil || s.journal == nil {
		return QuarantineSummary{}, nil
	}
	return s.executor.QuarantineSummary()
}

// UndoExecutionItem restores a single quarantined candidate from an execution
// and returns the refreshed ExecutionDetail.
func (s *Service) UndoExecutionItem(executionID, candidateID string) (ExecutionDetail, error) {
	if s.executor == nil || s.journal == nil {
		return ExecutionDetail{}, ErrExecutionUnavailable
	}
	if err := s.executor.UndoItem(context.Background(), executionID, candidateID); err != nil {
		return ExecutionDetail{}, err
	}
	s.InvalidateDiskAnalysisCache()
	return s.GetExecution(executionID)
}

// GetExecution returns the summary and current candidate results.
func (s *Service) GetExecution(executionID string) (ExecutionDetail, error) {
	if s.journal == nil {
		return ExecutionDetail{}, ErrExecutionUnavailable
	}
	entries, err := s.journal.Read(executionID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	if len(entries) == 0 {
		return ExecutionDetail{}, fmt.Errorf("%w: %s", ErrExecutionNotFound, executionID)
	}
	summary, items := summarizeExecution(entries)
	events := make([]ExecutionEvent, 0, len(entries))
	for _, entry := range entries {
		events = append(events, ExecutionEvent{
			Timestamp:   entry.Timestamp,
			Status:      entry.Status,
			Action:      entry.Action,
			CandidateID: entry.CandidateID,
			Path:        entry.Source,
			Destination: entry.Destination,
			Error:       entry.Error,
		})
	}
	return ExecutionDetail{Summary: summary, Items: items, Events: events}, nil
}

func (s *Service) executionSummary(executionID string) (ExecutionSummary, error) {
	entries, err := s.journal.Read(executionID)
	if err != nil {
		return ExecutionSummary{}, err
	}
	if len(entries) == 0 {
		return ExecutionSummary{}, fmt.Errorf("%w: %s", ErrExecutionNotFound, executionID)
	}
	summary, _ := summarizeExecution(entries)
	return summary, nil
}

func summarizeExecution(entries []JournalEntry) (ExecutionSummary, []ExecutionItem) {
	summary := ExecutionSummary{}
	if len(entries) == 0 {
		return summary, []ExecutionItem{}
	}
	summary.ID = entries[0].ExecutionID
	summary.StartedAt = entries[0].Timestamp

	lastByCandidate := make(map[string]JournalEntry)
	applicationByCandidate := make(map[string]JournalEntry)
	order := make([]string, 0)
	for _, entry := range entries {
		if summary.PlanID == "" {
			summary.PlanID = entry.PlanID
		}
		if summary.PlanHash == "" {
			summary.PlanHash = entry.PlanHash
		}
		if summary.Risk == "" {
			summary.Risk = entry.PlanRisk
		}
		if summary.Strategy == "" {
			summary.Strategy = entry.Strategy
		}
		summary.RequiresRoot = summary.RequiresRoot || entry.RequiresRoot
		switch entry.Status {
		case JournalExecutionStarted:
			summary.StartedAt = entry.Timestamp
		case JournalExecutionCompleted:
			summary.Status = ExecutionStatusCompleted
			summary.CompletedAt = entry.Timestamp
		case JournalExecutionFailed:
			summary.Status = ExecutionStatusFailed
			summary.CompletedAt = entry.Timestamp
		}
		if entry.CandidateID == "" {
			continue
		}
		if _, seen := lastByCandidate[entry.CandidateID]; !seen {
			order = append(order, entry.CandidateID)
		}
		lastByCandidate[entry.CandidateID] = entry
		if entry.Status == JournalApplied || entry.Status == JournalFailed {
			applicationByCandidate[entry.CandidateID] = entry
		}
	}
	if summary.Status == "" {
		summary.Status = ExecutionStatusIncomplete
	}
	summary.CandidateCount = len(order)
	items := make([]ExecutionItem, 0, len(order))
	for _, candidateID := range order {
		last := lastByCandidate[candidateID]
		application, ok := applicationByCandidate[candidateID]
		path := last.Source
		if ok {
			path = application.Source
		}
		items = append(items, ExecutionItem{
			CandidateID: candidateID,
			Path:        path,
			Status:      last.Status,
			Error:       last.Error,
		})
		switch last.Status {
		case JournalApplied:
			summary.Applied++
			summary.EstimatedBytes += last.Size
			if last.Action == store.ExecutionStrategyRecycleBin {
				summary.Recycled++
			} else {
				summary.Restorable++
			}
		case JournalSkipped:
			summary.Skipped++
		case JournalFailed:
			summary.Failed++
		case JournalRolledBack:
			summary.Restored++
		case JournalRollbackFailed:
			summary.RollbackFailed++
		case JournalPurged:
			summary.Purged++
		}
	}
	return summary, items
}
