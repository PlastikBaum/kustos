package app

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"sort"
	"time"

	"kustos/internal/store"
)

var (
	// ErrCleanupPhrase is returned when the quarantine cleanup phrase does not
	// match the current expired item set.
	ErrCleanupPhrase = errors.New("quarantine cleanup phrase does not match")
	// ErrNoExpiredQuarantine is returned when there is nothing to clean.
	ErrNoExpiredQuarantine = errors.New("no expired quarantine items")
)

// QuarantineCleanupItem is one expired Kustos quarantine item.
type QuarantineCleanupItem struct {
	ExecutionID string    `json:"executionId"`
	CandidateID string    `json:"candidateId"`
	Source      string    `json:"source"`
	Destination string    `json:"destination"`
	Size        int64     `json:"size"`
	AppliedAt   time.Time `json:"appliedAt"`
}

// QuarantineCleanupPreview is the immutable view a user confirms before
// permanent cleanup. Phrase binds to the exact expired item set.
type QuarantineCleanupPreview struct {
	RetentionDays int                     `json:"retentionDays"`
	Cutoff        time.Time               `json:"cutoff"`
	Items         []QuarantineCleanupItem `json:"items"`
	Total         int                     `json:"total"`
	Bytes         int64                   `json:"bytes"`
	Phrase        string                  `json:"phrase"`
}

// QuarantineCleanupResult reports the outcome of an explicit purge.
type QuarantineCleanupResult struct {
	Purged int   `json:"purged"`
	Failed int   `json:"failed"`
	Bytes  int64 `json:"bytes"`
}

// QuarantineSummary reports how much disk space and how many active items are
// currently held inside Kustos quarantine across all executions.
type QuarantineSummary struct {
	Items      int       `json:"items"`
	Bytes      int64     `json:"bytes"`
	Executions int       `json:"executions"`
	OldestAt   time.Time `json:"oldestAt,omitempty"`
}

// QuarantineSummary scans append-only execution journals to count active
// (applied, non-restored, non-purged) Kustos quarantine items.
func (e *QuarantineExecutor) QuarantineSummary() (QuarantineSummary, error) {
	summary := QuarantineSummary{}
	entries, err := e.journal.List()
	if err != nil {
		return summary, err
	}
	seenExecution := make(map[string]bool)
	for _, listed := range entries {
		if seenExecution[listed.ExecutionID] {
			continue
		}
		seenExecution[listed.ExecutionID] = true
		executionEntries, err := e.journal.Read(listed.ExecutionID)
		if err != nil {
			return QuarantineSummary{}, err
		}
		lastByCandidate := make(map[string]JournalEntry)
		applicationByCandidate := make(map[string]JournalEntry)
		for _, entry := range executionEntries {
			if entry.CandidateID == "" {
				continue
			}
			lastByCandidate[entry.CandidateID] = entry
			if entry.Status == JournalApplied && entry.Action == store.ExecutionStrategyQuarantine {
				applicationByCandidate[entry.CandidateID] = entry
			}
		}
		execHasActive := false
		for candidateID, last := range lastByCandidate {
			if last.Status == JournalRolledBack || last.Status == JournalPurged {
				continue
			}
			application, ok := applicationByCandidate[candidateID]
			if !ok || application.Destination == "" {
				continue
			}
			if !e.isQuarantinePath(application.Source, application.Destination) {
				continue
			}
			if _, statErr := e.fs.Stat(context.Background(), application.Destination); statErr != nil {
				continue
			}
			execHasActive = true
			summary.Items++
			summary.Bytes += application.Size
			if summary.OldestAt.IsZero() || application.Timestamp.Before(summary.OldestAt) {
				summary.OldestAt = application.Timestamp
			}
		}
		if execHasActive {
			summary.Executions++
		}
	}
	return summary, nil
}

// PreviewQuarantineCleanup finds applied quarantine items older than the
// configured retention window. It is pure: no file or journal is modified.
func (e *QuarantineExecutor) PreviewQuarantineCleanup(retentionDays int) (QuarantineCleanupPreview, error) {
	return e.previewCleanup(retentionDays, e.clock.Now())
}

