package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/paths"
	"kustos/internal/engine/protect"
)

var (
	// ErrPlanNotFound is returned when a plan ID is unknown.
	ErrPlanNotFound = errors.New("plan not found")
	// ErrPlanExists is returned when a plan ID is saved twice.
	ErrPlanExists = errors.New("plan already exists")
	// ErrPlanIntegrity is returned when a plan's content does not match its hash.
	ErrPlanIntegrity = errors.New("plan hash mismatch")
	// ErrPlanStale is returned when a plan was built under different effective
	// policy rules and can no longer be confirmed or executed.
	ErrPlanStale = errors.New("plan was built with a stale policy")
)

// PlanStore persists immutable plans.
type PlanStore interface {
	Save(plan domain.Plan) error
	Get(planID string) (domain.Plan, error)
	List() ([]domain.Plan, error)
	Delete(planID string) error
}

// MemoryPlanStore is a concurrency-safe in-memory PlanStore.
type MemoryPlanStore struct {
	mu    sync.RWMutex
	plans map[string]domain.Plan
}

// NewMemoryPlanStore creates an empty plan store.
func NewMemoryPlanStore() *MemoryPlanStore {
	return &MemoryPlanStore{plans: make(map[string]domain.Plan)}
}

// Save verifies the plan hash and stores a deep copy. Existing IDs are rejected.
func (s *MemoryPlanStore) Save(plan domain.Plan) error {
	if plan.ID == "" {
		return errors.New("plan id is required")
	}
	if plan.Hash == "" {
		return ErrPlanIntegrity
	}
	expected, err := PlanHash(plan)
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(plan.Hash), []byte(expected)) != 1 {
		return fmt.Errorf("%w: %s", ErrPlanIntegrity, plan.ID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.plans == nil {
		s.plans = make(map[string]domain.Plan)
	}
	if _, exists := s.plans[plan.ID]; exists {
		return fmt.Errorf("%w: %s", ErrPlanExists, plan.ID)
	}
	s.plans[plan.ID] = clonePlan(plan)
	return nil
}

// Get returns a deep copy and re-verifies the stored hash.
func (s *MemoryPlanStore) Get(planID string) (domain.Plan, error) {
	s.mu.RLock()
	plan, ok := s.plans[planID]
	s.mu.RUnlock()
	if !ok {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanNotFound, planID)
	}
	if err := verifyStoredPlan(plan); err != nil {
		return domain.Plan{}, err
	}
	return clonePlan(plan), nil
}

// List returns deep copies of all in-memory plans, sorted by creation time.
func (s *MemoryPlanStore) List() ([]domain.Plan, error) {
	s.mu.RLock()
	plans := make([]domain.Plan, 0, len(s.plans))
	for _, plan := range s.plans {
		plans = append(plans, clonePlan(plan))
	}
	s.mu.RUnlock()
	for _, plan := range plans {
		if err := verifyStoredPlan(plan); err != nil {
			return nil, err
		}
	}
	sort.Slice(plans, func(i, j int) bool { return plans[i].CreatedAt.After(plans[j].CreatedAt) })
	return plans, nil
}

// Delete removes a stored plan by ID. It is safe when the plan no longer exists.
func (s *MemoryPlanStore) Delete(planID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.plans, planID)
	return nil
}

func verifyStoredPlan(plan domain.Plan) error {
	if plan.ID == "" {
		return errors.New("plan id is required")
	}
	if plan.Hash == "" {
		return ErrPlanIntegrity
	}
	expected, err := PlanHash(plan)
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(plan.Hash), []byte(expected)) != 1 {
		return fmt.Errorf("%w: %s", ErrPlanIntegrity, plan.ID)
	}
	return nil
}

