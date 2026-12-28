package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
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

// ScanPageRequest asks for one bounded, optionally filtered and sorted page of
// scan candidates.
type ScanPageRequest struct {
	ScanID   string `json:"scanId"`
	Offset   int    `json:"offset"`
	Limit    int    `json:"limit"`
	Query    string `json:"query,omitempty"`
	Domain   string `json:"domain,omitempty"`
	Risk     string `json:"risk,omitempty"`
	RuleID   string `json:"ruleId,omitempty"`
	MinBytes int64  `json:"minBytes,omitempty"`
	SortBy   string `json:"sortBy,omitempty"`
}

// ScanSelectRequest resolves matching candidate IDs across an entire scan
// session so the UI can batch-select by domain, rule, or risk across all pages.
type ScanSelectRequest struct {
	ScanID   string `json:"scanId"`
	Domain   string `json:"domain,omitempty"`
	RuleID   string `json:"ruleId,omitempty"`
	Risk     string `json:"risk,omitempty"`
	Query    string `json:"query,omitempty"`
	MinBytes int64  `json:"minBytes,omitempty"`
}

// ScanSelectResult returns matching candidate IDs and aggregate byte total.
type ScanSelectResult struct {
	IDs   []string `json:"ids"`
	Count int      `json:"count"`
	Bytes int64    `json:"bytes"`
}

// RuleBreakdown summarises matched candidates and bytes for one rule across the
// entire scan.
type RuleBreakdown struct {
	RuleID     string      `json:"ruleId"`
	Domain     string      `json:"domain"`
	Candidates int         `json:"candidates"`
	Bytes      int64       `json:"bytes"`
	Risk       domain.Risk `json:"risk"`
}

