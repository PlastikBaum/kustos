import { Events } from "@wailsio/runtime";
import { KustosService } from "../../bindings/kustos";
import type {
  AppearanceDTO,
  CustomRuleInput,
  CustomRuleTestResult,
  DiskAnalysis,
  DiskCategoryUsage,
  DiskFileUsage,
  DiskFolderUsage,
  DuplicateFile,
  DuplicateGroup,
  DuplicateScanRequest,
  DuplicateScanResult,
  ExecutionDetail,
  ExecutionSummary,
  GeneratedRuleDraft,
  Info,
  OnlineMode,
  OnlineStatus,
  PlanListEntry,
  PolicyRule,
  PolicySettings,
  ProfileBundleSummary,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
  QuarantineSummary,
  QuickCleanResult,
  PresetSummary,
  RelocationSuggestion,
  RuleBreakdown,
  ScanBreakdown,
  ScanListEntry,
  ScanPage,
  ScanPageRequest,
  ScanSelectRequest,
  ScanSelectResult,
  ScanStartRequest,
  ScanStartResult,
  SystemGiant,
  TrustedKeySummary,
  UpdateApplyResult,
  UpdateCheckResult,
  UpdateSettingsDTO,
  UserPackDiff,
  UserPackPreview,
  UserPackRuleChange,
  UserPackRuleDiff,
  UserPackRuleSummary,
  UserPackVersion,
} from "../../bindings/kustos/internal/app/models";
import { ScanStatus } from "../../bindings/kustos/internal/app/models";
import type { Candidate, Plan } from "../../bindings/kustos/internal/domain/models";
import { Risk, Scope } from "../../bindings/kustos/internal/domain/models";
import type { PlanRequest } from "../../bindings/kustos/internal/engine/models";
import type { VolumeUsage } from "../../bindings/kustos/internal/platform/windows/models";

export type ExecutionProgress = {
  processed: number;
  total: number;
  current?: string;
  message?: string;
};

export type DiskAnalysisProgress = {
  mountPoint: string;
  files: number;
  dirs: number;
  bytes: number;
  currentPath?: string;
};

export type ScanProgressEvent = {
  scanId: string;
  status: ScanStatus;
  files: number;
  dirs: number;
  bytes: number;
  candidates: number;
  completedRules?: number;
  totalRules?: number;
};

export { Risk, ScanStatus, Scope };
export type {
  AppearanceDTO,
  Candidate,
  CustomRuleInput,
  CustomRuleTestResult,
  DiskAnalysis,
  DiskCategoryUsage,
  DiskFileUsage,
  DiskFolderUsage,
  DuplicateFile,
  DuplicateGroup,
  DuplicateScanRequest,
  DuplicateScanResult,
  ExecutionDetail,
  ExecutionSummary,
  GeneratedRuleDraft,
  Info,
  OnlineMode,
  OnlineStatus,
  Plan,
  PlanListEntry,
  PlanRequest,
  PolicyRule,
  PolicySettings,
  PresetSummary,
  ProfileBundleSummary,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
  QuarantineSummary,
  QuickCleanResult,
  RelocationSuggestion,
  RuleBreakdown,
  ScanBreakdown,
  ScanListEntry,
  ScanPage,
  ScanPageRequest,
  ScanSelectRequest,
  ScanSelectResult,
  ScanStartRequest,
  ScanStartResult,
  SystemGiant,
  TrustedKeySummary,
  UpdateApplyResult,
  UpdateCheckResult,
  UpdateSettingsDTO,
  UserPackDiff,
  UserPackPreview,
  UserPackRuleChange,
  UserPackRuleDiff,
  UserPackRuleSummary,
  UserPackVersion,
  VolumeUsage,
};

/**
 * The only module allowed to import generated Wails bindings.
 * UI code depends on this facade so it can be tested with a mock later.
 */
export type QuarantineCleanupProgress = {
  done: number;
  total: number;
  purged: number;
  failed: number;
  bytes: number;
  currentPath?: string;
};

