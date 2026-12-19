package app

import (
	"fmt"

	"kustos/internal/domain"
	"kustos/internal/engine/policy"
	"kustos/presets"
)

// UserPackRuleSummary is the preview form of one imported pack rule.
type UserPackRuleSummary struct {
	ID               string       `json:"id"`
	Name             string       `json:"name"`
	Risk             domain.Risk  `json:"risk"`
	Scope            domain.Scope `json:"scope"`
	Category         string       `json:"category,omitempty"`
	SourceKind       string       `json:"sourceKind,omitempty"`
	SourceReviewed   bool         `json:"sourceReviewed"`
	EnabledByDefault bool         `json:"enabledByDefault"`
	PathCount        int          `json:"pathCount"`
}

// UserPackPreview is a read-only import report for one local preset file.
type UserPackPreview struct {
	ID              string                `json:"id"`
	Name            string                `json:"name"`
	Version         string                `json:"version"`
	License         string                `json:"license"`
	Description     string                `json:"description,omitempty"`
	RuleCount       int                   `json:"ruleCount"`
	Rules           []UserPackRuleSummary `json:"rules"`
	Warnings        []string              `json:"warnings,omitempty"`
	CanImport       bool                  `json:"canImport"`
	Signed          bool                  `json:"signed"`
	Publisher       string                `json:"publisher,omitempty"`
	SignatureStatus string                `json:"signatureStatus"`
}

func previewFromInspection(inspection presets.UserPackInspection) UserPackPreview {
	preset := inspection.Preset
	preview := UserPackPreview{
		ID:          preset.ID,
		Name:        preset.Name,
		Version:     preset.Version,
		License:     preset.License,
		Description: preset.Description,
		RuleCount:   len(preset.Rules),
		Warnings:    append([]string(nil), inspection.Warnings...),
		CanImport:   inspection.CanImport,
		Signed:      inspection.Signed,
		Publisher:   inspection.Publisher,
	}
	if inspection.Signed {
		preview.SignatureStatus = "verified by " + inspection.Publisher
	} else {
		preview.SignatureStatus = "unsigned — no publisher signature"
	}
	for _, rule := range preset.Rules {
		preview.Rules = append(preview.Rules, UserPackRuleSummary{
			ID:               rule.ID,
			Name:             rule.Name,
			Risk:             rule.Risk,
			Scope:            rule.Scope,
			Category:         rule.Category,
			SourceKind:       rule.Source.Kind,
			SourceReviewed:   rule.Source.Reviewed,
			EnabledByDefault: false,
			PathCount:        len(rule.Paths),
		})
	}
	return preview
}

// PreviewUserPreset validates a local pack file without writing anything.
func (s *Service) PreviewUserPreset(path string) (UserPackPreview, error) {
	if s.settingsStore == nil {
		return UserPackPreview{}, ErrExecutionUnavailable
	}
	inspection, err := presets.InspectUserPack(s.settingsStore, path)
	if err != nil {
		return UserPackPreview{}, err
	}
	return previewFromInspection(inspection), nil
}

// ImportUserPreset validates and stores a local user pack, then reloads the
// effective policy. Old plans become stale; outstanding challenges/tokens are
// cleared. Imported rules remain disabled by default.
func (s *Service) ImportUserPreset(path string) (UserPackPreview, error) {
	if s.settingsStore == nil {
		return UserPackPreview{}, ErrExecutionUnavailable
	}
	inspection, err := presets.InspectUserPack(s.settingsStore, path)
	if err != nil {
		return UserPackPreview{}, err
	}
	if !inspection.CanImport {
		return UserPackPreview{}, fmt.Errorf("preset %q cannot be imported: %s", inspection.Preset.ID, joinWarnings(inspection.Warnings))
	}
	if _, err := presets.ImportUserPack(s.settingsStore, path); err != nil {
		return UserPackPreview{}, err
	}
	loaded, err := presets.LoadWithUser(s.settingsStore)
	if err != nil {
		return UserPackPreview{}, err
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if err := s.rebuildPolicyLocked(loaded); err != nil {
		return UserPackPreview{}, err
	}
	if s.authorizer != nil {
		s.authorizer.Reset()
	}
	return previewFromInspection(inspection), nil
}

func joinWarnings(warnings []string) string {
	if len(warnings) == 0 {
		return "not importable"
	}
	result := warnings[0]
	for _, warning := range warnings[1:] {
		result += "; " + warning
	}
	return result
}

func (s *Service) rebuildPolicyLocked(loaded []domain.Preset) error {
	resolver := policy.New(loaded)
	resolved, err := resolver.Resolve(s.settings.RuleOverrides)
	if err != nil {
		return err
	}
	signature, err := policySignature(resolved, s.settings)
	if err != nil {
		return err
	}
	scanner := scannerForSettings(s.settings, resolved)
	s.scans.SetScannerAndPolicy(scanner, resolved.Versions, signature)
	s.presets = loaded
	s.policyResolver = resolver
	s.policySnapshot = resolved
	s.policySignature = signature
	return nil
}
