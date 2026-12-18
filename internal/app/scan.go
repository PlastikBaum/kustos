package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
)

const (
	defaultScanPageLimit = 100
	maxScanPageLimit     = 500
)

// ScanStatus is the lifecycle state of an application scan session.
type ScanStatus string

const (
	ScanStatusRunning   ScanStatus = "running"
	ScanStatusCompleted ScanStatus = "completed"
	ScanStatusCancelled ScanStatus = "cancelled"
	ScanStatusFailed    ScanStatus = "failed"
)

// ErrScanNotFound is returned for an unknown scan session ID.
var ErrScanNotFound = errors.New("scan session not found")

// ScanStartRequest asks the manager to start a read-only scan.
type ScanStartRequest struct {
	PresetIDs []string `json:"presetIds"`
}

// ScanStartResult identifies the started session. The scan itself continues
// asynchronously; poll GetPage for status and progress.
type ScanStartResult struct {
	ScanID string     `json:"scanId"`
	Status ScanStatus `json:"status"`
}

// ScanPageRequest asks for one bounded page of scan candidates.
type ScanPageRequest struct {
	ScanID string `json:"scanId"`
	Offset int    `json:"offset"`
	Limit  int    `json:"limit"`
}

// CandidateSummary aggregates the whole scan, independent of the current page.
type CandidateSummary struct {
	Candidates     int   `json:"candidates"`
	Bytes          int64 `json:"bytes"`
	FileCandidates int   `json:"fileCandidates"`
	TreeCandidates int   `json:"treeCandidates"`
	RiskSafe       int   `json:"riskSafe"`
	RiskCaution    int   `json:"riskCaution"`
	RiskDangerous  int   `json:"riskDangerous"`
	RiskProtected  int   `json:"riskProtected"`
}

// ScanSnapshot is the full copy-safe view used by the plan builder. It is not
// exposed through Wails; callers must page results instead of receiving this.
type ScanSnapshot struct {
	ScanID          string
	Status          ScanStatus
	PresetIDs       []string
	Candidates      []domain.Candidate
	Summary         engine.ScanSummary
	Progress        engine.ScanProgress
	PolicyVersions  []domain.PresetVersion
	PolicySignature string
	Error           string
}

// ScanListEntry is a bounded summary of one scan session for history views.
type ScanListEntry struct {
	ScanID           string                 `json:"scanId"`
	Status           ScanStatus             `json:"status"`
	Total            int                    `json:"total"`
	CandidateSummary CandidateSummary       `json:"candidateSummary"`
	PolicyVersions   []domain.PresetVersion `json:"policyVersions,omitempty"`
	PolicySignature  string                 `json:"policySignature,omitempty"`
	StartedAt        time.Time              `json:"startedAt"`
	CompletedAt      time.Time              `json:"completedAt,omitempty"`
	Error            string                 `json:"error,omitempty"`
}

// ScanPage is a bounded, copy-safe view of one scan session.
type ScanPage struct {
	ScanID           string                 `json:"scanId"`
	Status           ScanStatus             `json:"status"`
	Offset           int                    `json:"offset"`
	Limit            int                    `json:"limit"`
	Total            int                    `json:"total"`
	Candidates       []domain.Candidate     `json:"candidates"`
	CandidateSummary CandidateSummary       `json:"candidateSummary"`
	Summary          engine.ScanSummary     `json:"summary"`
	Progress         engine.ScanProgress    `json:"progress"`
	PolicyVersions   []domain.PresetVersion `json:"policyVersions,omitempty"`
	PolicySignature  string                 `json:"policySignature,omitempty"`
	Error            string                 `json:"error,omitempty"`
	StartedAt        time.Time              `json:"startedAt"`
	CompletedAt      time.Time              `json:"completedAt"`
}

type scanSession struct {
	id               string
	presetIDs        []string
	cancel           context.CancelFunc
	done             chan struct{}
	status           ScanStatus
	candidates       []domain.Candidate
	summary          engine.ScanSummary
	progress         engine.ScanProgress
	candidateSummary CandidateSummary
	policyVersions   []domain.PresetVersion
	policySignature  string
	err              string
	startedAt        time.Time
	completedAt      time.Time
}

// ScanManager owns read-only scan sessions. It never exposes a destructive
// operation. Candidate results are held in memory for this P0 iteration; a
// persistent store and streaming scanner sink will replace this later.
type ScanManager struct {
	scanner     engine.Scanner
	clock       engine.Clock
	idGenerator func() (string, error)

	mu              sync.RWMutex
	sessions        map[string]*scanSession
	policyVersions  []domain.PresetVersion
	policySignature string
	archive         scanArchive
}

// NewScanManager creates a manager around an injected Scanner and Clock.
// A nil clock uses wall time; a nil ID generator uses cryptographic random IDs.
func NewScanManager(scanner engine.Scanner, clock engine.Clock, idGenerator func() (string, error)) *ScanManager {
	if clock == nil {
		clock = systemClock{}
	}
	if idGenerator == nil {
		idGenerator = randomScanID
	}
	return &ScanManager{
		scanner:     scanner,
		clock:       clock,
		idGenerator: idGenerator,
		sessions:    make(map[string]*scanSession),
	}
}

