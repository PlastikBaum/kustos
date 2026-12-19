package main

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"kustos/internal/app"
	"kustos/internal/domain"
	"kustos/internal/engine"
)

const executionProgressEvent = "kustos:execution-progress"

// KustosService is the thin Wails binding facade. All behaviour lives in the
// application, engine and platform layers; this type only exposes DTOs.
type KustosService struct {
	service *app.Service
}

func NewKustosService(service *app.Service) *KustosService {
	return &KustosService{service: service}
}

// Info returns the application build and rule-set summary.
func (k *KustosService) Info() app.Info {
	return k.service.Info()
}

// ListPresets returns the installed Regelwerk presets.
func (k *KustosService) ListPresets() []app.PresetSummary {
	return k.service.ListPresets()
}

// ListScans returns recent scan sessions, including restored sessions.
func (k *KustosService) ListScans() []app.ScanListEntry {
	return k.service.ListScans()
}

// ListPlans returns valid plans for the current policy, newest first.
func (k *KustosService) ListPlans() ([]app.PlanListEntry, error) {
	return k.service.ListPlans()
}

// GetPolicySettings returns all rules with the current local user overrides.
func (k *KustosService) GetPolicySettings() (app.PolicySettings, error) {
	return k.service.GetPolicySettings()
}

// SetProfile changes the default scan profile.
func (k *KustosService) SetProfile(profile string) (app.PolicySettings, error) {
	return k.service.SetProfile(profile)
}

// SetScanScope changes scan roots and user-added protected extensions.
func (k *KustosService) SetScanScope(roots, extensions []string) (app.PolicySettings, error) {
	return k.service.SetScanScope(roots, extensions)
}

// SetConfirmationLevel changes the phrase rules for future plan challenges.
func (k *KustosService) SetConfirmationLevel(level string) (app.PolicySettings, error) {
	return k.service.SetConfirmationLevel(level)
}

// SetExecutionStrategy changes quarantine versus Windows Recycle Bin execution.
func (k *KustosService) SetExecutionStrategy(strategy string) (app.PolicySettings, error) {
	return k.service.SetExecutionStrategy(strategy)
}

// SetQuarantineRetentionDays changes the expiry window for quarantine cleanup.
func (k *KustosService) SetQuarantineRetentionDays(days int) (app.PolicySettings, error) {
	return k.service.SetQuarantineRetentionDays(days)
}

// PreviewQuarantineCleanup lists expired Kustos quarantine items without
// modifying anything.
func (k *KustosService) PreviewQuarantineCleanup() (app.QuarantineCleanupPreview, error) {
	return k.service.PreviewQuarantineCleanup()
}

// PurgeExpiredQuarantine permanently deletes expired Kustos quarantine items
// after the exact preview phrase is supplied.
func (k *KustosService) PurgeExpiredQuarantine(phrase string) (app.QuarantineCleanupResult, error) {
	return k.service.PurgeExpiredQuarantine(phrase)
}

// PrepareElevationJob consumes a confirmed plan token and writes a job-scoped
// elevation request. It does not launch UAC.
func (k *KustosService) PrepareElevationJob(planID, token string) (string, error) {
	return k.service.PrepareElevationJob(planID, token)
}

// LaunchElevationJob asks Windows to start the elevation helper for jobID.
func (k *KustosService) LaunchElevationJob(jobID string) error {
	return k.service.LaunchElevationJob(jobID)
}

// PreviewUserPreset validates a local preset file without importing it.
func (k *KustosService) PreviewUserPreset(path string) (app.UserPackPreview, error) {
	return k.service.PreviewUserPreset(path)
}

// ImportUserPreset imports a validated local preset file and reloads policy.
func (k *KustosService) ImportUserPreset(path string) (app.UserPackPreview, error) {
	return k.service.ImportUserPreset(path)
}

// ListTrustedKeys lists locally trusted preset signing keys.
func (k *KustosService) ListTrustedKeys() ([]app.TrustedKeySummary, error) {
	return k.service.ListTrustedKeys()
}

// TrustPresetKey registers a local base64 Ed25519 public key.
func (k *KustosService) TrustPresetKey(keyID, publisher, publicKeyPath string) (app.TrustedKeySummary, error) {
	return k.service.TrustPresetKey(keyID, publisher, publicKeyPath)
}

// RemoveTrustedKey removes a local trusted preset signing key.
func (k *KustosService) RemoveTrustedKey(keyID string) error {
	return k.service.RemoveTrustedKey(keyID)
}

