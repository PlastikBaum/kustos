import { Events } from "@wailsio/runtime";
import { KustosService } from "../../bindings/kustos";
import type {
  ExecutionDetail,
  ExecutionSummary,
  Info,
  PlanListEntry,
  PolicySettings,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
  PresetSummary,
  ScanListEntry,
  ScanPage,
  ScanPageRequest,
  ScanStartRequest,
  ScanStartResult,
  TrustedKeySummary,
  UserPackDiff,
  UserPackPreview,
  UserPackRuleChange,
  UserPackRuleDiff,
  UserPackRuleSummary,
  UserPackVersion,
} from "../../bindings/kustos/internal/app/models";
import { ScanStatus } from "../../bindings/kustos/internal/app/models";
import type { Candidate, Plan } from "../../bindings/kustos/internal/domain/models";
import { Risk } from "../../bindings/kustos/internal/domain/models";
import type { PlanRequest } from "../../bindings/kustos/internal/engine/models";

export type ExecutionProgress = {
  processed: number;
  total: number;
  current?: string;
  message?: string;
};

export { Risk, ScanStatus };
export type {
  Candidate,
  ExecutionDetail,
  ExecutionSummary,
  Info,
  Plan,
  PlanListEntry,
  PlanRequest,
  PolicySettings,
  PresetSummary,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
  ScanListEntry,
  ScanPage,
  ScanPageRequest,
  ScanStartRequest,
  ScanStartResult,
  TrustedKeySummary,
  UserPackDiff,
  UserPackPreview,
  UserPackRuleChange,
  UserPackRuleDiff,
  UserPackRuleSummary,
  UserPackVersion,
};

/**
 * The only module allowed to import generated Wails bindings.
 * UI code depends on this facade so it can be tested with a mock later.
 */
export const bridge = {
  info: () => KustosService.Info(),
  listPresets: () => KustosService.ListPresets(),
  listScans: () => KustosService.ListScans(),
  listPlans: () => KustosService.ListPlans(),
  listExecutions: () => KustosService.ListExecutions(),
  getExecution: (executionID: string) => KustosService.GetExecution(executionID),
  undoExecution: (executionID: string) => KustosService.UndoExecution(executionID),
  getPolicySettings: () => KustosService.GetPolicySettings(),
  setProfile: (profile: string) => KustosService.SetProfile(profile),
  setConfirmationLevel: (level: string) => KustosService.SetConfirmationLevel(level),
  setExecutionStrategy: (strategy: string) => KustosService.SetExecutionStrategy(strategy),
  setQuarantineRetentionDays: (days: number) => KustosService.SetQuarantineRetentionDays(days),
  previewQuarantineCleanup: () => KustosService.PreviewQuarantineCleanup(),
  purgeExpiredQuarantine: (phrase: string) => KustosService.PurgeExpiredQuarantine(phrase),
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
  startScan: (request: ScanStartRequest) => KustosService.StartScan(request),
  getScanPage: (request: ScanPageRequest) => KustosService.GetScanPage(request),
  cancelScan: (scanID: string) => KustosService.CancelScan(scanID),
  buildPlan: (request: PlanRequest) => KustosService.BuildPlan(request),
  getPlan: (planID: string) => KustosService.GetPlan(planID),
  planChallenge: (planID: string) => KustosService.PlanChallenge(planID),
  confirmPlan: (planID: string, answer: string) => KustosService.ConfirmPlan(planID, answer),
  executePlan: (planID: string, token: string) => KustosService.ExecutePlan(planID, token),
  onExecutionProgress: (handler: (progress: ExecutionProgress) => void) =>
    Events.On("kustos:execution-progress", (event) => {
      handler(event.data as ExecutionProgress);
    }),
};
