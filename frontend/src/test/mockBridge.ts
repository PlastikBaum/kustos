import { vi } from "vitest";
import { Scope } from "../../bindings/kustos/internal/domain/models";
import type {
  Candidate,
  ExecutionDetail,
  ExecutionSummary,
  Info,
  Plan,
  PlanListEntry,
  PolicySettings,
  PresetSummary,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
  ScanListEntry,
  ScanPage as ScanPageModel,
  TrustedKeySummary,
  UserPackDiff,
  UserPackPreview,
  UserPackVersion,
} from "../lib/bridge";
import { bridge, Risk, ScanStatus } from "../lib/bridge";

export function sampleInfo(): Info {
  return {
    name: "Kustos",
    version: "0.1.0",
    commit: "test",
    buildDate: "2026-12-19",
    description: "A careful custodian for your disk.",
    ruleSystem: "Regelwerk",
    os: "windows",
    arch: "amd64",
    goVersion: "go1.27",
    presetCount: 1,
    ruleCount: 1,
    elevated: false,
  };
}

export function samplePresets(): PresetSummary[] {
  return [
    {
      id: "builtin.core",
      name: "Core",
      version: "0.1.0",
      description: "Conservative cleanup rules.",
      ruleCount: 4,
    },
  ];
}

export function sampleUserPackPreset(): PresetSummary {
  return {
    id: "community.demo",
    name: "Community Demo",
    version: "2.0.0",
    description: "Imported community pack.",
    ruleCount: 1,
  };
}

export function sampleUserPackDiff(overrides: Partial<UserPackDiff> = {}): UserPackDiff {
  return {
    presetId: "community.demo",
    fromVersion: "2.0.0",
    toVersion: "1.0.0",
    added: [{ ruleId: "community.new", name: "New rule", risk: "safe" }],
    removed: [{ ruleId: "community.old", name: "Old rule", risk: "caution" }],
    changed: [
      {
        ruleId: "community.demo.temp",
        name: "Community demo temp files",
        changes: ["risk: safe -> caution", "paths changed: %TEMP% -> %LOCALAPPDATA%\\Temp"],
      },
    ],
    ...overrides,
  };
}

export function sampleUserPackVersion(overrides: Partial<UserPackVersion> = {}): UserPackVersion {
  return {
    id: "community.demo",
    version: "2.0.0",
    current: true,
    pinned: false,
    ruleCount: 1,
    ...overrides,
  };
}

export function sampleCandidate(): Candidate {
  return {
    id: "cand_test_1",
    path: "C:\\temp\\cache.bin",
    scope: Scope.ScopeFile,
    size: 1024,
    files: 1,
    risk: Risk.RiskSafe,
    requires: { elevation: false, appClosed: [] },
    ruleIds: ["core.temp"],
    evidence: ["builtin.core/core.temp"],
    modified: "2026-12-18T10:00:00.000Z",
    protected: false,
  };
}

export function sampleScanPage(overrides: Partial<ScanPageModel> = {}): ScanPageModel {
  return {
    scanId: "scan_ui",
    status: ScanStatus.ScanStatusCompleted,
    offset: 0,
    limit: 20,
    total: 1,
    candidates: [sampleCandidate()],
    candidateSummary: {
      candidates: 1,
      bytes: 1024,
      fileCandidates: 1,
      treeCandidates: 0,
      riskSafe: 1,
      riskCaution: 0,
      riskDangerous: 0,
      riskProtected: 0,
    },
    breakdown: {
      byRule: [{ ruleId: "core.temp", domain: "system", candidates: 1, bytes: 1024, risk: Risk.RiskSafe }],
      riskSafeBytes: 1024,
      riskCautionBytes: 0,
      riskDangerousBytes: 0,
      riskProtectedBytes: 0,
    },
    summary: {
      files: 1,
      dirs: 0,
      bytes: 1024,
      candidates: 1,
      warnings: [],
    },
    progress: { phase: "complete", files: 1, dirs: 0, bytes: 1024 },
    policyVersions: [
      { id: "builtin.core", version: "0.1.0", rules: 4, enabledRules: 4 },
    ],
    startedAt: "2026-12-19T04:00:00.000Z",
    completedAt: "2026-12-19T04:00:01.000Z",
    ...overrides,
  };
}

