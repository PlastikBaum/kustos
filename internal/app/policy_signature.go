package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"sort"

	"kustos/internal/domain"
	"kustos/internal/engine/policy"
	"kustos/internal/store"
)

// policySignature fingerprints the effective policy used by a scan. It covers
// rule identity, revision, paths, conditions, risk and requirements, enabled
// rule counts, execution strategy, scan roots and user-added protection
// extensions. A plan is only valid while this signature still matches the
// current local policy.
func policySignature(snapshot policy.Snapshot, settings store.Settings) (string, error) {
	input := policySignatureInput{
		Versions:            append([]domain.PresetVersion(nil), snapshot.Versions...),
		Rules:               make([]policySignatureRule, 0),
		ExecutionStrategy:   settings.ExecutionStrategy,
		ScanRoots:           append([]string(nil), settings.ScanRoots...),
		ProtectedExtensions: append([]string(nil), settings.ProtectedExtensions...),
	}
	sort.Strings(input.ScanRoots)
	sort.Strings(input.ProtectedExtensions)
	sort.Slice(input.Versions, func(i, j int) bool {
		if input.Versions[i].ID != input.Versions[j].ID {
			return input.Versions[i].ID < input.Versions[j].ID
		}
		return input.Versions[i].Version < input.Versions[j].Version
	})
	for _, preset := range snapshot.Presets {
		for _, rule := range preset.Rules {
			input.Rules = append(input.Rules, policySignatureRule{
				PresetID:         preset.ID,
				PresetVersion:    preset.Version,
				RuleID:           rule.ID,
				Revision:         rule.Revision,
				Scope:            rule.Scope,
				Paths:            append([]string(nil), rule.Paths...),
				Exclude:          append([]string(nil), rule.Exclude...),
				Conditions:       rule.Conditions,
				Risk:             rule.Risk,
				Requires:         rule.Requires,
				SuggestedAction:  rule.SuggestedAction,
				EnabledByDefault: rule.EnabledByDefault,
			})
		}
	}
	sort.Slice(input.Rules, func(i, j int) bool {
		if input.Rules[i].PresetID != input.Rules[j].PresetID {
			return input.Rules[i].PresetID < input.Rules[j].PresetID
		}
		return input.Rules[i].RuleID < input.Rules[j].RuleID
	})
	encoded, err := json.Marshal(input)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

type policySignatureInput struct {
	Versions            []domain.PresetVersion `json:"versions"`
	Rules               []policySignatureRule  `json:"rules"`
	ExecutionStrategy   string                 `json:"executionStrategy,omitempty"`
	ScanRoots           []string               `json:"scanRoots,omitempty"`
	ProtectedExtensions []string               `json:"protectedExtensions,omitempty"`
}

type policySignatureRule struct {
	PresetID         string            `json:"presetId"`
	PresetVersion    string            `json:"presetVersion"`
	RuleID           string            `json:"ruleId"`
	Revision         int               `json:"revision"`
	Scope            domain.Scope      `json:"scope"`
	Paths            []string          `json:"paths"`
	Exclude          []string          `json:"exclude,omitempty"`
	Conditions       domain.Conditions `json:"conditions"`
	Risk             domain.Risk       `json:"risk"`
	Requires         domain.Requires   `json:"requires"`
	SuggestedAction  domain.Action     `json:"suggestedAction"`
	EnabledByDefault bool              `json:"enabledByDefault"`
}
