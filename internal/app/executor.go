package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/protect"
	"kustos/internal/store"
)

// QuarantineExecutorOptions wires the quarantine executor. It is deliberately
// separate from the Wails service until undo and UI/CLI safeguards exist.
type QuarantineExecutorOptions struct {
	Plans           PlanStore
	Authorizer      engine.Authorizer
	FS              engine.FileSystem
	Process         engine.Process
	Actions         engine.FileActions
	Journal         ExecutionJournal
	Clock           engine.Clock
	Protection      func() *protect.Policy
	PolicySignature func() string
	Strategy        func() string
	Elevated        func() bool
	QuarantineRoot  string
	IDGenerator     func() (string, error)
}

// QuarantineExecutor consumes a confirmed token, revalidates each candidate
// and moves it into a per-execution quarantine directory. Every action is
// preceded by a durable journal intent.
type QuarantineExecutor struct {
	plans           PlanStore
	authorizer      engine.Authorizer
	fs              engine.FileSystem
	process         engine.Process
	actions         engine.FileActions
	journal         ExecutionJournal
	clock           engine.Clock
	protection      func() *protect.Policy
	policySignature func() string
	strategy        func() string
	elevated        func() bool
	quarantineRoot  string
	idGenerator     func() (string, error)
}

// NewQuarantineExecutor validates and constructs the executor.
func NewQuarantineExecutor(options QuarantineExecutorOptions) (*QuarantineExecutor, error) {
	if options.Plans == nil || options.Authorizer == nil || options.FS == nil || options.Process == nil || options.Actions == nil || options.Journal == nil {
		return nil, errors.New("quarantine executor requires plans, authorizer, filesystem, process, actions and journal")
	}
	if options.Protection == nil || options.PolicySignature == nil {
		return nil, errors.New("quarantine executor requires protection and policy signature providers")
	}
	quarantineRoot := strings.TrimSpace(options.QuarantineRoot)
	if quarantineRoot == "" {
		return nil, errors.New("quarantine executor requires a quarantine root")
	}
	absolute, err := filepath.Abs(quarantineRoot)
	if err != nil {
		return nil, fmt.Errorf("resolve quarantine root: %w", err)
	}
	clock := options.Clock
	if clock == nil {
		clock = systemClock{}
	}
	idGenerator := options.IDGenerator
	if idGenerator == nil {
		idGenerator = randomExecutionID
	}
	return &QuarantineExecutor{
		plans:           options.Plans,
		authorizer:      options.Authorizer,
		fs:              options.FS,
		process:         options.Process,
		actions:         options.Actions,
		journal:         options.Journal,
		clock:           clock,
		protection:      options.Protection,
		policySignature: options.PolicySignature,
		strategy:        options.Strategy,
		elevated:        options.Elevated,
		quarantineRoot:  absolute,
		idGenerator:     idGenerator,
	}, nil
}

func (e *QuarantineExecutor) isElevated() bool {
	return e.elevated != nil && e.elevated()
}

// ErrElevationRequired is returned when a plan needs administrator rights but
// Kustos itself is not running elevated. The token is not consumed in that case.
var ErrElevationRequired = errors.New("plan requires an elevated Kustos process")

func (e *QuarantineExecutor) currentStrategy() string {
	if e.strategy == nil {
		return store.ExecutionStrategyQuarantine
	}
	strategy := e.strategy()
	if !store.ValidExecutionStrategy(strategy) {
		return store.ExecutionStrategyQuarantine
	}
	return strategy
}

var _ engine.Executor = (*QuarantineExecutor)(nil)

