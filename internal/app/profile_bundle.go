package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine/paths"
	"kustos/internal/store"
	"kustos/presets"
)

const profileBundleVersion = 1

// ProfileBundle is a portable, offline JSON snapshot of user preferences,
// scan scope, rule overrides, appearance, and user-authored custom rules.
type ProfileBundle struct {
	Version                 int                      `json:"version"`
	App                     string                   `json:"app"`
	ExportedAt              time.Time                `json:"exportedAt"`
	Profile                 string                   `json:"profile"`
	ConfirmationLevel       string                   `json:"confirmationLevel"`
	ExecutionStrategy       string                   `json:"executionStrategy"`
	QuarantineRetentionDays int                      `json:"quarantineRetentionDays"`
	ScanRoots               []string                 `json:"scanRoots,omitempty"`
	ProtectedExtensions     []string                 `json:"protectedExtensions,omitempty"`
	RuleOverrides           []domain.RuleOverride    `json:"ruleOverrides,omitempty"`
	Appearance              store.AppearanceSettings `json:"appearance"`
	CustomRules             []CustomRuleInput        `json:"customRules,omitempty"`
}

// ProfileBundleSummary reports the result of exporting or importing a bundle.
type ProfileBundleSummary struct {
	Path            string `json:"path"`
	Profile         string `json:"profile"`
	RuleOverrides   int    `json:"ruleOverrides"`
	CustomRules     int    `json:"customRules"`
	ScanRoots       int    `json:"scanRoots"`
	ProtectedExts   int    `json:"protectedExts"`
	AppearanceMode  string `json:"appearanceMode"`
}

// ExportProfileBundle writes the current local settings and custom rules to a
// portable JSON file on disk. Wallpaper bytes are intentionally excluded to
// keep bundles lightweight and portable.
func (s *Service) ExportProfileBundle(destPath string) (ProfileBundleSummary, error) {
	if s.settingsStore == nil {
		return ProfileBundleSummary{}, ErrExecutionUnavailable
	}
	destPath = strings.TrimSpace(destPath)
	if destPath == "" {
		return ProfileBundleSummary{}, errors.New("export destination path is required")
	}

	s.settingsMu.RLock()
	cur := s.settings.Clone()
	s.settingsMu.RUnlock()

	customRules, err := s.ListCustomRules()
	if err != nil {
		return ProfileBundleSummary{}, err
	}

	appearance := store.DefaultAppearanceSettings()
	if cur.Appearance != nil {
		appearance = *cur.Appearance
	}
	appearance.WallpaperFile = ""
	appearance.WallpaperName = ""

	bundle := ProfileBundle{
		Version:                 profileBundleVersion,
		App:                     Name,
		ExportedAt:              time.Now().UTC(),
		Profile:                 cur.Profile,
		ConfirmationLevel:       cur.ConfirmationLevel,
		ExecutionStrategy:       cur.ExecutionStrategy,
		QuarantineRetentionDays: cur.QuarantineRetentionDays,
		ScanRoots:               append([]string(nil), cur.ScanRoots...),
		ProtectedExtensions:     append([]string(nil), cur.ProtectedExtensions...),
		RuleOverrides:           append([]domain.RuleOverride(nil), cur.RuleOverrides...),
		Appearance:              appearance,
		CustomRules:             customRules,
	}

	encoded, err := json.MarshalIndent(bundle, "", "  ")
	if err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("encode profile bundle: %w", err)
	}
	encoded = append(encoded, '\n')

	if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("create export directory: %w", err)
	}
	tmpPath := destPath + ".tmp"
	if err := os.WriteFile(tmpPath, encoded, 0o600); err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("write profile bundle: %w", err)
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		return ProfileBundleSummary{}, fmt.Errorf("finalise profile bundle: %w", err)
	}

	return ProfileBundleSummary{
		Path:           destPath,
		Profile:        bundle.Profile,
		RuleOverrides:  len(bundle.RuleOverrides),
		CustomRules:    len(bundle.CustomRules),
		ScanRoots:      len(bundle.ScanRoots),
		ProtectedExts:  len(bundle.ProtectedExtensions),
		AppearanceMode: bundle.Appearance.Mode,
	}, nil
}