// SetPolicyVersions records which resolved rule-set versions future scans use.
// It is copied at Start so each session keeps its own policy identity.
func (m *ScanManager) SetPolicyVersions(versions []domain.PresetVersion) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.policyVersions = append([]domain.PresetVersion(nil), versions...)
}

// SetScanner replaces the scanner used by future sessions. Existing sessions
// keep the scanner they started with.
func (m *ScanManager) SetScanner(scanner engine.Scanner) {
	if scanner == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.scanner = scanner
}

// SetScannerAndPolicy replaces the scanner and policy identity together so a
// new session cannot observe a mixed old/new policy.
func (m *ScanManager) SetScannerAndPolicy(scanner engine.Scanner, versions []domain.PresetVersion, signature string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if scanner != nil {
		m.scanner = scanner
	}
	m.policyVersions = append([]domain.PresetVersion(nil), versions...)
	m.policySignature = signature
}

// SetArchive attaches durable persistence for completed sessions.
func (m *ScanManager) SetArchive(archive scanArchive) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.archive = archive
}

// Restore imports terminal sessions from an archive. Extra sessions are
// rejected rather than silently replacing a live session with the same ID.
func (m *ScanManager) Restore(records []scanRecord) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, record := range records {
		if !validStoredID(record.ScanID) {
			return fmt.Errorf("invalid restored scan id %q", record.ScanID)
		}
		if _, exists := m.sessions[record.ScanID]; exists {
			return fmt.Errorf("duplicate restored scan id %s", record.ScanID)
		}
		m.sessions[record.ScanID] = restoreSession(record, m.clock)
	}
	return nil
}

// Start creates a session and runs the scanner asynchronously. The caller must
// poll GetPage or use Wait; no execution permission is created here.
func (m *ScanManager) Start(request ScanStartRequest) (ScanStartResult, error) {
	id, err := m.idGenerator()
	if err != nil {
		return ScanStartResult{}, err
	}
	ctx, cancel := context.WithCancel(context.Background())

	m.mu.Lock()
	if m.scanner == nil {
		m.mu.Unlock()
		cancel()
		return ScanStartResult{}, errors.New("scan manager has no scanner")
	}
	scanner := m.scanner
	session := &scanSession{
		id:              id,
		presetIDs:       append([]string(nil), request.PresetIDs...),
		cancel:          cancel,
		done:            make(chan struct{}),
		status:          ScanStatusRunning,
		policyVersions:  append([]domain.PresetVersion(nil), m.policyVersions...),
		policySignature: m.policySignature,
		startedAt:       m.clock.Now(),
	}
	m.sessions[id] = session
	m.mu.Unlock()

	go m.run(ctx, session, scanner)
	return ScanStartResult{ScanID: id, Status: ScanStatusRunning}, nil
}

func (m *ScanManager) run(ctx context.Context, session *scanSession, scanner engine.Scanner) {
	summary, err := scanner.Scan(ctx, engine.ScanRequest{
		PresetIDs: session.presetIDs,
		Progress: func(progress engine.ScanProgress) {
			m.mu.Lock()
			session.progress = progress
			m.mu.Unlock()
		},
	}, func(candidate domain.Candidate) error {
		m.mu.Lock()
		session.candidates = append(session.candidates, candidate)
		addToCandidateSummary(&session.candidateSummary, candidate)
		m.mu.Unlock()
		return nil
	})

	m.mu.Lock()
	session.summary = summary
	session.completedAt = m.clock.Now()
	switch {
	case ctx.Err() != nil || errors.Is(err, context.Canceled):
		session.status = ScanStatusCancelled
	case err != nil:
		session.status = ScanStatusFailed
		session.err = err.Error()
	default:
		session.status = ScanStatusCompleted
	}
	record := scanRecordFromSession(session)
	archive := m.archive
	m.mu.Unlock()

	if archive != nil {
		if saveErr := archive.Save(record); saveErr != nil {
			m.mu.Lock()
			session.summary.Warnings = append(session.summary.Warnings, fmt.Sprintf("scan session could not be saved: %v", saveErr))
			m.mu.Unlock()
		}
	}
	close(session.done)
}

