package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/paths"
	"kustos/internal/engine/policy"
	"kustos/presets"
)

// CustomPresetID is the local Regelwerk pack managed directly by the in-app
// custom rule editor.
const CustomPresetID = "user.custom"

const customPresetRelPath = "packs/" + CustomPresetID + ".json"

// CustomRuleInput is the UI-facing form payload for creating or editing a
// declarative user-defined Regelwerk rule.
type CustomRuleInput struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Description string       `json:"description,omitempty"`
	Category    string       `json:"category,omitempty"`
	Scope       domain.Scope `json:"scope"`
	Paths       []string     `json:"paths"`
	Exclude     []string     `json:"exclude,omitempty"`
	MinAge      string       `json:"minAge,omitempty"`
	MinSize     int64        `json:"minSize,omitempty"`
	Extensions  []string     `json:"extensions,omitempty"`
	Risk        domain.Risk  `json:"risk"`
	AppClosed   []string     `json:"appClosed,omitempty"`
	Elevation   bool         `json:"elevation,omitempty"`
	Enabled     bool         `json:"enabled"`
	AutoTags    []string     `json:"autoTags,omitempty"`
}

// GeneratedRuleDraft is the completed rule returned by the built-in Rule
// Generator Helper along with explicit tags and notes indicating which parts
// were auto-inferred.
type GeneratedRuleDraft struct {
	Rule     CustomRuleInput `json:"rule"`
	RawJSON  string          `json:"rawJson"`
	AutoTags []string        `json:"autoTags"`
	Notes    []string        `json:"notes,omitempty"`
}

// CustomRuleTestResult summarises a bounded, strictly read-only dry-run of a
// draft custom rule before the user saves it.
type CustomRuleTestResult struct {
	MatchedCount int      `json:"matchedCount"`
	MatchedBytes int64    `json:"matchedBytes"`
	SamplePaths  []string `json:"samplePaths"`
	Warnings     []string `json:"warnings,omitempty"`
	Truncated    bool     `json:"truncated"`
	DurationMs   int64    `json:"durationMs"`
}

const (
	customRuleTestMaxMatches = 500
	customRuleTestMaxSamples = 15
	customRuleTestTimeout    = 5 * time.Second
)