// Undo restores quarantined items from an execution journal. It never
// overwrites an existing original path and records rollback intent before each
// move. A second Undo after a successful rollback is a no-op for those items.
func (e *QuarantineExecutor) Undo(ctx context.Context, executionID string, progress func(engine.ExecutionProgress)) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	entries, err := e.journal.Read(executionID)
	if err != nil {
		return err
	}
	if len(entries) == 0 {
		return fmt.Errorf("execution %s has no journal entries", executionID)
	}

	lastByCandidate := make(map[string]JournalEntry)
	applicationByCandidate := make(map[string]JournalEntry)
	order := make([]string, 0)
	for _, entry := range entries {
		if entry.CandidateID == "" {
			continue
		}
		if _, seen := lastByCandidate[entry.CandidateID]; !seen {
			order = append(order, entry.CandidateID)
		}
		lastByCandidate[entry.CandidateID] = entry
		if (entry.Status == JournalApplied || entry.Status == JournalFailed) && entry.Action == store.ExecutionStrategyQuarantine {
			applicationByCandidate[entry.CandidateID] = entry
		}
	}

	total := len(order)
	processed := 0
	for index := len(order) - 1; index >= 0; index-- {
		if err := ctx.Err(); err != nil {
			return err
		}
		candidateID := order[index]
		application, ok := applicationByCandidate[candidateID]
		if !ok {
			continue
		}
		lastStatus := lastByCandidate[candidateID].Status
		if lastStatus == JournalRolledBack || lastStatus == JournalPurgeIntent || lastStatus == JournalPurged || lastStatus == JournalPurgeFailed {
			continue
		}
		status, err := e.restoreCandidate(ctx, application)
		if err != nil {
			return err
		}
		processed++
		notifyProgress(progress, processed, total, application.Source, status)
	}
	return nil
}

// Execute consumes the confirmation token and quarantines the plan's
// candidates. Item-level precondition failures are journaled and skipped;
// errors returned from Execute are fatal setup, token, integrity or journal
// failures.
func (e *QuarantineExecutor) Execute(ctx context.Context, plan domain.Plan, token string, progress func(engine.ExecutionProgress)) error {
	_, err := e.ExecuteWithID(ctx, plan, token, progress)
	return err
}

// ExecuteWithID is Execute plus the generated execution ID. A non-empty ID is
// returned when an execution journal was started, including runs that later
// fail; callers can then inspect the journal and show an explicit failure.
func (e *QuarantineExecutor) ExecuteWithID(ctx context.Context, plan domain.Plan, token string, progress func(engine.ExecutionProgress)) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := verifyStoredPlan(plan); err != nil {
		return "", err
	}
	if current := e.policySignature(); current == "" || current != plan.PolicySignature {
		return "", fmt.Errorf("%w: %s", ErrPlanStale, plan.ID)
	}
	stored, err := e.plans.Get(plan.ID)
	if err != nil {
		return "", err
	}
	if stored.Hash != plan.Hash {
		return "", fmt.Errorf("%w: %s", ErrTokenPlanMismatch, plan.ID)
	}
	if stored.RequiresRoot && !e.isElevated() {
		return "", fmt.Errorf("%w: %s", ErrElevationRequired, stored.ID)
	}

	executionID, err := e.idGenerator()
	if err != nil {
		return "", err
	}
	if !validStoredID(executionID) {
		return "", fmt.Errorf("invalid generated execution id %q", executionID)
	}
	planID, err := e.authorizer.Consume(ctx, token)
	if err != nil {
		return "", err
	}
	if planID != stored.ID {
		return "", fmt.Errorf("%w: token is for %s, not %s", ErrTokenPlanMismatch, planID, stored.ID)
	}
	if err := e.append(e.executionEntry(executionID, stored, JournalExecutionStarted, "")); err != nil {
		return "", err
	}

	preconditions := make(map[string]domain.CandidatePrecondition, len(stored.Preconditions))
	for _, precondition := range stored.Preconditions {
		preconditions[precondition.CandidateID] = precondition
	}
	total := len(stored.Candidates)
	for index, candidate := range stored.Candidates {
		if err := ctx.Err(); err != nil {
			_ = e.append(e.executionEntry(executionID, stored, JournalExecutionFailed, err.Error()))
			return executionID, err
		}
		if current := e.policySignature(); current == "" || current != stored.PolicySignature {
			err := fmt.Errorf("%w: policy changed during execution", ErrPlanStale)
			_ = e.append(e.executionEntry(executionID, stored, JournalExecutionFailed, err.Error()))
			return executionID, err
		}
		precondition, ok := preconditions[candidate.ID]
		if !ok {
			if err := e.record(executionID, stored, candidate, domain.CandidatePrecondition{CandidateID: candidate.ID, Path: candidate.Path},
				"", JournalSkipped, "plan has no precondition for candidate"); err != nil {
				_ = e.append(e.executionEntry(executionID, stored, JournalExecutionFailed, err.Error()))
				return executionID, err
			}
			notifyProgress(progress, index+1, total, candidate.Path, "skipped")
			continue
		}
		status, err := e.processCandidate(ctx, executionID, stored, candidate, precondition)
		if err != nil {
			_ = e.append(e.executionEntry(executionID, stored, JournalExecutionFailed, err.Error()))
			return executionID, err
		}
		notifyProgress(progress, index+1, total, candidate.Path, status)
	}
	if err := e.append(e.executionEntry(executionID, stored, JournalExecutionCompleted, "")); err != nil {
		return executionID, err
	}
	return executionID, nil
}

