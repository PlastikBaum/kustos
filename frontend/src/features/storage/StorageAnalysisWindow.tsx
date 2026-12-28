import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ContextMenu,
  Input,
  Menu,
  MenuIcons,
  NodeDotRail,
  PathDisplay,
  Select,
  TaskProgress,
  type ContextMenuState,
  type DotRailNode,
  type MenuItem,
} from "../../components/ui";
import { translateCategory, translateRelocation, useI18n } from "../../lib/i18n";
import {
  bridge,
  type DiskAnalysis,
  type DiskAnalysisProgress,
  type DuplicateScanResult,
  type QuickCleanResult,
  type RelocationSuggestion,
  type VolumeUsage,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";
import { computeDynamicEta, formatEtaText, recordTaskDuration } from "../../lib/eta";
import DiskTreemap from "./DiskTreemap";

export type StorageTab = "categories" | "files" | "duplicates" | "relocations";
export type BreakdownMode = "type" | "extension" | "domain";

type ActiveFilter = {
  mode: BreakdownMode;
  key: string;
  label: string;
};

type VolumeState = {
  analysis: DiskAnalysis;
  trail: string[];
  selectedFilter: ActiveFilter | null;
  cachedAt?: string;
  stale?: boolean;
};

type Props = {
  open: boolean;
  visible?: boolean;
  embedded?: boolean;
  uiMode?: "everyday" | "power";
  volumes: VolumeUsage[];
  initialMountPoint?: string | null;
  initialTab?: StorageTab;
  reloadToken?: number;
  onMountPointChange?: (mountPoint: string) => void;
  onTabChange?: (tab: StorageTab) => void;
  onClose: () => void;
  onScanFolder: (folderPath: string) => void;
  onCreateRuleForFolder: (folderPath: string) => void;
  onCreateRuleForFile?: (folderPath: string, extension: string) => void;
};

const categoryLabels: Record<string, string> = {
  system: "System",
  games: "Games",
  apps: "Apps",
  dev: "Dev & Caches",
  media: "Media",
  docs: "Documents",
  archives: "Archives",
  caches: "Caches & Logs",
  video: "Video",
  audio: "Audio",
  images: "Images",
  packages: "Packages",
  data: "Models & Data",
  design: "3D & Design",
  binaries: "Binaries",
  other: "Other",
};

function shortPathLabel(path: string, root: string): string {
  if (path.toLowerCase() === root.toLowerCase()) {
    return root;
  }
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function parentDirectory(filePath: string): string {
  const trimmed = filePath.replace(/[\\/]+$/, "");
  const sepIdx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  if (sepIdx <= 0) {
    return filePath;
  }
  const parent = trimmed.slice(0, sepIdx);
  return parent.endsWith(":") ? `${parent}\\` : parent;
}

export default function StorageAnalysisWindow({
  open,
  visible = true,
  embedded = false,
  uiMode = "power",
  volumes,
  initialMountPoint = null,
  initialTab = "categories",
  reloadToken = 0,
  onMountPointChange,
  onTabChange,
  onClose,
  onScanFolder,
  onCreateRuleForFolder,
  onCreateRuleForFile,
}: Props) {
  const { locale, t } = useI18n();
  const [selectedMount, setSelectedMount] = useState<string>(
    () => initialMountPoint || volumes[0]?.mountPoint || "",
  );
  const [activeTab, setActiveTab] = useState<StorageTab>(initialTab);
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>("type");
  const [volumeStates, setVolumeStates] = useState<Record<string, VolumeState>>({});
  const [analysing, setAnalysing] = useState<Record<string, boolean>>({});
  const [analysisStartedAt, setAnalysisStartedAt] = useState<Record<string, number>>({});
  const [liveProgress, setLiveProgress] = useState<DiskAnalysisProgress | null>(null);
  const [analysisErrors, setAnalysisErrors] = useState<Record<string, string>>({});
  const [relocations, setRelocations] = useState<RelocationSuggestion[] | null>(null);
  const [relocationBusy, setRelocationBusy] = useState(false);
  const [relocationError, setRelocationError] = useState<string | null>(null);
  const [relocationCleanBusyId, setRelocationCleanBusyId] = useState<string | null>(null);
  const [relocationCleanNotice, setRelocationCleanNotice] = useState<string | null>(null);
  const lastReloadTokenRef = useRef(reloadToken);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [focusedFolder, setFocusedFolder] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [fileMinBytes, setFileMinBytes] = useState("0");
  const [inspectedFile, setInspectedFile] = useState<string | null>(null);
  const [folderView, setFolderView] = useState<"list" | "treemap">("list");
  const [dupResult, setDupResult] = useState<DuplicateScanResult | null>(null);
  const [dupBusy, setDupBusy] = useState(false);
  const [dupStartedAt, setDupStartedAt] = useState<number | undefined>(undefined);
  const [dupError, setDupError] = useState<string | null>(null);
  const [dupMinBytes, setDupMinBytes] = useState(String(1024 * 1024));
  const [selectedDups, setSelectedDups] = useState<Set<string>>(new Set());
  const [dupCleanBusy, setDupCleanBusy] = useState(false);
  const [dupCleanResult, setDupCleanResult] = useState<QuickCleanResult | null>(null);
  const [dupCategoryFilter, setDupCategoryFilter] = useState<string>("all");
  const [dupFolderFilter, setDupFolderFilter] = useState<string>("all");
  const [dupSortBy, setDupSortBy] = useState<"reclaimable" | "copies" | "size">("reclaimable");
  const [activeDupNode, setActiveDupNode] = useState<string | null>(null);

  const runDuplicateScan = async () => {
    const target = currentPath || mount;
    if (!target) {
      return;
    }
    setDupBusy(true);
    setDupStartedAt(Date.now());
    setDupError(null);
    setDupCleanResult(null);
    setSelectedDups(new Set());
    try {
      const res = await bridge.findDuplicates({
        rootPath: target,
        minBytes: Number(dupMinBytes) || 1024 * 1024,
        maxGroups: 100,
      });
      setDupResult(res);
    } catch (cause) {
      setDupError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDupBusy(false);
    }
  };

  const selectOlderDuplicates = () => {
    if (!dupResult) return;
    const next = new Set<string>();
    for (const group of dupResult.groups ?? []) {
      const files = group.files ?? [];
      for (let i = 1; i < files.length; i += 1) {
        next.add(files[i].path);
      }
    }
    setSelectedDups(next);
  };

  const selectKeepShortestPath = () => {
    if (!dupResult) return;
    const next = new Set<string>();
    for (const group of dupResult.groups ?? []) {
      const files = group.files ?? [];
      if (files.length < 2) continue;
      let keepIdx = 0;
      for (let i = 1; i < files.length; i += 1) {
        if (files[i].path.length < files[keepIdx].path.length) {
          keepIdx = i;
        }
      }
      for (let i = 0; i < files.length; i += 1) {
        if (i !== keepIdx) next.add(files[i].path);
      }
    }
    setSelectedDups(next);
  };

  const cleanSelectedDuplicates = async () => {
    if (selectedDups.size === 0 || dupCleanBusy) return;
    setDupError(null);
    setDupCleanBusy(true);
    try {
      const paths = Array.from(selectedDups);
      const res = await bridge.quarantineDuplicatePaths(paths);
      setDupCleanResult(res);
      const removedList =
        res.cleanedPaths && res.cleanedPaths.length > 0
          ? res.cleanedPaths
          : res.failed === 0
            ? paths
            : [];
      const removedSet = new Set(removedList);
      setDupResult((prev) => {
        if (!prev) return prev;
        const nextGroups = (prev.groups ?? [])
          .map((g) => {
            const remaining = (g.files ?? []).filter((f) => !removedSet.has(f.path));
            return {
              ...g,
              files: remaining,
              reclaimableBytes: Math.max(0, remaining.length - 1) * g.size,
            };
          })
          .filter((g) => (g.files ?? []).length >= 2);
        return {
          ...prev,
          groups: nextGroups,
          duplicateGroups: nextGroups.length,
          duplicateFiles: nextGroups.reduce((s, g) => s + (g.files ?? []).length, 0),
          reclaimableBytes: nextGroups.reduce((s, g) => s + g.reclaimableBytes, 0),
        };
      });
      setSelectedDups(new Set());
    } catch (cause) {
      setDupError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDupCleanBusy(false);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    return bridge.onDiskAnalysisProgress((progress) => {
      setLiveProgress(progress);
    });
  }, [open]);

  const analysePath = async (mountPoint: string, targetPath: string, nextTrail?: string[]) => {
    const startedMs = Date.now();
    setAnalysing((prev) => ({ ...prev, [mountPoint]: true }));
    setAnalysisStartedAt((prev) => ({ ...prev, [mountPoint]: startedMs }));
    setLiveProgress({ mountPoint: targetPath, files: 0, dirs: 0, bytes: 0, currentPath: targetPath });
    setAnalysisErrors((prev) => {
      const next = { ...prev };
      delete next[mountPoint];
      return next;
    });
    try {
      const result = await bridge.analyseVolume(targetPath);
      recordTaskDuration(`storage:${mountPoint}`, (Date.now() - startedMs) / 1000);
      setVolumeStates((prev) => ({
        ...prev,
        [mountPoint]: {
          analysis: result,
          trail: nextTrail ?? [mountPoint],
          selectedFilter: null,
        },
      }));
    } catch (cause) {
      setAnalysisErrors((prev) => ({
        ...prev,
        [mountPoint]: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setAnalysing((prev) => ({ ...prev, [mountPoint]: false }));
      setLiveProgress(null);
    }
  };

  const loadRelocations = async () => {
    setRelocationBusy(true);
    setRelocationError(null);
    try {
      setRelocations((await bridge.relocationSuggestions()) ?? []);
    } catch (cause) {
      setRelocationError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRelocationBusy(false);
    }
  };

  const loadCachedAnalysis = async (mountPoint: string) => {
    try {
      const cached = await bridge.getCachedVolumeAnalysis(mountPoint);
      if (cached?.found && cached.analysis) {
        setVolumeStates((prev) => ({
          ...prev,
          [mountPoint]: {
            analysis: cached.analysis,
            trail: [mountPoint],
            selectedFilter: null,
            cachedAt: cached.analysedAt || undefined,
            stale: Boolean(cached.stale),
          },
        }));
      }
    } catch {
      // Cache lookup is best-effort; user can still start a fresh analysis.
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    setActiveTab(initialTab);
    const targetMount =
      initialMountPoint || selectedMount || volumes[0]?.mountPoint || "";
    if (targetMount) {
      setSelectedMount(targetMount);
      if (!volumeStates[targetMount] && !analysing[targetMount]) {
        void loadCachedAnalysis(targetMount);
      }
    }
    if (initialTab === "relocations" && relocations === null && !relocationBusy) {
      void loadRelocations();
    }
  }, [open, initialMountPoint, initialTab]);

  const cleanRelocationCache = async (item: RelocationSuggestion) => {
    setRelocationCleanBusyId(item.id);
    setRelocationError(null);
    setRelocationCleanNotice(null);
    try {
      const res = await bridge.cleanRelocationOldCache(item.id);
      setRelocationCleanNotice(
        t("storage.relocation.cleanedNotice", {
          name: item.name,
          size: formatBytes(res.bytes),
        }),
      );
      await loadRelocations();
    } catch (cause) {
      setRelocationError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRelocationCleanBusyId(null);
    }
  };

  useEffect(() => {
    if (!open || !visible || reloadToken === lastReloadTokenRef.current) {
      lastReloadTokenRef.current = reloadToken;
      return;
    }
    lastReloadTokenRef.current = reloadToken;
    const activeMount = volumes.find((v) => v.mountPoint === selectedMount)?.mountPoint ?? volumes[0]?.mountPoint ?? "";
    if (activeTab === "relocations") {
      void loadRelocations();
    } else if (activeTab === "duplicates" && activeMount && !dupBusy) {
      void runDuplicateScan();
    } else if (activeMount && !analysing[activeMount]) {
      void analysePath(activeMount, activeMount, [activeMount]);
    }
  }, [reloadToken, open, visible, activeTab, selectedMount, volumes]);

  useEffect(() => {
    if (open && activeTab === "relocations" && relocations === null && !relocationBusy) {
      void loadRelocations();
    }
  }, [open, activeTab]);

  if (!open) {
    return null;
  }

  const activeVolume =
    volumes.find((v) => v.mountPoint === selectedMount) ?? volumes[0] ?? null;
  const mount = activeVolume?.mountPoint ?? "";
  const state = mount ? volumeStates[mount] : undefined;
  const analysis = state?.analysis;
  const isBusy = mount ? Boolean(analysing[mount]) : false;
  const driveErr = mount ? analysisErrors[mount] : undefined;
  const categories = analysis?.categories ?? [];
  const contentTypes = analysis?.contentTypes ?? [];
  const topExtensions = analysis?.topExtensions ?? [];
  const topFolders = analysis?.topFolders ?? [];
  const largestFiles = analysis?.largestFiles ?? [];
  const selectedFilter = state?.selectedFilter ?? null;
  const isRootAnalysis = !state || state.trail.length <= 1;
  const currentPath = state?.trail[state.trail.length - 1] ?? mount;

  const activeBuckets =
    breakdownMode === "domain"
      ? categories
      : contentTypes.length > 0
        ? contentTypes
        : categories;

  const unmeasuredBytes =
    activeVolume && isRootAnalysis && analysis && activeVolume.usedBytes > analysis.scannedBytes
      ? activeVolume.usedBytes - analysis.scannedBytes
      : 0;
  const maxBucketBytes = activeBuckets.reduce((max, c) => Math.max(max, c.bytes), 0);
  const maxExtBytes = topExtensions.reduce((max, e) => Math.max(max, e.bytes), 0);
  const maxFolderBytes = topFolders.reduce((max, f) => Math.max(max, f.bytes), 0);
  const minBytesNum = Number(fileMinBytes) || 0;
  const trimmedFileQuery = fileQuery.trim().toLowerCase();
  const visibleFiles = largestFiles.filter((file) => {
    if (selectedFilter) {
      if (selectedFilter.mode === "extension") {
        if ((file.extension ?? "").toLowerCase() !== selectedFilter.key.toLowerCase()) {
          return false;
        }
      } else if (selectedFilter.mode === "type") {
        if ((file.contentType ?? file.category) !== selectedFilter.key) {
          return false;
        }
      } else if (file.category !== selectedFilter.key) {
        return false;
      }
    }
    if (minBytesNum > 0 && file.bytes < minBytesNum) {
      return false;
    }
    if (trimmedFileQuery && !file.path.toLowerCase().includes(trimmedFileQuery)) {
      return false;
    }
    return true;
  });

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    });
  };

  const selectDrive = (nextMount: string) => {
    setSelectedMount(nextMount);
    onMountPointChange?.(nextMount);
    if (!volumeStates[nextMount] && !analysing[nextMount]) {
      void loadCachedAnalysis(nextMount);
    }
  };

  const selectTab = (nextTab: StorageTab) => {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
  };

  const content = (
    <div
      className={embedded ? "storage-embedded" : "settings-window storage-window"}
      role={embedded ? undefined : "dialog"}
      aria-modal={embedded ? undefined : "true"}
      aria-labelledby="storage-window-heading"
    >
      {embedded ? (
        <h1 id="storage-window-heading" className="sr-only">
          {t("storage.title")}
        </h1>
      ) : (
        <header className="settings-window__bar">
          <div className="settings-window__title">
            <button
              type="button"
              className="page-back"
              aria-label="Close storage analysis"
              title="Close storage analysis (Esc)"
              onClick={onClose}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10 3 5 8l5 5" />
              </svg>
            </button>
            <h1 id="storage-window-heading">{t("storage.title")}</h1>
          </div>
          <div className="storage-window__head-actions">
            {volumes.length > 0 ? (
              <Select
                variant="inline"
                className="mono"
                aria-label="Select drive"
                value={mount}
                options={volumes.map((v) => ({
                  value: v.mountPoint,
                  label: v.label ? `${v.mountPoint} ${v.label}` : v.mountPoint,
                }))}
                onChange={(event) => selectDrive(event.target.value)}
              />
            ) : null}
            {mount && activeTab !== "relocations" && activeTab !== "duplicates" ? (
              <button
                type="button"
                className="icon-action-btn"
                aria-label={t("action.reanalyse")}
                title={t("action.reanalyse")}
                disabled={isBusy}
                onClick={() => void analysePath(mount, currentPath, state?.trail ?? [mount])}
              >
                {MenuIcons.refresh}
              </button>
            ) : null}
            <Button size="sm" onClick={onClose}>
              {t("action.done")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
            </Button>
          </div>
        </header>
      )}

      <div className="storage-window__tabbar">
        <div className="storage-window__tabs" role="tablist" aria-label="Storage analysis views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "categories"}
            className={`storage-tab${activeTab === "categories" ? " is-active" : ""}`}
            onClick={() => selectTab("categories")}
          >
            {t("storage.tab.categories")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "files"}
            className={`storage-tab${activeTab === "files" ? " is-active" : ""}`}
            onClick={() => selectTab("files")}
          >
            {t("storage.tab.largest")}{largestFiles.length > 0 ? ` (${largestFiles.length})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "duplicates"}
            className={`storage-tab${activeTab === "duplicates" ? " is-active" : ""}`}
            onClick={() => selectTab("duplicates")}
          >
            {t("storage.tab.duplicates")}
            {dupResult && dupResult.duplicateGroups > 0 ? ` (${dupResult.duplicateGroups})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "relocations"}
            className={`storage-tab${activeTab === "relocations" ? " is-active" : ""}`}
            onClick={() => selectTab("relocations")}
          >
            {t("storage.tab.relocation")}
          </button>
        </div>
        {embedded ? (
          <div className="storage-window__head-actions">
            {volumes.length > 0 ? (
              <Select
                variant="inline"
                className="mono"
                aria-label="Select drive"
                value={mount}
                options={volumes.map((v) => ({
                  value: v.mountPoint,
                  label: v.label ? `${v.mountPoint} ${v.label}` : v.mountPoint,
                }))}
                onChange={(event) => selectDrive(event.target.value)}
              />
            ) : null}
            {mount && activeTab !== "relocations" && activeTab !== "duplicates" ? (
              <button
                type="button"
                className="icon-action-btn"
                aria-label={t("action.reanalyse")}
                title={t("action.reanalyse")}
                disabled={isBusy}
                onClick={() => void analysePath(mount, currentPath, state?.trail ?? [mount])}
              >
                {MenuIcons.refresh}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

        <div className="settings-pane storage-window__body">
          {activeTab === "duplicates" ? (
            <section className="section">
              <div className="panel-head">
                <div>
                  <h3>{t("storage.duplicates.title")}</h3>
                  <p className="muted">{t("storage.duplicates.subtitle")}</p>
                </div>
                <div className="storage-dup-controls">
                  <Select
                    aria-label="Minimum duplicate file size"
                    value={dupMinBytes}
                    options={[
                      { value: String(1024 * 1024), label: "≥ 1 MB" },
                      { value: String(10 * 1024 * 1024), label: "≥ 10 MB" },
                      { value: String(50 * 1024 * 1024), label: "≥ 50 MB" },
                      { value: String(100 * 1024 * 1024), label: "≥ 100 MB" },
                    ]}
                    onChange={(event) => setDupMinBytes(event.target.value)}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    loading={dupBusy}
                    disabled={dupBusy || !mount}
                    onClick={() => void runDuplicateScan()}
                  >
                    <span className="btn-icon" aria-hidden="true">{MenuIcons.scan}</span>
                    {t("storage.duplicates.scan")}
                  </Button>
                </div>
              </div>
              {dupError ? (
                <Alert tone="danger" title="Duplicate scan failed">{dupError}</Alert>
              ) : null}
              {dupBusy ? (
                <TaskProgress
                  showTimer
                  startedAt={dupStartedAt}
                  title={t("storage.duplicates.scanning")}
                  etaText={t("progress.eta.typical")}
                  currentPath={currentPath || mount}
                  cancelLabel={t("action.cancel")}
                  onCancel={() => void bridge.cancelDuplicateScan()}
                />
              ) : null}
              {dupCleanResult ? (
                <Alert tone="success" title={t("storage.duplicates.cleanedTitle")}>
                  {t("storage.duplicates.cleanedDesc", {
                    count: dupCleanResult.cleaned.toLocaleString(locale),
                    size: formatBytes(dupCleanResult.bytes),
                  })}
                </Alert>
              ) : null}
              {!dupBusy && dupResult ? (() => {
                const classifyDup = (path: string): string => {
                  const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
                  if ([".mp4", ".mkv", ".avi", ".mov", ".webm", ".mp3", ".flac", ".wav"].includes(ext)) return "media";
                  if ([".zip", ".7z", ".rar", ".tar", ".gz", ".iso", ".exe", ".msi", ".msix"].includes(ext)) return "archives";
                  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".psd", ".svg"].includes(ext)) return "images";
                  if ([".pdf", ".docx", ".xlsx", ".pptx", ".txt", ".md"].includes(ext)) return "docs";
                  return "other";
                };
                const allGroups = dupResult.groups ?? [];
                const catCounts = new Map<string, { groups: number; bytes: number }>();
                const folderCounts = new Map<string, { groups: number; bytes: number }>();
                for (const g of allGroups) {
                  const cat = classifyDup(g.files?.[0]?.path ?? "");
                  const cur = catCounts.get(cat) ?? { groups: 0, bytes: 0 };
                  cur.groups += 1;
                  cur.bytes += g.reclaimableBytes;
                  catCounts.set(cat, cur);
                  const seenFolders = new Set<string>();
                  for (const f of g.files ?? []) {
                    const folder = parentDirectory(f.path).split(/[\\/]/).filter(Boolean).pop() || parentDirectory(f.path);
                    if (folder && !seenFolders.has(folder)) {
                      seenFolders.add(folder);
                      const fCur = folderCounts.get(folder) ?? { groups: 0, bytes: 0 };
                      fCur.groups += 1;
                      fCur.bytes += g.reclaimableBytes;
                      folderCounts.set(folder, fCur);
                    }
                  }
                }
                const topFolders = Array.from(folderCounts.entries())
                  .sort((a, b) => b[1].bytes - a[1].bytes)
                  .slice(0, 5);
                const filteredByCat =
                  dupCategoryFilter === "all"
                    ? allGroups
                    : allGroups.filter((g) => classifyDup(g.files?.[0]?.path ?? "") === dupCategoryFilter);
                const filteredByFolder =
                  dupFolderFilter === "all"
                    ? filteredByCat
                    : filteredByCat.filter((g) =>
                        (g.files ?? []).some((f) => {
                          const folder = parentDirectory(f.path).split(/[\\/]/).filter(Boolean).pop() || parentDirectory(f.path);
                          return folder === dupFolderFilter;
                        }),
                      );
                const visibleGroups = [...filteredByFolder].sort((a, b) => {
                  if (dupSortBy === "copies") return (b.files?.length ?? 0) - (a.files?.length ?? 0);
                  if (dupSortBy === "size") return b.size - a.size;
                  return b.reclaimableBytes - a.reclaimableBytes;
                });
                const dupDotNodes: DotRailNode[] = visibleGroups.slice(0, 12).map((g, idx) => ({
                  id: `dup-group-${g.hash}`,
                  label: `#${idx + 1} · ${(g.files?.[0]?.path ?? "").split(/[\\/]/).pop() || g.hash.slice(0, 8)}`,
                  meta: `+${formatBytes(g.reclaimableBytes)}`,
                }));
                const selectedBytes = allGroups.reduce((sum, g) => {
                  const cnt = (g.files ?? []).filter((f) => selectedDups.has(f.path)).length;
                  return sum + cnt * g.size;
                }, 0);
                return (
                <>
                  <div className="dup-criteria-line">
                    <span>{t("storage.duplicates.criteria")}</span>
                  </div>
                  {catCounts.size > 0 ? (
                    <div className="dup-cat-strip" role="group" aria-label={t("storage.duplicates.breakdown")}>
                      <button
                        type="button"
                        className={`filter-chip${dupCategoryFilter === "all" ? " is-active" : ""}`}
                        onClick={() => setDupCategoryFilter("all")}
                      >
                        {t("storage.duplicates.catAll")} ({allGroups.length})
                      </button>
                      {Array.from(catCounts.entries()).map(([cat, stats]) => (
                        <button
                          key={cat}
                          type="button"
                          className={`filter-chip${dupCategoryFilter === cat ? " is-active" : ""}`}
                          onClick={() => setDupCategoryFilter(dupCategoryFilter === cat ? "all" : cat)}
                        >
                          {t(`storage.duplicates.cat.${cat}` as Parameters<typeof t>[0])} ({stats.groups} · {formatBytes(stats.bytes)})
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {topFolders.length > 0 ? (
                    <div className="dup-cat-strip" role="group" aria-label={t("storage.duplicates.topFolders")}>
                      <span className="muted" style={{ fontSize: "0.75rem" }}>{t("storage.duplicates.topFolders")}:</span>
                      {topFolders.map(([folder, stats]) => (
                        <button
                          key={folder}
                          type="button"
                          className={`filter-chip${dupFolderFilter === folder ? " is-active" : ""}`}
                          onClick={() => setDupFolderFilter(dupFolderFilter === folder ? "all" : folder)}
                        >
                          {folder} ({stats.groups} · {formatBytes(stats.bytes)})
                        </button>
                      ))}
                      {dupCategoryFilter !== "all" || dupFolderFilter !== "all" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setDupCategoryFilter("all");
                            setDupFolderFilter("all");
                          }}
                        >
                          {t("filter.clear")}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="dup-summary-bar">
                    <span>
                      <strong>{formatBytes(dupResult.reclaimableBytes)}</strong>{" "}
                      {t("storage.duplicates.reclaimable")} ·{" "}
                      {t("storage.duplicates.groupsFiles", {
                        groups: dupResult.duplicateGroups.toLocaleString(locale),
                        files: dupResult.duplicateFiles.toLocaleString(locale),
                      })}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      {allGroups.length > 0 ? (
                        <>
                          <Select
                            aria-label={t("storage.duplicates.sortLabel")}
                            value={dupSortBy}
                            options={[
                              { value: "reclaimable", label: t("storage.duplicates.sortReclaimable") },
                              { value: "copies", label: t("storage.duplicates.sortCopies") },
                              { value: "size", label: t("storage.duplicates.sortSize") },
                            ]}
                            onChange={(e) => setDupSortBy(e.target.value as "reclaimable" | "copies" | "size")}
                          />
                          <Button size="sm" variant="ghost" onClick={selectOlderDuplicates}>
                            {t("storage.duplicates.selectOlder")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={selectKeepShortestPath}>
                            {t("storage.duplicates.keepShortest")}
                          </Button>
                          {selectedDups.size > 0 ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSelectedDups(new Set())}
                            >
                              {t("storage.duplicates.clearSelection")}
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="primary"
                            loading={dupCleanBusy}
                            disabled={selectedDups.size === 0 || dupCleanBusy}
                            onClick={() => void cleanSelectedDuplicates()}
                          >
                            {t("storage.duplicates.cleanSelected", {
                              count: selectedDups.size,
                              size: formatBytes(selectedBytes),
                            })}
                          </Button>
                        </>
                      ) : null}
                      <span className="muted mono" style={{ fontSize: "0.76rem" }}>
                        {t("storage.duplicates.scannedStats", {
                          files: dupResult.scannedFiles.toLocaleString(locale),
                          sec: (dupResult.durationMs / 1000).toFixed(2),
                        })}
                      </span>
                    </div>
                  </div>
                  {visibleGroups.length === 0 ? (
                    <p className="muted">{t("storage.duplicates.none")}</p>
                  ) : (
                    <div className="dot-rail-host">
                    <div className="dup-group-list">
                      {visibleGroups.map((group) => {
                        const groupFiles = group.files ?? [];
                        const firstPath = groupFiles[0]?.path ?? "";
                        const repName = firstPath.split(/[\\/]/).pop() || group.hash.slice(0, 12);
                        const dotIdx = repName.lastIndexOf(".");
                        const ext = dotIdx > 0 ? repName.slice(dotIdx).toLowerCase() : "";
                        const catKey = classifyDup(firstPath);
                        const catLabel = t(`storage.duplicates.cat.${catKey}` as Parameters<typeof t>[0]);
                        return (
                        <div key={group.hash} id={`dup-group-${group.hash}`} className="dup-group">
                          <div className="dup-group__head">
                            <div className="dup-group__head-main">
                              <strong className="dup-group__name" title={repName}>{repName}</strong>
                              <span className="scan-app-tag">{ext ? `${ext} · ${catLabel}` : catLabel}</span>
                              <span className="dup-group__meta">
                                <strong>{formatBytes(group.size)}</strong>
                                <span className="muted">
                                  {" "}× {groupFiles.length} · +{formatBytes(group.reclaimableBytes)}
                                </span>
                              </span>
                            </div>
                            <div className="dup-group__head-right">
                              <span className="mono faint dup-group__hash" title={`SHA-256: ${group.hash}`}>
                                {group.hash.slice(0, 10)}…
                              </span>
                              <button
                                type="button"
                                className="icon-action-btn"
                                aria-label="Copy SHA-256"
                                title={`SHA-256: ${group.hash}`}
                                onClick={() => copyText(`sha-${group.hash}`, group.hash)}
                              >
                                {copiedKey === `sha-${group.hash}` ? MenuIcons.check : MenuIcons.copy}
                              </button>
                            </div>
                          </div>
                          <ul className="dup-file-list">
                            {groupFiles.map((file, idx) => (
                              <li key={file.path} className="dup-file-row">
                                <span className="dup-file-row__path">
                                  <Checkbox
                                    label=""
                                    aria-label={`Select duplicate ${file.path}`}
                                    checked={selectedDups.has(file.path)}
                                    onCheckedChange={(checked) => {
                                      setSelectedDups((prev) => {
                                        const next = new Set(prev);
                                        if (checked) next.add(file.path);
                                        else next.delete(file.path);
                                        return next;
                                      });
                                    }}
                                  />
                                  {idx === 0 ? <Badge tone="safe">{t("storage.duplicates.newest")}</Badge> : null}
                                  <PathDisplay path={file.path} />
                                </span>
                                <span className="muted dup-file-row__time">
                                  {formatDateTime(file.modTime)}
                                </span>
                                <button
                                  type="button"
                                  className="icon-action-btn"
                                  aria-label={t("storage.action.openFolder")}
                                  title={t("storage.action.openFolder")}
                                  onClick={() => void bridge.revealPath(file.path)}
                                >
                                  {MenuIcons.folder}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                        );
                      })}
                    </div>
                    <NodeDotRail
                      floating={false}
                      topLabel={t("rail.jumpTop")}
                      bottomLabel={t("rail.jumpBottom")}
                      onScrollTop={() => {
                        const first = visibleGroups[0];
                        if (first) {
                          document.getElementById(`dup-group-${first.hash}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                      }}
                      onScrollBottom={() => {
                        const last = visibleGroups[visibleGroups.length - 1];
                        if (last) {
                          document.getElementById(`dup-group-${last.hash}`)?.scrollIntoView({ behavior: "smooth", block: "end" });
                        }
                      }}
                      nodes={dupDotNodes}
                      activeId={activeDupNode ?? dupDotNodes[0]?.id ?? null}
                      onSelect={(id) => {
                        setActiveDupNode(id);
                        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    />
                    </div>
                  )}
                </>
                );
              })() : null}
            </section>
          ) : activeTab === "relocations" ? (
            <section className="section">
              <div className="panel-head">
                <div>
                  <h3>{t("storage.relocationTitle")}</h3>
                  <p className="muted">
                    {t("storage.relocationSubtitle")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={relocationBusy}
                  disabled={relocationBusy}
                  onClick={() => void loadRelocations()}
                >
                  <span className="btn-icon" aria-hidden="true">{MenuIcons.refresh}</span>
                  {t("action.refresh")}
                </Button>
              </div>
              {relocationCleanNotice ? (
                <Alert tone="success" title={t("storage.relocationTitle")}>
                  {relocationCleanNotice}
                </Alert>
              ) : null}
              {relocationError ? (
                <Alert tone="danger" title="Could not check relocations">
                  {relocationError}
                </Alert>
              ) : null}
              {relocations && relocations.length === 0 ? (
                <p className="muted">{t("storage.relocation.none")}</p>
              ) : null}
              {relocations && relocations.length > 0 ? (
                <>
                  <div className="quarantine-usage-banner">
                    <span>
                      <strong>
                        {formatBytes(relocations.reduce((sum, item) => sum + item.bytes, 0))}
                      </strong>{" "}
                      {t("storage.duplicates.reclaimable")} ({relocations.length})
                    </span>
                  </div>
                  <div className="relocation-list">
                  {relocations.map((item) => {
                    const relocText = translateRelocation(locale, item.id, item.name, item.rationale);
                    return (
                    <div key={item.id} className="relocation-row">
                      <div className="relocation-row__head">
                        <div>
                          <strong>{relocText.name}</strong>
                          <span className="muted">
                            {" "}
                            · {formatBytes(item.bytes)} ({t("storage.filesCount", { count: item.files.toLocaleString(locale) })})
                          </span>
                          {item.alreadyRedirected ? (
                            <span style={{ marginLeft: 8 }}>
                              <Badge tone="safe">
                                {t("storage.relocation.redirectedBadge")}
                              </Badge>
                            </span>
                          ) : null}
                        </div>
                        <div className="relocation-row__actions">
                          <button
                            type="button"
                            className="icon-action-btn"
                            aria-label={t("storage.action.openFolder")}
                            title={t("storage.action.openFolder")}
                            onClick={() => void bridge.revealPath(item.currentPath)}
                          >
                            {MenuIcons.folder}
                          </button>
                          <button
                            type="button"
                            className="icon-action-btn"
                            aria-label={t("storage.action.scanFolder")}
                            title={t("storage.action.scanFolder")}
                            onClick={() => {
                              onClose();
                              onScanFolder(item.currentPath);
                            }}
                          >
                            {MenuIcons.scan}
                          </button>
                        </div>
                      </div>
                      <p className="muted">{relocText.rationale}</p>
                      <div className="relocation-row__paths">
                        <span className="muted">{t("storage.relocation.current")}</span>{" "}
                        <span className="mono">{item.currentPath}</span>
                        <span className="muted"> → {t("storage.relocation.suggested")}</span>{" "}
                        <span className="mono">{item.suggestedTarget}</span>
                      </div>
                      <div className="relocation-row__cmd">
                        <code className="mono">{item.command}</code>
                        <div style={{ display: "flex", gap: "6px", flexShrink: 0, flexWrap: "wrap" }}>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void bridge.openPowerShell(item.currentPath)}
                          >
                            {t("storage.action.openPowerShell")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => copyText(item.id, item.command)}
                          >
                            {copiedKey === item.id ? t("scan.drawer.copied") : t("storage.action.copyCommand")}
                          </Button>
                          <Button
                            variant={item.alreadyRedirected ? "primary" : "ghost"}
                            size="sm"
                            loading={relocationCleanBusyId === item.id}
                            disabled={relocationCleanBusyId !== null}
                            onClick={() => void cleanRelocationCache(item)}
                          >
                            {t("storage.relocation.cleanOld")}
                          </Button>
                        </div>
                      </div>
                      <p className="muted" style={{ fontSize: "0.78rem", margin: "4px 0 0" }}>
                        {t("storage.relocation.stepsHint")}
                      </p>
                    </div>
                  );
                  })}
                </div>
                </>
              ) : null}
            </section>
          ) : !activeVolume ? (
            <p className="muted">No fixed volumes were detected.</p>
          ) : (
            <>
              <div className="storage-drive-summary">
                <div className="volume-breadcrumbs" aria-label="Folder path">
                  {state ? (
                    state.trail.map((crumb, index) => {
                      const isLast = index === state.trail.length - 1;
                      return (
                        <span key={crumb} className="volume-breadcrumb-item">
                          {index > 0 ? <span className="muted">/</span> : null}
                          {isLast ? (
                            <strong className="mono">
                              {shortPathLabel(crumb, activeVolume.mountPoint)}
                            </strong>
                          ) : (
                            <button
                              type="button"
                              className="volume-breadcrumb-btn mono"
                              disabled={isBusy}
                              onClick={() =>
                                void analysePath(
                                  mount,
                                  crumb,
                                  state.trail.slice(0, index + 1),
                                )
                              }
                            >
                              {shortPathLabel(crumb, activeVolume.mountPoint)}
                            </button>
                          )}
                        </span>
                      );
                    })
                  ) : (
                    <>
                      <strong className="mono">{activeVolume.mountPoint}</strong>
                      {activeVolume.label ? <span>{activeVolume.label}</span> : null}
                    </>
                  )}
                  {state?.cachedAt ? (
                    <span
                      className={`pill${state.stale ? " pill--warn" : ""}`}
                      title={formatDateTime(state.cachedAt)}
                    >
                      {state.stale ? t("storage.cache.stale") : t("storage.cache.fresh")}
                    </span>
                  ) : null}
                  {analysis?.partial ? (
                    <span
                      className="pill"
                      title={t("storage.scannedSummary", {
                        size: formatBytes(analysis.scannedBytes),
                        count: analysis.scannedFiles.toLocaleString(locale),
                      })}
                    >
                      {t("storage.partialScan")} · {formatBytes(analysis.scannedBytes)}
                    </span>
                  ) : null}
                </div>
                <div className="storage-drive-summary__stats">
                  <span
                    className="storage-drive-summary__cap"
                    title={`${formatBytes(activeVolume.usedBytes)} / ${formatBytes(activeVolume.totalBytes)}${activeVolume.fileSystem ? ` · ${activeVolume.fileSystem}` : ""}`}
                  >
                    <strong>{formatBytes(activeVolume.freeBytes)} {t("overview.drives.free")}</strong>
                    <span className="muted"> · {activeVolume.usedPercent.toFixed(0)}%</span>
                  </span>
                  {analysis && state ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onClose();
                          onScanFolder(currentPath);
                        }}
                      >
                        {t("action.scanThisPath")}
                      </Button>
                      {!isRootAnalysis ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            onClose();
                            onCreateRuleForFolder(currentPath);
                          }}
                        >
                          {t("action.createRule")}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>

              {analysis && isRootAnalysis && activeBuckets.length > 0 && activeVolume.totalBytes > 0 ? (
                <div
                  className="volume-bar volume-bar--segmented"
                  aria-label={`${activeVolume.mountPoint} breakdown`}
                >
                  {activeBuckets.map((cat) => (
                    <span
                      key={cat.id}
                      className={`disk-cat-seg disk-cat-seg--${cat.id}`}
                      style={{
                        width: `${Math.max(0.6, (cat.bytes / activeVolume.totalBytes) * 100)}%`,
                      }}
                      title={`${cat.label}: ${formatBytes(cat.bytes)} (${cat.files.toLocaleString()} files)`}
                    />
                  ))}
                  {unmeasuredBytes > 0 ? (
                    <span
                      className="disk-cat-seg disk-cat-seg--reserved"
                      style={{ width: `${(unmeasuredBytes / activeVolume.totalBytes) * 100}%` }}
                      title={`System-reserved or unreadable: ${formatBytes(unmeasuredBytes)}`}
                    />
                  ) : null}
                </div>
              ) : null}

              {driveErr ? (
                <Alert tone="danger" title="Disk analysis failed">
                  {driveErr}
                </Alert>
              ) : null}

              {isBusy ? (() => {
                const elapsedSec = analysisStartedAt[mount]
                  ? Math.max(0, (Date.now() - analysisStartedAt[mount]) / 1000)
                  : 0;
                const progressFraction =
                  activeVolume.usedBytes > 0 && liveProgress && liveProgress.bytes > 0
                    ? Math.min(0.95, liveProgress.bytes / activeVolume.usedBytes)
                    : 0;
                const storageEta = formatEtaText(
                  computeDynamicEta({
                    key: `storage:${mount}`,
                    elapsedSec,
                    progressFraction,
                    fallbackRangeSec: [8, 18],
                  }),
                  t,
                );
                return (
                  <TaskProgress
                    showTimer
                    startedAt={analysisStartedAt[mount]}
                    title={t("storage.analysing", { path: currentPath })}
                    etaText={storageEta}
                    meta={
                      liveProgress && liveProgress.files > 0
                        ? `${liveProgress.files.toLocaleString()} files · ${formatBytes(liveProgress.bytes)}`
                        : undefined
                    }
                    currentPath={liveProgress?.currentPath}
                    cancelLabel={t("action.cancel")}
                    onCancel={() => void bridge.cancelDiskAnalysis()}
                  />
                );
              })() : null}

              {!isBusy && !analysis ? (
                <div className="storage-landing">
                  <div className="storage-landing__copy">
                    <h3>{activeVolume.mountPoint}{activeVolume.label ? ` · ${activeVolume.label}` : ""}</h3>
                    <p className="muted">{t("storage.landing.desc")}</p>
                  </div>
                  <div className="storage-landing__actions">
                    <Button
                      variant="primary"
                      onClick={() => void analysePath(mount, mount, [mount])}
                    >
                      <span className="btn-icon" aria-hidden="true">{MenuIcons.drive}</span>
                      {t("storage.landing.analyseDrive")}
                    </Button>
                  </div>
                </div>
              ) : null}

              {analysis && state ? (
                <>

                  {activeTab === "categories" ? (
                    <div className="storage-grid">
                      <section className="storage-panel">
                        <div className="storage-panel__head">
                          <h4>
                            {breakdownMode === "extension"
                              ? t("storage.byExtension")
                              : breakdownMode === "domain"
                                ? t("storage.byDomain")
                                : t("storage.byType")}
                          </h4>
                          <Select
                            variant="inline"
                            aria-label="Breakdown mode"
                            value={breakdownMode}
                            options={[
                              { value: "type", label: t("storage.mode.type") },
                              { value: "extension", label: t("storage.mode.extension") },
                              { value: "domain", label: t("storage.mode.domain") },
                            ]}
                            onChange={(event) => setBreakdownMode(event.target.value as BreakdownMode)}
                          />
                        </div>

                        {breakdownMode === "extension" ? (
                          <div className="cat-bar-list" aria-label="Top file extensions">
                            {topExtensions.length === 0 ? (
                              <p className="muted">No files analysed yet.</p>
                            ) : (
                              topExtensions.map((item) => {
                                const barWidth =
                                  maxExtBytes > 0 ? (item.bytes / maxExtBytes) * 100 : 0;
                                const isSelected =
                                  selectedFilter?.mode === "extension" &&
                                  selectedFilter.key === item.ext;
                                return (
                                  <button
                                    key={item.ext}
                                    type="button"
                                    className={`cat-bar-row${isSelected ? " is-active" : ""}`}
                                    onClick={() =>
                                      setVolumeStates((prev) => ({
                                        ...prev,
                                        [mount]: {
                                          ...prev[mount],
                                          selectedFilter: isSelected
                                            ? null
                                            : {
                                                mode: "extension",
                                                key: item.ext,
                                                label: item.ext,
                                              },
                                        },
                                      }))
                                    }
                                    title={`${item.ext}: ${formatBytes(item.bytes)} (${item.files.toLocaleString()} files)`}
                                  >
                                    <span className="cat-bar-row__label">
                                      <span className="disk-cat-dot disk-cat-seg--ext" />
                                      <span className="cat-bar-row__text mono">{item.ext}</span>
                                    </span>
                                    <span className="cat-bar-row__track" aria-hidden="true">
                                      <span
                                        className="cat-bar-row__fill disk-cat-seg--ext"
                                        style={{ width: `${Math.max(2, barWidth)}%` }}
                                      />
                                    </span>
                                    <strong className="cat-bar-row__bytes">
                                      {formatBytes(item.bytes)}
                                    </strong>
                                    <span className="muted cat-bar-row__pct">
                                      {item.percent.toFixed(1)}%
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        ) : (
                          <div className="cat-bar-list" aria-label="File categories">
                            {activeBuckets.map((cat) => {
                              const barWidth =
                                maxBucketBytes > 0 ? (cat.bytes / maxBucketBytes) * 100 : 0;
                              const isSelected =
                                selectedFilter?.mode === breakdownMode &&
                                selectedFilter.key === cat.id;
                              const catLabel = translateCategory(locale, cat.id, cat.label);
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  className={`cat-bar-row${isSelected ? " is-active" : ""}`}
                                  onClick={() =>
                                    setVolumeStates((prev) => ({
                                      ...prev,
                                      [mount]: {
                                        ...prev[mount],
                                        selectedFilter: isSelected
                                          ? null
                                          : {
                                              mode: breakdownMode,
                                              key: cat.id,
                                              label: catLabel,
                                            },
                                      },
                                    }))
                                  }
                                >
                                  <span className="cat-bar-row__label" title={catLabel}>
                                    <span className={`disk-cat-dot disk-cat-seg--${cat.id}`} />
                                    <span className="cat-bar-row__text">{catLabel}</span>
                                  </span>
                                  <span className="cat-bar-row__track" aria-hidden="true">
                                    <span
                                      className={`cat-bar-row__fill disk-cat-seg--${cat.id}`}
                                      style={{ width: `${Math.max(2, barWidth)}%` }}
                                    />
                                  </span>
                                  <strong className="cat-bar-row__bytes">
                                    {formatBytes(cat.bytes)}
                                  </strong>
                                  <span className="muted cat-bar-row__pct">
                                    {cat.percent.toFixed(1)}%
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      <section className="storage-panel">
                        <div className="storage-panel__head">
                          <h4>
                            {t("storage.largestFoldersIn", {
                              name: shortPathLabel(currentPath, activeVolume.mountPoint),
                            })}
                          </h4>
                          {topFolders.length > 0 ? (
                            <div className="storage-view-icons" role="group" aria-label="Folder view mode">
                              <button
                                type="button"
                                className={`icon-action-btn${folderView === "list" ? " is-active" : ""}`}
                                aria-label={t("storage.view.list")}
                                aria-pressed={folderView === "list"}
                                title={t("storage.view.list")}
                                onClick={() => setFolderView("list")}
                              >
                                <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                                  <path d="M3 4.5h10M3 8h10M3 11.5h10" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                className={`icon-action-btn${folderView === "treemap" ? " is-active" : ""}`}
                                aria-label={t("storage.view.treemap")}
                                aria-pressed={folderView === "treemap"}
                                title={t("storage.view.treemap")}
                                onClick={() => setFolderView("treemap")}
                              >
                                <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                                  <rect x="2.2" y="2.5" width="6.2" height="11" rx="1" />
                                  <rect x="10" y="2.5" width="3.8" height="5" rx="1" />
                                  <rect x="10" y="9" width="3.8" height="4.5" rx="1" />
                                </svg>
                              </button>
                            </div>
                          ) : null}
                        </div>
                        {topFolders.length === 0 ? (
                          <p className="muted">{t("storage.noSubfolders")}</p>
                        ) : folderView === "treemap" ? (
                          <DiskTreemap
                            folders={topFolders}
                            onDrillIn={(folder) =>
                              void analysePath(mount, folder.path, [...(state?.trail ?? [mount]), folder.path])
                            }
                            onContextMenu={(event, folder) => {
                              event.preventDefault();
                              setContextMenu({
                                x: event.clientX,
                                y: event.clientY,
                                items: [
                                  {
                                    id: "open-folder",
                                    label: t("action.open"),
                                    icon: MenuIcons.folder,
                                    onSelect: () => void bridge.revealPath(folder.path),
                                  },
                                  {
                                    id: "scan-folder",
                                    label: t("action.scan"),
                                    icon: MenuIcons.scan,
                                    onSelect: () => {
                                      onClose();
                                      onScanFolder(folder.path);
                                    },
                                  },
                                  {
                                    id: "rule-folder",
                                    label: t("action.rule"),
                                    icon: MenuIcons.rule,
                                    onSelect: () => {
                                      onClose();
                                      onCreateRuleForFolder(folder.path);
                                    },
                                  },
                                ],
                              });
                            }}
                          />
                        ) : (
                          <div className="storage-folder-list">
                            {topFolders.map((folder) => {
                              const pct =
                                maxFolderBytes > 0 ? (folder.bytes / maxFolderBytes) * 100 : 0;
                              const folderMenuItems: MenuItem[] = [
                                {
                                  id: "scan",
                                  label: t("storage.action.scanFolder"),
                                  icon: MenuIcons.scan,
                                  onSelect: () => {
                                    onClose();
                                    onScanFolder(folder.path);
                                  },
                                },
                                {
                                  id: "rule",
                                  label: t("storage.action.rule"),
                                  icon: MenuIcons.rule,
                                  onSelect: () => {
                                    onClose();
                                    onCreateRuleForFolder(folder.path);
                                  },
                                },
                                {
                                  id: "open",
                                  label: t("storage.action.openFolder"),
                                  icon: MenuIcons.folder,
                                  onSelect: () => {
                                    void bridge.revealPath(folder.path);
                                  },
                                },
                              ];
                              return (
                                <div
                                  key={folder.path}
                                  className={`storage-folder-row${focusedFolder === folder.path ? " is-active" : ""}`}
                                  onContextMenu={(event) => {
                                    event.preventDefault();
                                    setFocusedFolder(folder.path);
                                    setContextMenu({
                                      x: event.clientX,
                                      y: event.clientY,
                                      items: folderMenuItems,
                                    });
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="storage-folder-row__main"
                                    disabled={isBusy}
                                    onClick={() => setFocusedFolder(folder.path)}
                                    onDoubleClick={() =>
                                      void analysePath(mount, folder.path, [
                                        ...state.trail,
                                        folder.path,
                                      ])
                                    }
                                    title={`Double-click to open ${folder.path}`}
                                  >
                                    <span className="mono storage-folder-row__name">
                                      {folder.name}
                                    </span>
                                    <span className="storage-folder-row__bar" aria-hidden="true">
                                      <span style={{ width: `${Math.max(2, pct)}%` }} />
                                    </span>
                                    <strong className="storage-folder-row__bytes">
                                      {formatBytes(folder.bytes)}
                                    </strong>
                                  </button>
                                  <div className="storage-folder-row__actions">
                                    <Menu
                                      label={MenuIcons.more}
                                      ariaLabel={`Actions for ${folder.name}`}
                                      items={folderMenuItems}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    </div>
                  ) : (
                    <section className="storage-panel">
                      <div className="panel-head">
                        <h4>
                          {t("storage.files.heading", {
                            visible: visibleFiles.length,
                            total: largestFiles.length,
                          })}
                          {selectedFilter ? ` · ${selectedFilter.label}` : ""}
                        </h4>
                        {selectedFilter || fileQuery || fileMinBytes !== "0" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setFileQuery("");
                              setFileMinBytes("0");
                              setVolumeStates((prev) => ({
                                ...prev,
                                [mount]: { ...prev[mount], selectedFilter: null },
                              }));
                            }}
                          >
                            {t("filter.reset")}
                          </Button>
                        ) : null}
                      </div>
                      <div className="storage-files-toolbar">
                        <Input
                          aria-label="Filter largest files"
                          placeholder={t("storage.filterFilename")}
                          value={fileQuery}
                          onChange={(event) => setFileQuery(event.target.value)}
                        />
                        <Select
                          aria-label="Minimum file size"
                          value={fileMinBytes}
                          options={[
                            { value: "0", label: t("filter.anySize") },
                            { value: String(10 * 1024 * 1024), label: "≥ 10 MB" },
                            { value: String(100 * 1024 * 1024), label: "≥ 100 MB" },
                            { value: String(1024 * 1024 * 1024), label: "≥ 1 GB" },
                          ]}
                          onChange={(event) => setFileMinBytes(event.target.value)}
                        />
                      </div>
                      {visibleFiles.length === 0 ? (
                        <p className="muted">{t("storage.files.noneMatch")}</p>
                      ) : (
                        <div className="storage-files-list">
                          {visibleFiles.map((file) => {
                            const isInspected = inspectedFile === file.path;
                            const parentDir = parentDirectory(file.path);
                            const fileMenuItems: MenuItem[] = [
                              {
                                id: "inspect",
                                label: isInspected
                                  ? t("storage.action.hide")
                                  : t("storage.action.inspect"),
                                icon: MenuIcons.inspect,
                                onSelect: () =>
                                  setInspectedFile((cur) =>
                                    cur === file.path ? null : file.path,
                                  ),
                              },
                              {
                                id: "open",
                                label: t("storage.action.open"),
                                icon: MenuIcons.folder,
                                onSelect: () => {
                                  void bridge.revealPath(file.path);
                                },
                              },
                              {
                                id: "copy",
                                label:
                                  copiedKey === file.path
                                    ? t("scan.drawer.copied")
                                    : t("storage.action.copy"),
                                icon: MenuIcons.copy,
                                onSelect: () => copyText(file.path, file.path),
                              },
                              {
                                id: "scan",
                                label: t("storage.action.scanFolder"),
                                icon: MenuIcons.scan,
                                onSelect: () => {
                                  onClose();
                                  onScanFolder(parentDir);
                                },
                              },
                              {
                                id: "rule",
                                label: t("storage.action.rule"),
                                icon: MenuIcons.rule,
                                onSelect: () => {
                                  onClose();
                                  if (onCreateRuleForFile) {
                                    onCreateRuleForFile(parentDir, file.extension ?? "");
                                  } else {
                                    onCreateRuleForFolder(parentDir);
                                  }
                                },
                              },
                            ];
                            return (
                              <div
                                key={file.path}
                                className="storage-file-card"
                                onContextMenu={(event) => {
                                  event.preventDefault();
                                  setContextMenu({
                                    x: event.clientX,
                                    y: event.clientY,
                                    items: fileMenuItems,
                                  });
                                }}
                              >
                                <div className="storage-file-row">
                                  <div
                                    className="storage-file-row__main"
                                    style={{ cursor: "pointer" }}
                                    onDoubleClick={() =>
                                      setInspectedFile((cur) =>
                                        cur === file.path ? null : file.path,
                                      )
                                    }
                                  >
                                    <PathDisplay path={file.path} />
                                    <span className="muted">
                                      <Badge tone="neutral">
                                        {translateCategory(
                                          locale,
                                          file.contentType || file.category,
                                          categoryLabels[file.contentType || file.category],
                                        )}
                                      </Badge>{" "}
                                      {file.extension ? (
                                        <span className="mono">{file.extension} · </span>
                                      ) : null}
                                      {formatDateTime(file.modified)}
                                    </span>
                                  </div>
                                  <div className="storage-file-row__meta">
                                    <strong>{formatBytes(file.bytes)}</strong>
                                    <Menu
                                      label={MenuIcons.more}
                                      ariaLabel={`Actions for ${file.path}`}
                                      items={fileMenuItems}
                                    />
                                  </div>
                                </div>
                                {isInspected ? (
                                  <dl className="storage-file-detail">
                                    <div>
                                      <dt>{t("storage.files.exactSize")}</dt>
                                      <dd className="mono">
                                        {file.bytes.toLocaleString(locale)} bytes ({formatBytes(file.bytes)})
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>{t("storage.files.typeDomain")}</dt>
                                      <dd>
                                        {translateCategory(
                                          locale,
                                          file.contentType || file.category,
                                          categoryLabels[file.contentType || file.category],
                                        )}{" "}
                                        / {translateCategory(locale, file.category, categoryLabels[file.category])}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>{t("storage.files.extension")}</dt>
                                      <dd className="mono">{file.extension || "—"}</dd>
                                    </div>
                                    <div>
                                      <dt>{t("storage.files.parentFolder")}</dt>
                                      <dd className="mono">{parentDir}</dd>
                                    </div>
                                  </dl>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
  );

  if (embedded) {
    return (
      <>
        {content}
        <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
      </>
    );
  }

  return (
    <div
      className="settings-window-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      {content}
      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}
