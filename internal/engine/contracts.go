package engine

import (
	"context"

	"kustos/internal/domain"
)

// ScanRequest describes a read-only discovery run.
type ScanRequest struct {
	Root      string   `json:"root"`
	PresetIDs []string `json:"presetIds"`
}

// ScanSummary is the aggregate result of a discovery run.
type ScanSummary struct {
	Files    int      `json:"files"`
	Dirs     int      `json:"dirs"`
	Bytes    int64    `json:"bytes"`
	Warnings []string `json:"warnings,omitempty"`
}

// CandidateSink receives candidates as the scanner discovers them.
type CandidateSink func(domain.Candidate) error

// Scanner discovers cleanup candidates. Implementations must be read-only and
// must never follow reparse points outside the requested root.
type Scanner interface {
	Scan(ctx context.Context, request ScanRequest, sink CandidateSink) (ScanSummary, error)
}

// PlanRequest turns a user's selection into an immutable plan.
type PlanRequest struct {
	ScanID     string   `json:"scanId"`
	Selected   []string `json:"selected"`
	RulePackID string   `json:"rulePackId"`
}

// Planner builds an immutable plan; it must not perform file actions.
type Planner interface {
	Build(ctx context.Context, request PlanRequest) (domain.Plan, error)
}

// Authorizer creates an explicit confirmation challenge and validates the
// user's answer. The resulting token is single-use and bound to the plan.
type Authorizer interface {
	Challenge(ctx context.Context, planID string) (string, error)
	Confirm(ctx context.Context, planID, answer string) (string, error)
}

// ExecutionProgress is an intentionally small, batchable progress event.
type ExecutionProgress struct {
	Processed int    `json:"processed"`
	Total     int    `json:"total"`
	Current   string `json:"current,omitempty"`
	Message   string `json:"message,omitempty"`
}

// Executor runs only a confirmed plan. It must journal before acting and
// re-validate each item immediately before the file operation.
type Executor interface {
	Execute(ctx context.Context, plan domain.Plan, token string, progress func(ExecutionProgress)) error
}