// GetPage returns a bounded slice of a session. Unknown scans return
// ErrScanNotFound; negative offsets are rejected. A non-positive limit uses the
// default, and limits above the maximum are clamped.
func (m *ScanManager) GetPage(request ScanPageRequest) (ScanPage, error) {
	if request.Offset < 0 {
		return ScanPage{}, errors.New("scan page offset must not be negative")
	}
	limit := request.Limit
	if limit <= 0 {
		limit = defaultScanPageLimit
	}
	if limit > maxScanPageLimit {
		limit = maxScanPageLimit
	}

	m.mu.RLock()
	defer m.mu.RUnlock()
	session, ok := m.sessions[request.ScanID]
	if !ok {
		return ScanPage{}, ErrScanNotFound
	}

	start := request.Offset
	if start > len(session.candidates) {
		start = len(session.candidates)
	}
	end := start + limit
	if end > len(session.candidates) {
		end = len(session.candidates)
	}
	candidates := make([]domain.Candidate, 0, end-start)
	for _, candidate := range session.candidates[start:end] {
		candidates = append(candidates, cloneCandidate(candidate))
	}
	summary := session.summary
	summary.Warnings = append([]string(nil), session.summary.Warnings...)

	return ScanPage{
		ScanID:           session.id,
		Status:           session.status,
		Offset:           request.Offset,
		Limit:            limit,
		Total:            len(session.candidates),
		Candidates:       candidates,
		CandidateSummary: session.candidateSummary,
		Summary:          summary,
		Progress:         session.progress,
		PolicyVersions:   append([]domain.PresetVersion(nil), session.policyVersions...),
		PolicySignature:  session.policySignature,
		Error:            session.err,
		StartedAt:        session.startedAt,
		CompletedAt:      session.completedAt,
	}, nil
}

// Snapshot returns a full copy of a scan session for internal use by the plan
// builder. The result is never sent wholesale through Wails.
func (m *ScanManager) Snapshot(scanID string) (ScanSnapshot, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	session, ok := m.sessions[scanID]
	if !ok {
		return ScanSnapshot{}, ErrScanNotFound
	}
	candidates := make([]domain.Candidate, 0, len(session.candidates))
	for _, candidate := range session.candidates {
		candidates = append(candidates, cloneCandidate(candidate))
	}
	summary := session.summary
	summary.Warnings = append([]string(nil), session.summary.Warnings...)
	return ScanSnapshot{
		ScanID:          session.id,
		Status:          session.status,
		PresetIDs:       append([]string(nil), session.presetIDs...),
		Candidates:      candidates,
		Summary:         summary,
		Progress:        session.progress,
		PolicyVersions:  append([]domain.PresetVersion(nil), session.policyVersions...),
		PolicySignature: session.policySignature,
		Error:           session.err,
	}, nil
}

// List returns scan summaries newest first, including restored sessions.
func (m *ScanManager) List() []ScanListEntry {
	m.mu.RLock()
	defer m.mu.RUnlock()
	entries := make([]ScanListEntry, 0, len(m.sessions))
	for _, session := range m.sessions {
		entries = append(entries, ScanListEntry{
			ScanID:           session.id,
			Status:           session.status,
			Total:            len(session.candidates),
			CandidateSummary: session.candidateSummary,
			PolicyVersions:   append([]domain.PresetVersion(nil), session.policyVersions...),
			PolicySignature:  session.policySignature,
			StartedAt:        session.startedAt,
			CompletedAt:      session.completedAt,
			Error:            session.err,
		})
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].StartedAt.Equal(entries[j].StartedAt) {
			return entries[i].ScanID > entries[j].ScanID
		}
		return entries[i].StartedAt.After(entries[j].StartedAt)
	})
	return entries
}

// Cancel requests cancellation of a session. It is safe after completion.
func (m *ScanManager) Cancel(scanID string) error {
	m.mu.RLock()
	session, ok := m.sessions[scanID]
	m.mu.RUnlock()
	if !ok {
		return ErrScanNotFound
	}
	session.cancel()
	return nil
}

// Wait blocks until the session finishes or ctx is done. It does not turn a
// failed scan into an error; inspect GetPage.Status and GetPage.Error instead.
func (m *ScanManager) Wait(ctx context.Context, scanID string) error {
	m.mu.RLock()
	session, ok := m.sessions[scanID]
	m.mu.RUnlock()
	if !ok {
		return ErrScanNotFound
	}
	select {
	case <-session.done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func addToCandidateSummary(summary *CandidateSummary, candidate domain.Candidate) {
	summary.Candidates++
	summary.Bytes += candidate.Size
	if candidate.Scope == domain.ScopeTree {
		summary.TreeCandidates++
	} else {
		summary.FileCandidates++
	}
	switch candidate.Risk {
	case domain.RiskSafe:
		summary.RiskSafe++
	case domain.RiskCaution:
		summary.RiskCaution++
	case domain.RiskDangerous:
		summary.RiskDangerous++
	case domain.RiskProtected:
		summary.RiskProtected++
	}
}

func cloneCandidate(candidate domain.Candidate) domain.Candidate {
	cloned := candidate
	cloned.RuleIDs = append([]string(nil), candidate.RuleIDs...)
	cloned.Evidence = append([]string(nil), candidate.Evidence...)
	cloned.Requires.AppClosed = append([]string(nil), candidate.Requires.AppClosed...)
	return cloned
}

func randomScanID() (string, error) {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate scan id: %w", err)
	}
	return "scan_" + hex.EncodeToString(raw[:]), nil
}

type systemClock struct{}

func (systemClock) Now() time.Time {
	return time.Now()
}