// ReplacePresetKey atomically replaces an existing trusted publisher key.
func (k *KustosService) ReplacePresetKey(keyID, publisher, publicKeyPath string) (app.TrustedKeySummary, error) {
	return k.service.ReplacePresetKey(keyID, publisher, publicKeyPath)
}

// SetPackEnabled toggles every rule in one preset.
func (k *KustosService) SetPackEnabled(presetID string, enabled bool) (app.PolicySettings, error) {
	return k.service.SetPackEnabled(presetID, enabled)
}

// ListUserPackVersions lists the current and retained versions of a user pack.
func (k *KustosService) ListUserPackVersions(presetID string) ([]app.UserPackVersion, error) {
	return k.service.ListUserPackVersions(presetID)
}

// SetUserPackPinned pins or unpins a local user pack.
func (k *KustosService) SetUserPackPinned(presetID string, pinned bool) error {
	return k.service.SetUserPackPinned(presetID, pinned)
}

// RollbackUserPack activates a retained pack version and reloads policy.
func (k *KustosService) RollbackUserPack(presetID, version string) (app.PolicySettings, error) {
	return k.service.RollbackUserPack(presetID, version)
}

// DiffUserPackVersions compares two retained user-pack versions.
func (k *KustosService) DiffUserPackVersions(presetID, fromVersion, toVersion string) (app.UserPackDiff, error) {
	return k.service.DiffUserPackVersions(presetID, fromVersion, toVersion)
}

// SetRuleEnabled toggles one rule and persists the local override.
func (k *KustosService) SetRuleEnabled(presetID, ruleID string, enabled bool) (app.PolicySettings, error) {
	return k.service.SetRuleEnabled(presetID, ruleID, enabled)
}

// SetRuleRisk raises or resets one rule's effective risk.
func (k *KustosService) SetRuleRisk(presetID, ruleID string, risk domain.Risk) (app.PolicySettings, error) {
	return k.service.SetRuleRisk(presetID, ruleID, risk)
}

// ResetRuleOverrides removes all local rule overrides.
func (k *KustosService) ResetRuleOverrides() (app.PolicySettings, error) {
	return k.service.ResetRuleOverrides()
}

// StartScan starts a read-only scan session.
func (k *KustosService) StartScan(request app.ScanStartRequest) (app.ScanStartResult, error) {
	return k.service.StartScan(request)
}

// GetScanPage returns a paged view of a scan session.
func (k *KustosService) GetScanPage(request app.ScanPageRequest) (app.ScanPage, error) {
	return k.service.GetScanPage(request)
}

// CancelScan requests cancellation of a running scan session.
func (k *KustosService) CancelScan(scanID string) error {
	return k.service.CancelScan(scanID)
}

// BuildPlan freezes selected candidates into an immutable plan.
func (k *KustosService) BuildPlan(request engine.PlanRequest) (domain.Plan, error) {
	return k.service.BuildPlan(request)
}

// GetPlan returns an immutable plan by ID.
func (k *KustosService) GetPlan(planID string) (domain.Plan, error) {
	return k.service.GetPlan(planID)
}

// PlanChallenge issues a confirmation phrase for a plan.
func (k *KustosService) PlanChallenge(planID string) (string, error) {
	return k.service.PlanChallenge(planID)
}

// ConfirmPlan validates the typed challenge and returns a single-use token.
func (k *KustosService) ConfirmPlan(planID, answer string) (string, error) {
	return k.service.ConfirmPlan(planID, answer)
}

// ListExecutions returns durable execution summaries, newest first.
func (k *KustosService) ListExecutions() ([]app.ExecutionSummary, error) {
	return k.service.ListExecutions()
}

// GetExecution returns the summary and candidate results of one execution.
func (k *KustosService) GetExecution(executionID string) (app.ExecutionDetail, error) {
	return k.service.GetExecution(executionID)
}

// UndoExecution restores applied quarantine items for one execution.
func (k *KustosService) UndoExecution(executionID string) (app.ExecutionSummary, error) {
	return k.service.UndoExecution(executionID)
}

// ExecutePlan runs a confirmed plan and emits per-candidate progress events.
// The token is single-use and must come from ConfirmPlan.
func (k *KustosService) ExecutePlan(planID, token string) (app.ExecutionSummary, error) {
	return k.service.ExecutePlanWithProgress(planID, token, func(progress engine.ExecutionProgress) {
		instance := application.Get()
		if instance != nil && instance.Event != nil {
			instance.Event.Emit(executionProgressEvent, progress)
		}
	})
}
