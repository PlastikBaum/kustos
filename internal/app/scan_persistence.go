package app

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/store"
)

const (
	scanFileVersion  = 1
	scanIndexVersion = 1
	scanIndexRelPath = "scans/index.json"
	maxRetainedScans = 30
)

type scanIndexFile struct {
	Version int             `json:"version"`
	Entries []ScanListEntry `json:"entries"`
}

type scanRecord struct {
	Version          int                    `json:"version"`
	ScanID           string                 `json:"scanId"`
	Status           ScanStatus             `json:"status"`
	PresetIDs        []string               `json:"presetIds,omitempty"`
	Candidates       []domain.Candidate     `json:"candidates,omitempty"`
	Summary          engine.ScanSummary     `json:"summary"`
	Progress         engine.ScanProgress    `json:"progress"`
	CandidateSummary CandidateSummary       `json:"candidateSummary"`
	PolicyVersions   []domain.PresetVersion `json:"policyVersions,omitempty"`
	PolicySignature  string                 `json:"policySignature,omitempty"`
	Error            string                 `json:"error,omitempty"`
	StartedAt        time.Time              `json:"startedAt"`
	CompletedAt      time.Time              `json:"completedAt,omitempty"`
}

type scanArchive interface {
	Save(record scanRecord) error
	Delete(scanID string) error
	LoadAll() ([]scanRecord, error)
	LoadIndex() ([]ScanListEntry, error)
	LoadOne(scanID string) (scanRecord, bool, error)
}

type fileScanArchive struct {
	store *store.Store
}

func newFileScanArchive(st *store.Store) *fileScanArchive {
	return &fileScanArchive{store: st}
}

func (a *fileScanArchive) Save(record scanRecord) error {
	if !validStoredID(record.ScanID) {
		return fmt.Errorf("invalid scan id %q", record.ScanID)
	}
	record.Version = scanFileVersion
	if err := a.store.WriteJSON(scanPath(record.ScanID), record); err != nil {
		return fmt.Errorf("save scan %s: %w", record.ScanID, err)
	}
	a.upsertIndexAndPrune(scanListEntryFromRecord(record))
	return nil
}

func scanListEntryFromRecord(record scanRecord) ScanListEntry {
	summary := record.CandidateSummary
	if summary.Candidates == 0 && len(record.Candidates) > 0 {
		for _, c := range record.Candidates {
			addToCandidateSummary(&summary, c)
		}
	}
	total := len(record.Candidates)
	if total == 0 {
		total = summary.Candidates
	}
	return ScanListEntry{
		ScanID:           record.ScanID,
		Status:           record.Status,
		Total:            total,
		CandidateSummary: summary,
		PolicyVersions:   append([]domain.PresetVersion(nil), record.PolicyVersions...),
		PolicySignature:  record.PolicySignature,
		StartedAt:        record.StartedAt,
		CompletedAt:      record.CompletedAt,
		Error:            record.Error,
	}
}

func sortScanListEntries(entries []ScanListEntry) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].StartedAt.Equal(entries[j].StartedAt) {
			return entries[i].ScanID > entries[j].ScanID
		}
		return entries[i].StartedAt.After(entries[j].StartedAt)
	})
}

func (a *fileScanArchive) upsertIndexAndPrune(entry ScanListEntry) {
	entries, err := a.LoadIndex()
	if err != nil {
		entries = nil
	}
	updated := false
	for i := range entries {
		if entries[i].ScanID == entry.ScanID {
			entries[i] = entry
			updated = true
			break
		}
	}
	if !updated {
		entries = append(entries, entry)
	}
	sortScanListEntries(entries)
	if len(entries) > maxRetainedScans {
		for _, old := range entries[maxRetainedScans:] {
			_ = os.Remove(filepath.Join(a.store.Dir(), "scans", old.ScanID+".json"))
		}
		entries = entries[:maxRetainedScans]
	}
	_ = a.store.WriteJSON(scanIndexRelPath, scanIndexFile{
		Version: scanIndexVersion,
		Entries: entries,
	})
}

func (a *fileScanArchive) Delete(scanID string) error {
	if !validStoredID(scanID) {
		return fmt.Errorf("invalid scan id %q", scanID)
	}
	path := filepath.Join(a.store.Dir(), "scans", scanID+".json")
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("delete scan %s: %w", scanID, err)
	}
	var idx scanIndexFile
	found, err := a.store.ReadJSON(scanIndexRelPath, &idx)
	if err == nil && found && idx.Version == scanIndexVersion {
		next := make([]ScanListEntry, 0, len(idx.Entries))
		for _, entry := range idx.Entries {
			if entry.ScanID != scanID {
				next = append(next, entry)
			}
		}
		if len(next) == 0 {
			_ = os.Remove(filepath.Join(a.store.Dir(), "scans", "index.json"))
		} else {
			_ = a.store.WriteJSON(scanIndexRelPath, scanIndexFile{
				Version: scanIndexVersion,
				Entries: next,
			})
		}
	}
	return nil
}

func (a *fileScanArchive) LoadOne(scanID string) (scanRecord, bool, error) {
	if !validStoredID(scanID) {
		return scanRecord{}, false, fmt.Errorf("invalid scan id %q", scanID)
	}
	var record scanRecord
	found, err := a.store.ReadJSON(scanPath(scanID), &record)
	if err != nil || !found {
		return scanRecord{}, found, err
	}
	if record.Version != scanFileVersion {
		return scanRecord{}, false, fmt.Errorf("unsupported scan file version %d", record.Version)
	}
	if !validStoredID(record.ScanID) {
		return scanRecord{}, false, fmt.Errorf("stored scan has invalid id %q", record.ScanID)
	}
	return cloneScanRecord(record), true, nil
}

