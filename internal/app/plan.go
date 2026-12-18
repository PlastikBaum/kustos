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
	"sort"
	"sync"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
)

var (
	// ErrPlanNotFound is returned when a plan ID is unknown.
	ErrPlanNotFound = errors.New("plan not found")
	// ErrPlanExists is returned when a plan ID is saved twice.
	ErrPlanExists = errors.New("plan already exists")
	// ErrPlanIntegrity is returned when a plan's content does not match its hash.
	ErrPlanIntegrity = errors.New("plan hash mismatch")
)

// PlanStore persists immutable plans. This first implementation is in memory.
type PlanStore interface {
	Save(plan domain.Plan) error
	Get(planID string) (domain.Plan, error)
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
	expected, err := PlanHash(plan)
	if err != nil {
		return domain.Plan{}, err
	}
	if subtle.ConstantTimeCompare([]byte(plan.Hash), []byte(expected)) != 1 {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanIntegrity, plan.ID)
	}
	return clonePlan(plan), nil
}

// PlanHash hashes canonical plan content, excluding the ID and the hash itself.
// Lists are normalized so equivalent plans produce the same hash.
func PlanHash(plan domain.Plan) (string, error) {
	input := planHashInput{
		ScanID:         plan.ScanID,
		PresetIDs:      append([]string(nil), plan.PresetIDs...),
		PolicyVersions: append([]domain.PresetVersion(nil), plan.PolicyVersions...),
		CreatedAt:      plan.CreatedAt.UTC(),
		Risk:           plan.Risk,
		RequiresRoot:   plan.RequiresRoot,
		Candidates:     make([]domain.Candidate, len(plan.Candidates)),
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
	encoded, err := json.Marshal(input)
	if err != nil {
		return "", fmt.Errorf("encode plan hash input: %w", err)
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

type planHashInput struct {
	ScanID         string                 `json:"scanId"`
	PresetIDs      []string               `json:"presetIds"`
	PolicyVersions []domain.PresetVersion `json:"policyVersions,omitempty"`
	CreatedAt      time.Time              `json:"createdAt"`
	Risk           domain.Risk            `json:"risk"`
	RequiresRoot   bool                   `json:"requiresRoot"`
	Candidates     []domain.Candidate     `json:"candidates"`
}

// ScanSnapshotSource gives the planner a full copy of a completed scan.
type ScanSnapshotSource interface {
	Snapshot(scanID string) (ScanSnapshot, error)
}

// PlanManager builds immutable plans from a scan snapshot and selected IDs.
type PlanManager struct {
	scans       ScanSnapshotSource
	store       PlanStore
	clock       engine.Clock
	idGenerator func() (string, error)
}

// NewPlanManager creates a planner. A nil clock uses wall time; a nil ID
// generator uses random plan IDs.
func NewPlanManager(scans ScanSnapshotSource, store PlanStore, clock engine.Clock, idGenerator func() (string, error)) *PlanManager {
	if clock == nil {
		clock = systemClock{}
	}
	if idGenerator == nil {
		idGenerator = randomPlanID
	}
	return &PlanManager{scans: scans, store: store, clock: clock, idGenerator: idGenerator}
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

	plan := domain.Plan{
		ScanID:         snapshot.ScanID,
		PresetIDs:      planPresetIDs(snapshot),
		PolicyVersions: append([]domain.PresetVersion(nil), snapshot.PolicyVersions...),
		CreatedAt:      m.clock.Now(),
		Risk:           selected[0].Risk,
		Candidates:     selected,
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
	return cloned
}

func randomPlanID() (string, error) {
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate plan id: %w", err)
	}
	return "plan_" + hex.EncodeToString(raw[:]), nil
}