// PlanHash hashes canonical plan content, excluding the ID and the hash itself.
// Lists are normalized so equivalent plans produce the same hash.
func PlanHash(plan domain.Plan) (string, error) {
	input := planHashInput{
		ScanID:          plan.ScanID,
		PresetIDs:       append([]string(nil), plan.PresetIDs...),
		PolicyVersions:  append([]domain.PresetVersion(nil), plan.PolicyVersions...),
		PolicySignature: plan.PolicySignature,
		CreatedAt:       plan.CreatedAt.UTC(),
		Risk:            plan.Risk,
		RequiresRoot:    plan.RequiresRoot,
		Candidates:      make([]domain.Candidate, len(plan.Candidates)),
		Preconditions:   make([]domain.CandidatePrecondition, len(plan.Preconditions)),
		Warnings:        append([]string(nil), plan.Warnings...),
	}
	sort.Strings(input.PresetIDs)
	sort.Slice(input.PolicyVersions, func(i, j int) bool {
		if input.PolicyVersions[i].ID != input.PolicyVersions[j].ID {
			return input.PolicyVersions[i].ID < input.PolicyVersions[j].ID
		}
		return input.PolicyVersions[i].Version < input.PolicyVersions[j].Version
	})
	for index, candidate := range plan.Candidates {
		cloned := cloneCandidate(candidate)
		cloned.Modified = candidate.Modified.UTC()
		sort.Strings(cloned.RuleIDs)
		sort.Strings(cloned.Evidence)
		sort.Strings(cloned.Requires.AppClosed)
		input.Candidates[index] = cloned
	}
	sort.Slice(input.Candidates, func(i, j int) bool {
		return input.Candidates[i].ID < input.Candidates[j].ID
	})
	for index, precondition := range plan.Preconditions {
		cloned := precondition
		cloned.Modified = precondition.Modified.UTC()
		cloned.AppClosed = append([]string(nil), precondition.AppClosed...)
		cloned.RunningApps = append([]string(nil), precondition.RunningApps...)
		cloned.Warnings = append([]string(nil), precondition.Warnings...)
		sort.Strings(cloned.AppClosed)
		sort.Strings(cloned.RunningApps)
		sort.Strings(cloned.Warnings)
		input.Preconditions[index] = cloned
	}
	sort.Slice(input.Preconditions, func(i, j int) bool {
		return input.Preconditions[i].CandidateID < input.Preconditions[j].CandidateID
	})
	sort.Strings(input.Warnings)
	encoded, err := json.Marshal(input)
	if err != nil {
		return "", fmt.Errorf("encode plan hash input: %w", err)
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

type planHashInput struct {
	ScanID          string                         `json:"scanId"`
	PresetIDs       []string                       `json:"presetIds"`
	PolicyVersions  []domain.PresetVersion         `json:"policyVersions,omitempty"`
	PolicySignature string                         `json:"policySignature,omitempty"`
	CreatedAt       time.Time                      `json:"createdAt"`
	Risk            domain.Risk                    `json:"risk"`
	RequiresRoot    bool                           `json:"requiresRoot"`
	Candidates      []domain.Candidate             `json:"candidates"`
	Preconditions   []domain.CandidatePrecondition `json:"preconditions,omitempty"`
	Warnings        []string                       `json:"warnings,omitempty"`
}

// ScanSnapshotSource gives the planner a full copy of a completed scan.
type ScanSnapshotSource interface {
	Snapshot(scanID string) (ScanSnapshot, error)
}

// PlanEnvironment contains the read-only adapters used to freeze and re-check
// plan preconditions.
type PlanEnvironment struct {
	FS                 engine.FileSystem
	Process            engine.Process
	Protection         *protect.Policy
	ProtectionProvider func() *protect.Policy
	PolicySignature    func() string
}

// PlanManager builds immutable plans from a scan snapshot and selected IDs.
type PlanManager struct {
	scans       ScanSnapshotSource
	store       PlanStore
	clock       engine.Clock
	idGenerator func() (string, error)
	environment PlanEnvironment
}

// NewPlanManager creates a planner. A nil clock uses wall time; a nil ID
// generator uses random plan IDs. The environment is required at Build time.
func NewPlanManager(scans ScanSnapshotSource, store PlanStore, clock engine.Clock, idGenerator func() (string, error), environment PlanEnvironment) *PlanManager {
	if clock == nil {
		clock = systemClock{}
	}
	if idGenerator == nil {
		idGenerator = randomPlanID
	}
	return &PlanManager{
		scans:       scans,
		store:       store,
		clock:       clock,
		idGenerator: idGenerator,
		environment: environment,
	}
}

var _ engine.Planner = (*PlanManager)(nil)

// Build freezes selected candidates into a plan. It never modifies files.
func (m *PlanManager) Build(ctx context.Context, request engine.PlanRequest) (domain.Plan, error) {
	if err := ctx.Err(); err != nil {
		return domain.Plan{}, err
	}
	if request.ScanID == "" {
		return domain.Plan{}, errors.New("scanId is required")
	}
	if len(request.Selected) == 0 {
		return domain.Plan{}, errors.New("at least one candidate must be selected")
	}
	snapshot, err := m.scans.Snapshot(request.ScanID)
	if err != nil {
		return domain.Plan{}, err
	}
	if snapshot.Status != ScanStatusCompleted {
		return domain.Plan{}, fmt.Errorf("scan %s is %s, not completed", request.ScanID, snapshot.Status)
	}
	if m.environment.PolicySignature != nil && snapshot.PolicySignature != "" {
		if current := m.environment.PolicySignature(); current != "" && current != snapshot.PolicySignature {
			return domain.Plan{}, fmt.Errorf("%w: scan %s", ErrPlanStale, request.ScanID)
		}
	}

	byID := make(map[string]domain.Candidate, len(snapshot.Candidates))
	for _, candidate := range snapshot.Candidates {
		byID[candidate.ID] = candidate
	}
	selected := make([]domain.Candidate, 0, len(request.Selected))
	seen := make(map[string]bool, len(request.Selected))
	for _, candidateID := range request.Selected {
		if candidateID == "" {
			return domain.Plan{}, errors.New("selected candidate id must not be empty")
		}
		if seen[candidateID] {
			return domain.Plan{}, fmt.Errorf("duplicate selected candidate %q", candidateID)
		}
		seen[candidateID] = true
		candidate, ok := byID[candidateID]
		if !ok {
			return domain.Plan{}, fmt.Errorf("candidate %q was not found in scan %q", candidateID, request.ScanID)
		}
		if candidate.Protected {
			return domain.Plan{}, fmt.Errorf("candidate %q is protected and cannot be planned", candidateID)
		}
		selected = append(selected, cloneCandidate(candidate))
	}
	sort.Slice(selected, func(i, j int) bool { return selected[i].ID < selected[j].ID })
	if first, second, overlap := findOverlap(selected); overlap {
		return domain.Plan{}, fmt.Errorf("selected candidates %q and %q overlap", first, second)
	}
	kept, preconditions, warnings, err := m.freezePreconditions(ctx, selected, request.SkipStale)
	if err != nil {
		return domain.Plan{}, err
	}
	selected = kept

	plan := domain.Plan{
		ScanID:          snapshot.ScanID,
		PresetIDs:       planPresetIDs(snapshot),
		PolicyVersions:  append([]domain.PresetVersion(nil), snapshot.PolicyVersions...),
		PolicySignature: snapshot.PolicySignature,
		CreatedAt:       m.clock.Now(),
		Risk:            selected[0].Risk,
		Candidates:      selected,
		Preconditions:   preconditions,
		Warnings:        dedupeStrings(append(append([]string(nil), snapshot.Summary.Warnings...), warnings...)),
	}
	for _, candidate := range selected[1:] {
		plan.Risk = domain.HigherRisk(plan.Risk, candidate.Risk)
	}
	for _, candidate := range selected {
		if candidate.Requires.Elevation {
			plan.RequiresRoot = true
		}
	}

	id, err := m.idGenerator()
	if err != nil {
		return domain.Plan{}, err
	}
	plan.ID = id
	plan.Hash, err = PlanHash(plan)
	if err != nil {
		return domain.Plan{}, err
	}
	if err := m.store.Save(plan); err != nil {
		return domain.Plan{}, err
	}
	return clonePlan(plan), nil
}

func (m *PlanManager) freezePreconditions(ctx context.Context, selected []domain.Candidate, skipStale bool) ([]domain.Candidate, []domain.CandidatePrecondition, []string, error) {
	if m.environment.FS == nil {
		return nil, nil, nil, errors.New("plan manager requires a filesystem adapter")
	}
	if m.environment.Process == nil {
		return nil, nil, nil, errors.New("plan manager requires a process adapter")
	}
	protection := m.environment.Protection
	if m.environment.ProtectionProvider != nil {
		protection = m.environment.ProtectionProvider()
	}
	if protection == nil {
		return nil, nil, nil, errors.New("plan manager requires a protection policy")
	}

	// Pre-check protection and stat all candidates concurrently with a bounded
	// worker pool so large selections (tens of thousands of files) freeze in
	// seconds instead of blocking on sequential syscalls.
	type statOutcome struct {
		stat domain.FileEntry
		err  error
	}
	outcomes := make([]statOutcome, len(selected))
	for i, candidate := range selected {
		if protection.IsProtected(candidate.Path) {
			return nil, nil, nil, fmt.Errorf("candidate %q is in a protected path", candidate.ID)
		}
		_ = i
	}

	workers := runtime.NumCPU()
	if workers < 4 {
		workers = 4
	}
	if workers > 8 {
		workers = 8
	}
	if len(selected) < workers {
		workers = len(selected)
	}
	statCtx, cancelStat := context.WithCancel(ctx)
	defer cancelStat()
	jobs := make(chan int, workers*2)
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				if statCtx.Err() != nil {
					continue
				}
				st, err := m.environment.FS.Stat(statCtx, selected[idx].Path)
				outcomes[idx] = statOutcome{stat: st, err: err}
				if err != nil {
					cancelStat()
				}
			}
		}()
	}
	for i := range selected {
		if statCtx.Err() != nil {
			break
		}
		jobs <- i
	}
	close(jobs)
	wg.Wait()

	// Cache process checks by unique app-name list so we never shell out or
	// enumerate processes tens of thousands of times for identical rules.
	type procResult struct {
		running []string
		err     error
	}
	procCache := make(map[string]procResult)
	checkApps := func(apps []string) ([]string, error) {
		if len(apps) == 0 {
			return nil, nil
		}
		key := strings.Join(apps, "\x00")
		if cached, ok := procCache[key]; ok {
			return cached.running, cached.err
		}
		running, err := m.environment.Process.Running(ctx, apps)
		procCache[key] = procResult{running: running, err: err}
		return running, err
	}

	kept := make([]domain.Candidate, 0, len(selected))
	preconditions := make([]domain.CandidatePrecondition, 0, len(selected))
	warnings := make([]string, 0)
	skippedNames := make([]string, 0)
	seenFileIDs := make(map[string]string, len(selected))
	for i, candidate := range selected {
		if err := ctx.Err(); err != nil {
			return nil, nil, nil, err
		}
		if outcomes[i].err != nil {
			if skipStale {
				skippedNames = append(skippedNames, filepath.Base(candidate.Path))
				continue
			}
			return nil, nil, nil, fmt.Errorf("stat candidate %q: %w", candidate.ID, outcomes[i].err)
		}
		stat := outcomes[i].stat
		if stat.IsReparse {
			if skipStale {
				skippedNames = append(skippedNames, filepath.Base(candidate.Path))
				continue
			}
			return nil, nil, nil, fmt.Errorf("candidate %q is a reparse point", candidate.ID)
		}
		staleReason := ""
		switch candidate.Scope {
		case domain.ScopeTree:
			if !stat.IsDir {
				staleReason = fmt.Sprintf("tree candidate %q is no longer a directory", candidate.ID)
			}
		case domain.ScopeFile:
			if stat.IsDir {
				staleReason = fmt.Sprintf("file candidate %q is now a directory", candidate.ID)
			} else if stat.Size != candidate.Size || !stat.ModTime.Equal(candidate.Modified) {
				staleReason = fmt.Sprintf("candidate %q changed since the scan", candidate.ID)
			}
		default:
			return nil, nil, nil, fmt.Errorf("candidate %q has unknown scope %q", candidate.ID, candidate.Scope)
		}
		if staleReason == "" && !stat.ModTime.Equal(candidate.Modified) {
			staleReason = fmt.Sprintf("candidate %q modification time changed since the scan", candidate.ID)
		}
		if staleReason != "" {
			if skipStale {
				skippedNames = append(skippedNames, filepath.Base(candidate.Path))
				continue
			}
			return nil, nil, nil, errors.New(staleReason)
		}

		itemWarnings := make([]string, 0)
		if candidate.Scope == domain.ScopeFile && stat.FileID != "" {
			if previous, exists := seenFileIDs[stat.FileID]; exists {
				if skipStale {
					skippedNames = append(skippedNames, filepath.Base(candidate.Path))
					continue
				}
				return nil, nil, nil, fmt.Errorf("candidates %q and %q refer to the same file identity", previous, candidate.ID)
			}
			seenFileIDs[stat.FileID] = candidate.ID
		}
		if stat.FileID == "" {
			itemWarnings = append(itemWarnings, fmt.Sprintf("candidate %q: file identity unavailable", candidate.ID))
		}
		if candidate.Scope == domain.ScopeFile && stat.LinkCount > 1 {
			itemWarnings = append(itemWarnings, fmt.Sprintf("candidate %q: hard-linked file (%d links); space may not be reclaimed until all links are removed", candidate.ID, stat.LinkCount))
		}
		if candidate.Scope == domain.ScopeTree {
			itemWarnings = append(itemWarnings, fmt.Sprintf("candidate %q: tree root checked; hard links inside the tree are not fully validated", candidate.ID))
		}

		running, err := checkApps(candidate.Requires.AppClosed)
		if err != nil {
			itemWarnings = append(itemWarnings, fmt.Sprintf("candidate %q: process check failed: %v", candidate.ID, err))
		} else if len(running) > 0 {
			itemWarnings = append(itemWarnings, fmt.Sprintf("candidate %q: required applications are running: %s", candidate.ID, strings.Join(running, ", ")))
		}

		kept = append(kept, candidate)
		preconditions = append(preconditions, domain.CandidatePrecondition{
			CandidateID: candidate.ID,
			Path:        candidate.Path,
			FileID:      stat.FileID,
			Size:        stat.Size,
			Modified:    stat.ModTime,
			LinkCount:   stat.LinkCount,
			Elevation:   candidate.Requires.Elevation,
			AppClosed:   append([]string(nil), candidate.Requires.AppClosed...),
			RunningApps: append([]string(nil), running...),
			Warnings:    append([]string(nil), itemWarnings...),
		})
		warnings = append(warnings, itemWarnings...)
	}
	if len(skippedNames) > 0 {
		sample := skippedNames
		suffix := ""
		if len(sample) > 3 {
			suffix = fmt.Sprintf(" (+%d more)", len(sample)-3)
			sample = sample[:3]
		}
		warnings = append(warnings, fmt.Sprintf("Skipped %d active file(s) modified or removed since the scan: %s%s", len(skippedNames), strings.Join(sample, ", "), suffix))
	}
	if len(kept) == 0 {
		return nil, nil, nil, errors.New("all selected items changed or were removed by running apps since the scan — please re-scan")
	}
	sort.Slice(preconditions, func(i, j int) bool { return preconditions[i].CandidateID < preconditions[j].CandidateID })
	return kept, preconditions, dedupeStrings(warnings), nil
}

