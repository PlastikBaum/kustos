package app

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"kustos/internal/domain"
	"kustos/internal/store"
)

const journalVersion = 1

// Journal statuses are strings so the on-disk log remains inspectable without
// the application.
const (
	JournalExecutionStarted   = "execution-started"
	JournalExecutionCompleted = "execution-completed"
	JournalExecutionFailed    = "execution-failed"
	JournalIntent             = "intent"
	JournalApplied            = "applied"
	JournalFailed             = "failed"
	JournalSkipped            = "skipped"
	JournalRollbackIntent     = "rollback-intent"
	JournalRolledBack         = "rolled-back"
	JournalRollbackFailed     = "rollback-failed"
	JournalPurgeIntent        = "purge-intent"
	JournalPurged             = "purged"
	JournalPurgeFailed        = "purge-failed"
)

// JournalEntry is one append-only journal record. An intent record must be
// durable before the corresponding file action is attemptable.
type JournalEntry struct {
	Version      int         `json:"version"`
	ExecutionID  string      `json:"executionId"`
	PlanID       string      `json:"planId,omitempty"`
	PlanHash     string      `json:"planHash,omitempty"`
	PlanRisk     domain.Risk `json:"planRisk,omitempty"`
	RequiresRoot bool        `json:"requiresRoot,omitempty"`
	Strategy     string      `json:"strategy,omitempty"`
	CandidateID  string      `json:"candidateId,omitempty"`
	Action       string      `json:"action,omitempty"`
	Source       string      `json:"source,omitempty"`
	Destination  string      `json:"destination,omitempty"`
	FileID       string      `json:"fileId,omitempty"`
	Size         int64       `json:"size,omitempty"`
	Modified     time.Time   `json:"modified,omitempty"`
	Status       string      `json:"status"`
	Error        string      `json:"error,omitempty"`
	Timestamp    time.Time   `json:"timestamp"`
}

// ExecutionJournal is the append-only execution log contract.
type ExecutionJournal interface {
	Append(entry JournalEntry) error
	Read(executionID string) ([]JournalEntry, error)
	List() ([]JournalEntry, error)
}

// FileJournal stores one JSONL journal per execution under executions/.
type FileJournal struct {
	store *store.Store
	mu    sync.Mutex
}

// NewFileJournal creates a journal rooted in the local data store.
func NewFileJournal(st *store.Store) *FileJournal {
	return &FileJournal{store: st}
}

// Append validates and durably appends one journal entry.
func (j *FileJournal) Append(entry JournalEntry) error {
	if j.store == nil {
		return errors.New("execution journal has no store")
	}
	if !validStoredID(entry.ExecutionID) {
		return fmt.Errorf("invalid execution id %q", entry.ExecutionID)
	}
	if strings.TrimSpace(entry.Status) == "" {
		return errors.New("journal entry requires a status")
	}
	entry.Version = journalVersion
	j.mu.Lock()
	defer j.mu.Unlock()
	if err := j.store.AppendJSONLine(journalPath(entry.ExecutionID), entry); err != nil {
		return fmt.Errorf("append execution journal: %w", err)
	}
	return nil
}

// AppendBatch validates and durably appends multiple journal entries in a single
// file-open per execution ID, avoiding O(N) open/sync/close overhead on large purges.
func (j *FileJournal) AppendBatch(entries []JournalEntry) error {
	if len(entries) == 0 {
		return nil
	}
	if j.store == nil {
		return errors.New("execution journal has no store")
	}
	byExec := make(map[string][]JournalEntry)
	for _, entry := range entries {
		if !validStoredID(entry.ExecutionID) {
			return fmt.Errorf("invalid execution id %q", entry.ExecutionID)
		}
		if strings.TrimSpace(entry.Status) == "" {
			return errors.New("journal entry requires a status")
		}
		entry.Version = journalVersion
		byExec[entry.ExecutionID] = append(byExec[entry.ExecutionID], entry)
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	for execID, batch := range byExec {
		var buf bytes.Buffer
		for _, entry := range batch {
			data, err := json.Marshal(entry)
			if err != nil {
				return fmt.Errorf("encode execution journal entry: %w", err)
			}
			buf.Write(data)
			buf.WriteByte('\n')
		}
		if err := j.store.AppendRaw(journalPath(execID), buf.Bytes()); err != nil {
			return fmt.Errorf("append execution journal batch: %w", err)
		}
	}
	return nil
}

// Read returns all entries for one execution in write order.
func (j *FileJournal) Read(executionID string) ([]JournalEntry, error) {
	if !validStoredID(executionID) {
		return nil, fmt.Errorf("invalid execution id %q", executionID)
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.readLocked(executionID)
}

// List returns all journal entries across executions, ordered by timestamp.
func (j *FileJournal) List() ([]JournalEntry, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	names, err := j.store.ListFiles("executions")
	if err != nil {
		return nil, err
	}
	entries := make([]JournalEntry, 0)
	for _, name := range names {
		if !strings.HasSuffix(name, ".jsonl") {
			continue
		}
		executionID := strings.TrimSuffix(name, ".jsonl")
		executionEntries, err := j.readLocked(executionID)
		if err != nil {
			return nil, err
		}
		entries = append(entries, executionEntries...)
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Timestamp.Equal(entries[j].Timestamp) {
			return entries[i].ExecutionID < entries[j].ExecutionID
		}
		return entries[i].Timestamp.Before(entries[j].Timestamp)
	})
	return entries, nil
}

func (j *FileJournal) readLocked(executionID string) ([]JournalEntry, error) {
	path := journalPath(executionID)
	entries := make([]JournalEntry, 0)
	err := j.store.ReadJSONLines(path, func(line []byte) error {
		var entry JournalEntry
		if err := json.Unmarshal(line, &entry); err != nil {
			return fmt.Errorf("%w: execution %s journal line: %v", store.ErrCorrupt, executionID, err)
		}
		if entry.Version != journalVersion {
			return fmt.Errorf("unsupported journal version %d in execution %s", entry.Version, executionID)
		}
		if entry.ExecutionID != executionID {
			return fmt.Errorf("journal line belongs to %s, not %s", entry.ExecutionID, executionID)
		}
		entries = append(entries, entry)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return entries, nil
}

func journalPath(executionID string) string {
	return "executions/" + executionID + ".jsonl"
}

var _ ExecutionJournal = (*FileJournal)(nil)
