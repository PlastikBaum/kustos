package main

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"

	"kustos/internal/app"
	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/kernel"
)

// KustosService is the thin Wails binding facade. All behaviour lives in the
// application, engine, kernel and platform layers; this type only exposes DTOs.
type KustosService struct {
	service *app.Service
}

func NewKustosService(service *app.Service) *KustosService {
	service.SetEventSink(kernel.FuncEventSink(func(topic string, payload any) {
		instance := application.Get()
		if instance != nil && instance.Event != nil {
			instance.Event.Emit(topic, payload)
		}
	}))
	return &KustosService{service: service}
}

// Info returns the application build and rule-set summary.
func (k *KustosService) Info() app.Info {
	return k.service.Info()
}

// ListVolumes returns capacity statistics for mounted local drives.
func (k *KustosService) ListVolumes() ([]app.VolumeUsage, error) {
	return k.service.ListVolumes()
}

// AnalyseVolume returns a read-only file-category and top-folder breakdown for one volume,
// emitting live progress events via the kernel EventSink while walking.
func (k *KustosService) AnalyseVolume(mountPoint string) (app.DiskAnalysis, error) {
	return k.service.AnalyseVolume(mountPoint)
}

// GetCachedVolumeAnalysis returns a persisted drive breakdown if still valid.
func (k *KustosService) GetCachedVolumeAnalysis(mountPoint string) (app.CachedDiskAnalysis, error) {
	return k.service.GetCachedVolumeAnalysis(mountPoint)
}

// CancelDiskAnalysis requests cooperative cancellation of the active disk analysis.
func (k *KustosService) CancelDiskAnalysis() error {
	return k.service.CancelDiskAnalysis()
}

// CancelDuplicateScan requests cooperative cancellation of the active duplicate file scan.
func (k *KustosService) CancelDuplicateScan() {
	k.service.CancelDuplicateScan()
}

// RelocationSuggestions detects heavy caches on Drive C and suggests safe relocation commands.
func (k *KustosService) RelocationSuggestions() ([]app.RelocationSuggestion, error) {
	return k.service.RelocationSuggestions()
}

// CleanRelocationOldCache clears leftover files in a known C: cache folder after relocation.
func (k *KustosService) CleanRelocationOldCache(id string) (app.QuickCleanResult, error) {
	return k.service.CleanRelocationOldCache(id)
}

// OpenDataFolder opens Kustos's local data directory in Windows Explorer.
func (k *KustosService) OpenDataFolder() error {
	return k.service.OpenDataFolder()
}

// RevealPath selects a local path in Windows Explorer.
func (k *KustosService) RevealPath(path string) error {
	return k.service.RevealPath(path)
}

// OpenPowerShell opens an interactive Windows PowerShell window without auto-running commands.
func (k *KustosService) OpenPowerShell(dir string) error {
	return k.service.OpenPowerShell(dir)
}

// SystemGiants inspects large Drive C system files (virtual memory, hibernation, update cache).
func (k *KustosService) SystemGiants() []app.SystemGiant {
	return k.service.SystemGiants()
}

// QuickCleanSafeCandidates removes strictly verified Safe scan items directly or to Quarantine.
func (k *KustosService) QuickCleanSafeCandidates(scanID string, candidateIDs []string, directDelete bool) (app.QuickCleanResult, error) {
	return k.service.QuickCleanSafeCandidates(context.Background(), scanID, candidateIDs, directDelete)
}

// QuarantineDuplicatePaths moves user-selected duplicate files into Kustos Quarantine.
func (k *KustosService) QuarantineDuplicatePaths(paths []string) (app.QuickCleanResult, error) {
	return k.service.QuarantineDuplicatePaths(context.Background(), paths)
}

// OnlineStatus returns the status of optional online account/sync features.
func (k *KustosService) OnlineStatus() app.OnlineStatus {
	return k.service.OnlineStatus()
}

