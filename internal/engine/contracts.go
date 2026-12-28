package engine

import (
	"context"
	"time"

	"kustos/internal/domain"
)

// FileSystem is the read-only filesystem port consumed by the scanner.
// Implementations must not follow reparse points and must report non-fatal
// problems as warnings.
type FileSystem interface {
	Walk(ctx context.Context, root string, visit func(domain.FileEntry) error) (domain.WalkResult, error)
	Stat(ctx context.Context, path string) (domain.FileEntry, error)
}

// Clock is injected so age conditions are deterministic in tests.
type Clock interface {
	Now() time.Time
}

// VolumeInfo is the minimum volume description needed by the engine.
type VolumeInfo struct {
	ID         string `json:"id"`
	MountPoint string `json:"mountPoint"`
	FileSystem string `json:"fileSystem,omitempty"`
	ReadOnly   bool   `json:"readOnly,omitempty"`
}

// Volume is the volume-discovery port.
type Volume interface {
	List(ctx context.Context) ([]VolumeInfo, error)
}

// Process is the running-application detection port used by plan preconditions.
type Process interface {
	Running(ctx context.Context, names []string) ([]string, error)
}

// ScanProgress is an intentionally small, batchable progress event.
type ScanProgress struct {
	Phase          string `json:"phase"`
	Current        string `json:"current,omitempty"`
	Files          int    `json:"files"`
	Dirs           int    `json:"dirs"`
	Bytes          int64  `json:"bytes"`
	CompletedRules int    `json:"completedRules,omitempty"`
	TotalRules     int    `json:"totalRules,omitempty"`
}

// ScanRequest describes a read-only discovery run.
type ScanRequest struct {
	PresetIDs []string `json:"presetIds"`
	// Progress may be nil. It is called at a throttled cadence by the scanner.
	Progress func(ScanProgress) `json:"-"`
}

// ScanSummary is the aggregate result of a discovery run.
type ScanSummary struct {
	Files      int      `json:"files"`
	Dirs       int      `json:"dirs"`
	Bytes      int64    `json:"bytes"`
	Candidates int      `json:"candidates"`
	Warnings   []string `json:"warnings,omitempty"`
}

// CandidateSink receives candidates as the scanner discovers them.
type CandidateSink func(domain.Candidate) error

// Scanner discovers cleanup candidates. Implementations must be read-only and
// must never follow reparse points outside the requested root.
type Scanner interface {
	Scan(ctx context.Context, request ScanRequest, sink CandidateSink) (ScanSummary, error)
}

// PlanRequest turns a scan selection into an immutable plan.
type PlanRequest struct {
	ScanID    string   `json:"scanId"`
	Selected  []string `json:"selected"`
	SkipStale bool     `json:"skipStale,omitempty"`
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
	Consume(ctx context.Context, token string) (planID string, err error)
}

// FileActions is the narrow mutation port used by the executor. It moves an
// already-validated item into Kustos quarantine or hands it to the Windows
// Recycle Bin. Permanent deletion is intentionally absent.
type FileActions interface {
	Move(ctx context.Context, source, destination string) error
	Recycle(ctx context.Context, source string) error
	// PermanentDelete removes an item without a trash/undo path. It is reserved
	// for explicitly confirmed quarantine cleanup, never normal plan execution.
	PermanentDelete(ctx context.Context, source string) error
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
