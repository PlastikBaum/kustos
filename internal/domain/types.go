// Package domain contains Kustos' pure domain types.
// It must not import UI, Wails, or OS-specific packages.
package domain

import "time"

// Risk is the risk level attached to a cleanup rule.
type Risk string

const (
	RiskSafe      Risk = "safe"
	RiskCaution   Risk = "caution"
	RiskDangerous Risk = "dangerous"
	RiskProtected Risk = "protected"
)

// Valid reports whether r is a known risk level.
func (r Risk) Valid() bool {
	switch r {
	case RiskSafe, RiskCaution, RiskDangerous, RiskProtected:
		return true
	default:
		return false
	}
}

// RuleOverride is an explicit user override for one rule in one preset.
// Risk may only be raised: lowering risk would reduce the friction required
// for a destructive action and must be done by editing or forking the preset.
type RuleOverride struct {
	PresetID string `json:"presetId"`
	RuleID   string `json:"ruleId"`
	Enabled  *bool  `json:"enabled,omitempty"`
	Risk     *Risk  `json:"risk,omitempty"`
}

// Scope describes what a rule matches.
type Scope string

const (
	// ScopeFile matches files.
	ScopeFile Scope = "file"
	// ScopeTree matches directories and their subtrees.
	ScopeTree Scope = "tree"
)

// Valid reports whether s is a known scope.
func (s Scope) Valid() bool {
	return s == ScopeFile || s == ScopeTree
}

// Action is the action suggested by a rule. The actual action is always
// decided by the user's policy and approved in an immutable plan.
type Action string

const (
	ActionRecycle    Action = "recycle"
	ActionQuarantine Action = "quarantine"
	ActionDelete     Action = "delete"
	ActionTool       Action = "tool"
)

// Valid reports whether a is a known action.
func (a Action) Valid() bool {
	switch a {
	case ActionRecycle, ActionQuarantine, ActionDelete, ActionTool:
		return true
	default:
		return false
	}
}

// Preset is a versioned, distributable collection of cleanup rules.
type Preset struct {
	SchemaVersion    int              `json:"schemaVersion"`
	ID               string           `json:"id"`
	Name             string           `json:"name"`
	Version          string           `json:"version"`
	MinEngineVersion string           `json:"minEngineVersion,omitempty"`
	License          string           `json:"license,omitempty"`
	Description      string           `json:"description,omitempty"`
	Rules            []Rule           `json:"rules"`
	Signature        *PresetSignature `json:"signature,omitempty"`
}

// PresetSignature is an optional detached-content signature over the canonical
// preset without the signature field itself.
type PresetSignature struct {
	Algorithm string `json:"algorithm"`
	KeyID     string `json:"keyId"`
	Value     string `json:"value"`
}

// Rule describes what Kustos may identify as cleanup candidates.
type Rule struct {
	ID               string     `json:"id"`
	Revision         int        `json:"revision"`
	Name             string     `json:"name"`
	Description      string     `json:"description,omitempty"`
	Category         string     `json:"category,omitempty"`
	Scope            Scope      `json:"scope"`
	Paths            []string   `json:"paths"`
	Exclude          []string   `json:"exclude,omitempty"`
	Conditions       Conditions `json:"conditions"`
	Risk             Risk       `json:"risk"`
	Requires         Requires   `json:"requires"`
	SuggestedAction  Action     `json:"suggestedAction"`
	EnabledByDefault bool       `json:"enabledByDefault"`
	Source           RuleSource `json:"source"`
}

// Conditions are the optional conditions applied to a matched entry.
type Conditions struct {
	MinAge     string   `json:"minAge,omitempty"`
	MaxAge     string   `json:"maxAge,omitempty"`
	MinSize    int64    `json:"minSize,omitempty"`
	MaxSize    int64    `json:"maxSize,omitempty"`
	Extensions []string `json:"extensions,omitempty"`
}