func (e *QuarantineExecutor) previewCleanup(retentionDays int, now time.Time) (QuarantineCleanupPreview, error) {
	preview := QuarantineCleanupPreview{
		RetentionDays: retentionDays,
		Cutoff:        now,
		Items:         []QuarantineCleanupItem{},
	}
	if retentionDays <= 0 {
		return preview, nil
	}
	preview.Cutoff = now.Add(-time.Duration(retentionDays) * 24 * time.Hour)
	entries, err := e.journal.List()
	if err != nil {
		return QuarantineCleanupPreview{}, err
	}
	seenExecution := make(map[string]bool)
	for _, listed := range entries {
		if seenExecution[listed.ExecutionID] {
			continue
		}
		seenExecution[listed.ExecutionID] = true
		executionEntries, err := e.journal.Read(listed.ExecutionID)
		if err != nil {
			return QuarantineCleanupPreview{}, err
		}
		completed := false
		lastByCandidate := make(map[string]JournalEntry)
		applicationByCandidate := make(map[string]JournalEntry)
		order := make([]string, 0)
		for _, entry := range executionEntries {
			if entry.Status == JournalExecutionCompleted {
				completed = true
			}
			if entry.CandidateID == "" {
				continue
			}
			if _, seen := lastByCandidate[entry.CandidateID]; !seen {
				order = append(order, entry.CandidateID)
			}
			lastByCandidate[entry.CandidateID] = entry
			if entry.Status == JournalApplied && entry.Action == store.ExecutionStrategyQuarantine {
				applicationByCandidate[entry.CandidateID] = entry
			}
		}
		if !completed {
			continue
		}
		for _, candidateID := range order {
			application, ok := applicationByCandidate[candidateID]
			if !ok {
				continue
			}
			last := lastByCandidate[candidateID]
			if last.Status != JournalApplied || last.Action != store.ExecutionStrategyQuarantine {
				continue
			}
			if application.Destination == "" || !e.isQuarantinePath(application.Source, application.Destination) {
				continue
			}
			if application.Timestamp.After(preview.Cutoff) {
				continue
			}
			preview.Items = append(preview.Items, QuarantineCleanupItem{
				ExecutionID: application.ExecutionID,
				CandidateID: application.CandidateID,
				Source:      application.Source,
				Destination: application.Destination,
				Size:        application.Size,
				AppliedAt:   application.Timestamp,
			})
			preview.Bytes += application.Size
		}
	}
	sort.Slice(preview.Items, func(i, j int) bool {
		if preview.Items[i].ExecutionID == preview.Items[j].ExecutionID {
			return preview.Items[i].CandidateID < preview.Items[j].CandidateID
		}
		return preview.Items[i].ExecutionID < preview.Items[j].ExecutionID
	})
	preview.Total = len(preview.Items)
	if preview.Total > 0 {
		preview.Phrase = cleanupPhrase(preview.Items)
	}
	return preview, nil
}

// PurgeExpiredQuarantine permanently deletes expired Kustos quarantine items
// after the caller types the exact preview phrase. Recycle-bin items and items
// no longer in the current policy are never touched.
func (e *QuarantineExecutor) PurgeExpiredQuarantine(ctx context.Context, phrase string, retentionDays int) (QuarantineCleanupResult, error) {
	preview, err := e.PreviewQuarantineCleanup(retentionDays)
	if err != nil {
		return QuarantineCleanupResult{}, err
	}
	if preview.Total == 0 {
		return QuarantineCleanupResult{}, ErrNoExpiredQuarantine
	}
	if subtle.ConstantTimeCompare([]byte(phrase), []byte(preview.Phrase)) != 1 {
		return QuarantineCleanupResult{}, ErrCleanupPhrase
	}
	result := QuarantineCleanupResult{}
	for _, item := range preview.Items {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		entries, err := e.journal.Read(item.ExecutionID)
		if err != nil {
			return result, err
		}
		application, ok := findAppliedQuarantine(entries, item.CandidateID)
		if !ok {
			result.Failed++
			continue
		}
		entry := application
		entry.Action = "purge"
		entry.Status = JournalPurgeIntent
		entry.Error = ""
		entry.Timestamp = e.clock.Now()
		if err := e.append(entry); err != nil {
			return result, err
		}
		if !e.isQuarantinePath(application.Source, application.Destination) {
			result.Failed++
			if err := e.append(e.purgeEntry(application, JournalPurgeFailed, "quarantine path is outside the quarantine root")); err != nil {
				return result, err
			}
			continue
		}
		if err := e.actions.PermanentDelete(ctx, application.Destination); err != nil {
			result.Failed++
			if err := e.append(e.purgeEntry(application, JournalPurgeFailed, err.Error())); err != nil {
				return result, err
			}
			continue
		}
		if err := e.verifyDeleted(ctx, application.Destination); err != nil {
			result.Failed++
			if err := e.append(e.purgeEntry(application, JournalPurgeFailed, "post-purge verification failed: "+err.Error())); err != nil {
				return result, err
			}
			continue
		}
		if err := e.append(e.purgeEntry(application, JournalPurged, "")); err != nil {
			return result, err
		}
		result.Purged++
		result.Bytes += application.Size
	}
	return result, nil
}

func (e *QuarantineExecutor) verifyDeleted(ctx context.Context, destination string) error {
	if _, err := e.fs.Stat(ctx, destination); err == nil {
		return errors.New("quarantine item still exists after purge")
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("quarantine item check failed: %w", err)
	}
	return nil
}

func (e *QuarantineExecutor) purgeEntry(application JournalEntry, status, errText string) JournalEntry {
	entry := application
	entry.Action = "purge"
	entry.Status = status
	entry.Error = errText
	entry.Timestamp = e.clock.Now()
	return entry
}

func findAppliedQuarantine(entries []JournalEntry, candidateID string) (JournalEntry, bool) {
	var application JournalEntry
	found := false
	var last JournalEntry
	for _, entry := range entries {
		if entry.CandidateID != candidateID {
			continue
		}
		last = entry
		if entry.Status == JournalApplied && entry.Action == store.ExecutionStrategyQuarantine {
			application = entry
			found = true
		}
	}
	if !found || last.Status != JournalApplied || last.Action != store.ExecutionStrategyQuarantine {
		return JournalEntry{}, false
	}
	return application, true
}

func cleanupPhrase(items []QuarantineCleanupItem) string {
	hash := sha256.New()
	for _, item := range items {
		fmt.Fprintf(hash, "%s\x00%s\x00%s\x00%s\n", item.ExecutionID, item.CandidateID, item.Destination, item.AppliedAt.UTC().Format(time.RFC3339Nano))
	}
	return fmt.Sprintf("DELETE QUARANTINE %d %s", len(items), hex.EncodeToString(hash.Sum(nil))[:12])
}