// PickFile opens a native OS file picker and returns the chosen path, or an
// empty string if the user cancelled.
func (k *KustosService) PickFile(title, filterDisplay, filterPattern string) (string, error) {
	instance := application.Get()
	if instance == nil || instance.Dialog == nil {
		return "", nil
	}
	dialog := instance.Dialog.OpenFile().
		SetTitle(title).
		CanChooseFiles(true).
		CanChooseDirectories(false)
	if filterPattern != "" {
		display := filterDisplay
		if display == "" {
			display = filterPattern
		}
		dialog.AddFilter(display, filterPattern)
	}
	return dialog.PromptForSingleSelection()
}

// PickDirectory opens a native OS folder picker and returns the chosen path,
// or an empty string if the user cancelled.
func (k *KustosService) PickDirectory(title string) (string, error) {
	instance := application.Get()
	if instance == nil || instance.Dialog == nil {
		return "", nil
	}
	return instance.Dialog.OpenFile().
		SetTitle(title).
		CanChooseFiles(false).
		CanChooseDirectories(true).
		PromptForSingleSelection()
}

// PickSaveFile opens a native OS save-file dialogue and returns the chosen path,
// or an empty string if the user cancelled.
func (k *KustosService) PickSaveFile(title, defaultFilename, filterDisplay, filterPattern string) (string, error) {
	instance := application.Get()
	if instance == nil || instance.Dialog == nil {
		return "", nil
	}
	dialog := instance.Dialog.SaveFile().
		SetMessage(title).
		SetFilename(defaultFilename)
	if filterPattern != "" {
		display := filterDisplay
		if display == "" {
			display = filterPattern
		}
		dialog.AddFilter(display, filterPattern)
	}
	return dialog.PromptForSingleSelection()
}

// ListPresets returns the installed Regelwerk presets.
func (k *KustosService) ListPresets() []app.PresetSummary {
	return k.service.ListPresets()
}

// ListScans returns recent scan sessions, including restored sessions.
func (k *KustosService) ListScans() []app.ScanListEntry {
	return k.service.ListScans()
}

// DeleteScan removes a saved scan record from local scan history.
func (k *KustosService) DeleteScan(scanID string) error {
	return k.service.DeleteScan(scanID)
}

// ListPlans returns valid plans for the current policy, newest first.
func (k *KustosService) ListPlans() ([]app.PlanListEntry, error) {
	return k.service.ListPlans()
}

// GetPolicySettings returns all rules with the current local user overrides.
func (k *KustosService) GetPolicySettings() (app.PolicySettings, error) {
	return k.service.GetPolicySettings()
}

// GetAppearance returns persisted theme, text size, accent colour, and wallpaper.
func (k *KustosService) GetAppearance() app.AppearanceDTO {
	return k.service.GetAppearance()
}

