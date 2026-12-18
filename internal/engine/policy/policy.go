// Package policy resolves enabled Regelwerk rules into an effective, immutable
// snapshot. It does not touch the filesystem and does not grant execution
// permission.
package policy

import (
	"errors"
	"fmt"
	"sort"

	"kustos/internal/domain"
)

// RuleOverride is an explicit user override for one rule in one preset.
// Risk may only be raised: lowering a rule's risk would reduce the friction
// required for a destructive action and must be done by editing/forking the
// preset itself.
type RuleOverride struct {
	PresetID string       `json:"presetId"`
	RuleID   string       `json:"ruleId"`
	Enabled  *bool        `json:"enabled,omitempty"`
	Risk     *domain.Risk `json:"risk,omitempty"`
}

// PresetVersion records which rule-set version contributed enabled rules.
type PresetVersion struct {
	ID           string `json:"id"`
	Version      string `json:"version"`
	Rules        int    `json:"rules"`
	EnabledRules int    `json:"enabledRules"`
}

// Snapshot is the immutable result of policy resolution. Presets contains
// copies with only enabled rules and is safe to pass to a scanner. Versions
// records the source version and rule counts for plan/audit use.
type Snapshot struct {
	Presets  []domain.Preset `json:"presets"`
	Versions []PresetVersion `json:"versions,omitempty"`
	Warnings []string        `json:"warnings,omitempty"`
}

// Resolver resolves overrides against a fixed set of loaded presets.
type Resolver struct {
	presets []domain.Preset
}

// New creates a resolver over loaded presets. The input is copied.
func New(presets []domain.Preset) *Resolver {
	copied := make([]domain.Preset, len(presets))
	for index, preset := range presets {
		copied[index] = clonePreset(preset)
	}
	return &Resolver{presets: copied}
}

// Resolve applies explicit overrides. Unknown targets and duplicate overrides
// are rejected rather than silently ignored. Cross-pack conflicts are additive:
// every enabled rule contributes to candidate evidence and risk, and the
// scanner takes the highest risk; no pack silently suppresses another.
func (r *Resolver) Resolve(overrides []RuleOverride) (Snapshot, error) {
	byTarget := make(map[string]RuleOverride, len(overrides))
	for _, override := range overrides {
		if override.PresetID == "" || override.RuleID == "" {
			return Snapshot{}, errors.New("rule override requires presetId and ruleId")
		}
		key := override.PresetID + "/" + override.RuleID
		if _, exists := byTarget[key]; exists {
			return Snapshot{}, fmt.Errorf("duplicate rule override for %s", key)
		}
		if override.Risk != nil && !override.Risk.Valid() {
			return Snapshot{}, fmt.Errorf("rule override for %s has invalid risk %q", key, *override.Risk)
		}
		byTarget[key] = override
	}

	known := make(map[string]bool)
	for _, preset := range r.presets {
		for _, rule := range preset.Rules {
			known[preset.ID+"/"+rule.ID] = true
		}
	}
	for key := range byTarget {
		if !known[key] {
			return Snapshot{}, fmt.Errorf("rule override targets unknown rule %s", key)
		}
	}

	snapshot := Snapshot{}
	for _, preset := range r.presets {
		enabledRules := make([]domain.Rule, 0, len(preset.Rules))
		for _, rule := range preset.Rules {
			key := preset.ID + "/" + rule.ID
			override, hasOverride := byTarget[key]
			enabled := rule.EnabledByDefault
			if hasOverride && override.Enabled != nil {
				enabled = *override.Enabled
			}
			if hasOverride && override.Risk != nil {
				if override.Risk.Rank() < rule.Risk.Rank() {
					return Snapshot{}, fmt.Errorf("rule override for %s may not lower risk from %q to %q", key, rule.Risk, *override.Risk)
				}
				rule.Risk = *override.Risk
			}
			if !enabled {
				continue
			}
			enabledRules = append(enabledRules, cloneRule(rule))
		}

		snapshot.Versions = append(snapshot.Versions, PresetVersion{
			ID:           preset.ID,
			Version:      preset.Version,
			Rules:        len(preset.Rules),
			EnabledRules: len(enabledRules),
		})
		if len(enabledRules) == 0 {
			continue
		}
		effective := preset
		effective.Rules = enabledRules
		snapshot.Presets = append(snapshot.Presets, effective)
	}
	sort.Slice(snapshot.Versions, func(i, j int) bool {
		return snapshot.Versions[i].ID < snapshot.Versions[j].ID
	})
	return snapshot, nil
}

func clonePreset(preset domain.Preset) domain.Preset {
	cloned := preset
	cloned.Rules = make([]domain.Rule, len(preset.Rules))
	for index, rule := range preset.Rules {
		cloned.Rules[index] = cloneRule(rule)
	}
	return cloned
}

func cloneRule(rule domain.Rule) domain.Rule {
	cloned := rule
	cloned.Paths = append([]string(nil), rule.Paths...)
	cloned.Exclude = append([]string(nil), rule.Exclude...)
	cloned.Conditions.Extensions = append([]string(nil), rule.Conditions.Extensions...)
	cloned.Requires.AppClosed = append([]string(nil), rule.Requires.AppClosed...)
	return cloned
}
