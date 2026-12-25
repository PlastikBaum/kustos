package app

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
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
	Purged       int       `json:"purged"`
	Failed       int       `json:"failed"`
	Bytes        int64     `json:"bytes"`
	ExecutionIDs []string  `json:"executionIds,omitempty"`
	CompletedAt  time.Time `json:"completedAt,omitempty"`
}

// QuarantineCleanupProgress is streamed during quarantine deletion so the UI
// can show live deleted counts, freed bytes, and the active path.
type QuarantineCleanupProgress struct {
	Done        int    `json:"done"`
	Total       int    `json:"total"`
	Purged      int    `json:"purged"`
	Failed      int    `json:"failed"`
	Bytes       int64  `json:"bytes"`
	CurrentPath string `json:"currentPath,omitempty"`
}

// QuarantineSummary reports how much disk space and how many active items are
// currently held inside Kustos quarantine across all executions.
type QuarantineSummary struct {
	Items      int       `json:"items"`
	Bytes      int64     `json:"bytes"`
	Executions int       `json:"executions"`
	OldestAt   time.Time `json:"oldestAt,omitempty"`
}

const (
	quarantineSummaryCacheVersion = 1
	quarantineSummaryCacheRelPath = "executions/quarantine-summary.json"
)

type quarantineSummaryCache struct {
	Version     int               `json:"version"`
	Fingerprint string            `json:"fingerprint"`
	Summary     QuarantineSummary `json:"summary"`
}

func journalDirFingerprint(st *store.Store) string {
	dir := filepath.Join(st.Dir(), "executions")
	dirEntries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	parts := make([]string, 0, len(dirEntries))
	for _, de := range dirEntries {
		if de.IsDir() || !strings.HasSuffix(de.Name(), ".jsonl") {
			continue
		}
		info, err := de.Info()
		if err != nil {
			continue
		}
		parts = append(parts, fmt.Sprintf("%s:%d:%d", de.Name(), info.Size(), info.ModTime().UnixNano()))
	}
	sort.Strings(parts)
	return strings.Join(parts, "|")
}

// QuarantineSummary scans append-only execution journals to count active
// (applied, non-restored, non-purged) Kustos quarantine items.
func (e *QuarantineExecutor) QuarantineSummary() (QuarantineSummary, error) {
	var fileStore *store.Store
	var fingerprint string
	if fj, ok := e.journal.(*FileJournal); ok && fj.store != nil {
		fileStore = fj.store
		fingerprint = journalDirFingerprint(fileStore)
		var cached quarantineSummaryCache
		if found, err := fileStore.ReadJSON(quarantineSummaryCacheRelPath, &cached); err == nil && found &&
			cached.Version == quarantineSummaryCacheVersion && cached.Fingerprint == fingerprint {
			return cached.Summary, nil
		}
	}

	summary := QuarantineSummary{}
	entries, err := e.journal.List()
	if err != nil {
		return summary, err
	}
	byExec := make(map[string][]JournalEntry)
	for _, entry := range entries {
		byExec[entry.ExecutionID] = append(byExec[entry.ExecutionID], entry)
	}

	type pendingCheck struct {
		execID      string
		application JournalEntry
	}
	checks := make([]pendingCheck, 0)
	for execID, executionEntries := range byExec {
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
			checks = append(checks, pendingCheck{execID: execID, application: application})
		}
	}

	exists := make([]bool, len(checks))
	if len(checks) > 0 {
		workers := 8
		if len(checks) < workers {
			workers = len(checks)
		}
		jobs := make(chan int, len(checks))
		for i := range checks {
			jobs <- i
		}
		close(jobs)
		var wg sync.WaitGroup
		wg.Add(workers)
		for w := 0; w < workers; w++ {
			go func() {
				defer wg.Done()
				for i := range jobs {
					if _, statErr := e.fs.Stat(context.Background(), checks[i].application.Destination); statErr == nil {
						exists[i] = true
					}
				}
			}()
		}
		wg.Wait()
	}

	activeExecs := make(map[string]bool)
	for i, chk := range checks {
		if !exists[i] {
			continue
		}
		activeExecs[chk.execID] = true
		summary.Items++
		summary.Bytes += chk.application.Size
		if summary.OldestAt.IsZero() || chk.application.Timestamp.Before(summary.OldestAt) {
			summary.OldestAt = chk.application.Timestamp
		}
	}
	summary.Executions = len(activeExecs)

	if fileStore != nil {
		_ = fileStore.WriteJSON(quarantineSummaryCacheRelPath, quarantineSummaryCache{
			Version:     quarantineSummaryCacheVersion,
			Fingerprint: fingerprint,
			Summary:     summary,
		})
	}
	return summary, nil
}