func (a *fileScanArchive) LoadIndex() ([]ScanListEntry, error) {
	names, err := a.store.ListFiles("scans")
	if err != nil {
		return nil, err
	}
	scanCount := 0
	for _, name := range names {
		if strings.HasSuffix(name, ".json") && name != "index.json" {
			scanCount++
		}
	}
	if scanCount == 0 {
		return nil, nil
	}
	var idx scanIndexFile
	found, readErr := a.store.ReadJSON(scanIndexRelPath, &idx)
	if readErr == nil && found && idx.Version == scanIndexVersion && len(idx.Entries) == scanCount {
		sortScanListEntries(idx.Entries)
		return idx.Entries, nil
	}
	// Rebuild the lightweight index once from existing scan files.
	records, err := a.LoadAll()
	if err != nil {
		return nil, err
	}
	entries := make([]ScanListEntry, 0, len(records))
	for _, r := range records {
		entries = append(entries, scanListEntryFromRecord(r))
	}
	sortScanListEntries(entries)
	_ = a.store.WriteJSON(scanIndexRelPath, scanIndexFile{
		Version: scanIndexVersion,
		Entries: entries,
	})
	return entries, nil
}

func (a *fileScanArchive) LoadAll() ([]scanRecord, error) {
	names, err := a.store.ListFiles("scans")
	if err != nil {
		return nil, err
	}
	records := make([]scanRecord, 0, len(names))
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") || name == "index.json" {
			continue
		}
		var record scanRecord
		found, err := a.store.ReadJSON("scans/"+name, &record)
		if err != nil {
			return nil, err
		}
		if !found {
			continue
		}
		if record.Version != scanFileVersion {
			return nil, fmt.Errorf("unsupported scan file version %d", record.Version)
		}
		if !validStoredID(record.ScanID) {
			return nil, fmt.Errorf("stored scan has invalid id %q", record.ScanID)
		}
		records = append(records, cloneScanRecord(record))
	}
	sort.Slice(records, func(i, j int) bool {
		if records[i].StartedAt.Equal(records[j].StartedAt) {
			return records[i].ScanID > records[j].ScanID
		}
		return records[i].StartedAt.After(records[j].StartedAt)
	})
	return records, nil
}

func scanRecordFromSession(session *scanSession) scanRecord {
	record := scanRecord{
		Version:          scanFileVersion,
		ScanID:           session.id,
		Status:           session.status,
		PresetIDs:        append([]string(nil), session.presetIDs...),
		Candidates:       make([]domain.Candidate, len(session.candidates)),
		Summary:          session.summary,
		Progress:         session.progress,
		CandidateSummary: session.candidateSummary,
		PolicyVersions:   append([]domain.PresetVersion(nil), session.policyVersions...),
		PolicySignature:  session.policySignature,
		Error:            session.err,
		StartedAt:        session.startedAt,
		CompletedAt:      session.completedAt,
	}
	record.Summary.Warnings = append([]string(nil), session.summary.Warnings...)
	for index, candidate := range session.candidates {
		record.Candidates[index] = cloneCandidate(candidate)
	}
	return record
}

func restoreSession(record scanRecord, clock engine.Clock) *scanSession {
	status := record.Status
	errText := record.Error
	if status != ScanStatusCompleted && status != ScanStatusCancelled && status != ScanStatusFailed {
		status = ScanStatusFailed
		errText = "scan was interrupted before Kustos closed"
	}
	completedAt := record.CompletedAt
	if completedAt.IsZero() && status != ScanStatusRunning {
		completedAt = clock.Now()
	}
	session := &scanSession{
		id:              record.ScanID,
		presetIDs:       append([]string(nil), record.PresetIDs...),
		cancel:          func() {},
		done:            make(chan struct{}),
		status:          status,
		candidates:      make([]domain.Candidate, len(record.Candidates)),
		summary:         record.Summary,
		progress:        record.Progress,
		policyVersions:  append([]domain.PresetVersion(nil), record.PolicyVersions...),
		policySignature: record.PolicySignature,
		err:             errText,
		startedAt:       record.StartedAt,
		completedAt:     completedAt,
	}
	session.summary.Warnings = append([]string(nil), record.Summary.Warnings...)
	for index, candidate := range record.Candidates {
		session.candidates[index] = cloneCandidate(candidate)
		addToCandidateSummary(&session.candidateSummary, candidate)
	}
	close(session.done)
	return session
}

func cloneScanRecord(record scanRecord) scanRecord {
	cloned := record
	cloned.PresetIDs = append([]string(nil), record.PresetIDs...)
	cloned.Candidates = make([]domain.Candidate, len(record.Candidates))
	for index, candidate := range record.Candidates {
		cloned.Candidates[index] = cloneCandidate(candidate)
	}
	cloned.Summary.Warnings = append([]string(nil), record.Summary.Warnings...)
	cloned.PolicyVersions = append([]domain.PresetVersion(nil), record.PolicyVersions...)
	return cloned
}

func scanPath(scanID string) string {
	return "scans/" + scanID + ".json"
}

var _ scanArchive = (*fileScanArchive)(nil)