// TestCustomRule evaluates a draft custom rule in strictly read-only mode
// without saving it or modifying any file.
func (s *Service) TestCustomRule(input CustomRuleInput) (CustomRuleTestResult, error) {
	started := time.Now()
	cleanPaths := cleanNonEmptyList(input.Paths)
	if len(cleanPaths) == 0 {
		return CustomRuleTestResult{}, errors.New("enter or browse for at least one target path first")
	}
	for _, p := range cleanPaths {
		if paths.ContainsParentTraversal(p) {
			return CustomRuleTestResult{}, fmt.Errorf("path %q must not contain parent traversal", p)
		}
	}
	scope := input.Scope
	if !scope.Valid() {
		scope = domain.ScopeFile
	}
	risk := input.Risk
	if !risk.Valid() || risk == domain.RiskProtected {
		risk = domain.RiskCaution
	}
	minAge := strings.TrimSpace(input.MinAge)
	if minAge != "" {
		if _, err := presets.ParseDuration(minAge); err != nil {
			return CustomRuleTestResult{}, fmt.Errorf("invalid minimum age %q: %w", minAge, err)
		}
	}
	if input.MinSize < 0 {
		return CustomRuleTestResult{}, errors.New("minimum size must not be negative")
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = "Draft rule"
	}

	tempPreset := domain.Preset{
		SchemaVersion: 1,
		ID:            "user.draft-test",
		Name:          "Draft test",
		Version:       "0.1.0",
		License:       "Local-User",
		Rules: []domain.Rule{
			{
				ID:          "draft.test-rule",
				Revision:    1,
				Name:        name,
				Description: strings.TrimSpace(input.Description),
				Category:    "custom",
				Scope:       scope,
				Paths:       cleanPaths,
				Exclude:     cleanNonEmptyList(input.Exclude),
				Conditions: domain.Conditions{
					MinAge:     minAge,
					MinSize:    input.MinSize,
					Extensions: normaliseExtensions(input.Extensions),
				},
				Risk: risk,
				Requires: domain.Requires{
					AppClosed: cleanNonEmptyList(input.AppClosed),
					Elevation: input.Elevation,
				},
				EnabledByDefault: true,
				Source: domain.RuleSource{
					Kind:     "user",
					Reviewed: true,
				},
			},
		},
	}

	resolver := policy.New([]domain.Preset{tempPreset})
	snapshot, err := resolver.Resolve(nil)
	if err != nil {
		return CustomRuleTestResult{}, fmt.Errorf("resolve draft rule: %w", err)
	}

	s.settingsMu.RLock()
	settingsCopy := s.settings.Clone()
	s.settingsMu.RUnlock()

	scanner := scannerForSettings(settingsCopy, snapshot)
	ctx, cancel := context.WithTimeout(context.Background(), customRuleTestTimeout)
	defer cancel()

	result := CustomRuleTestResult{
		SamplePaths: []string{},
	}
	summary, err := scanner.Scan(ctx, engine.ScanRequest{
		PresetIDs: []string{tempPreset.ID},
	}, func(candidate domain.Candidate) error {
		if result.MatchedCount >= customRuleTestMaxMatches {
			result.Truncated = true
			cancel()
			return nil
		}
		result.MatchedCount++
		result.MatchedBytes += candidate.Size
		if len(result.SamplePaths) < customRuleTestMaxSamples {
			result.SamplePaths = append(result.SamplePaths, candidate.Path)
		}
		return nil
	})
	if err != nil && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
		return CustomRuleTestResult{}, err
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		result.Truncated = true
	}
	if len(summary.Warnings) > 0 {
		result.Warnings = append([]string(nil), summary.Warnings...)
	}
	result.DurationMs = time.Since(started).Milliseconds()
	return result, nil
}

// GenerateCustomRuleDraft completes a raw Regelwerk rule from minimal user
// input (typically just a target path), normalising Windows environment
// variables and applying conservative defaults. It is strictly read-only.
func (s *Service) GenerateCustomRuleDraft(input CustomRuleInput) (GeneratedRuleDraft, error) {
	rawPaths := cleanNonEmptyList(input.Paths)
	if len(rawPaths) == 0 {
		return GeneratedRuleDraft{}, errors.New("enter or browse for at least one target path first")
	}
	for _, p := range rawPaths {
		if paths.ContainsParentTraversal(p) {
			return GeneratedRuleDraft{}, fmt.Errorf("path %q must not contain parent traversal", p)
		}
	}

	autoTags := make([]string, 0, 8)
	notes := make([]string, 0, 6)
	addTag := func(tag string) {
		for _, existing := range autoTags {
			if existing == tag {
				return
			}
		}
		autoTags = append(autoTags, tag)
	}

	// 1. Convert local paths under known Windows env vars to portable %VAR% tokens.
	portablePaths := make([]string, 0, len(rawPaths))
	convertedAny := false
	for _, p := range rawPaths {
		portable, changed := toPortableEnvPath(p)
		if changed {
			convertedAny = true
			notes = append(notes, fmt.Sprintf("Converted %s to portable %s", p, portable))
		}
		portablePaths = append(portablePaths, portable)
	}
	if convertedAny {
		addTag("paths")
	}

	primaryPath := portablePaths[0]
	inferredScope, inferredRisk, inferredCategory, inferredAge, inferredExts, reason := inferRuleFromPath(primaryPath)

	draft := input
	draft.Paths = portablePaths

	if strings.TrimSpace(draft.Name) == "" {
		draft.Name = inferRuleName(primaryPath)
		addTag("name")
	}
	if strings.TrimSpace(draft.Category) == "" {
		draft.Category = inferredCategory
		addTag("category")
	}
	if !draft.Scope.Valid() {
		draft.Scope = inferredScope
		addTag("scope")
	}
	if !draft.Risk.Valid() || draft.Risk == domain.RiskProtected {
		draft.Risk = inferredRisk
		addTag("risk")
	}
	if strings.TrimSpace(draft.MinAge) == "" && inferredAge != "" {
		draft.MinAge = inferredAge
		addTag("minAge")
	}
	if len(cleanNonEmptyList(draft.Extensions)) == 0 && len(inferredExts) > 0 {
		draft.Extensions = inferredExts
		addTag("extensions")
	} else {
		draft.Extensions = normaliseExtensions(draft.Extensions)
	}
	if strings.TrimSpace(draft.Description) == "" {
		draft.Description = buildPlainRuleDescription(draft)
		addTag("description")
	}
	if reason != "" {
		notes = append(notes, reason)
	}

	ruleID := strings.TrimSpace(draft.ID)
	if ruleID == "" {
		ruleID = uniqueCustomRuleID(draft.Name, nil)
	}

	rawRule := domain.Rule{
		ID:          ruleID,
		Revision:    1,
		Name:        draft.Name,
		Description: draft.Description,
		Category:    draft.Category,
		Scope:       draft.Scope,
		Paths:       draft.Paths,
		Exclude:     cleanNonEmptyList(draft.Exclude),
		Conditions: domain.Conditions{
			MinAge:     strings.TrimSpace(draft.MinAge),
			MinSize:    draft.MinSize,
			Extensions: draft.Extensions,
		},
		Risk: draft.Risk,
		Requires: domain.Requires{
			Elevation: draft.Elevation,
			AppClosed: cleanNonEmptyList(draft.AppClosed),
		},
		SuggestedAction:  domain.ActionRecycle,
		EnabledByDefault: draft.Enabled,
		Source: domain.RuleSource{
			Kind:     "user",
			Reviewed: true,
			AutoTags: append([]string(nil), autoTags...),
		},
	}

	encoded, err := json.MarshalIndent(rawRule, "", "  ")
	if err != nil {
		return GeneratedRuleDraft{}, err
	}

	draft.AutoTags = append([]string(nil), autoTags...)
	return GeneratedRuleDraft{
		Rule:     draft,
		RawJSON:  string(encoded),
		AutoTags: autoTags,
		Notes:    notes,
	}, nil
}