export function samplePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: "plan_ui",
    hash: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
    scanId: "scan_ui",
    presetIds: ["builtin.core"],
    policyVersions: [
      { id: "builtin.core", version: "0.1.0", rules: 4, enabledRules: 4 },
    ],
    createdAt: "2026-12-19T04:01:00.000Z",
    risk: Risk.RiskSafe,
    requiresRoot: false,
    candidates: [sampleCandidate()],
    preconditions: [
      {
        candidateId: "cand_test_1",
        path: "C:\\temp\\cache.bin",
        fileId: "00000001:0000000000000001",
        size: 1024,
        modified: "2026-12-18T10:00:00.000Z",
        linkCount: 1,
        elevation: false,
        appClosed: [],
        runningApps: [],
        warnings: [],
      },
    ],
    warnings: [],
    ...overrides,
  };
}

export function samplePolicySettings(overrides: Partial<PolicySettings> = {}): PolicySettings {
  return {
    dataDir: "C:\\Users\\test\\AppData\\Local\\Kustos",
    version: 5,
    profile: "both",
    confirmationLevel: "standard",
    executionStrategy: "quarantine",
    quarantineRetentionDays: 0,
    defaultPresetIds: ["builtin.core"],
    scanRoots: [],
    protectedExtensions: [],
    ruleOverrideCount: 0,
    rules: [
      {
        presetId: "builtin.core",
        presetName: "Core",
        presetVersion: "0.1.0",
        ruleId: "core.user-temp",
        ruleName: "User temporary files",
        description: "Files in the current user's temporary directory older than 24 hours.",
        category: "temp",
        scope: Scope.ScopeFile,
        risk: Risk.RiskSafe,
        defaultRisk: Risk.RiskSafe,
        enabled: true,
        defaultEnabled: true,
        requires: { elevation: false, appClosed: [] },
      },
    ],
    versions: [{ id: "builtin.core", version: "0.1.0", rules: 4, enabledRules: 4 }],
    ...overrides,
  };
}

export function sampleScanListEntry(): ScanListEntry {
  return {
    scanId: "scan_ui",
    status: ScanStatus.ScanStatusCompleted,
    total: 1,
    candidateSummary: {
      candidates: 1,
      bytes: 1024,
      fileCandidates: 1,
      treeCandidates: 0,
      riskSafe: 1,
      riskCaution: 0,
      riskDangerous: 0,
      riskProtected: 0,
    },
    policyVersions: [{ id: "builtin.core", version: "0.1.0", rules: 4, enabledRules: 4 }],
    startedAt: "2026-12-19T04:00:00.000Z",
    completedAt: "2026-12-19T04:00:01.000Z",
  };
}

export function sampleExecutionSummary(overrides: Partial<ExecutionSummary> = {}): ExecutionSummary {
  return {
    id: "exec_ui",
    planId: "plan_ui",
    planHash: samplePlan().hash,
    risk: Risk.RiskSafe,
    requiresRoot: false,
    strategy: "quarantine",
    status: "completed",
    startedAt: "2026-12-19T04:02:00.000Z",
    completedAt: "2026-12-19T04:02:01.000Z",
    candidateCount: 1,
    applied: 1,
    recycled: 0,
    restorable: 1,
    skipped: 0,
    failed: 0,
    restored: 0,
    rollbackFailed: 0,
    purged: 0,
    ...overrides,
  };
}

