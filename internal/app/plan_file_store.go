package app

import (
	"fmt"
	"sort"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/store"
)

const planFileVersion = 1

type planFile struct {
	Version int         `json:"version"`
	Plan    domain.Plan `json:"plan"`
}

// FilePlanStore persists immutable plans under plans/<planId>.json. It verifies
// plan hashes on every read and rejects plans built under a stale policy.
type FilePlanStore struct {
	store     *store.Store
	signature func() string
}

// NewFilePlanStore creates a durable plan store. signature may be nil for
// isolated tests, but production services pass the current policy signature.
func NewFilePlanStore(st *store.Store, signature func() string) *FilePlanStore {
	return &FilePlanStore{store: st, signature: signature}
}

// Save verifies the hash and policy signature, rejects duplicates and writes
// atomically.
func (s *FilePlanStore) Save(plan domain.Plan) error {
	if err := verifyStoredPlan(plan); err != nil {
		return err
	}
	if !validStoredID(plan.ID) {
		return fmt.Errorf("invalid plan id %q", plan.ID)
	}
	if s.signature != nil && plan.PolicySignature != s.signature() {
		return fmt.Errorf("%w: %s", ErrPlanStale, plan.ID)
	}
	var existing planFile
	found, err := s.store.ReadJSON(planPath(plan.ID), &existing)
	if err != nil {
		return err
	}
	if found {
		return fmt.Errorf("%w: %s", ErrPlanExists, plan.ID)
	}
	if err := s.store.WriteJSON(planPath(plan.ID), planFile{Version: planFileVersion, Plan: clonePlan(plan)}); err != nil {
		return fmt.Errorf("save plan %s: %w", plan.ID, err)
	}
	return nil
}

// Get loads and verifies one plan. Stale plans are not returned.
func (s *FilePlanStore) Get(planID string) (domain.Plan, error) {
	if !validStoredID(planID) {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanNotFound, planID)
	}
	var file planFile
	found, err := s.store.ReadJSON(planPath(planID), &file)
	if err != nil {
		return domain.Plan{}, err
	}
	if !found {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanNotFound, planID)
	}
	if file.Version != planFileVersion {
		return domain.Plan{}, fmt.Errorf("unsupported plan file version %d", file.Version)
	}
	if err := verifyStoredPlan(file.Plan); err != nil {
		return domain.Plan{}, err
	}
	if s.signature != nil && file.Plan.PolicySignature != s.signature() {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanStale, planID)
	}
	if file.Plan.ID != planID {
		return domain.Plan{}, fmt.Errorf("%w: %s", ErrPlanIntegrity, planID)
	}
	return clonePlan(file.Plan), nil
}

// List returns valid plans for the current policy, newest first. Stale plans
// remain on disk for a future history view but are intentionally not returned
// as executable/reviewable plans.
func (s *FilePlanStore) List() ([]domain.Plan, error) {
	names, err := s.store.ListFiles("plans")
	if err != nil {
		return nil, err
	}
	currentSignature := ""
	if s.signature != nil {
		currentSignature = s.signature()
	}
	plans := make([]domain.Plan, 0, len(names))
	for _, name := range names {
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		var file planFile
		found, err := s.store.ReadJSON("plans/"+name, &file)
		if err != nil {
			return nil, err
		}
		if !found || file.Version != planFileVersion {
			continue
		}
		if err := verifyStoredPlan(file.Plan); err != nil {
			return nil, err
		}
		if s.signature != nil && file.Plan.PolicySignature != currentSignature {
			continue
		}
		plans = append(plans, clonePlan(file.Plan))
	}
	sort.Slice(plans, func(i, j int) bool {
		if plans[i].CreatedAt.Equal(plans[j].CreatedAt) {
			return plans[i].ID > plans[j].ID
		}
		return plans[i].CreatedAt.After(plans[j].CreatedAt)
	})
	return plans, nil
}

// Delete removes a stored plan file from disk without touching execution journals
// or any user files.
func (s *FilePlanStore) Delete(planID string) error {
	if !validStoredID(planID) {
		return fmt.Errorf("%w: %s", ErrPlanNotFound, planID)
	}
	return s.store.Remove(planPath(planID))
}

func planPath(planID string) string {
	return "plans/" + planID + ".json"
}

func validStoredID(id string) bool {
	if id == "" || len(id) > 128 {
		return false
	}
	for _, char := range id {
		switch {
		case char >= 'a' && char <= 'z':
		case char >= 'A' && char <= 'Z':
		case char >= '0' && char <= '9':
		case char == '_' || char == '-':
		default:
			return false
		}
	}
	return true
}

var _ PlanStore = (*FilePlanStore)(nil)