// Requires describes preconditions for a Rule.
type Requires struct {
	Elevation bool     `json:"elevation"`
	AppClosed []string `json:"appClosed,omitempty"`
}

// RuleSource records where a rule came from.
type RuleSource struct {
	Kind     string   `json:"kind"`
	URL      string   `json:"url,omitempty"`
	Reviewed bool     `json:"reviewed"`
	AutoTags []string `json:"autoTags,omitempty"`
}

// FileEntry is a filesystem entry read through a platform port.
type FileEntry struct {
	Path      string    `json:"path"`
	Name      string    `json:"name"`
	Size      int64     `json:"size"`
	ModTime   time.Time `json:"modTime"`
	IsDir     bool      `json:"isDir"`
	IsReparse bool      `json:"isReparse"`
	// FileID is the platform's stable identity for the file (volume serial and
	// file index on Windows). Empty means identity could not be read.
	FileID string `json:"fileId,omitempty"`
	// LinkCount is the number of hard links to the file, when available.
	LinkCount uint32 `json:"linkCount,omitempty"`
}

// WalkResult carries non-fatal traversal warnings.
type WalkResult struct {
	Warnings []string `json:"warnings,omitempty"`
}

// Candidate is a matched entry waiting for user selection and planning.
type Candidate struct {
	ID        string    `json:"id"`
	Path      string    `json:"path"`
	Scope     Scope     `json:"scope"`
	Size      int64     `json:"size"`
	Files     int       `json:"files"`
	Risk      Risk      `json:"risk"`
	Requires  Requires  `json:"requires"`
	RuleIDs   []string  `json:"ruleIds"`
	Evidence  []string  `json:"evidence,omitempty"`
	Modified  time.Time `json:"modified"`
	Protected bool      `json:"protected"`
}

// Rank orders risks from least to most severe.
func (r Risk) Rank() int {
	switch r {
	case RiskSafe:
		return 0
	case RiskCaution:
		return 1
	case RiskDangerous:
		return 2
	case RiskProtected:
		return 3
	default:
		return -1
	}
}

// HigherRisk returns the more severe of two risks.
func HigherRisk(a, b Risk) Risk {
	if a.Rank() >= b.Rank() {
		return a
	}
	return b
}

// PresetVersion records which rule-set version contributed enabled rules.
type PresetVersion struct {
	ID           string `json:"id"`
	Version      string `json:"version"`
	Rules        int    `json:"rules"`
	EnabledRules int    `json:"enabledRules"`
}

// CandidatePrecondition records the filesystem/process state observed when the
// plan was frozen. The executor must re-check it immediately before acting.
type CandidatePrecondition struct {
	CandidateID string    `json:"candidateId"`
	Path        string    `json:"path"`
	FileID      string    `json:"fileId,omitempty"`
	Size        int64     `json:"size"`
	Modified    time.Time `json:"modified"`
	LinkCount   uint32    `json:"linkCount,omitempty"`
	Elevation   bool      `json:"elevation"`
	AppClosed   []string  `json:"appClosed,omitempty"`
	RunningApps []string  `json:"runningApps,omitempty"`
	Warnings    []string  `json:"warnings,omitempty"`
}

// Plan is an immutable, hashable proposal. It is the only input accepted by
// the future executor.
type Plan struct {
	ID             string                  `json:"id"`
	Hash           string                  `json:"hash"`
	ScanID          string                  `json:"scanId"`
	PresetIDs       []string                `json:"presetIds"`
	PolicyVersions  []PresetVersion         `json:"policyVersions,omitempty"`
	PolicySignature string                  `json:"policySignature,omitempty"`
	CreatedAt       time.Time               `json:"createdAt"`
	Risk           Risk                    `json:"risk"`
	RequiresRoot   bool                    `json:"requiresRoot"`
	Candidates     []Candidate             `json:"candidates"`
	Preconditions  []CandidatePrecondition `json:"preconditions,omitempty"`
	Warnings       []string                `json:"warnings,omitempty"`
}