func (e *QuarantineExecutor) processCandidate(ctx context.Context, executionID string, plan domain.Plan, candidate domain.Candidate, precondition domain.CandidatePrecondition) (string, error) {
	protection := e.protection()
	if protection == nil {
		return "", errors.New("quarantine executor has no protection policy")
	}
	if err := e.revalidate(ctx, candidate, precondition, protection); err != nil {
		if appendErr := e.record(executionID, plan, candidate, precondition, "", JournalSkipped, err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "skipped", nil
	}
	if !validStoredID(candidate.ID) {
		if err := e.record(executionID, plan, candidate, precondition, "", JournalSkipped, "invalid candidate id"); err != nil {
			return "", err
		}
		return "skipped", nil
	}
	if e.currentStrategy() == store.ExecutionStrategyRecycleBin {
		entry := e.entry(executionID, plan, candidate, precondition, "", JournalIntent, "")
		if err := e.append(entry); err != nil {
			return "", err
		}
		if err := e.actions.Recycle(ctx, candidate.Path); err != nil {
			if appendErr := e.record(executionID, plan, candidate, precondition, "", JournalFailed, err.Error()); appendErr != nil {
				return "", appendErr
			}
			return "failed", nil
		}
		if err := e.verifyRecycled(ctx, candidate.Path); err != nil {
			if appendErr := e.record(executionID, plan, candidate, precondition, "", JournalFailed, "post-recycle verification failed: "+err.Error()); appendErr != nil {
				return "", appendErr
			}
			return "failed", nil
		}
		if err := e.record(executionID, plan, candidate, precondition, "", JournalApplied, ""); err != nil {
			return "", err
		}
		return "recycled", nil
	}
	destination := filepath.Join(e.quarantineRootForSource(candidate.Path), executionID, candidate.ID)
	entry := e.entry(executionID, plan, candidate, precondition, destination, JournalIntent, "")
	if err := e.append(entry); err != nil {
		return "", err
	}
	if err := e.actions.Move(ctx, candidate.Path, destination); err != nil {
		if appendErr := e.record(executionID, plan, candidate, precondition, destination, JournalFailed, err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if err := e.verifyMoved(ctx, candidate, precondition, destination); err != nil {
		if appendErr := e.record(executionID, plan, candidate, precondition, destination, JournalFailed, "post-move verification failed: "+err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if err := e.record(executionID, plan, candidate, precondition, destination, JournalApplied, ""); err != nil {
		return "", err
	}
	return "quarantined", nil
}

func (e *QuarantineExecutor) revalidate(ctx context.Context, candidate domain.Candidate, precondition domain.CandidatePrecondition, protection *protect.Policy) error {
	if candidate.Protected {
		return errors.New("candidate is marked protected")
	}
	if candidate.Path != precondition.Path || candidate.ID != precondition.CandidateID {
		return errors.New("candidate does not match its frozen precondition")
	}
	if protection.IsProtected(candidate.Path) {
		return errors.New("candidate is in a protected path")
	}
	stat, err := e.fs.Stat(ctx, candidate.Path)
	if err != nil {
		return fmt.Errorf("stat candidate: %w", err)
	}
	if stat.IsReparse {
		return errors.New("candidate became a reparse point")
	}
	switch candidate.Scope {
	case domain.ScopeFile:
		if stat.IsDir {
			return errors.New("file candidate became a directory")
		}
	case domain.ScopeTree:
		if !stat.IsDir {
			return errors.New("tree candidate is no longer a directory")
		}
	default:
		return fmt.Errorf("unknown candidate scope %q", candidate.Scope)
	}
	if precondition.FileID != "" && stat.FileID != precondition.FileID {
		return errors.New("file identity changed since the plan was frozen")
	}
	if stat.Size != precondition.Size {
		return errors.New("candidate size changed since the plan was frozen")
	}
	if !stat.ModTime.Equal(precondition.Modified) {
		return errors.New("candidate modification time changed since the plan was frozen")
	}
	if candidate.Scope == domain.ScopeFile && precondition.LinkCount != 0 && stat.LinkCount != precondition.LinkCount {
		return errors.New("hard-link count changed since the plan was frozen")
	}
	if candidate.Scope == domain.ScopeTree {
		if err := e.revalidateTree(ctx, candidate, protection); err != nil {
			return err
		}
	}
	if len(candidate.Requires.AppClosed) > 0 {
		running, err := e.process.Running(ctx, candidate.Requires.AppClosed)
		if err != nil {
			return fmt.Errorf("process check failed: %w", err)
		}
		if len(running) > 0 {
			return fmt.Errorf("required applications are running: %s", strings.Join(running, ", "))
		}
	}
	return nil
}

func (e *QuarantineExecutor) revalidateTree(ctx context.Context, candidate domain.Candidate, protection *protect.Policy) error {
	var files int
	var bytes int64
	_, err := e.fs.Walk(ctx, candidate.Path, func(entry domain.FileEntry) error {
		if protection.IsProtected(entry.Path) {
			return fmt.Errorf("tree now contains a protected entry: %s", entry.Path)
		}
		if entry.IsReparse {
			return fmt.Errorf("tree now contains a reparse point: %s", entry.Path)
		}
		if !entry.IsDir {
			files++
			bytes += entry.Size
		}
		return nil
	})
	if err != nil {
		return err
	}
	if files != candidate.Files || bytes != candidate.Size {
		return fmt.Errorf("tree contents changed since the scan (files %d, bytes %d)", files, bytes)
	}
	return nil
}

func (e *QuarantineExecutor) verifyRecycled(ctx context.Context, source string) error {
	if _, err := e.fs.Stat(ctx, source); err == nil {
		return errors.New("source still exists after recycle")
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("source check failed: %w", err)
	}
	return nil
}

func (e *QuarantineExecutor) verifyMoved(ctx context.Context, candidate domain.Candidate, precondition domain.CandidatePrecondition, destination string) error {
	if _, err := e.fs.Stat(ctx, candidate.Path); err == nil {
		return errors.New("source still exists after move")
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("source check failed: %w", err)
	}
	stat, err := e.fs.Stat(ctx, destination)
	if err != nil {
		return fmt.Errorf("destination check failed: %w", err)
	}
	if precondition.FileID != "" && stat.FileID != precondition.FileID {
		return errors.New("destination file identity does not match the frozen precondition")
	}
	if candidate.Scope == domain.ScopeFile {
		if stat.IsDir {
			return errors.New("quarantined file became a directory")
		}
		if stat.Size != precondition.Size {
			return errors.New("quarantined file size does not match the frozen precondition")
		}
		if !stat.ModTime.Equal(precondition.Modified) {
			return errors.New("quarantined file modification time does not match the frozen precondition")
		}
	} else if !stat.IsDir {
		return errors.New("quarantined tree is no longer a directory")
	}
	return nil
}

// UndoItem restores a single applied Kustos quarantine item from an execution
// journal, using the same collision check, move, and verification guarantees as
// full Undo.
func (e *QuarantineExecutor) UndoItem(ctx context.Context, executionID, candidateID string) error {
	if !validStoredID(executionID) {
		return fmt.Errorf("invalid execution id %q", executionID)
	}
	if !validStoredID(candidateID) {
		return fmt.Errorf("invalid candidate id %q", candidateID)
	}
	entries, err := e.journal.Read(executionID)
	if err != nil {
		return err
	}
	if len(entries) == 0 {
		return fmt.Errorf("%w: %s", ErrExecutionNotFound, executionID)
	}
	var last JournalEntry
	var application JournalEntry
	var foundApp bool
	for _, entry := range entries {
		if entry.CandidateID != candidateID {
			continue
		}
		last = entry
		if entry.Status == JournalApplied && entry.Action == store.ExecutionStrategyQuarantine {
			application = entry
			foundApp = true
		}
	}
	if !foundApp {
		return errors.New("candidate is not a restorable Kustos quarantine item")
	}
	if last.Status == JournalRolledBack {
		return nil
	}
	if last.Status == JournalPurged {
		return errors.New("quarantined item has already been permanently purged")
	}
	status, err := e.restoreCandidate(ctx, application)
	if err != nil {
		return err
	}
	if status != "restored" {
		return errors.New("item could not be restored; check the execution audit log for details")
	}
	return nil
}

func (e *QuarantineExecutor) restoreCandidate(ctx context.Context, application JournalEntry) (string, error) {
	if application.Source == "" || application.Destination == "" {
		if err := e.recordRollback(application, JournalRollbackFailed, "application journal lacks source/destination"); err != nil {
			return "", err
		}
		return "failed", nil
	}
	if !e.isQuarantinePath(application.Source, application.Destination) {
		if err := e.recordRollback(application, JournalRollbackFailed, "quarantined path is outside the quarantine root"); err != nil {
			return "", err
		}
		return "failed", nil
	}
	if _, err := e.fs.Stat(ctx, application.Source); err == nil {
		if appendErr := e.recordRollback(application, JournalRollbackFailed, "original source path already exists"); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	} else if !errors.Is(err, os.ErrNotExist) {
		if appendErr := e.recordRollback(application, JournalRollbackFailed, "cannot verify original source path: "+err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if _, err := e.fs.Stat(ctx, application.Destination); err != nil {
		if appendErr := e.recordRollback(application, JournalRollbackFailed, "quarantined item is missing: "+err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if err := e.recordRollback(application, JournalRollbackIntent, ""); err != nil {
		return "", err
	}
	if err := e.actions.Move(ctx, application.Destination, application.Source); err != nil {
		if appendErr := e.recordRollback(application, JournalRollbackFailed, err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if err := e.verifyRestored(ctx, application); err != nil {
		if appendErr := e.recordRollback(application, JournalRollbackFailed, "restore verification failed: "+err.Error()); appendErr != nil {
			return "", appendErr
		}
		return "failed", nil
	}
	if err := e.recordRollback(application, JournalRolledBack, ""); err != nil {
		return "", err
	}
	return "restored", nil
}

func (e *QuarantineExecutor) verifyRestored(ctx context.Context, application JournalEntry) error {
	stat, err := e.fs.Stat(ctx, application.Source)
	if err != nil {
		return fmt.Errorf("restored source check failed: %w", err)
	}
	if application.FileID != "" && stat.FileID != application.FileID {
		return errors.New("restored source file identity does not match")
	}
	if application.Size != 0 && stat.Size != application.Size {
		return errors.New("restored source size does not match")
	}
	if !application.Modified.IsZero() && !stat.ModTime.Equal(application.Modified) {
		return errors.New("restored source modification time does not match")
	}
	if _, err := e.fs.Stat(ctx, application.Destination); err == nil {
		return errors.New("quarantined copy still exists after restore")
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("quarantine destination check failed: %w", err)
	}
	return nil
}

func (e *QuarantineExecutor) recordRollback(application JournalEntry, status, errText string) error {
	entry := application
	entry.Action = "restore"
	entry.Source, entry.Destination = application.Destination, application.Source
	entry.Status = status
	entry.Error = errText
	entry.Timestamp = e.clock.Now()
	return e.append(entry)
}

// quarantineRootForSource keeps quarantine on the same volume as source so
// os.Rename stays atomic across C:, D:, E:, etc.
func (e *QuarantineExecutor) quarantineRootForSource(source string) string {
	srcVol := filepath.VolumeName(filepath.Clean(source))
	rootVol := filepath.VolumeName(e.quarantineRoot)
	if srcVol != "" && !strings.EqualFold(srcVol, rootVol) {
		return filepath.Join(srcVol+string(os.PathSeparator), ".kustos-quarantine")
	}
	return e.quarantineRoot
}

func (e *QuarantineExecutor) isQuarantinePath(source, destination string) bool {
	if destination == "" {
		return false
	}
	if pathWithin(e.quarantineRoot, destination) {
		return true
	}
	if source != "" {
		volRoot := e.quarantineRootForSource(source)
		if volRoot != e.quarantineRoot && pathWithin(volRoot, destination) {
			return true
		}
	}
	return false
}

func pathWithin(parent, child string) bool {
	rel, err := filepath.Rel(parent, child)
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) && !filepath.IsAbs(rel)
}

func (e *QuarantineExecutor) record(executionID string, plan domain.Plan, candidate domain.Candidate, precondition domain.CandidatePrecondition, destination, status, errText string) error {
	return e.append(e.entry(executionID, plan, candidate, precondition, destination, status, errText))
}

func (e *QuarantineExecutor) entry(executionID string, plan domain.Plan, candidate domain.Candidate, precondition domain.CandidatePrecondition, destination, status, errText string) JournalEntry {
	return JournalEntry{
		Version:      journalVersion,
		ExecutionID:  executionID,
		PlanID:       plan.ID,
		PlanHash:     plan.Hash,
		PlanRisk:     plan.Risk,
		RequiresRoot: plan.RequiresRoot,
		Strategy:     e.currentStrategy(),
		CandidateID:  candidate.ID,
		Action:       e.currentStrategy(),
		Source:       candidate.Path,
		Destination:  destination,
		FileID:       precondition.FileID,
		Size:         precondition.Size,
		Modified:     precondition.Modified,
		Status:       status,
		Error:        errText,
		Timestamp:    e.clock.Now(),
	}
}

func (e *QuarantineExecutor) executionEntry(executionID string, plan domain.Plan, status, errText string) JournalEntry {
	return JournalEntry{
		Version:      journalVersion,
		ExecutionID:  executionID,
		PlanID:       plan.ID,
		PlanHash:     plan.Hash,
		PlanRisk:     plan.Risk,
		RequiresRoot: plan.RequiresRoot,
		Strategy:     e.currentStrategy(),
		Action:       "execution",
		Status:       status,
		Error:        errText,
		Timestamp:    e.clock.Now(),
	}
}

func (e *QuarantineExecutor) append(entry JournalEntry) error {
	if err := e.journal.Append(entry); err != nil {
		return fmt.Errorf("journal execution: %w", err)
	}
	return nil
}

func notifyProgress(progress func(engine.ExecutionProgress), processed, total int, current, message string) {
	if progress == nil {
		return
	}
	progress(engine.ExecutionProgress{
		Processed: processed,
		Total:     total,
		Current:   current,
		Message:   message,
	})
}

func randomExecutionID() (string, error) {
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate execution id: %w", err)
	}
	return "exec_" + hex.EncodeToString(raw[:]), nil
}
