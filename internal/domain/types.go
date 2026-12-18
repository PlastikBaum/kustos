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
	SchemaVersion    int    `json:"schemaVersion"`
	ID               string `json:"id"`
	Name             string `json:"name"`
	Version          string `json:"version"`
	MinEngineVersion string `json:"minEngineVersion,omitempty"`
	License          string `json:"license,omitempty"`
	Description      string `json:"description,omitempty"`
	Rules            []Rule `json:"rules"`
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
	Kind     string `json:"kind"`
	URL      string `json:"url,omitempty"`
	Reviewed bool   `json:"reviewed"`
}

// Candidate is a matched entry waiting for user selection and planning.
type Candidate struct {
	Path      string    `json:"path"`
	Scope     Scope     `json:"scope"`
	Size      int64     `json:"size"`
	Files     int       `json:"files"`
	Risk      Risk      `json:"risk"`
	RuleIDs   []string  `json:"ruleIds"`
	Modified  time.Time `json:"modified"`
	Protected bool      `json:"protected"`
}

// Plan is an immutable, hashable proposal. It is the only input accepted by
// the future executor.
type Plan struct {
	ID           string      `json:"id"`
	Hash         string      `json:"hash"`
	PresetIDs    []string    `json:"presetIds"`
	CreatedAt    time.Time   `json:"createdAt"`
	Risk         Risk        `json:"risk"`
	RequiresRoot bool        `json:"requiresRoot"`
	Candidates   []Candidate `json:"candidates"`
}
