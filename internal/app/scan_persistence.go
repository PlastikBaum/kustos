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
	maxRetainedScans = 30
)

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
	LoadAll() ([]scanRecord, error)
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
	a.pruneOldScans()
	return nil
}

func (a *fileScanArchive) pruneOldScans() {
	records, err := a.LoadAll()
	if err != nil || len(records) <= maxRetainedScans {
		return
	}
	for _, old := range records[maxRetainedScans:] {
		_ = os.Remove(filepath.Join(a.store.Dir(), "scans", old.ScanID+".json"))
	}
}

func (a *fileScanArchive) LoadAll() ([]scanRecord, error) {
	names, err := a.store.ListFiles("scans")
	if err != nil {
		return nil, err
	}
	records := make([]scanRecord, 0, len(names))
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") {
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