// ScanBreakdown describes what a scan's candidates consist of across the whole
// session, independent of pagination or active filters.
type ScanBreakdown struct {
	ByRule             []RuleBreakdown `json:"byRule,omitempty"`
	RiskSafeBytes      int64           `json:"riskSafeBytes"`
	RiskCautionBytes   int64           `json:"riskCautionBytes"`
	RiskDangerousBytes int64           `json:"riskDangerousBytes"`
	RiskProtectedBytes int64           `json:"riskProtectedBytes"`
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
	Breakdown        ScanBreakdown          `json:"breakdown"`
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

// ScanProgressEvent is streamed to desktop hosts during and at the end of a scan.
type ScanProgressEvent struct {
	ScanID         string     `json:"scanId"`
	Status         ScanStatus `json:"status"`
	Files          int        `json:"files"`
	Dirs           int        `json:"dirs"`
	Bytes          int64      `json:"bytes"`
	Candidates     int        `json:"candidates"`
	CompletedRules int        `json:"completedRules,omitempty"`
	TotalRules     int        `json:"totalRules,omitempty"`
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
	indexed         map[string]ScanListEntry
	policyVersions  []domain.PresetVersion
	policySignature string
	archive         scanArchive
	restoreOnce     sync.Once
	restoreLoader   func()
	progressHook    func(ScanProgressEvent)
}

// SetLazyRestore registers a one-time restore loader that runs automatically
// before the first read (List/GetPage/Snapshot) and may also be pre-warmed in
// a background goroutine so startup stays instant.
func (m *ScanManager) SetLazyRestore(loader func()) {
	m.restoreLoader = loader
}

func (m *ScanManager) ensureRestored() {
	if m.restoreLoader != nil {
		m.restoreOnce.Do(m.restoreLoader)
	}
}

// SetProgressHook registers an optional callback invoked on throttled scan
// progress and on terminal completion/cancellation/failure.
func (m *ScanManager) SetProgressHook(fn func(ScanProgressEvent)) {
	m.mu.Lock()
	m.progressHook = fn
	m.mu.Unlock()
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
		indexed:     make(map[string]ScanListEntry),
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

// RestoreIndex imports lightweight scan summaries without loading full
// candidate arrays into memory. Individual scans are loaded on demand when
// opened via GetPage, SelectCandidates, or Snapshot.
func (m *ScanManager) RestoreIndex(entries []ScanListEntry) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.indexed == nil {
		m.indexed = make(map[string]ScanListEntry, len(entries))
	}
	for _, entry := range entries {
		if !validStoredID(entry.ScanID) {
			continue
		}
		if _, live := m.sessions[entry.ScanID]; live {
			continue
		}
		m.indexed[entry.ScanID] = entry
	}
}

func (m *ScanManager) ensureSessionLoaded(scanID string) error {
	m.ensureRestored()
	m.mu.RLock()
	_, loaded := m.sessions[scanID]
	archive := m.archive
	m.mu.RUnlock()
	if loaded {
		return nil
	}
	if archive == nil {
		return ErrScanNotFound
	}
	record, found, err := archive.LoadOne(scanID)
	if err != nil {
		return err
	}
	if !found {
		return ErrScanNotFound
	}
	session := restoreSession(record, m.clock)
	m.mu.Lock()
	if _, exists := m.sessions[scanID]; !exists {
		m.sessions[scanID] = session
	}
	delete(m.indexed, scanID)
	m.mu.Unlock()
	return nil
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
	m.mu.RLock()
	hook := m.progressHook
	m.mu.RUnlock()

	var lastEmit time.Time
	summary, err := scanner.Scan(ctx, engine.ScanRequest{
		PresetIDs: session.presetIDs,
		Progress: func(progress engine.ScanProgress) {
			m.mu.Lock()
			session.progress = progress
			candCount := len(session.candidates)
			m.mu.Unlock()
			if hook != nil && time.Since(lastEmit) >= 150*time.Millisecond {
				lastEmit = time.Now()
				hook(ScanProgressEvent{
					ScanID:         session.id,
					Status:         ScanStatusRunning,
					Files:          progress.Files,
					Dirs:           progress.Dirs,
					Bytes:          progress.Bytes,
					Candidates:     candCount,
					CompletedRules: progress.CompletedRules,
					TotalRules:     progress.TotalRules,
				})
			}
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
	finalStatus := session.status
	finalFiles := session.summary.Files
	finalDirs := session.summary.Dirs
	finalBytes := session.summary.Bytes
	finalCands := len(session.candidates)
	finalTotalRules := session.progress.TotalRules
	m.mu.Unlock()

	if archive != nil {
		if saveErr := archive.Save(record); saveErr != nil {
			m.mu.Lock()
			session.summary.Warnings = append(session.summary.Warnings, fmt.Sprintf("scan session could not be saved: %v", saveErr))
			m.mu.Unlock()
		}
	}
	close(session.done)

	if hook != nil {
		hook(ScanProgressEvent{
			ScanID:         session.id,
			Status:         finalStatus,
			Files:          finalFiles,
			Dirs:           finalDirs,
			Bytes:          finalBytes,
			Candidates:     finalCands,
			CompletedRules: finalTotalRules,
			TotalRules:     finalTotalRules,
		})
	}
}

// GetPage returns a bounded slice of a session. Unknown scans return
// ErrScanNotFound; negative offsets are rejected. A non-positive limit uses the
// default, and limits above the maximum are clamped.
func (m *ScanManager) GetPage(request ScanPageRequest) (ScanPage, error) {
	if request.Offset < 0 {
		return ScanPage{}, errors.New("scan page offset must not be negative")
	}
	if err := m.ensureSessionLoaded(request.ScanID); err != nil {
		return ScanPage{}, err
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

	filtered := filterAndSortCandidates(session.candidates, request)
	start := request.Offset
	if start > len(filtered) {
		start = len(filtered)
	}
	end := start + limit
	if end > len(filtered) {
		end = len(filtered)
	}
	candidates := make([]domain.Candidate, 0, end-start)
	for _, candidate := range filtered[start:end] {
		candidates = append(candidates, cloneCandidate(candidate))
	}
	summary := session.summary
	summary.Warnings = append([]string(nil), session.summary.Warnings...)

	return ScanPage{
		ScanID:           session.id,
		Status:           session.status,
		Offset:           request.Offset,
		Limit:            limit,
		Total:            len(filtered),
		Candidates:       candidates,
		CandidateSummary: session.candidateSummary,
		Breakdown:        computeScanBreakdown(session.candidates),
		Summary:          summary,
		Progress:         session.progress,
		PolicyVersions:   append([]domain.PresetVersion(nil), session.policyVersions...),
		PolicySignature:  session.policySignature,
		Error:            session.err,
		StartedAt:        session.startedAt,
		CompletedAt:      session.completedAt,
	}, nil
}

// SelectCandidates returns all candidate IDs matching the requested domain,
// rule, risk, size, or query filters across the entire scan session.
func (m *ScanManager) SelectCandidates(request ScanSelectRequest) (ScanSelectResult, error) {
	if err := m.ensureSessionLoaded(request.ScanID); err != nil {
		return ScanSelectResult{}, err
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	session, ok := m.sessions[request.ScanID]
	if !ok {
		return ScanSelectResult{}, ErrScanNotFound
	}
	matched := filterAndSortCandidates(session.candidates, ScanPageRequest{
		ScanID:   request.ScanID,
		Query:    request.Query,
		Domain:   request.Domain,
		Risk:     request.Risk,
		RuleID:   request.RuleID,
		MinBytes: request.MinBytes,
	})
	ids := make([]string, 0, len(matched))
	var totalBytes int64
	for _, c := range matched {
		ids = append(ids, c.ID)
		totalBytes += c.Size
	}
	return ScanSelectResult{
		IDs:   ids,
		Count: len(ids),
		Bytes: totalBytes,
	}, nil
}

// Snapshot returns a full copy of a scan session for internal use by the plan
// builder. The result is never sent wholesale through Wails.
func (m *ScanManager) Snapshot(scanID string) (ScanSnapshot, error) {
	if err := m.ensureSessionLoaded(scanID); err != nil {
		return ScanSnapshot{}, err
	}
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

// RemoveCandidates removes already-cleaned candidate IDs from a scan session,
// recomputes its candidate summary, and updates the persisted archive so
// neither the UI nor subsequent quick-clean calls see stale entries.
func (m *ScanManager) RemoveCandidates(scanID string, ids []string) {
	if strings.TrimSpace(scanID) == "" || len(ids) == 0 {
		return
	}
	if err := m.ensureSessionLoaded(scanID); err != nil {
		return
	}
	removeSet := make(map[string]bool, len(ids))
	for _, id := range ids {
		if id != "" {
			removeSet[id] = true
		}
	}
	if len(removeSet) == 0 {
		return
	}

	m.mu.Lock()
	session, ok := m.sessions[scanID]
	if !ok {
		m.mu.Unlock()
		return
	}
	remaining := make([]domain.Candidate, 0, len(session.candidates))
	var nextSummary CandidateSummary
	changed := false
	for _, c := range session.candidates {
		if removeSet[c.ID] {
			changed = true
			continue
		}
		remaining = append(remaining, c)
		addToCandidateSummary(&nextSummary, c)
	}
	if !changed {
		m.mu.Unlock()
		return
	}
	session.candidates = remaining
	session.candidateSummary = nextSummary
	record := scanRecordFromSession(session)
	archive := m.archive
	m.mu.Unlock()

	if archive != nil {
		_ = archive.Save(record)
	}
}

// List returns scan summaries newest first, including indexed/restored sessions.
func (m *ScanManager) List() []ScanListEntry {
	m.ensureRestored()
	m.mu.RLock()
	defer m.mu.RUnlock()
	entries := make([]ScanListEntry, 0, len(m.sessions)+len(m.indexed))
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
	for id, entry := range m.indexed {
		if _, live := m.sessions[id]; live {
			continue
		}
		entries = append(entries, entry)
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

// Delete removes a stored scan session from memory, index, and disk without
// touching any scanned files or execution journals.
func (m *ScanManager) Delete(scanID string) error {
	if !validStoredID(scanID) {
		return fmt.Errorf("invalid scan id %q", scanID)
	}
	m.mu.Lock()
	session, hasSession := m.sessions[scanID]
	delete(m.sessions, scanID)
	delete(m.indexed, scanID)
	archive := m.archive
	m.mu.Unlock()

	if hasSession && session != nil && session.cancel != nil {
		session.cancel()
	}
	if archive != nil {
		return archive.Delete(scanID)
	}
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

// RuleDomain maps a rule ID to its high-level cleanup domain.
func RuleDomain(ruleID string) string {
	lower := strings.ToLower(strings.TrimSpace(ruleID))
	switch {
	case strings.HasPrefix(lower, "core.browser"):
		return "browsers"
	case strings.HasPrefix(lower, "core."):
		return "system"
	case strings.HasPrefix(lower, "dev."):
		return "developer"
	case strings.HasPrefix(lower, "office."):
		return "office"
	case strings.HasPrefix(lower, "custom.") || strings.HasPrefix(lower, "user."):
		return "custom"
	default:
		return "other"
	}
}

func candidateMatchesDomain(c domain.Candidate, target string) bool {
	if len(c.RuleIDs) == 0 {
		return target == "other"
	}
	for _, id := range c.RuleIDs {
		if RuleDomain(id) == target {
			return true
		}
	}
	return false
}

func filterAndSortCandidates(all []domain.Candidate, req ScanPageRequest) []domain.Candidate {
	query := strings.ToLower(strings.TrimSpace(req.Query))
	domainFilter := strings.ToLower(strings.TrimSpace(req.Domain))
	if domainFilter == "all" {
		domainFilter = ""
	}
	risk := strings.TrimSpace(req.Risk)
	if risk == "all" {
		risk = ""
	}
	ruleID := strings.TrimSpace(req.RuleID)
	if ruleID == "all" {
		ruleID = ""
	}
	needsFilter := query != "" || domainFilter != "" || risk != "" || ruleID != "" || req.MinBytes > 0

	var out []domain.Candidate
	if !needsFilter && (req.SortBy == "" || req.SortBy == "default") {
		return all
	}
	if !needsFilter {
		out = append([]domain.Candidate(nil), all...)
	} else {
		out = make([]domain.Candidate, 0, len(all))
		for _, c := range all {
			if domainFilter != "" && !candidateMatchesDomain(c, domainFilter) {
				continue
			}
			if risk != "" && string(c.Risk) != risk {
				continue
			}
			if req.MinBytes > 0 && c.Size < req.MinBytes {
				continue
			}
			if ruleID != "" && !containsString(c.RuleIDs, ruleID) {
				continue
			}
			if query != "" {
				matched := strings.Contains(strings.ToLower(c.Path), query)
				if !matched {
					for _, id := range c.RuleIDs {
						if strings.Contains(strings.ToLower(id), query) {
							matched = true
							break
						}
					}
				}
				if !matched {
					continue
				}
			}
			out = append(out, c)
		}
	}

	switch req.SortBy {
	case "size-desc":
		sort.SliceStable(out, func(i, j int) bool { return out[i].Size > out[j].Size })
	case "size-asc":
		sort.SliceStable(out, func(i, j int) bool { return out[i].Size < out[j].Size })
	case "path-asc":
		sort.SliceStable(out, func(i, j int) bool {
			return strings.ToLower(out[i].Path) < strings.ToLower(out[j].Path)
		})
	}
	return out
}

func containsString(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func riskRank(r domain.Risk) int {
	switch r {
	case domain.RiskSafe:
		return 1
	case domain.RiskCaution:
		return 2
	case domain.RiskDangerous:
		return 3
	case domain.RiskProtected:
		return 4
	default:
		return 0
	}
}

func computeScanBreakdown(all []domain.Candidate) ScanBreakdown {
	var breakdown ScanBreakdown
	byRule := make(map[string]*RuleBreakdown)

	for _, c := range all {
		switch c.Risk {
		case domain.RiskSafe:
			breakdown.RiskSafeBytes += c.Size
		case domain.RiskCaution:
			breakdown.RiskCautionBytes += c.Size
		case domain.RiskDangerous:
			breakdown.RiskDangerousBytes += c.Size
		case domain.RiskProtected:
			breakdown.RiskProtectedBytes += c.Size
		}

		primaryRule := "unclassified"
		if len(c.RuleIDs) > 0 && c.RuleIDs[0] != "" {
			primaryRule = c.RuleIDs[0]
		}
		entry, ok := byRule[primaryRule]
		if !ok {
			entry = &RuleBreakdown{RuleID: primaryRule, Domain: RuleDomain(primaryRule), Risk: c.Risk}
			byRule[primaryRule] = entry
		}
		entry.Candidates++
		entry.Bytes += c.Size
		if riskRank(c.Risk) > riskRank(entry.Risk) {
			entry.Risk = c.Risk
		}
	}

	if len(byRule) > 0 {
		breakdown.ByRule = make([]RuleBreakdown, 0, len(byRule))
		for _, entry := range byRule {
			breakdown.ByRule = append(breakdown.ByRule, *entry)
		}
		sort.Slice(breakdown.ByRule, func(i, j int) bool {
			if breakdown.ByRule[i].Bytes != breakdown.ByRule[j].Bytes {
				return breakdown.ByRule[i].Bytes > breakdown.ByRule[j].Bytes
			}
			return breakdown.ByRule[i].RuleID < breakdown.ByRule[j].RuleID
		})
	}
	return breakdown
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