// SetAppearance persists theme, text size, accent colour, and wallpaper locally.
func (k *KustosService) SetAppearance(input app.AppearanceDTO) (app.AppearanceDTO, error) {
	return k.service.SetAppearance(input)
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

// PreviewAllQuarantineCleanup lists every active Kustos quarantine item without
// modifying anything.
func (k *KustosService) PreviewAllQuarantineCleanup() (app.QuarantineCleanupPreview, error) {
	return k.service.PreviewAllQuarantineCleanup()
}

// PurgeAllQuarantine permanently deletes all active Kustos quarantine items
// after the exact preview phrase is supplied.
func (k *KustosService) PurgeAllQuarantine(phrase string) (app.QuarantineCleanupResult, error) {
	return k.service.PurgeAllQuarantine(phrase)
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

// ListCustomRules returns user-defined rules in the local user.custom pack.
func (k *KustosService) ListCustomRules() ([]app.CustomRuleInput, error) {
	return k.service.ListCustomRules()
}

// SaveCustomRule creates or updates a custom declarative rule and reloads policy.
func (k *KustosService) SaveCustomRule(input app.CustomRuleInput) (app.PolicySettings, error) {
	return k.service.SaveCustomRule(input)
}

// DeleteCustomRule removes a custom rule and reloads policy.
func (k *KustosService) DeleteCustomRule(ruleID string) (app.PolicySettings, error) {
	return k.service.DeleteCustomRule(ruleID)
}

// GenerateCustomRuleDraft auto-completes a declarative rule from minimal input
// and returns explicit tags/notes for any auto-inferred fields.
func (k *KustosService) GenerateCustomRuleDraft(input app.CustomRuleInput) (app.GeneratedRuleDraft, error) {
	return k.service.GenerateCustomRuleDraft(input)
}

// StartScan starts a read-only scan session.
func (k *KustosService) StartScan(request app.ScanStartRequest) (app.ScanStartResult, error) {
	return k.service.StartScan(request)
}

// GetScanPage returns a paged view of a scan session.
func (k *KustosService) GetScanPage(request app.ScanPageRequest) (app.ScanPage, error) {
	return k.service.GetScanPage(request)
}

// SelectScanCandidates resolves matching candidate IDs across an entire scan session.
func (k *KustosService) SelectScanCandidates(request app.ScanSelectRequest) (app.ScanSelectResult, error) {
	return k.service.SelectScanCandidates(request)
}

// FindDuplicates performs a read-only 3-stage duplicate file search.
func (k *KustosService) FindDuplicates(request app.DuplicateScanRequest) (app.DuplicateScanResult, error) {
	return k.service.FindDuplicates(request)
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

// DiscardPlan removes a stored unreviewed plan by ID.
func (k *KustosService) DiscardPlan(planID string) error {
	return k.service.DiscardPlan(planID)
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

// CancelExecution requests cooperative cancellation of the active execution.
func (k *KustosService) CancelExecution() error {
	return k.service.CancelExecution()
}

// TestCustomRule evaluates a draft custom rule in strictly read-only mode.
func (k *KustosService) TestCustomRule(input app.CustomRuleInput) (app.CustomRuleTestResult, error) {
	return k.service.TestCustomRule(input)
}

// QuarantineSummary returns live item count and bytes held in Kustos quarantine.
func (k *KustosService) QuarantineSummary() (app.QuarantineSummary, error) {
	return k.service.QuarantineSummary()
}

// UndoExecutionItem restores a single quarantined item from an execution.
func (k *KustosService) UndoExecutionItem(executionID, candidateID string) (app.ExecutionDetail, error) {
	return k.service.UndoExecutionItem(executionID, candidateID)
}

// ExportProfileBundle exports local settings and custom rules to a JSON file.
func (k *KustosService) ExportProfileBundle(destPath string) (app.ProfileBundleSummary, error) {
	return k.service.ExportProfileBundle(destPath)
}

// ImportProfileBundle validates and imports settings and custom rules from a JSON file.
func (k *KustosService) ImportProfileBundle(srcPath string) (app.ProfileBundleSummary, error) {
	return k.service.ImportProfileBundle(srcPath)
}

// ExecutePlan runs a confirmed plan and emits per-candidate progress events
// via the kernel EventSink. The token is single-use and must come from ConfirmPlan.
func (k *KustosService) ExecutePlan(planID, token string) (app.ExecutionSummary, error) {
	return k.service.ExecutePlan(planID, token)
}

// GetUpdateSettings returns persisted in-app update preferences.
func (k *KustosService) GetUpdateSettings() app.UpdateSettingsDTO {
	return k.service.GetUpdateSettings()
}

// SetUpdateSettings persists in-app update preferences.
func (k *KustosService) SetUpdateSettings(input app.UpdateSettingsDTO) (app.UpdateSettingsDTO, error) {
	return k.service.SetUpdateSettings(input)
}

// CheckForUpdate queries public GitHub Releases over anonymous HTTPS.
func (k *KustosService) CheckForUpdate(includePrereleases bool) (app.UpdateCheckResult, error) {
	return k.service.CheckForUpdate(includePrereleases)
}

// ApplyUpdate downloads, verifies SHA-256, atomically swaps the executable, and restarts Kustos.
func (k *KustosService) ApplyUpdate(downloadURL, checksumURL string) (app.UpdateApplyResult, error) {
	return k.service.ApplyUpdate(downloadURL, checksumURL)
}