// ImportProfileBundle validates and imports a previously exported profile
// bundle, atomically updating settings and custom rules, reloading policy, and
// invalidating stale plans/tokens.
func (s *Service) ImportProfileBundle(srcPath string) (ProfileBundleSummary, error) {
	if s.settingsStore == nil {
		return ProfileBundleSummary{}, ErrExecutionUnavailable
	}
	srcPath = strings.TrimSpace(srcPath)
	if srcPath == "" {
		return ProfileBundleSummary{}, errors.New("import source path is required")
	}

	raw, err := os.ReadFile(srcPath)
	if err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("read profile bundle: %w", err)
	}
	var bundle ProfileBundle
	if err := json.Unmarshal(raw, &bundle); err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("parse profile bundle: %w", err)
	}
	if bundle.Version != profileBundleVersion {
		return ProfileBundleSummary{}, fmt.Errorf("unsupported profile bundle version %d", bundle.Version)
	}
	if bundle.App != "" && !strings.EqualFold(bundle.App, Name) {
		return ProfileBundleSummary{}, fmt.Errorf("bundle belongs to %q, not %s", bundle.App, Name)
	}

	// Validate custom rules up front before modifying anything.
	validatedRules := make([]domain.Rule, 0, len(bundle.CustomRules))
	for i, cr := range bundle.CustomRules {
		name := strings.TrimSpace(cr.Name)
		if name == "" {
			return ProfileBundleSummary{}, fmt.Errorf("custom rule #%d is missing a name", i+1)
		}
		cleanPaths := cleanNonEmptyList(cr.Paths)
		if len(cleanPaths) == 0 {
			return ProfileBundleSummary{}, fmt.Errorf("custom rule %q has no target paths", name)
		}
		for _, p := range cleanPaths {
			if paths.ContainsParentTraversal(p) {
				return ProfileBundleSummary{}, fmt.Errorf("custom rule %q contains unsafe parent traversal path %q", name, p)
			}
		}
		if !cr.Scope.Valid() {
			return ProfileBundleSummary{}, fmt.Errorf("custom rule %q has invalid scope %q", name, cr.Scope)
		}
		if !cr.Risk.Valid() || cr.Risk == domain.RiskProtected {
			return ProfileBundleSummary{}, fmt.Errorf("custom rule %q has invalid risk %q", name, cr.Risk)
		}
		minAge := strings.TrimSpace(cr.MinAge)
		if minAge != "" {
			if _, err := presets.ParseDuration(minAge); err != nil {
				return ProfileBundleSummary{}, fmt.Errorf("custom rule %q has invalid minAge %q: %w", name, minAge, err)
			}
		}
		if cr.MinSize < 0 {
			return ProfileBundleSummary{}, fmt.Errorf("custom rule %q has negative minSize", name)
		}
		ruleID := strings.TrimSpace(cr.ID)
		if ruleID == "" {
			ruleID = uniqueCustomRuleID(name, validatedRules)
		}
		cat := strings.TrimSpace(cr.Category)
		if cat == "" {
			cat = "custom"
		}
		validatedRules = append(validatedRules, domain.Rule{
			ID:          ruleID,
			Revision:    1,
			Name:        name,
			Description: strings.TrimSpace(cr.Description),
			Category:    cat,
			Scope:       cr.Scope,
			Paths:       cleanPaths,
			Exclude:     cleanNonEmptyList(cr.Exclude),
			Conditions: domain.Conditions{
				MinAge:     minAge,
				MinSize:    cr.MinSize,
				Extensions: normaliseExtensions(cr.Extensions),
			},
			Risk:            cr.Risk,
			SuggestedAction: domain.ActionQuarantine,
			Requires: domain.Requires{
				AppClosed: cleanNonEmptyList(cr.AppClosed),
				Elevation: cr.Elevation,
			},
			EnabledByDefault: cr.Enabled,
			Source: domain.RuleSource{
				Kind:     "user",
				Reviewed: true,
				AutoTags: cleanNonEmptyList(cr.AutoTags),
			},
		})
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()

	next := s.settings.Clone()
	next.Profile = bundle.Profile
	next.ConfirmationLevel = bundle.ConfirmationLevel
	next.ExecutionStrategy = bundle.ExecutionStrategy
	next.QuarantineRetentionDays = bundle.QuarantineRetentionDays
	next.ScanRoots = append([]string(nil), bundle.ScanRoots...)
	next.ProtectedExtensions = append([]string(nil), bundle.ProtectedExtensions...)
	next.RuleOverrides = append([]domain.RuleOverride(nil), bundle.RuleOverrides...)

	// Preserve existing local wallpaper while importing theme/font/accent/veil.
	var existingWallpaperFile, existingWallpaperName string
	if next.Appearance != nil {
		existingWallpaperFile = next.Appearance.WallpaperFile
		existingWallpaperName = next.Appearance.WallpaperName
	}
	importedAppearance := bundle.Appearance
	importedAppearance.WallpaperFile = existingWallpaperFile
	importedAppearance.WallpaperName = existingWallpaperName
	next.Appearance = &importedAppearance

	normalised := store.NormalizeSettings(next)
	if err := normalised.Validate(); err != nil {
		return ProfileBundleSummary{}, fmt.Errorf("invalid settings in bundle: %w", err)
	}

	// Write custom rules pack if present before reloading policy.
	if len(validatedRules) > 0 {
		customPreset := domain.Preset{
			SchemaVersion: 1,
			ID:            CustomPresetID,
			Name:          "Custom rules",
			Version:       "0.1.0",
			License:       "Local-User",
			Description:   "User-defined declarative rules created in Kustos.",
			Rules:         validatedRules,
		}
		if err := presets.Validate(customPreset); err != nil {
			return ProfileBundleSummary{}, fmt.Errorf("validate imported custom rules: %w", err)
		}
		if err := s.settingsStore.WriteJSON(customPresetRelPath, customPreset); err != nil {
			return ProfileBundleSummary{}, fmt.Errorf("save imported custom rules: %w", err)
		}
	}

	loaded, err := presets.LoadWithUser(s.settingsStore)
	if err != nil {
		return ProfileBundleSummary{}, err
	}
	prevSettings := s.settings
	s.settings = normalised
	if err := s.rebuildPolicyLocked(loaded); err != nil {
		s.settings = prevSettings
		return ProfileBundleSummary{}, err
	}
	if err := s.settingsStore.SaveSettings(normalised); err != nil {
		s.settings = prevSettings
		return ProfileBundleSummary{}, fmt.Errorf("save imported settings: %w", err)
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}

	mode := store.DefaultAppearanceSettings().Mode
	if normalised.Appearance != nil && normalised.Appearance.Mode != "" {
		mode = normalised.Appearance.Mode
	}

	return ProfileBundleSummary{
		Path:           srcPath,
		Profile:        normalised.Profile,
		RuleOverrides:  len(normalised.RuleOverrides),
		CustomRules:    len(validatedRules),
		ScanRoots:      len(normalised.ScanRoots),
		ProtectedExts:  len(normalised.ProtectedExtensions),
		AppearanceMode: mode,
	}, nil
}
