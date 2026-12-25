package app

import (
	"time"

	"kustos/internal/domain"
)

// PlanListEntry is a bounded plan summary for history views.
type PlanListEntry struct {
	ID              string      `json:"id"`
	Hash            string      `json:"hash"`
	ScanID          string      `json:"scanId"`
	CreatedAt       time.Time   `json:"createdAt"`
	Risk            domain.Risk `json:"risk"`
	RequiresRoot    bool        `json:"requiresRoot"`
	CandidateCount  int         `json:"candidateCount"`
	EstimatedBytes  int64       `json:"estimatedBytes"`
	PolicySignature string      `json:"policySignature,omitempty"`
}

// ListScans returns the current in-memory/restored scan sessions.
func (s *Service) ListScans() []ScanListEntry {
	return s.scans.List()
}

// DeleteScan removes a saved scan record from local history without touching user files.
func (s *Service) DeleteScan(scanID string) error {
	return s.scans.Delete(scanID)
}

// ListPlans returns valid plans for the current policy, newest first.
func (s *Service) ListPlans() ([]PlanListEntry, error) {
	plans, err := s.plans.List()
	if err != nil {
		return nil, err
	}
	entries := make([]PlanListEntry, 0, len(plans))
	for _, plan := range plans {
		entries = append(entries, planListEntry(plan))
	}
	return entries, nil
}

func planListEntry(plan domain.Plan) PlanListEntry {
	var bytes int64
	for _, candidate := range plan.Candidates {
		bytes += candidate.Size
	}
	return PlanListEntry{
		ID:              plan.ID,
		Hash:            plan.Hash,
		ScanID:          plan.ScanID,
		CreatedAt:       plan.CreatedAt,
		Risk:            plan.Risk,
		RequiresRoot:    plan.RequiresRoot,
		CandidateCount:  len(plan.Candidates),
		EstimatedBytes:  bytes,
		PolicySignature: plan.PolicySignature,
	}
}