export const bridge = {
  info: () => KustosService.Info(),
  getAppearance: () => KustosService.GetAppearance(),
  setAppearance: (input: AppearanceDTO) => KustosService.SetAppearance(input),
  onlineStatus: () => KustosService.OnlineStatus(),
  listVolumes: () => KustosService.ListVolumes(),
  analyseVolume: (mountPoint: string) => KustosService.AnalyseVolume(mountPoint),
  getCachedVolumeAnalysis: (mountPoint: string) =>
    KustosService.GetCachedVolumeAnalysis(mountPoint),
  cancelDiskAnalysis: () => KustosService.CancelDiskAnalysis(),
  onDiskAnalysisProgress: (handler: (progress: DiskAnalysisProgress) => void) =>
    Events.On("kustos:disk-analysis-progress", (event) => {
      handler(event.data as DiskAnalysisProgress);
    }),
  onScanProgress: (handler: (progress: ScanProgressEvent) => void) =>
    Events.On("kustos:scan-progress", (event) => {
      handler(event.data as ScanProgressEvent);
    }),
  relocationSuggestions: () => KustosService.RelocationSuggestions(),
  cleanRelocationOldCache: (id: string) => KustosService.CleanRelocationOldCache(id),
  pickFile: (title: string, filterDisplay = "", filterPattern = "") =>
    KustosService.PickFile(title, filterDisplay, filterPattern),
  pickDirectory: (title: string) => KustosService.PickDirectory(title),
  pickSaveFile: (
    title: string,
    defaultFilename = "kustos-profile.json",
    filterDisplay = "JSON files",
    filterPattern = "*.json",
  ) => KustosService.PickSaveFile(title, defaultFilename, filterDisplay, filterPattern),
  openDataFolder: () => KustosService.OpenDataFolder(),
  revealPath: (path: string) => KustosService.RevealPath(path),
  openPowerShell: (dir = "") => KustosService.OpenPowerShell(dir),
  systemGiants: () => KustosService.SystemGiants(),
  quickCleanSafeCandidates: (scanID: string, candidateIDs: string[], directDelete: boolean) =>
    KustosService.QuickCleanSafeCandidates(scanID, candidateIDs, directDelete),
  quarantineDuplicatePaths: (paths: string[]) => KustosService.QuarantineDuplicatePaths(paths),
  listPresets: () => KustosService.ListPresets(),
  listScans: () => KustosService.ListScans(),
  deleteScan: (scanID: string) => KustosService.DeleteScan(scanID),
  listPlans: () => KustosService.ListPlans(),
  listExecutions: () => KustosService.ListExecutions(),
  getExecution: (executionID: string) => KustosService.GetExecution(executionID),
  undoExecution: (executionID: string) => KustosService.UndoExecution(executionID),
  undoExecutionItem: (executionID: string, candidateID: string) =>
    KustosService.UndoExecutionItem(executionID, candidateID),
  quarantineSummary: () => KustosService.QuarantineSummary(),
  exportProfileBundle: (destPath: string) => KustosService.ExportProfileBundle(destPath),
  importProfileBundle: (srcPath: string) => KustosService.ImportProfileBundle(srcPath),
  getPolicySettings: () => KustosService.GetPolicySettings(),
  setProfile: (profile: string) => KustosService.SetProfile(profile),
  setConfirmationLevel: (level: string) => KustosService.SetConfirmationLevel(level),
  setExecutionStrategy: (strategy: string) => KustosService.SetExecutionStrategy(strategy),
  setQuarantineRetentionDays: (days: number) => KustosService.SetQuarantineRetentionDays(days),
  previewQuarantineCleanup: () => KustosService.PreviewQuarantineCleanup(),
  purgeExpiredQuarantine: (phrase: string) => KustosService.PurgeExpiredQuarantine(phrase),
  previewAllQuarantineCleanup: () => KustosService.PreviewAllQuarantineCleanup(),
  purgeAllQuarantine: (phrase: string) => KustosService.PurgeAllQuarantine(phrase),
  prepareElevationJob: (planID: string, token: string) =>
    KustosService.PrepareElevationJob(planID, token),
  launchElevationJob: (jobID: string) => KustosService.LaunchElevationJob(jobID),
  previewUserPreset: (path: string) => KustosService.PreviewUserPreset(path),
  importUserPreset: (path: string) => KustosService.ImportUserPreset(path),
  listTrustedKeys: () => KustosService.ListTrustedKeys(),
  trustPresetKey: (keyID: string, publisher: string, publicKeyPath: string) =>
    KustosService.TrustPresetKey(keyID, publisher, publicKeyPath),
  removeTrustedKey: (keyID: string) => KustosService.RemoveTrustedKey(keyID),
  replaceTrustedKey: (keyID: string, publisher: string, publicKeyPath: string) =>
    KustosService.ReplacePresetKey(keyID, publisher, publicKeyPath),
  listUserPackVersions: (presetID: string) => KustosService.ListUserPackVersions(presetID),
  setUserPackPinned: (presetID: string, pinned: boolean) =>
    KustosService.SetUserPackPinned(presetID, pinned),
  rollbackUserPack: (presetID: string, version: string) =>
    KustosService.RollbackUserPack(presetID, version),
  diffUserPackVersions: (presetID: string, fromVersion: string, toVersion: string) =>
    KustosService.DiffUserPackVersions(presetID, fromVersion, toVersion),
  setScanScope: (roots: string[], extensions: string[]) =>
    KustosService.SetScanScope(roots, extensions),
  setRuleEnabled: (presetID: string, ruleID: string, enabled: boolean) =>
    KustosService.SetRuleEnabled(presetID, ruleID, enabled),
  setPackEnabled: (presetID: string, enabled: boolean) =>
    KustosService.SetPackEnabled(presetID, enabled),
  setRuleRisk: (presetID: string, ruleID: string, risk: Risk) =>
    KustosService.SetRuleRisk(presetID, ruleID, risk),
  resetRuleOverrides: () => KustosService.ResetRuleOverrides(),
  listCustomRules: () => KustosService.ListCustomRules(),
  saveCustomRule: (input: CustomRuleInput) => KustosService.SaveCustomRule(input),
  deleteCustomRule: (ruleID: string) => KustosService.DeleteCustomRule(ruleID),
  generateCustomRuleDraft: (input: CustomRuleInput) =>
    KustosService.GenerateCustomRuleDraft(input),
  testCustomRule: (input: CustomRuleInput) => KustosService.TestCustomRule(input),
  startScan: (request: ScanStartRequest) => KustosService.StartScan(request),
  getScanPage: (request: ScanPageRequest) => KustosService.GetScanPage(request),
  selectScanCandidates: (request: ScanSelectRequest) =>
    KustosService.SelectScanCandidates(request),
  findDuplicates: (request: DuplicateScanRequest) =>
    KustosService.FindDuplicates(request),
  cancelDuplicateScan: () => KustosService.CancelDuplicateScan(),
  cancelScan: (scanID: string) => KustosService.CancelScan(scanID),
  buildPlan: (request: PlanRequest) => KustosService.BuildPlan(request),
  getPlan: (planID: string) => KustosService.GetPlan(planID),
  discardPlan: (planID: string) => KustosService.DiscardPlan(planID),
  planChallenge: (planID: string) => KustosService.PlanChallenge(planID),
  confirmPlan: (planID: string, answer: string) => KustosService.ConfirmPlan(planID, answer),
  executePlan: (planID: string, token: string) => KustosService.ExecutePlan(planID, token),
  cancelExecution: () => KustosService.CancelExecution(),
  onExecutionProgress: (handler: (progress: ExecutionProgress) => void) =>
    Events.On("kustos:execution-progress", (event) => {
      handler(event.data as ExecutionProgress);
    }),
  onQuarantineCleanupProgress: (handler: (progress: QuarantineCleanupProgress) => void) =>
    Events.On("kustos:quarantine-cleanup-progress", (event) => {
      handler(event.data as QuarantineCleanupProgress);
    }),
  getUpdateSettings: () => KustosService.GetUpdateSettings(),
  setUpdateSettings: (input: UpdateSettingsDTO) => KustosService.SetUpdateSettings(input),
  checkForUpdate: (includePrereleases: boolean) => KustosService.CheckForUpdate(includePrereleases),
  applyUpdate: (downloadURL: string, checksumURL: string) =>
    KustosService.ApplyUpdate(downloadURL, checksumURL),
};