export function sampleExecutionDetail(overrides: Partial<ExecutionSummary> = {}): ExecutionDetail {
  const summary = sampleExecutionSummary(overrides);
  const itemStatus = summary.applied > 0 ? "applied" : "rolled-back";
  return {
    summary,
    items: [
      {
        candidateId: "cand_test_1",
        path: "C:\\temp\\cache.bin",
        status: itemStatus,
      },
    ],
    events: [
      {
        timestamp: summary.startedAt,
        status: "execution-started",
        action: "execution",
      },
      {
        timestamp: summary.startedAt,
        status: "intent",
        action: summary.strategy,
        candidateId: "cand_test_1",
        path: "C:\\temp\\cache.bin",
      },
      {
        timestamp: summary.completedAt ?? summary.startedAt,
        status: itemStatus,
        action: summary.strategy,
        candidateId: "cand_test_1",
        path: "C:\\temp\\cache.bin",
      },
      {
        timestamp: summary.completedAt ?? summary.startedAt,
        status: "execution-completed",
        action: "execution",
      },
    ],
  };
}

export function sampleCleanupPreview(overrides: Partial<QuarantineCleanupPreview> = {}): QuarantineCleanupPreview {
  return {
    retentionDays: 30,
    cutoff: "2026-11-19T04:00:00.000Z",
    items: [
      {
        executionId: "exec_ui",
        candidateId: "cand_test_1",
        source: "C:\\temp\\cache.bin",
        destination: "C:\\data\\quarantine\\exec_ui\\cand_test_1",
        size: 1024,
        appliedAt: "2026-11-01T04:00:00.000Z",
      },
    ],
    total: 1,
    bytes: 1024,
    phrase: "DELETE QUARANTINE 1 abcdef012345",
    ...overrides,
  };
}

export function sampleCleanupResult(overrides: Partial<QuarantineCleanupResult> = {}): QuarantineCleanupResult {
  return { purged: 1, failed: 0, bytes: 1024, ...overrides };
}

export function sampleTrustedKey(overrides: Partial<TrustedKeySummary> = {}): TrustedKeySummary {
  return {
    keyId: "publisher.test",
    publisher: "Example Publisher",
    fingerprint: "a".repeat(64),
    addedAt: "2026-12-19T08:00:00Z",
    ...overrides,
  };
}

export function sampleUserPackPreview(overrides: Partial<UserPackPreview> = {}): UserPackPreview {
  return {
    id: "community.demo",
    name: "Community Demo",
    version: "1.0.0",
    license: "MIT",
    description: "Local import test pack",
    ruleCount: 1,
    rules: [
      {
        id: "community.demo.temp",
        name: "Community demo temp files",
        risk: Risk.RiskSafe,
        scope: Scope.ScopeFile,
        category: "temp",
        sourceKind: "community",
        sourceReviewed: false,
        enabledByDefault: false,
        pathCount: 1,
      },
    ],
    warnings: ["rule community.demo.temp has not been marked reviewed"],
    canImport: true,
    signed: false,
    publisher: "",
    signatureStatus: "unsigned — no publisher signature",
    ...overrides,
  };
}

export function samplePlanListEntry(): PlanListEntry {
  const plan = samplePlan();
  return {
    id: plan.id,
    hash: plan.hash,
    scanId: plan.scanId,
    createdAt: plan.createdAt,
    risk: plan.risk,
    requiresRoot: plan.requiresRoot,
    candidateCount: plan.candidates?.length ?? 0,
    estimatedBytes: 1024,
  };
}