// PreviewQuarantineCleanup finds applied quarantine items older than the
// configured retention window. It is pure: no file or journal is modified.
func (e *QuarantineExecutor) PreviewQuarantineCleanup(retentionDays int) (QuarantineCleanupPreview, error) {
	return e.previewCleanup(retentionDays, e.clock.Now(), false)
}

// PreviewAllQuarantineCleanup finds all active Kustos quarantine items regardless
// of age so the user can explicitly empty quarantine after typing the confirmation phrase.
func (e *QuarantineExecutor) PreviewAllQuarantineCleanup() (QuarantineCleanupPreview, error) {
	return e.previewCleanup(0, e.clock.Now(), true)
}

func (e *QuarantineExecutor) previewCleanup(retentionDays int, now time.Time, includeAll bool) (QuarantineCleanupPreview, error) {
	preview := QuarantineCleanupPreview{
		RetentionDays: retentionDays,
		Cutoff:        now,
		Items:         []QuarantineCleanupItem{},
	}
	if !includeAll && retentionDays <= 0 {
		return preview, nil
	}
	if !includeAll {
		preview.Cutoff = now.Add(-time.Duration(retentionDays) * 24 * time.Hour)
	}
	entries, err := e.journal.List()
	if err != nil {
		return QuarantineCleanupPreview{}, err
	}
	byExec := make(map[string][]JournalEntry)
	for _, entry := range entries {
		byExec[entry.ExecutionID] = append(byExec[entry.ExecutionID], entry)
	}
	for _, executionEntries := range byExec {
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
			if !includeAll && application.Timestamp.After(preview.Cutoff) {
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
	return e.PurgeExpiredQuarantineWithProgress(ctx, phrase, retentionDays, nil)
}

// PurgeExpiredQuarantineWithProgress is PurgeExpiredQuarantine plus live progress callbacks.
func (e *QuarantineExecutor) PurgeExpiredQuarantineWithProgress(ctx context.Context, phrase string, retentionDays int, onProgress func(QuarantineCleanupProgress)) (QuarantineCleanupResult, error) {
	preview, err := e.PreviewQuarantineCleanup(retentionDays)
	if err != nil {
		return QuarantineCleanupResult{}, err
	}
	return e.purgeWithPreview(ctx, phrase, preview, onProgress)
}

// PurgeAllQuarantine permanently deletes all active Kustos quarantine items
// after the caller types the exact preview phrase.
func (e *QuarantineExecutor) PurgeAllQuarantine(ctx context.Context, phrase string) (QuarantineCleanupResult, error) {
	return e.PurgeAllQuarantineWithProgress(ctx, phrase, nil)
}

// PurgeAllQuarantineWithProgress is PurgeAllQuarantine plus live progress callbacks.
func (e *QuarantineExecutor) PurgeAllQuarantineWithProgress(ctx context.Context, phrase string, onProgress func(QuarantineCleanupProgress)) (QuarantineCleanupResult, error) {
	preview, err := e.PreviewAllQuarantineCleanup()
	if err != nil {
		return QuarantineCleanupResult{}, err
	}
	return e.purgeWithPreview(ctx, phrase, preview, onProgress)
}

type batchJournal interface {
	AppendBatch(entries []JournalEntry) error
}

func (e *QuarantineExecutor) appendBatch(entries []JournalEntry) error {
	if len(entries) == 0 {
		return nil
	}
	if bj, ok := e.journal.(batchJournal); ok {
		return bj.AppendBatch(entries)
	}
	for _, entry := range entries {
		if err := e.append(entry); err != nil {
			return err
		}
	}
	return nil
}

func (e *QuarantineExecutor) purgeWithPreview(ctx context.Context, phrase string, preview QuarantineCleanupPreview, onProgress func(QuarantineCleanupProgress)) (QuarantineCleanupResult, error) {
	if preview.Total == 0 {
		return QuarantineCleanupResult{}, ErrNoExpiredQuarantine
	}
	if subtle.ConstantTimeCompare([]byte(phrase), []byte(preview.Phrase)) != 1 {
		return QuarantineCleanupResult{}, ErrCleanupPhrase
	}

	// Read each referenced execution journal ONCE (O(N) instead of O(N²)).
	appliedByExec := make(map[string]map[string]JournalEntry)
	for _, item := range preview.Items {
		if _, loaded := appliedByExec[item.ExecutionID]; loaded {
			continue
		}
		entries, err := e.journal.Read(item.ExecutionID)
		if err != nil {
			return QuarantineCleanupResult{}, err
		}
		lastByCand := make(map[string]JournalEntry)
		appByCand := make(map[string]JournalEntry)
		for _, entry := range entries {
			if entry.CandidateID == "" {
				continue
			}
			lastByCand[entry.CandidateID] = entry
			if entry.Status == JournalApplied && entry.Action == store.ExecutionStrategyQuarantine {
				appByCand[entry.CandidateID] = entry
			}
		}
		valid := make(map[string]JournalEntry, len(appByCand))
		for candID, app := range appByCand {
			last := lastByCand[candID]
			if last.Status == JournalApplied && last.Action == store.ExecutionStrategyQuarantine {
				valid[candID] = app
			}
		}
		appliedByExec[item.ExecutionID] = valid
	}

	if onProgress != nil {
		firstPath := ""
		if len(preview.Items) > 0 {
			firstPath = preview.Items[0].Source
			if firstPath == "" {
				firstPath = preview.Items[0].Destination
			}
		}
		onProgress(QuarantineCleanupProgress{
			Done:        0,
			Total:       preview.Total,
			CurrentPath: firstPath,
		})
	}

	execIDs := make([]string, 0, len(appliedByExec))
	for execID := range appliedByExec {
		execIDs = append(execIDs, execID)
	}
	sort.Strings(execIDs)

	// Process items in chunks of 512: write intent batch, delete in parallel
	// across 8 workers, write outcome batch, emit live progress.
	const chunkSize = 512
	result := QuarantineCleanupResult{
		ExecutionIDs: execIDs,
	}
	doneCount := 0
	lastEmit := time.Now()

	for start := 0; start < len(preview.Items); start += chunkSize {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		end := start + chunkSize
		if end > len(preview.Items) {
			end = len(preview.Items)
		}
		chunk := preview.Items[start:end]

		type workItem struct {
			app   JournalEntry
			valid bool
		}
		work := make([]workItem, len(chunk))
		intents := make([]JournalEntry, 0, len(chunk))
		for i, item := range chunk {
			app, ok := appliedByExec[item.ExecutionID][item.CandidateID]
			if !ok {
				continue
			}
			work[i] = workItem{app: app, valid: true}
			entry := app
			entry.Action = "purge"
			entry.Status = JournalPurgeIntent
			entry.Error = ""
			entry.Timestamp = e.clock.Now()
			intents = append(intents, entry)
		}
		if err := e.appendBatch(intents); err != nil {
			return result, err
		}

		outcomes := make([]JournalEntry, len(chunk))
		hasOutcome := make([]bool, len(chunk))
		purgedFlags := make([]bool, len(chunk))

		workers := 8
		if len(chunk) < workers {
			workers = len(chunk)
		}
		jobs := make(chan int, len(chunk))
		for i := range chunk {
			jobs <- i
		}
		close(jobs)
		var wg sync.WaitGroup
		wg.Add(workers)
		for w := 0; w < workers; w++ {
			go func() {
				defer wg.Done()
				for i := range jobs {
					if !work[i].valid {
						continue
					}
					app := work[i].app
					if !e.isQuarantinePath(app.Source, app.Destination) {
						outcomes[i] = e.purgeEntry(app, JournalPurgeFailed, "quarantine path is outside the quarantine root")
						hasOutcome[i] = true
						continue
					}
					if err := e.actions.PermanentDelete(ctx, app.Destination); err != nil {
						outcomes[i] = e.purgeEntry(app, JournalPurgeFailed, err.Error())
						hasOutcome[i] = true
						continue
					}
					if err := e.verifyDeleted(ctx, app.Destination); err != nil {
						outcomes[i] = e.purgeEntry(app, JournalPurgeFailed, "post-purge verification failed: "+err.Error())
						hasOutcome[i] = true
						continue
					}
					outcomes[i] = e.purgeEntry(app, JournalPurged, "")
					hasOutcome[i] = true
					purgedFlags[i] = true
				}
			}()
		}
		wg.Wait()

		outcomeBatch := make([]JournalEntry, 0, len(chunk))
		for i := range chunk {
			doneCount++
			if !work[i].valid {
				result.Failed++
				continue
			}
			if hasOutcome[i] {
				outcomeBatch = append(outcomeBatch, outcomes[i])
			}
			if purgedFlags[i] {
				result.Purged++
				result.Bytes += work[i].app.Size
			} else {
				result.Failed++
			}
		}
		if err := e.appendBatch(outcomeBatch); err != nil {
			return result, err
		}
		if onProgress != nil && (time.Since(lastEmit) >= 120*time.Millisecond || doneCount == preview.Total) {
			lastEmit = time.Now()
			currentPath := ""
			if len(chunk) > 0 {
				lastItem := chunk[len(chunk)-1]
				currentPath = lastItem.Source
				if currentPath == "" {
					currentPath = lastItem.Destination
				}
			}
			onProgress(QuarantineCleanupProgress{
				Done:        doneCount,
				Total:       preview.Total,
				Purged:      result.Purged,
				Failed:      result.Failed,
				Bytes:       result.Bytes,
				CurrentPath: currentPath,
			})
		}
	}

	result.CompletedAt = e.clock.Now()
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