func findOverlap(candidates []domain.Candidate) (string, string, bool) {
	sep := string(os.PathSeparator)
	seenPaths := make(map[string]string, len(candidates))
	treeRoots := make(map[string]string)
	keys := make([]string, len(candidates))

	for i, c := range candidates {
		k := paths.Key(c.Path)
		keys[i] = k
		if prevID, exists := seenPaths[k]; exists {
			return prevID, c.ID, true
		}
		seenPaths[k] = c.ID
		if c.Scope == domain.ScopeTree {
			root := strings.TrimSuffix(k, sep)
			treeRoots[root] = c.ID
		}
	}

	if len(treeRoots) == 0 {
		return "", "", false
	}

	for i, c := range candidates {
		k := keys[i]
		for idx := strings.LastIndexByte(k, os.PathSeparator); idx > 0; idx = strings.LastIndexByte(k[:idx], os.PathSeparator) {
			if treeID, exists := treeRoots[k[:idx]]; exists && treeID != c.ID {
				return treeID, c.ID, true
			}
		}
	}
	return "", "", false
}

func dedupeStrings(items []string) []string {
	seen := make(map[string]bool, len(items))
	result := make([]string, 0, len(items))
	for _, item := range items {
		if item == "" || seen[item] {
			continue
		}
		seen[item] = true
		result = append(result, item)
	}
	sort.Strings(result)
	return result
}