export function installMockBridge(info: Info = sampleInfo(), presets: PresetSummary[] = samplePresets()) {
  const infoSpy = vi.spyOn(bridge, "info").mockResolvedValue(info);
  const presetsSpy = vi.spyOn(bridge, "listPresets").mockResolvedValue(presets);
  const policySpy = vi.spyOn(bridge, "getPolicySettings").mockResolvedValue(samplePolicySettings());
  const scansSpy = vi.spyOn(bridge, "listScans").mockResolvedValue([sampleScanListEntry()]);
  const plansSpy = vi.spyOn(bridge, "listPlans").mockResolvedValue([samplePlanListEntry()]);
  const getPlanSpy = vi.spyOn(bridge, "getPlan").mockResolvedValue(samplePlan());
  const listExecutionsSpy = vi.spyOn(bridge, "listExecutions").mockResolvedValue([sampleExecutionSummary()]);
  const getExecutionSpy = vi.spyOn(bridge, "getExecution").mockResolvedValue(sampleExecutionDetail());
  const undoExecutionSpy = vi
    .spyOn(bridge, "undoExecution")
    .mockResolvedValue(sampleExecutionSummary({ applied: 0, restored: 1 }));
  const executePlanSpy = vi.spyOn(bridge, "executePlan").mockResolvedValue(sampleExecutionSummary());
  const onExecutionProgressSpy = vi
    .spyOn(bridge, "onExecutionProgress")
    .mockReturnValue(() => {});
  const profileSpy = vi.spyOn(bridge, "setProfile").mockResolvedValue(samplePolicySettings());
  const confirmationSpy = vi
    .spyOn(bridge, "setConfirmationLevel")
    .mockResolvedValue(samplePolicySettings({ confirmationLevel: "strict" }));
  const strategySpy = vi
    .spyOn(bridge, "setExecutionStrategy")
    .mockResolvedValue(samplePolicySettings({ executionStrategy: "recycle-bin" }));
  const retentionSpy = vi
    .spyOn(bridge, "setQuarantineRetentionDays")
    .mockResolvedValue(samplePolicySettings({ quarantineRetentionDays: 30 }));
  const previewCleanupSpy = vi
    .spyOn(bridge, "previewQuarantineCleanup")
    .mockResolvedValue(sampleCleanupPreview());
  const purgeCleanupSpy = vi
    .spyOn(bridge, "purgeExpiredQuarantine")
    .mockResolvedValue(sampleCleanupResult());
  const previewUserPackSpy = vi
    .spyOn(bridge, "previewUserPreset")
    .mockResolvedValue(sampleUserPackPreview());
  const importUserPackSpy = vi
    .spyOn(bridge, "importUserPreset")
    .mockResolvedValue(sampleUserPackPreview());
  const listTrustedKeysSpy = vi.spyOn(bridge, "listTrustedKeys").mockResolvedValue([]);
  const trustPresetKeySpy = vi
    .spyOn(bridge, "trustPresetKey")
    .mockResolvedValue(sampleTrustedKey());
  const removeTrustedKeySpy = vi
    .spyOn(bridge, "removeTrustedKey")
    .mockResolvedValue(undefined);
  const replaceTrustedKeySpy = vi
    .spyOn(bridge, "replaceTrustedKey")
    .mockResolvedValue(sampleTrustedKey({ publisher: "New Publisher" }));
  const listUserPackVersionsSpy = vi
    .spyOn(bridge, "listUserPackVersions")
    .mockResolvedValue([sampleUserPackVersion()]);
  const setUserPackPinnedSpy = vi
    .spyOn(bridge, "setUserPackPinned")
    .mockResolvedValue(undefined);
  const rollbackUserPackSpy = vi
    .spyOn(bridge, "rollbackUserPack")
    .mockResolvedValue(samplePolicySettings());
  const diffUserPackVersionsSpy = vi
    .spyOn(bridge, "diffUserPackVersions")
    .mockResolvedValue(sampleUserPackDiff());
  const scopeSpy = vi.spyOn(bridge, "setScanScope").mockResolvedValue(samplePolicySettings());
  const riskSpy = vi.spyOn(bridge, "setRuleRisk").mockResolvedValue(samplePolicySettings());
  const listVolumesSpy = vi.spyOn(bridge, "listVolumes").mockResolvedValue([
    {
      mountPoint: "C:\\",
      label: "Windows",
      fileSystem: "NTFS",
      driveType: "Fixed",
      totalBytes: 512 * 1024 * 1024 * 1024,
      usedBytes: 320 * 1024 * 1024 * 1024,
      freeBytes: 192 * 1024 * 1024 * 1024,
      usedPercent: 62.5,
    },
  ]);
  vi.spyOn(bridge, "getCachedVolumeAnalysis").mockResolvedValue({
    found: false,
    stale: false,
    staleReason: "",
    analysedAt: "",
    analysis: {
      mountPoint: "",
      categories: [],
      contentTypes: [],
      topExtensions: [],
      topFolders: [],
      largestFiles: [],
      scannedBytes: 0,
      scannedFiles: 0,
      skippedDirs: 0,
      partial: false,
      durationMs: 0,
    },
  });
  const analyseVolumeSpy = vi.spyOn(bridge, "analyseVolume").mockResolvedValue({
    mountPoint: "C:\\",
    categories: [
      { id: "apps", label: "Apps & Programmes", bytes: 120 * 1024 * 1024 * 1024, files: 12000, percent: 50 },
      { id: "dev", label: "Developer & Caches", bytes: 60 * 1024 * 1024 * 1024, files: 45000, percent: 25 },
      { id: "media", label: "Media (Photos, Video, Audio)", bytes: 60 * 1024 * 1024 * 1024, files: 4000, percent: 25 },
    ],
    contentTypes: [
      { id: "binaries", label: "Executables & Libraries", bytes: 120 * 1024 * 1024 * 1024, files: 12000, percent: 50 },
      { id: "caches", label: "Caches, Logs & Temp", bytes: 60 * 1024 * 1024 * 1024, files: 45000, percent: 25 },
      { id: "video", label: "Video & Animation", bytes: 60 * 1024 * 1024 * 1024, files: 4000, percent: 25 },
    ],
    topExtensions: [
      { ext: ".dll", bytes: 120 * 1024 * 1024 * 1024, files: 12000, percent: 50 },
      { ext: ".mp4", bytes: 60 * 1024 * 1024 * 1024, files: 4000, percent: 25 },
    ],
    topFolders: [
      { path: "C:\\Program Files", name: "Program Files", bytes: 95 * 1024 * 1024 * 1024, files: 11000 },
    ],
    largestFiles: [
      {
        path: "C:\\Users\\alice\\Videos\\recording.mp4",
        name: "recording.mp4",
        category: "media",
        contentType: "video",
        extension: ".mp4",
        bytes: 8 * 1024 * 1024 * 1024,
        modified: "2026-12-18T12:00:00.000Z",
      },
    ],
    scannedBytes: 240 * 1024 * 1024 * 1024,
    scannedFiles: 61000,
    skippedDirs: 2,
    partial: false,
    durationMs: 420,
  });
  const relocationSuggestionsSpy = vi.spyOn(bridge, "relocationSuggestions").mockResolvedValue([
    {
      id: "reloc.npm",
      name: "npm cache",
      currentPath: "C:\\Users\\alice\\AppData\\Local\\npm-cache",
      bytes: 1200 * 1024 * 1024,
      files: 14000,
      suggestedTarget: "D:\\Caches\\npm-cache",
      envVar: "NPM_CONFIG_CACHE",
      command: 'npm config set cache "D:\\Caches\\npm-cache"',
      rationale: "Moves future npm downloads off Drive C without breaking installed projects.",
    },
  ]);
  const openDataFolderSpy = vi.spyOn(bridge, "openDataFolder").mockResolvedValue(undefined);
  const revealPathSpy = vi.spyOn(bridge, "revealPath").mockResolvedValue(undefined);
  const pickFileSpy = vi.spyOn(bridge, "pickFile").mockResolvedValue("");
  const pickDirectorySpy = vi.spyOn(bridge, "pickDirectory").mockResolvedValue("");
  const pickSaveFileSpy = vi.spyOn(bridge, "pickSaveFile").mockResolvedValue("");
  const cancelExecutionSpy = vi.spyOn(bridge, "cancelExecution").mockResolvedValue(undefined);
  const cancelDiskAnalysisSpy = vi.spyOn(bridge, "cancelDiskAnalysis").mockResolvedValue(undefined);
  const onDiskAnalysisProgressSpy = vi
    .spyOn(bridge, "onDiskAnalysisProgress")
    .mockReturnValue(() => {});
  const onScanProgressSpy = vi
    .spyOn(bridge, "onScanProgress")
    .mockReturnValue(() => {});
  const undoExecutionItemSpy = vi
    .spyOn(bridge, "undoExecutionItem")
    .mockResolvedValue(sampleExecutionDetail({ applied: 0, restorable: 0, restored: 1 }));
  const quarantineSummarySpy = vi.spyOn(bridge, "quarantineSummary").mockResolvedValue({
    items: 2,
    bytes: 2048,
    executions: 1,
    oldestAt: "2026-12-18T10:00:00.000Z",
  });
  const exportProfileBundleSpy = vi.spyOn(bridge, "exportProfileBundle").mockResolvedValue({
    path: "C:\\Users\\test\\kustos-profile.json",
    profile: "both",
    ruleOverrides: 0,
    customRules: 1,
    scanRoots: 0,
    protectedExts: 0,
    appearanceMode: "light",
  });
  const importProfileBundleSpy = vi.spyOn(bridge, "importProfileBundle").mockResolvedValue({
    path: "C:\\Users\\test\\kustos-profile.json",
    profile: "developer",
    ruleOverrides: 1,
    customRules: 1,
    scanRoots: 0,
    protectedExts: 0,
    appearanceMode: "blush",
  });
  const testCustomRuleSpy = vi.spyOn(bridge, "testCustomRule").mockResolvedValue({
    matchedCount: 3,
    matchedBytes: 4096,
    samplePaths: ["D:\\Projects\\MyApp\\logs\\old.log"],
    warnings: [],
    truncated: false,
    durationMs: 12,
  });
  const listCustomRulesSpy = vi.spyOn(bridge, "listCustomRules").mockResolvedValue([]);
  const saveCustomRuleSpy = vi.spyOn(bridge, "saveCustomRule").mockResolvedValue(samplePolicySettings());
  const deleteCustomRuleSpy = vi.spyOn(bridge, "deleteCustomRule").mockResolvedValue(samplePolicySettings());
  const generateCustomRuleDraftSpy = vi
    .spyOn(bridge, "generateCustomRuleDraft")
    .mockResolvedValue({
      rule: {
        id: "",
        name: "MyApp logs",
        description: "Matches .log files older than 14d under D:\\Projects\\MyApp\\logs.",
        category: "diagnostics",
        scope: Scope.ScopeFile,
        paths: ["D:\\Projects\\MyApp\\logs"],
        minAge: "14d",
        extensions: [".log"],
        risk: Risk.RiskSafe,
        enabled: true,
      },
      rawJson: '{\n  "id": "custom.myapp-logs"\n}',
      autoTags: ["name", "scope", "risk", "minAge", "extensions", "description"],
      notes: ["Inferred file scope, .log extension, 14d age and safe risk from logs directory."],
    });
  const onlineStatusSpy = vi.spyOn(bridge, "onlineStatus").mockResolvedValue({
    available: false,
    mode: "offline" as never,
    providerName: "Local only",
    supportsSync: false,
    supportsPackHub: false,
    offlineNotice: "No online provider is configured. Kustos runs entirely offline on this device.",
  });
  const getAppearanceSpy = vi.spyOn(bridge, "getAppearance").mockResolvedValue({
    mode: "light",
    fontSize: "default",
    accent: "#2563eb",
    wallpaperDataUrl: "",
    wallpaperName: "",
    wallpaperScrim: 0.72,
    wallpaperBlur: 0,
    uiMode: "power",
    modeChosen: true,
    controlStyle: "sharp",
    density: "compact",
    safeCleanupMode: "direct",
    dockLayout: "",
    persisted: true,
  });
  const setAppearanceSpy = vi.spyOn(bridge, "setAppearance").mockResolvedValue({
    mode: "light",
    fontSize: "default",
    accent: "#2563eb",
    wallpaperDataUrl: "",
    wallpaperName: "",
    wallpaperScrim: 0.72,
    wallpaperBlur: 0,
    uiMode: "power",
    modeChosen: true,
    controlStyle: "sharp",
    density: "compact",
    safeCleanupMode: "direct",
    dockLayout: "",
    persisted: true,
  });
  vi.spyOn(bridge, "openPowerShell").mockResolvedValue(undefined);
  vi.spyOn(bridge, "cancelDuplicateScan").mockResolvedValue(undefined);
  vi.spyOn(bridge, "systemGiants").mockResolvedValue([]);
  vi.spyOn(bridge, "quickCleanSafeCandidates").mockResolvedValue({
    cleaned: 1,
    failed: 0,
    bytes: 1024,
    mode: "direct",
    errors: [],
  });
  vi.spyOn(bridge, "quarantineDuplicatePaths").mockResolvedValue({
    cleaned: 1,
    failed: 0,
    bytes: 1024,
    mode: "quarantine",
    errors: [],
  });
  vi.spyOn(bridge, "getUpdateSettings").mockResolvedValue({
    autoCheck: false,
    includePrereleases: true,
    mirrorUrl: "",
  });
  vi.spyOn(bridge, "setUpdateSettings").mockResolvedValue({
    autoCheck: false,
    includePrereleases: true,
    mirrorUrl: "",
  });
  vi.spyOn(bridge, "checkForUpdate").mockResolvedValue({
    currentVersion: "0.2.0-beta.2",
    latestVersion: "0.2.0-beta.2",
    available: false,
    prerelease: true,
  });
  vi.spyOn(bridge, "applyUpdate").mockResolvedValue({
    applied: true,
    restarting: false,
    sha256: "abc123",
    message: "Updated",
  });
  vi.spyOn(bridge, "cleanRelocationOldCache").mockResolvedValue({
    cleaned: 1,
    failed: 0,
    bytes: 512000,
    mode: "direct",
    cleanedPaths: [],
    errors: [],
  });
  return {
    infoSpy,
    presetsSpy,
    policySpy,
    scansSpy,
    plansSpy,
    getPlanSpy,
    listExecutionsSpy,
    getExecutionSpy,
    undoExecutionSpy,
    executePlanSpy,
    onExecutionProgressSpy,
    profileSpy,
    confirmationSpy,
    strategySpy,
    retentionSpy,
    previewCleanupSpy,
    purgeCleanupSpy,
    previewUserPackSpy,
    importUserPackSpy,
    listTrustedKeysSpy,
    trustPresetKeySpy,
    removeTrustedKeySpy,
    replaceTrustedKeySpy,
    listUserPackVersionsSpy,
    setUserPackPinnedSpy,
    rollbackUserPackSpy,
    diffUserPackVersionsSpy,
    scopeSpy,
    riskSpy,
    listVolumesSpy,
    analyseVolumeSpy,
    relocationSuggestionsSpy,
    openDataFolderSpy,
    revealPathSpy,
    pickFileSpy,
    pickDirectorySpy,
    pickSaveFileSpy,
    cancelExecutionSpy,
    cancelDiskAnalysisSpy,
    onDiskAnalysisProgressSpy,
    onScanProgressSpy,
    undoExecutionItemSpy,
    quarantineSummarySpy,
    exportProfileBundleSpy,
    importProfileBundleSpy,
    testCustomRuleSpy,
    listCustomRulesSpy,
    saveCustomRuleSpy,
    deleteCustomRuleSpy,
    generateCustomRuleDraftSpy,
    onlineStatusSpy,
    getAppearanceSpy,
    setAppearanceSpy,
  };
}
