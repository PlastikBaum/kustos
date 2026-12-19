package presets

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"

	"kustos/internal/domain"
	"kustos/internal/store"
)

// UserPackRuleChange identifies an added or removed rule.
type UserPackRuleChange struct {
	RuleID string `json:"ruleId"`
	Name   string `json:"name"`
	Risk   string `json:"risk"`
}

// UserPackRuleDiff identifies a retained rule whose content changed.
type UserPackRuleDiff struct {
	RuleID  string   `json:"ruleId"`
	Name    string   `json:"name"`
	Changes []string `json:"changes"`
}

// UserPackDiff compares two retained versions of one user pack.
type UserPackDiff struct {
	PresetID    string               `json:"presetId"`
	FromVersion string               `json:"fromVersion"`
	ToVersion   string               `json:"toVersion"`
	PackChanges []string             `json:"packChanges,omitempty"`
	Added       []UserPackRuleChange `json:"added,omitempty"`
	Removed     []UserPackRuleChange `json:"removed,omitempty"`
	Changed     []UserPackRuleDiff   `json:"changed,omitempty"`
}

func resolveUserPackVersion(st *store.Store, presetID, version string) (domain.Preset, error) {
	if version == "" {
		return domain.Preset{}, fmt.Errorf("version is required")
	}
	current, found, err := readStoredUserPack(st, userPackCurrentPath(presetID))
	if err != nil {
		return domain.Preset{}, err
	}
	if !found {
		return domain.Preset{}, fmt.Errorf("user preset %q is not installed", presetID)
	}
	if version == "current" || version == current.Version {
		return current, nil
	}
	retained, found, err := readStoredUserPack(st, userPackHistoryPath(presetID, version))
	if err != nil {
		return domain.Preset{}, err
	}
	if !found {
		return domain.Preset{}, fmt.Errorf("preset version %q is not retained", version)
	}
	if retained.ID != presetID || retained.Version != version {
		return domain.Preset{}, fmt.Errorf("retained file does not match preset %q version %q", presetID, version)
	}
	return retained, nil
}

// DiffUserPackVersions compares two user-pack versions. "current" may be used
// for either side.
func DiffUserPackVersions(st *store.Store, presetID, fromVersion, toVersion string) (UserPackDiff, error) {
	from, err := resolveUserPackVersion(st, presetID, fromVersion)
	if err != nil {
		return UserPackDiff{}, err
	}
	to, err := resolveUserPackVersion(st, presetID, toVersion)
	if err != nil {
		return UserPackDiff{}, err
	}
	diff := UserPackDiff{
		PresetID:    presetID,
		FromVersion: from.Version,
		ToVersion:   to.Version,
	}
	if from.Name != to.Name {
		diff.PackChanges = append(diff.PackChanges, fmt.Sprintf("name: %s -> %s", from.Name, to.Name))
	}
	if from.Description != to.Description {
		diff.PackChanges = append(diff.PackChanges, "description changed")
	}
	if from.License != to.License {
		diff.PackChanges = append(diff.PackChanges, fmt.Sprintf("license: %s -> %s", from.License, to.License))
	}
	oldRules := make(map[string]domain.Rule, len(from.Rules))
	for _, rule := range from.Rules {
		oldRules[rule.ID] = rule
	}
	newRules := make(map[string]domain.Rule, len(to.Rules))
	for _, rule := range to.Rules {
		newRules[rule.ID] = rule
	}
	for id, rule := range newRules {
		if _, ok := oldRules[id]; !ok {
			diff.Added = append(diff.Added, UserPackRuleChange{RuleID: id, Name: rule.Name, Risk: string(rule.Risk)})
		}
	}
	for id, rule := range oldRules {
		if _, ok := newRules[id]; ok {
			continue
		}
		diff.Removed = append(diff.Removed, UserPackRuleChange{RuleID: id, Name: rule.Name, Risk: string(rule.Risk)})
	}
	for id, oldRule := range oldRules {
		newRule, ok := newRules[id]
		if !ok {
			continue
		}
		changes := diffRule(oldRule, newRule)
		if len(changes) > 0 {
			diff.Changed = append(diff.Changed, UserPackRuleDiff{
				RuleID:  id,
				Name:    newRule.Name,
				Changes: changes,
			})
		}
	}
	sort.Slice(diff.Added, func(i, j int) bool { return diff.Added[i].RuleID < diff.Added[j].RuleID })
	sort.Slice(diff.Removed, func(i, j int) bool { return diff.Removed[i].RuleID < diff.Removed[j].RuleID })
	sort.Slice(diff.Changed, func(i, j int) bool { return diff.Changed[i].RuleID < diff.Changed[j].RuleID })
	return diff, nil
}

func diffRule(oldRule, newRule domain.Rule) []string {
	var changes []string
	if oldRule.Revision != newRule.Revision {
		changes = append(changes, fmt.Sprintf("revision: %d -> %d", oldRule.Revision, newRule.Revision))
	}
	if oldRule.Name != newRule.Name {
		changes = append(changes, fmt.Sprintf("name: %s -> %s", oldRule.Name, newRule.Name))
	}
	if oldRule.Description != newRule.Description {
		changes = append(changes, "description changed")
	}
	if oldRule.Category != newRule.Category {
		changes = append(changes, fmt.Sprintf("category: %s -> %s", oldRule.Category, newRule.Category))
	}
	if oldRule.Scope != newRule.Scope {
		changes = append(changes, fmt.Sprintf("scope: %s -> %s", oldRule.Scope, newRule.Scope))
	}
	if oldRule.Risk != newRule.Risk {
		changes = append(changes, fmt.Sprintf("risk: %s -> %s", oldRule.Risk, newRule.Risk))
	}
	if !reflect.DeepEqual(oldRule.Paths, newRule.Paths) {
		changes = append(changes, fmt.Sprintf("paths changed: %s -> %s", strings.Join(oldRule.Paths, ", "), strings.Join(newRule.Paths, ", ")))
	}
	if !reflect.DeepEqual(oldRule.Exclude, newRule.Exclude) {
		changes = append(changes, fmt.Sprintf("exclude changed: %s -> %s", strings.Join(oldRule.Exclude, ", "), strings.Join(newRule.Exclude, ", ")))
	}
	if !reflect.DeepEqual(oldRule.Conditions, newRule.Conditions) {
		changes = append(changes, fmt.Sprintf("conditions changed: %s -> %s", compactJSON(oldRule.Conditions), compactJSON(newRule.Conditions)))
	}
	if !reflect.DeepEqual(oldRule.Requires, newRule.Requires) {
		changes = append(changes, fmt.Sprintf("requires changed: %s -> %s", compactJSON(oldRule.Requires), compactJSON(newRule.Requires)))
	}
	if oldRule.SuggestedAction != newRule.SuggestedAction {
		changes = append(changes, fmt.Sprintf("suggestedAction: %s -> %s", oldRule.SuggestedAction, newRule.SuggestedAction))
	}
	if oldRule.EnabledByDefault != newRule.EnabledByDefault {
		changes = append(changes, fmt.Sprintf("enabledByDefault: %t -> %t", oldRule.EnabledByDefault, newRule.EnabledByDefault))
	}
	if !reflect.DeepEqual(oldRule.Source, newRule.Source) {
		changes = append(changes, "source changed")
	}
	return changes
}

func compactJSON(value any) string {
	data, err := json.Marshal(value)
	if err != nil {
		return "?"
	}
	return string(data)
}