func planPresetIDs(snapshot ScanSnapshot) []string {
	presetIDs := append([]string(nil), snapshot.PresetIDs...)
	if len(presetIDs) == 0 {
		for _, version := range snapshot.PolicyVersions {
			presetIDs = append(presetIDs, version.ID)
		}
	}
	seen := make(map[string]bool, len(presetIDs))
	result := make([]string, 0, len(presetIDs))
	for _, id := range presetIDs {
		if !seen[id] {
			seen[id] = true
			result = append(result, id)
		}
	}
	sort.Strings(result)
	return result
}

func clonePlan(plan domain.Plan) domain.Plan {
	cloned := plan
	cloned.PresetIDs = append([]string(nil), plan.PresetIDs...)
	cloned.PolicyVersions = append([]domain.PresetVersion(nil), plan.PolicyVersions...)
	cloned.Candidates = make([]domain.Candidate, len(plan.Candidates))
	for index, candidate := range plan.Candidates {
		cloned.Candidates[index] = cloneCandidate(candidate)
	}
	cloned.Preconditions = make([]domain.CandidatePrecondition, len(plan.Preconditions))
	for index, precondition := range plan.Preconditions {
		copied := precondition
		copied.AppClosed = append([]string(nil), precondition.AppClosed...)
		copied.RunningApps = append([]string(nil), precondition.RunningApps...)
		copied.Warnings = append([]string(nil), precondition.Warnings...)
		cloned.Preconditions[index] = copied
	}
	cloned.Warnings = append([]string(nil), plan.Warnings...)
	return cloned
}

func randomPlanID() (string, error) {
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate plan id: %w", err)
	}
	return "plan_" + hex.EncodeToString(raw[:]), nil
}
