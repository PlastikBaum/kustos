import { useState } from "react";
import { Button, ContextMenu, Dialog, MenuIcons, type ContextMenuState } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import {
  bridge,
  type Info,
  type Plan,
  type PolicySettings,
  type PresetSummary,
  type QuarantineSummary,
  type ScanListEntry,
  type SystemGiant,
  type VolumeUsage,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash } from "../../lib/format";
import type { StorageTab } from "../storage/StorageAnalysisWindow";

type Props = {
  info: Info;
  presets: PresetSummary[];
  policy?: PolicySettings | null;
  quarantineSummary?: QuarantineSummary | null;
  volumes?: VolumeUsage[];
  systemGiants?: SystemGiant[];
  recentScans?: ScanListEntry[];
  plan: Plan | null;
  executionStrategy?: string;
  onOpenScan: () => void;
  onOpenHistory?: () => void;
  onOpenHistoryScan?: (scanID: string) => void;
  onOpenReview: () => void;
  onOpenRules: () => void;
  onOpenQuarantine?: () => void;
  onOpenSettingsExecution?: () => void;
  onOpenStorageAnalysis?: (mountPoint?: string, tab?: StorageTab) => void;
  uiMode?: "everyday" | "power";
};

function LichtjahrEmblem() {
  return (
    <div className="home-emblem" aria-hidden="true">
      <svg className="home-emblem__orbit" viewBox="0 0 112 112">
        <defs>
          <linearGradient id="lj-home-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.48" />
            <stop offset="55%" stopColor="var(--accent)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.4" />
          </linearGradient>
        </defs>
        <circle cx="56" cy="56" r="46" fill="none" stroke="url(#lj-home-ring)" strokeWidth="1.25" />
        <circle
          cx="56"
          cy="56"
          r="37"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="3 5"
          opacity="0.65"
        />
        <circle cx="94" cy="32" r="2.6" fill="var(--accent)" opacity="0.88" />
        <circle cx="20" cy="79" r="1.8" fill="var(--accent)" opacity="0.55" />
      </svg>
      <svg className="home-emblem__mark" viewBox="0 0 1024 1024">
        <defs>
          <linearGradient id="home-k-stem" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stopColor="#3B6EA5" />
            <stop offset="52%" stopColor="#274C77" />
            <stop offset="100%" stopColor="#1E3A5F" />
          </linearGradient>
          <linearGradient id="home-k-lower" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
          <linearGradient id="home-k-ribbon" x1="0" y1="0.85" x2="1" y2="0.05">
            <stop offset="0%" stopColor="#0284C7" />
            <stop offset="52%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
        </defs>
        <rect x="208" y="136" width="168" height="752" rx="44" ry="44" fill="url(#home-k-stem)" />
        <path
          d="M 416 496 C 508 492, 578 524, 646 604 L 814 826 C 832 850, 822 888, 792 888 L 668 888 C 644 888, 624 876, 608 856 L 462 666 C 432 628, 398 606, 354 600 Z"
          fill="url(#home-k-lower)"
        />
        <path
          d="M 208 648 C 208 556, 266 488, 376 446 C 464 412, 526 364, 594 276 L 664 184 C 684 156, 712 136, 748 136 L 818 136 C 844 136, 856 168, 838 192 L 664 418 C 582 524, 494 570, 384 604 C 296 632, 240 682, 208 748 Z"
          fill="url(#home-k-ribbon)"
        />
      </svg>
    </div>
  );
}

function NativeDriveIcon({ isSystem }: { isSystem: boolean }) {
  return (
    <span className="native-drive-ico" aria-hidden="true">
      {isSystem ? <span className="native-drive-ico__os">OS</span> : null}
      <svg viewBox="0 0 24 24">
        <rect x="3" y="6" width="18" height="12" rx="2" />
        <path d="M3 14h18" />
        <circle cx="17.5" cy="16" r="0.8" fill="currentColor" />
      </svg>
    </span>
  );
}

