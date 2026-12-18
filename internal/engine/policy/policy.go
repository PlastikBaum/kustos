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
type RuleOverride = domain.RuleOverride

// PresetVersion is the domain record of the rule-set version used by a policy.
type PresetVersion = domain.PresetVersion

// Snapshot is the immutable result of policy resolution. Presets contains
// copies with only enabled rules and is safe to pass to a scanner. Versions
// records the source version and rule counts for plan/audit use.
type Snapshot struct {
	Presets  []domain.Preset        `json:"presets"`
	Versions []domain.PresetVersion `json:"versions,omitempty"`
	Warnings []string               `json:"warnings,omitempty"`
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

// RuleStatus describes one rule with the user's effective settings applied,
// including rules that are currently disabled. It is used by local settings
// and Regelwerk management views; it does not grant scan or execution rights.
type RuleStatus struct {
	PresetID       string
	PresetName     string
	PresetVersion  string
	Rule           domain.Rule
	Enabled        bool
	DefaultEnabled bool
	DefaultRisk    domain.Risk
}

// Resolve applies explicit overrides. Unknown targets and duplicate overrides
// are rejected rather than silently ignored. Cross-pack conflicts are additive:
// every enabled rule contributes to candidate evidence and risk, and the
// scanner takes the highest risk; no pack silently suppresses another.
func (r *Resolver) Resolve(overrides []RuleOverride) (Snapshot, error) {
	byTarget, err := r.overridesByTarget(overrides)
	if err != nil {
		return Snapshot{}, err
	}

	snapshot := Snapshot{}
	for _, preset := range r.presets {
		enabledRules := make([]domain.Rule, 0, len(preset.Rules))
		for _, rule := range preset.Rules {
			key := preset.ID + "/" + rule.ID
			override, hasOverride := byTarget[key]
			effectiveRule, enabled, err := applyRuleOverride(key, rule, override, hasOverride)
			if err != nil {
				return Snapshot{}, err
			}
			if !enabled {
				continue
			}
			enabledRules = append(enabledRules, cloneRule(effectiveRule))
		}

		snapshot.Versions = append(snapshot.Versions, domain.PresetVersion{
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

// EffectiveRules returns every rule with overrides applied, including disabled
// rules. Versions still report the effective enabled rule count. Unknown
// overrides and risk lowers are rejected exactly as in Resolve.
func (r *Resolver) EffectiveRules(overrides []RuleOverride) ([]RuleStatus, []domain.PresetVersion, error) {
	byTarget, err := r.overridesByTarget(overrides)
	if err != nil {
		return nil, nil, err
	}

	statuses := make([]RuleStatus, 0)
	versions := make([]domain.PresetVersion, 0, len(r.presets))
	for _, preset := range r.presets {
		enabledCount := 0
		for _, rule := range preset.Rules {
			key := preset.ID + "/" + rule.ID
			override, hasOverride := byTarget[key]
			effectiveRule, enabled, err := applyRuleOverride(key, rule, override, hasOverride)
			if err != nil {
				return nil, nil, err
			}
			if enabled {
				enabledCount++
			}
			statuses = append(statuses, RuleStatus{
				PresetID:       preset.ID,
				PresetName:     preset.Name,
				PresetVersion:  preset.Version,
				Rule:           cloneRule(effectiveRule),
				Enabled:        enabled,
				DefaultEnabled: rule.EnabledByDefault,
				DefaultRisk:    rule.Risk,
			})
		}
		versions = append(versions, domain.PresetVersion{
			ID:           preset.ID,
			Version:      preset.Version,
			Rules:        len(preset.Rules),
			EnabledRules: enabledCount,
		})
	}
	sort.Slice(versions, func(i, j int) bool {
		return versions[i].ID < versions[j].ID
	})
	return statuses, versions, nil
}

func (r *Resolver) overridesByTarget(overrides []RuleOverride) (map[string]RuleOverride, error) {
	byTarget := make(map[string]RuleOverride, len(overrides))
	for _, override := range overrides {
		if override.PresetID == "" || override.RuleID == "" {
			return nil, errors.New("rule override requires presetId and ruleId")
		}
		key := override.PresetID + "/" + override.RuleID
		if _, exists := byTarget[key]; exists {
			return nil, fmt.Errorf("duplicate rule override for %s", key)
		}
		if override.Risk != nil && !override.Risk.Valid() {
			return nil, fmt.Errorf("rule override for %s has invalid risk %q", key, *override.Risk)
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
			return nil, fmt.Errorf("rule override targets unknown rule %s", key)
		}
	}
	return byTarget, nil
}

func applyRuleOverride(key string, rule domain.Rule, override RuleOverride, hasOverride bool) (domain.Rule, bool, error) {
	enabled := rule.EnabledByDefault
	if hasOverride && override.Enabled != nil {
		enabled = *override.Enabled
	}
	if hasOverride && override.Risk != nil {
		if override.Risk.Rank() < rule.Risk.Rank() {
			return domain.Rule{}, false, fmt.Errorf("rule override for %s may not lower risk from %q to %q", key, rule.Risk, *override.Risk)
		}
		rule.Risk = *override.Risk
	}
	return rule, enabled, nil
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
