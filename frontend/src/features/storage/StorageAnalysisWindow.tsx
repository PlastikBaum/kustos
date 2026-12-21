import { useEffect, useState } from "react";
import { Alert, Badge, Button, Input, PathDisplay, Progress, Select } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import {
  bridge,
  type DiskAnalysis,
  type DiskAnalysisProgress,
  type RelocationSuggestion,
  type VolumeUsage,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";

export type StorageTab = "categories" | "files" | "relocations";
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
};

type Props = {
  open: boolean;
  volumes: VolumeUsage[];
  initialMountPoint?: string | null;
  initialTab?: StorageTab;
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
  volumes,
  initialMountPoint = null,
  initialTab = "categories",
  onClose,
  onScanFolder,
  onCreateRuleForFolder,
  onCreateRuleForFile,
}: Props) {
  const { t } = useI18n();
  const [selectedMount, setSelectedMount] = useState<string>(
    () => initialMountPoint || volumes[0]?.mountPoint || "",
  );
  const [activeTab, setActiveTab] = useState<StorageTab>(initialTab);
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>("type");
  const [volumeStates, setVolumeStates] = useState<Record<string, VolumeState>>({});
  const [analysing, setAnalysing] = useState<Record<string, boolean>>({});
  const [liveProgress, setLiveProgress] = useState<DiskAnalysisProgress | null>(null);
  const [analysisErrors, setAnalysisErrors] = useState<Record<string, string>>({});
  const [relocations, setRelocations] = useState<RelocationSuggestion[] | null>(null);
  const [relocationBusy, setRelocationBusy] = useState(false);
  const [relocationError, setRelocationError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [fileMinBytes, setFileMinBytes] = useState("0");
  const [inspectedFile, setInspectedFile] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    return bridge.onDiskAnalysisProgress((progress) => {
      setLiveProgress(progress);
    });
  }, [open]);

  const analysePath = async (mountPoint: string, targetPath: string, nextTrail?: string[]) => {
    setAnalysing((prev) => ({ ...prev, [mountPoint]: true }));
    setLiveProgress({ mountPoint: targetPath, files: 0, dirs: 0, bytes: 0, currentPath: targetPath });
    setAnalysisErrors((prev) => {
      const next = { ...prev };
      delete next[mountPoint];
      return next;
    });
    try {
      const result = await bridge.analyseVolume(targetPath);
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

  useEffect(() => {
    if (!open) {
      return;
    }
    setActiveTab(initialTab);
    const targetMount =
      initialMountPoint || selectedMount || volumes[0]?.mountPoint || "";
    if (targetMount) {
      setSelectedMount(targetMount);
      if (
        initialTab !== "relocations" &&
        !volumeStates[targetMount] &&
        !analysing[targetMount]
      ) {
        void analysePath(targetMount, targetMount, [targetMount]);
      }
    }
    if (initialTab === "relocations" && relocations === null && !relocationBusy) {
      void loadRelocations();
    }
  }, [open, initialMountPoint, initialTab]);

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
    if (!volumeStates[nextMount]) {
      setActiveTab("categories");
      if (!analysing[nextMount]) {
        void analysePath(nextMount, nextMount, [nextMount]);
      }
    }
  };

  const selectTab = (nextTab: StorageTab) => {
    if (nextTab === "relocations") {
      setActiveTab("relocations");
      return;
    }
    if (mount && !volumeStates[mount]) {
      // Drive not analysed yet: switch to Categories & Folders first and start analysis.
      setActiveTab("categories");
      if (!analysing[mount]) {
        void analysePath(mount, mount, [mount]);
      }
      return;
    }
    setActiveTab(nextTab);
  };

  return (
    <div
      className="settings-window-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="settings-window storage-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby="storage-window-heading"
      >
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
              <div className="storage-drive-pills" role="group" aria-label="Select drive">
                {volumes.map((v) => (
                  <button
                    key={v.mountPoint}
                    type="button"
                    className={`storage-drive-pill${v.mountPoint === mount ? " is-active" : ""}`}
                    onClick={() => selectDrive(v.mountPoint)}
                  >
                    <span className="mono">{v.mountPoint}</span>
                    {v.label ? <span className="muted">{v.label}</span> : null}
                  </button>
                ))}
              </div>
            ) : null}
            {mount && activeTab !== "relocations" ? (
              <Button
                variant="ghost"
                size="sm"
                loading={isBusy}
                onClick={() => void analysePath(mount, currentPath, state?.trail ?? [mount])}
              >
                {t("action.reanalyse")}
              </Button>
            ) : null}
            <Button size="sm" onClick={onClose}>
              {t("action.done")}
            </Button>
          </div>
        </header>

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
            aria-selected={activeTab === "relocations"}
            className={`storage-tab${activeTab === "relocations" ? " is-active" : ""}`}
            onClick={() => selectTab("relocations")}
          >
            {t("storage.tab.relocation")}
          </button>
        </div>

        <div className="settings-pane storage-window__body">
          {activeTab === "relocations" ? (
            <section className="section">
              <div className="panel-head">
                <div>
                  <h3>Drive C cache relocation advice</h3>
                  <p className="muted">
                    Move large developer and package caches off Drive C without deleting active projects.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={relocationBusy}
                  onClick={() => void loadRelocations()}
                >
                  {t("action.refresh")}
                </Button>
              </div>
              {relocationError ? (
                <Alert tone="danger" title="Could not check relocations">
                  {relocationError}
                </Alert>
              ) : null}
              {relocations && relocations.length === 0 ? (
                <p className="muted">
                  No large relocatable caches were detected on Drive C (or no secondary drive is available).
                </p>
              ) : null}
              {relocations && relocations.length > 0 ? (
                <div className="relocation-list">
                  {relocations.map((item) => (
                    <div key={item.id} className="relocation-row">
                      <div className="relocation-row__head">
                        <div>
                          <strong>{item.name}</strong>
                          <span className="muted">
                            {" "}
                            · {formatBytes(item.bytes)} ({item.files.toLocaleString()} files)
                          </span>
                        </div>
                        <div className="relocation-row__actions">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void bridge.revealPath(item.currentPath)}
                          >
                            Open folder
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              onClose();
                              onScanFolder(item.currentPath);
                            }}
                          >
                            Scan folder
                          </Button>
                        </div>
                      </div>
                      <p className="muted">{item.rationale}</p>
                      <div className="relocation-row__paths">
                        <span className="muted">Current:</span>{" "}
                        <span className="mono">{item.currentPath}</span>
                        <span className="muted"> → Suggested:</span>{" "}
                        <span className="mono">{item.suggestedTarget}</span>
                      </div>
                      <div className="relocation-row__cmd">
                        <code className="mono">{item.command}</code>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copyText(item.id, item.command)}
                        >
                          {copiedKey === item.id ? "Copied" : "Copy command"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : !activeVolume ? (
            <p className="muted">No fixed volumes were detected.</p>
          ) : (
            <>
              <div className="storage-drive-summary">
                <div>
                  <strong className="mono">{activeVolume.mountPoint}</strong>{" "}
                  {activeVolume.label ? <span>{activeVolume.label}</span> : null}{" "}
                  {activeVolume.fileSystem ? (
                    <span className="pill">{activeVolume.fileSystem}</span>
                  ) : null}
                </div>
                <div className="storage-drive-summary__stats">
                  <strong>{formatBytes(activeVolume.freeBytes)} {t("overview.drives.free")}</strong>
                  <span className="muted">
                    {formatBytes(activeVolume.usedBytes)} / {formatBytes(activeVolume.totalBytes)} (
                    {activeVolume.usedPercent.toFixed(1)}%)
                  </span>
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

              {isBusy ? (
                <div className="storage-progress-bar" role="status" aria-live="polite">
                  <div className="storage-progress-bar__head">
                    <strong>Analysing {currentPath}…</strong>
                    <div className="storage-progress-bar__meta">
                      {liveProgress && liveProgress.files > 0 ? (
                        <span className="muted mono">
                          {liveProgress.files.toLocaleString()} files ·{" "}
                          {formatBytes(liveProgress.bytes)}
                        </span>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void bridge.cancelDiskAnalysis()}
                      >
                        {t("action.cancel")}
                      </Button>
                    </div>
                  </div>
                  <Progress indeterminate label="Disk analysis progress" />
                  {liveProgress?.currentPath ? (
                    <span className="muted mono storage-progress-bar__path">
                      {liveProgress.currentPath}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {analysis && state ? (
                <>
                  <div className="storage-crumb-bar">
                    <div className="volume-breadcrumbs" aria-label="Folder path">
                      {state.trail.map((crumb, index) => {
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
                      })}
                      <span className="muted volume-breadcrumb-size">
                        {formatBytes(analysis.scannedBytes)} scanned ·{" "}
                        {analysis.scannedFiles.toLocaleString()} files
                      </span>
                      {analysis.partial ? (
                        <span
                          className="pill"
                          title="Stopped at the 8 s / 250,000-file safety cap; drill into a subfolder for an exact breakdown."
                        >
                          {t("storage.partialScan")}
                        </span>
                      ) : null}
                    </div>
                    <div className="storage-crumb-actions">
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
                    </div>
                  </div>

                  {activeTab === "categories" ? (
                    <div className="storage-grid">
                      <section className="storage-panel">
                        <div className="storage-panel__head">
                          <h4>
                            {breakdownMode === "extension"
                              ? "Top extensions"
                              : breakdownMode === "domain"
                                ? "By domain"
                                : "By file type"}
                          </h4>
                          <div
                            className="storage-mode-pills"
                            role="group"
                            aria-label="Breakdown mode"
                          >
                            {(
                              [
                                { id: "type", label: "Type" },
                                { id: "extension", label: "Extension" },
                                { id: "domain", label: "Domain" },
                              ] as { id: BreakdownMode; label: string }[]
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`storage-mode-pill${breakdownMode === opt.id ? " is-active" : ""}`}
                                aria-pressed={breakdownMode === opt.id}
                                onClick={() => setBreakdownMode(opt.id)}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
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
                                              label: cat.label,
                                            },
                                      },
                                    }))
                                  }
                                >
                                  <span className="cat-bar-row__label" title={cat.label}>
                                    <span className={`disk-cat-dot disk-cat-seg--${cat.id}`} />
                                    <span className="cat-bar-row__text">{cat.label}</span>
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
                        <h4>Largest folders in {shortPathLabel(currentPath, activeVolume.mountPoint)}</h4>
                        {topFolders.length === 0 ? (
                          <p className="muted">No subfolders found in this directory.</p>
                        ) : (
                          <div className="storage-folder-list">
                            {topFolders.map((folder) => {
                              const pct =
                                maxFolderBytes > 0 ? (folder.bytes / maxFolderBytes) * 100 : 0;
                              return (
                                <div key={folder.path} className="storage-folder-row">
                                  <button
                                    type="button"
                                    className="storage-folder-row__main"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void analysePath(mount, folder.path, [
                                        ...state.trail,
                                        folder.path,
                                      ])
                                    }
                                    title={`Drill into ${folder.path}`}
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
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        onClose();
                                        onScanFolder(folder.path);
                                      }}
                                    >
                                      Scan
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        onClose();
                                        onCreateRuleForFolder(folder.path);
                                      }}
                                    >
                                      Rule
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => void bridge.revealPath(folder.path)}
                                    >
                                      Open
                                    </Button>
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
                          Largest files ({visibleFiles.length} of {largestFiles.length})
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
                            Reset filters
                          </Button>
                        ) : null}
                      </div>
                      <div className="storage-files-toolbar">
                        <Input
                          aria-label="Filter largest files"
                          placeholder="Filter by filename or path…"
                          value={fileQuery}
                          onChange={(event) => setFileQuery(event.target.value)}
                        />
                        <Select
                          aria-label="Minimum file size"
                          value={fileMinBytes}
                          options={[
                            { value: "0", label: "Any size" },
                            { value: String(10 * 1024 * 1024), label: "≥ 10 MB" },
                            { value: String(100 * 1024 * 1024), label: "≥ 100 MB" },
                            { value: String(1024 * 1024 * 1024), label: "≥ 1 GB" },
                          ]}
                          onChange={(event) => setFileMinBytes(event.target.value)}
                        />
                      </div>
                      {visibleFiles.length === 0 ? (
                        <p className="muted">No files match these filters.</p>
                      ) : (
                        <div className="storage-files-list">
                          {visibleFiles.map((file) => {
                            const isInspected = inspectedFile === file.path;
                            const parentDir = parentDirectory(file.path);
                            return (
                              <div key={file.path} className="storage-file-card">
                                <div className="storage-file-row">
                                  <div className="storage-file-row__main">
                                    <PathDisplay path={file.path} />
                                    <span className="muted">
                                      <Badge tone="neutral">
                                        {categoryLabels[file.contentType || file.category] ??
                                          file.contentType ??
                                          file.category}
                                      </Badge>{" "}
                                      {file.extension ? (
                                        <span className="mono">{file.extension} · </span>
                                      ) : null}
                                      {formatDateTime(file.modified)}
                                    </span>
                                  </div>
                                  <div className="storage-file-row__meta">
                                    <strong>{formatBytes(file.bytes)}</strong>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        setInspectedFile((cur) =>
                                          cur === file.path ? null : file.path,
                                        )
                                      }
                                    >
                                      {isInspected ? "Hide" : "Inspect"}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        onClose();
                                        onScanFolder(parentDir);
                                      }}
                                    >
                                      Scan
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        onClose();
                                        if (onCreateRuleForFile) {
                                          onCreateRuleForFile(parentDir, file.extension ?? "");
                                        } else {
                                          onCreateRuleForFolder(parentDir);
                                        }
                                      }}
                                    >
                                      Rule
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => copyText(file.path, file.path)}
                                    >
                                      {copiedKey === file.path ? "Copied" : "Copy"}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => void bridge.revealPath(file.path)}
                                    >
                                      Open
                                    </Button>
                                  </div>
                                </div>
                                {isInspected ? (
                                  <dl className="storage-file-detail">
                                    <div>
                                      <dt>Exact size</dt>
                                      <dd className="mono">
                                        {file.bytes.toLocaleString()} bytes ({formatBytes(file.bytes)})
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>Type / Domain</dt>
                                      <dd>
                                        {categoryLabels[file.contentType || file.category] ??
                                          file.contentType ??
                                          file.category}{" "}
                                        / {categoryLabels[file.category] ?? file.category}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>Extension</dt>
                                      <dd className="mono">{file.extension || "(none)"}</dd>
                                    </div>
                                    <div>
                                      <dt>Parent folder</dt>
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
    </div>
  );
}