func toPortableEnvPath(raw string) (string, bool) {
	cleaned := filepath.Clean(raw)
	if strings.Contains(cleaned, "%") {
		return cleaned, false
	}
	candidates := []struct {
		token string
		value string
	}{
		{"%TEMP%", os.Getenv("TEMP")},
		{"%LOCALAPPDATA%", os.Getenv("LOCALAPPDATA")},
		{"%APPDATA%", os.Getenv("APPDATA")},
		{"%USERPROFILE%", os.Getenv("USERPROFILE")},
	}
	bestToken := ""
	bestVal := ""
	lowerPath := strings.ToLower(cleaned)
	for _, c := range candidates {
		val := filepath.Clean(strings.TrimSpace(c.value))
		if val == "" || val == "." {
			continue
		}
		lowerVal := strings.ToLower(val)
		if lowerPath == lowerVal || strings.HasPrefix(lowerPath, lowerVal+string(os.PathSeparator)) {
			if len(val) > len(bestVal) {
				bestToken = c.token
				bestVal = val
			}
		}
	}
	if bestToken == "" {
		return cleaned, false
	}
	suffix := cleaned[len(bestVal):]
	return bestToken + suffix, true
}

func inferRuleFromPath(path string) (domain.Scope, domain.Risk, string, string, []string, string) {
	normalised := strings.ReplaceAll(strings.ToLower(path), "/", `\`)
	base := strings.ToLower(filepath.Base(strings.TrimRight(normalised, `\`)))

	switch {
	case base == "cache" || base == "caches" || base == "cache_data" || base == "code cache" || base == "gpucache" || base == "d3dscache" || strings.HasSuffix(base, "-cache"):
		return domain.ScopeTree, domain.RiskCaution, "cache", "", nil, "Inferred folder-tree scope and caution risk from cache directory name."
	case base == "temp" || base == "tmp" || base == "%temp%":
		return domain.ScopeFile, domain.RiskSafe, "temp", "24h", nil, "Inferred file scope, 24h minimum age and safe risk from temp directory."
	case base == "logs" || base == "log":
		return domain.ScopeFile, domain.RiskSafe, "diagnostics", "14d", []string{".log"}, "Inferred file scope, .log extension, 14d age and safe risk from logs directory."
	case base == "crashdumps":
		return domain.ScopeFile, domain.RiskSafe, "diagnostics", "7d", []string{".dmp"}, "Inferred file scope, .dmp extension, 7d age and safe risk from CrashDumps directory."
	default:
		return domain.ScopeFile, domain.RiskCaution, "custom", "", nil, "Applied conservative default (file scope, caution risk) for custom path."
	}
}

func inferRuleName(path string) string {
	cleaned := strings.TrimRight(strings.ReplaceAll(path, "/", `\`), `\`)
	parts := strings.Split(cleaned, `\`)
	filtered := make([]string, 0, len(parts))
	for _, p := range parts {
		if p == "" || strings.HasSuffix(p, ":") || strings.HasPrefix(p, "%") {
			continue
		}
		filtered = append(filtered, p)
	}
	if len(filtered) == 0 {
		return "Custom cleanup rule"
	}
	if len(filtered) == 1 {
		return filtered[0] + " cleanup"
	}
	return filtered[len(filtered)-2] + " " + filtered[len(filtered)-1]
}

func buildPlainRuleDescription(draft CustomRuleInput) string {
	target := "files"
	if draft.Scope == domain.ScopeTree {
		target = "folder trees"
	}
	if len(draft.Extensions) > 0 && draft.Scope == domain.ScopeFile {
		target = strings.Join(draft.Extensions, ", ") + " files"
	}
	agePart := ""
	if draft.MinAge != "" {
		agePart = " older than " + draft.MinAge
	}
	return fmt.Sprintf("Matches %s%s under %s.", target, agePart, strings.Join(draft.Paths, ", "))
}

// ListCustomRules returns all user-authored rules in the local user.custom pack.
func (s *Service) ListCustomRules() ([]CustomRuleInput, error) {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()

	var preset *domain.Preset
	for i := range s.presets {
		if s.presets[i].ID == CustomPresetID {
			preset = &s.presets[i]
			break
		}
	}
	if preset == nil {
		return []CustomRuleInput{}, nil
	}

	enabledByID := make(map[string]bool)
	for _, p := range s.policySnapshot.Presets {
		if p.ID == CustomPresetID {
			for _, r := range p.Rules {
				enabledByID[r.ID] = true
			}
		}
	}

	out := make([]CustomRuleInput, 0, len(preset.Rules))
	for _, r := range preset.Rules {
		out = append(out, CustomRuleInput{
			ID:          r.ID,
			Name:        r.Name,
			Description: r.Description,
			Category:    r.Category,
			Scope:       r.Scope,
			Paths:       append([]string(nil), r.Paths...),
			Exclude:     append([]string(nil), r.Exclude...),
			MinAge:      r.Conditions.MinAge,
			MinSize:     r.Conditions.MinSize,
			Extensions:  append([]string(nil), r.Conditions.Extensions...),
			Risk:        r.Risk,
			AppClosed:   append([]string(nil), r.Requires.AppClosed...),
			Elevation:   r.Requires.Elevation,
			Enabled:     enabledByID[r.ID],
			AutoTags:    append([]string(nil), r.Source.AutoTags...),
		})
	}
	return out, nil
}

// SaveCustomRule creates or updates a declarative rule inside the local
// user.custom pack, validates it against the Regelwerk schema and protection
// rules, and reloads the active policy.
func (s *Service) SaveCustomRule(input CustomRuleInput) (PolicySettings, error) {
	if s.settingsStore == nil {
		return PolicySettings{}, ErrExecutionUnavailable
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return PolicySettings{}, errors.New("rule name is required")
	}
	cleanPaths := cleanNonEmptyList(input.Paths)
	if len(cleanPaths) == 0 {
		return PolicySettings{}, errors.New("at least one target path is required")
	}
	for _, p := range cleanPaths {
		if paths.ContainsParentTraversal(p) {
			return PolicySettings{}, fmt.Errorf("path %q must not contain parent traversal", p)
		}
	}
	scope := input.Scope
	if !scope.Valid() {
		return PolicySettings{}, fmt.Errorf("invalid scope %q", scope)
	}
	risk := input.Risk
	if !risk.Valid() || risk == domain.RiskProtected {
		return PolicySettings{}, fmt.Errorf("invalid rule risk %q", risk)
	}
	minAge := strings.TrimSpace(input.MinAge)
	if minAge != "" {
		if _, err := presets.ParseDuration(minAge); err != nil {
			return PolicySettings{}, fmt.Errorf("invalid minimum age %q: %w", minAge, err)
		}
	}
	if input.MinSize < 0 {
		return PolicySettings{}, errors.New("minimum size must not be negative")
	}
	extensions := normaliseExtensions(input.Extensions)
	excludes := cleanNonEmptyList(input.Exclude)
	appClosed := cleanNonEmptyList(input.AppClosed)
	category := strings.TrimSpace(input.Category)
	if category == "" {
		category = "custom"
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	var preset domain.Preset
	found, err := s.settingsStore.ReadJSON(customPresetRelPath, &preset)
	if err != nil {
		return PolicySettings{}, fmt.Errorf("read custom pack: %w", err)
	}
	if !found {
		preset = domain.Preset{
			SchemaVersion: 1,
			ID:            CustomPresetID,
			Name:          "Custom rules",
			Version:       "0.1.0",
			License:       "Local-User",
			Description:   "User-defined declarative rules created in Kustos.",
			Rules:         []domain.Rule{},
		}
	}

	ruleID := strings.TrimSpace(input.ID)
	existingIdx := -1
	if ruleID != "" {
		for i, r := range preset.Rules {
			if r.ID == ruleID {
				existingIdx = i
				break
			}
		}
	} else {
		ruleID = uniqueCustomRuleID(name, preset.Rules)
	}

	revision := 1
	if existingIdx >= 0 {
		revision = preset.Rules[existingIdx].Revision + 1
	}

	rule := domain.Rule{
		ID:          ruleID,
		Revision:    revision,
		Name:        name,
		Description: strings.TrimSpace(input.Description),
		Category:    category,
		Scope:       scope,
		Paths:       cleanPaths,
		Exclude:     excludes,
		Conditions: domain.Conditions{
			MinAge:     minAge,
			MinSize:    input.MinSize,
			Extensions: extensions,
		},
		Risk: risk,
		Requires: domain.Requires{
			Elevation: input.Elevation,
			AppClosed: appClosed,
		},
		SuggestedAction:  domain.ActionRecycle,
		EnabledByDefault: input.Enabled,
		Source: domain.RuleSource{
			Kind:     "user",
			Reviewed: true,
			AutoTags: cleanNonEmptyList(input.AutoTags),
		},
	}

	if existingIdx >= 0 {
		preset.Rules[existingIdx] = rule
	} else {
		preset.Rules = append(preset.Rules, rule)
	}

	if err := presets.Validate(preset); err != nil {
		return PolicySettings{}, fmt.Errorf("invalid custom rule: %w", err)
	}
	if err := s.settingsStore.WriteJSON(customPresetRelPath, preset); err != nil {
		return PolicySettings{}, fmt.Errorf("save custom pack: %w", err)
	}

	// Ensure rule override matches the user's requested enabled state.
	enabledVal := input.Enabled
	nextOverrides := make([]domain.RuleOverride, 0, len(s.settings.RuleOverrides)+1)
	updatedOverride := false
	for _, ov := range s.settings.RuleOverrides {
		if ov.PresetID == CustomPresetID && ov.RuleID == ruleID {
			ov.Enabled = &enabledVal
			updatedOverride = true
		}
		nextOverrides = append(nextOverrides, ov)
	}
	if !updatedOverride {
		nextOverrides = append(nextOverrides, domain.RuleOverride{
			PresetID: CustomPresetID,
			RuleID:   ruleID,
			Enabled:  &enabledVal,
		})
	}
	s.settings.RuleOverrides = nextOverrides
	if err := s.settingsStore.SaveSettings(s.settings); err != nil {
		return PolicySettings{}, fmt.Errorf("save rule override: %w", err)
	}

	loaded, err := presets.LoadWithUser(s.settingsStore)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.rebuildPolicyLocked(loaded); err != nil {
		return PolicySettings{}, err
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return s.policySettingsLocked()
}

// DeleteCustomRule removes a rule from the local user.custom pack and reloads
// the effective policy. If no custom rules remain, the custom pack file is removed.
func (s *Service) DeleteCustomRule(ruleID string) (PolicySettings, error) {
	if s.settingsStore == nil {
		return PolicySettings{}, ErrExecutionUnavailable
	}
	ruleID = strings.TrimSpace(ruleID)
	if ruleID == "" {
		return PolicySettings{}, errors.New("rule ID is required")
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	var preset domain.Preset
	found, err := s.settingsStore.ReadJSON(customPresetRelPath, &preset)
	if err != nil {
		return PolicySettings{}, err
	}
	if !found {
		return PolicySettings{}, fmt.Errorf("custom rule %q not found", ruleID)
	}

	kept := make([]domain.Rule, 0, len(preset.Rules))
	removed := false
	for _, r := range preset.Rules {
		if r.ID == ruleID {
			removed = true
			continue
		}
		kept = append(kept, r)
	}
	if !removed {
		return PolicySettings{}, fmt.Errorf("custom rule %q not found", ruleID)
	}

	if len(kept) == 0 {
		packPath := filepath.Join(s.settingsStore.Dir(), "packs", CustomPresetID+".json")
		if err := os.Remove(packPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return PolicySettings{}, fmt.Errorf("remove empty custom pack: %w", err)
		}
	} else {
		preset.Rules = kept
		if err := presets.Validate(preset); err != nil {
			return PolicySettings{}, err
		}
		if err := s.settingsStore.WriteJSON(customPresetRelPath, preset); err != nil {
			return PolicySettings{}, err
		}
	}

	// Prune any override targeting the deleted custom rule.
	keptOverrides := make([]domain.RuleOverride, 0, len(s.settings.RuleOverrides))
	for _, ov := range s.settings.RuleOverrides {
		if ov.PresetID == CustomPresetID && ov.RuleID == ruleID {
			continue
		}
		keptOverrides = append(keptOverrides, ov)
	}
	s.settings.RuleOverrides = keptOverrides
	if err := s.settingsStore.SaveSettings(s.settings); err != nil {
		return PolicySettings{}, err
	}

	loaded, err := presets.LoadWithUser(s.settingsStore)
	if err != nil {
		return PolicySettings{}, err
	}
	if err := s.rebuildPolicyLocked(loaded); err != nil {
		return PolicySettings{}, err
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return s.policySettingsLocked()
}

func cleanNonEmptyList(items []string) []string {
	out := make([]string, 0, len(items))
	for _, raw := range items {
		trimmed := strings.TrimSpace(raw)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func normaliseExtensions(items []string) []string {
	out := make([]string, 0, len(items))
	for _, raw := range items {
		trimmed := strings.ToLower(strings.TrimSpace(raw))
		if trimmed == "" {
			continue
		}
		if !strings.HasPrefix(trimmed, ".") {
			trimmed = "." + trimmed
		}
		out = append(out, trimmed)
	}
	return out
}

func uniqueCustomRuleID(name string, existing []domain.Rule) string {
	var slug strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			slug.WriteRune(r)
			lastDash = false
		default:
			if !lastDash && slug.Len() > 0 {
				slug.WriteByte('-')
				lastDash = true
			}
		}
	}
	base := strings.Trim(slug.String(), "-")
	if base == "" {
		base = "rule"
	}
	candidate := "custom." + base
	seen := make(map[string]bool, len(existing))
	for _, r := range existing {
		seen[r.ID] = true
	}
	if !seen[candidate] {
		return candidate
	}
	for n := 2; ; n++ {
		next := fmt.Sprintf("%s-%d", candidate, n)
		if !seen[next] {
			return next
		}
	}
}