export default function OverviewPage({
  volumes = [],
  systemGiants = [],
  quarantineSummary = null,
  recentScans = [],
  plan,
  onOpenScan,
  onOpenHistoryScan,
  onOpenReview,
  onOpenQuarantine,
  onOpenStorageAnalysis,
  uiMode = "power",
}: Props) {
  const { t } = useI18n();
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [driveViewMode, setDriveViewMode] = useState<"tiles" | "details">("tiles");
  const [selectedMount, setSelectedMount] = useState<string | null>(null);
  const [propsVolume, setPropsVolume] = useState<VolumeUsage | null>(null);

  const systemDrive = volumes.find((v) => v.mountPoint.toUpperCase().startsWith("C:")) ?? volumes[0] ?? null;
  const activeMount = selectedMount && volumes.some((v) => v.mountPoint === selectedMount)
    ? selectedMount
    : systemDrive?.mountPoint ?? volumes[0]?.mountPoint ?? "";
  const activeVolume = volumes.find((v) => v.mountPoint === activeMount) ?? systemDrive;

  const totalFree = volumes.reduce((sum, v) => sum + v.freeBytes, 0);
  const totalUsed = volumes.reduce((sum, v) => sum + v.usedBytes, 0);
  const totalCapacity = volumes.reduce((sum, v) => sum + v.totalBytes, 0);
  const giantsTotalBytes = systemGiants.reduce((sum, g) => sum + g.bytes, 0);
  const latestScan = recentScans[0] ?? null;
  const latestScanBytes = latestScan?.candidateSummary?.bytes ?? 0;

  const isEveryday = uiMode === "everyday";

  // Everyday Mode stays clean, single-focus, and distraction-free.
  if (isEveryday) {
    const focusFree = systemDrive ? systemDrive.freeBytes : totalFree;
    const focusUsed = systemDrive ? systemDrive.usedBytes : totalUsed;
    const focusTotal = systemDrive ? systemDrive.totalBytes : totalCapacity;
    const focusPct = focusTotal > 0 ? Math.min(100, (focusUsed / focusTotal) * 100) : 0;
    const headline =
      focusTotal > 0 ? `${formatBytes(focusFree)} ${t("overview.drives.free")}` : t("overview.title");

    return (
      <div className="home-canvas">
        <h2 className="sr-only">{t("overview.title")}</h2>
        <span className="sr-only">{t("overview.drives.title")}</span>
        <section className="home-stage" aria-label={t("overview.title")}>
          <LichtjahrEmblem />
          <div className="home-stage__status">
            <span className="home-stage__kicker">
              {systemDrive ? `${systemDrive.mountPoint} · ${t("overview.metric.free")}` : t("overview.metric.free")}
            </span>
            <p className="home-stage__headline">{headline}</p>
            {focusTotal > 0 ? (
              <p className="home-stage__sub muted">
                {t("overview.everyday.subtitle", {
                  used: formatBytes(focusUsed),
                  total: formatBytes(focusTotal),
                })}
              </p>
            ) : null}
            {focusTotal > 0 ? (
              <div
                className="home-horizon"
                title={`${formatBytes(focusUsed)} / ${formatBytes(focusTotal)} (${focusPct.toFixed(0)}%)`}
                aria-hidden="true"
              >
                <span
                  className={`home-horizon__fill${focusPct >= 90 ? " is-danger" : focusPct >= 80 ? " is-warning" : ""}`}
                  style={{ width: `${focusPct}%` }}
                />
              </div>
            ) : null}
          </div>
          <div className="home-stage__actions">
            <button type="button" className="bento-cta" onClick={onOpenScan}>
              <span className="bento-cta__icon" aria-hidden="true">{MenuIcons.sparkles}</span>
              <span>{t("overview.cta.scanClean")}</span>
            </button>
            {plan ? (
              <div className="home-pending-pill" role="region" aria-label="Pending plan">
                <span className="bento-pending__dot" aria-hidden="true" />
                <span>{t("overview.pendingReview")}</span>
                <span className="mono muted">{shortHash(plan.hash, 10)}</span>
                <Button variant="ghost" size="sm" onClick={onOpenReview}>
                  {t("overview.openReview")}
                </Button>
              </div>
            ) : null}
          </div>
          <nav className="home-quiet-links" aria-label={t("overview.drives.title")}>
            <button
              type="button"
              className="home-quiet-link"
              onClick={() => onOpenStorageAnalysis?.(systemDrive?.mountPoint, "duplicates")}
            >
              {t("storage.tab.duplicates")}
            </button>
            <span className="home-quiet-sep" aria-hidden="true">·</span>
            <button
              type="button"
              className="home-quiet-link"
              onClick={() => onOpenStorageAnalysis?.(systemDrive?.mountPoint, "relocations")}
            >
              {t("overview.drives.relocationAdvice")}
            </button>
            <span className="home-quiet-sep" aria-hidden="true">·</span>
            <button
              type="button"
              className="home-quiet-link"
              onClick={() => onOpenStorageAnalysis?.(systemDrive?.mountPoint, "categories")}
            >
              {t("storage.title")}
            </button>
            {onOpenQuarantine ? (
              <>
                <span className="home-quiet-sep" aria-hidden="true">·</span>
                <button type="button" className="home-quiet-link" onClick={onOpenQuarantine}>
                  {t("quarantine.title")}
                  {quarantineSummary && quarantineSummary.items > 0
                    ? ` (${formatBytes(quarantineSummary.bytes)})`
                    : ""}
                </button>
              </>
            ) : null}
          </nav>
        </section>
      </div>
    );
  }

  // Power User Mode: Native Windows 'This PC'-inspired Drive Overview (Zero KPI cards, segmented bar, Tiles/Details, right-click menu).
  const openDriveMenu = (event: React.MouseEvent, volume: VolumeUsage) => {
    event.preventDefault();
    setSelectedMount(volume.mountPoint);
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        {
          id: "analyse",
          label: t("overview.action.analyseSpace"),
          icon: MenuIcons.drive,
          onSelect: () => onOpenStorageAnalysis?.(volume.mountPoint, "categories"),
        },
        {
          id: "duplicates",
          label: t("storage.tab.duplicates"),
          icon: MenuIcons.duplicates,
          onSelect: () => onOpenStorageAnalysis?.(volume.mountPoint, "duplicates"),
        },
        {
          id: "relocations",
          label: t("overview.drives.relocationAdvice"),
          icon: MenuIcons.relocate,
          onSelect: () => onOpenStorageAnalysis?.(volume.mountPoint, "relocations"),
        },
        {
          id: "explorer",
          label: t("storage.action.openFolder"),
          icon: MenuIcons.folder,
          dividerBefore: true,
          onSelect: () => void bridge.revealPath(volume.mountPoint),
        },
        {
          id: "props",
          label: t("overview.action.properties"),
          icon: MenuIcons.info,
          onSelect: () => setPropsVolume(volume),
        },
      ],
    });
  };

  const renderSegBar = (volume: VolumeUsage) => {
    const isSys = volume.mountPoint.toUpperCase().startsWith("C:");
    const total = Math.max(1, volume.totalBytes);
    const usedPct = Math.max(0, Math.min(100, (volume.usedBytes / total) * 100));
    const sysPct = isSys ? Math.min(usedPct, (giantsTotalBytes / total) * 100) : 0;
    const safePct = isSys && latestScanBytes > 0 ? Math.min(Math.max(0, usedPct - sysPct), (latestScanBytes / total) * 100) : 0;
    const quarPct =
      isSys && quarantineSummary && quarantineSummary.bytes > 0
        ? Math.min(Math.max(0, usedPct - sysPct - safePct), (quarantineSummary.bytes / total) * 100)
        : 0;
    const appPct = Math.max(0, usedPct - sysPct - safePct - quarPct);
    return (
      <div
        className="native-seg-bar"
        title={`${formatBytes(volume.usedBytes)} / ${formatBytes(volume.totalBytes)} (${usedPct.toFixed(0)}%)`}
      >
        {sysPct > 0.4 ? <span className="native-seg-bar__sys" style={{ width: `${sysPct}%` }} /> : null}
        {appPct > 0.2 ? <span className="native-seg-bar__app" style={{ width: `${appPct}%` }} /> : null}
        {safePct > 0.2 ? <span className="native-seg-bar__safe" style={{ width: `${Math.max(1.5, safePct)}%` }} /> : null}
        {quarPct > 0.2 ? <span className="native-seg-bar__quar" style={{ width: `${Math.max(1, quarPct)}%` }} /> : null}
      </div>
    );
  };

  return (
    <div className="native-overview">
      <h2 className="sr-only">{t("overview.title")}</h2>

      <div className="explorer-toolbar" role="toolbar" aria-label={t("overview.drives.title")}>
        <div className="explorer-toolbar__left">
          {activeVolume ? (
            <>
              <button
                type="button"
                className="explorer-toolbar__btn is-strong"
                onClick={() => onOpenStorageAnalysis?.(activeVolume.mountPoint, "categories")}
              >
                {t("overview.action.analyseDrive", { mount: activeVolume.mountPoint })}
              </button>
              <span className="explorer-toolbar__sep" aria-hidden="true" />
              <button
                type="button"
                className="explorer-toolbar__btn"
                onClick={() => onOpenStorageAnalysis?.(activeVolume.mountPoint, "duplicates")}
              >
                {t("storage.tab.duplicates")}
              </button>
              <button
                type="button"
                className="explorer-toolbar__btn"
                onClick={() => setPropsVolume(activeVolume)}
              >
                {t("overview.action.properties")}
              </button>
            </>
          ) : null}
          {plan ? (
            <>
              <span className="explorer-toolbar__sep" aria-hidden="true" />
              <button type="button" className="explorer-toolbar__btn" onClick={onOpenReview}>
                {t("overview.openReview")} ({shortHash(plan.hash, 8)})
              </button>
            </>
          ) : null}
        </div>
        <div className="explorer-toolbar__right">
          <div className="explorer-toolbar__legend" aria-hidden="true">
            <span><i className="seg-dot seg-dot--sys" />{t("overview.legend.system")}</span>
            <span><i className="seg-dot seg-dot--app" />{t("overview.legend.apps")}</span>
            <span><i className="seg-dot seg-dot--safe" />{t("overview.legend.caches")}</span>
          </div>
          <span className="explorer-toolbar__sep" aria-hidden="true" />
          <button
            type="button"
            className={`icon-action-btn${driveViewMode === "tiles" ? " is-active" : ""}`}
            aria-label={t("overview.view.tiles")}
            title={t("overview.view.tiles")}
            onClick={() => setDriveViewMode("tiles")}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <rect x="2" y="2.5" width="5" height="4.5" rx="1" />
              <rect x="9" y="2.5" width="5" height="4.5" rx="1" />
              <rect x="2" y="9" width="5" height="4.5" rx="1" />
              <rect x="9" y="9" width="5" height="4.5" rx="1" />
            </svg>
          </button>
          <button
            type="button"
            className={`icon-action-btn${driveViewMode === "details" ? " is-active" : ""}`}
            aria-label={t("overview.view.details")}
            title={t("overview.view.details")}
            onClick={() => setDriveViewMode("details")}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
            </svg>
          </button>
        </div>
      </div>

      <div className="native-overview__body">
        <section aria-label={t("overview.drives.title")}>
          <div className="native-sec-head">
            <span>{t("overview.drives.section", { count: volumes.length })}</span>
            {totalCapacity > 0 ? (
              <span className="mono">
                {formatBytes(totalFree)} {t("overview.drives.free")} / {formatBytes(totalCapacity)}
              </span>
            ) : null}
          </div>

          {driveViewMode === "tiles" ? (
            <div className="native-tiles-grid">
              {volumes.map((volume) => {
                const isSys = volume.mountPoint.toUpperCase().startsWith("C:");
                const selected = volume.mountPoint === activeMount;
                const insight =
                  isSys && (latestScanBytes > 0 || giantsTotalBytes > 0)
                    ? [
                        latestScanBytes > 0 ? `${t("overview.legend.caches")} ${formatBytes(latestScanBytes)}` : "",
                        giantsTotalBytes > 0 ? `${t("dock.panel.giants")} ${formatBytes(giantsTotalBytes)}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : t("overview.drives.dblClickHint");
                return (
                  <div
                    key={volume.mountPoint}
                    className={`native-drive-tile${selected ? " is-selected" : ""}`}
                    onClick={() => setSelectedMount(volume.mountPoint)}
                    onDoubleClick={() => onOpenStorageAnalysis?.(volume.mountPoint, "categories")}
                    onContextMenu={(event) => openDriveMenu(event, volume)}
                  >
                    <NativeDriveIcon isSystem={isSys} />
                    <div className="native-drive-tile__info">
                      <div className="native-drive-tile__head">
                        <span className="native-drive-tile__name">
                          {volume.label ? `${volume.label} (${volume.mountPoint.replace(/\\$/, "")})` : volume.mountPoint}
                        </span>
                        {volume.fileSystem ? <span className="mono faint">{volume.fileSystem}</span> : null}
                      </div>
                      {renderSegBar(volume)}
                      <div className="native-drive-tile__sub">
                        {formatBytes(volume.freeBytes)} {t("overview.drives.free")} · {formatBytes(volume.totalBytes)}
                      </div>
                      <div className={`native-drive-tile__insight${isSys && latestScanBytes > 0 ? " is-safe" : ""}`}>
                        {insight}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="data-table native-drives-table">
              <thead>
                <tr>
                  <th>{t("overview.col.drive")}</th>
                  <th>{t("overview.col.fs")}</th>
                  <th>{t("overview.col.composition")}</th>
                  <th className="num">{t("overview.metric.free")}</th>
                  <th className="num">{t("overview.col.total")}</th>
                </tr>
              </thead>
              <tbody>
                {volumes.map((volume) => {
                  const selected = volume.mountPoint === activeMount;
                  return (
                    <tr
                      key={volume.mountPoint}
                      className={selected ? "is-selected" : undefined}
                      onClick={() => setSelectedMount(volume.mountPoint)}
                      onDoubleClick={() => onOpenStorageAnalysis?.(volume.mountPoint, "categories")}
                      onContextMenu={(event) => openDriveMenu(event, volume)}
                    >
                      <td>
                        <strong className="mono">{volume.mountPoint}</strong>{" "}
                        {volume.label ? <span className="muted">{volume.label}</span> : null}
                      </td>
                      <td className="mono muted">{volume.fileSystem || "—"}</td>
                      <td>{renderSegBar(volume)}</td>
                      <td className="num"><strong>{formatBytes(volume.freeBytes)}</strong></td>
                      <td className="num muted">{formatBytes(volume.totalBytes)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {recentScans.length > 0 ? (
          <section aria-label={t("overview.recentScans")}>
            <div className="native-sec-head">
              <span>{t("overview.recentScans")}</span>
              <span className="mono">{recentScans.length}</span>
            </div>
            <table className="data-table native-drives-table">
              <tbody>
                {recentScans.slice(0, 4).map((entry) => (
                  <tr
                    key={entry.scanId}
                    onDoubleClick={() => onOpenHistoryScan?.(entry.scanId)}
                  >
                    <td className="mono">{entry.scanId}</td>
                    <td className="muted">{entry.total} {t("scan.candidates")}</td>
                    <td className="num">
                      <strong>{formatBytes(entry.candidateSummary?.bytes ?? 0)}</strong>
                    </td>
                    <td className="num muted">{formatDateTime(entry.startedAt)}</td>
                    <td className="num">
                      <Button size="sm" variant="ghost" onClick={() => onOpenHistoryScan?.(entry.scanId)}>
                        {t("action.open")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />

      <Dialog
        open={propsVolume !== null}
        onOpenChange={(open) => {
          if (!open) setPropsVolume(null);
        }}
        draggable
        floating
        title={
          propsVolume
            ? `${propsVolume.mountPoint} ${propsVolume.label ?? ""} — ${t("overview.action.properties")}`.trim()
            : t("overview.action.properties")
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPropsVolume(null)}>
              {t("action.close")}
            </Button>
            {propsVolume ? (
              <Button
                variant="primary"
                onClick={() => {
                  const target = propsVolume.mountPoint;
                  setPropsVolume(null);
                  onOpenStorageAnalysis?.(target, "categories");
                }}
              >
                {t("overview.action.analyseSpace")}
              </Button>
            ) : null}
          </>
        }
      >
        {propsVolume ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {renderSegBar(propsVolume)}
            <dl className="detail-list">
              <div>
                <dt>{t("overview.col.fs")}</dt>
                <dd className="mono">{propsVolume.fileSystem || "—"}</dd>
              </div>
              <div>
                <dt>{t("overview.col.usedTotal")}</dt>
                <dd className="mono">
                  {formatBytes(propsVolume.usedBytes)} / {formatBytes(propsVolume.totalBytes)}
                </dd>
              </div>
              <div>
                <dt>{t("overview.metric.free")}</dt>
                <dd className="mono">{formatBytes(propsVolume.freeBytes)}</dd>
              </div>
              {propsVolume.mountPoint.toUpperCase().startsWith("C:") && systemGiants.length > 0 ? (
                <div>
                  <dt>{t("dock.panel.giants")}</dt>
                  <dd>
                    {systemGiants.map((g) => `${g.name} (${formatBytes(g.bytes)})`).join(" · ")}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
