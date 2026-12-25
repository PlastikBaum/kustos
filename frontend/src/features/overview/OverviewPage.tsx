import { useState } from "react";
import { Button, ContextMenu, MenuIcons, type ContextMenuState } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import {
  type Info,
  type Plan,
  type PolicySettings,
  type PresetSummary,
  type QuarantineSummary,
  type ScanListEntry,
  type VolumeUsage,
} from "../../lib/bridge";
import { formatBytes, shortHash } from "../../lib/format";
import type { StorageTab } from "../storage/StorageAnalysisWindow";

type Props = {
  info: Info;
  presets: PresetSummary[];
  policy?: PolicySettings | null;
  quarantineSummary?: QuarantineSummary | null;
  volumes?: VolumeUsage[];
  recentScans?: ScanListEntry[];
  plan: Plan | null;
  executionStrategy?: string;
  onOpenScan: () => void;
  onOpenHistory?: () => void;
  onOpenHistoryScan?: (scanID: string) => void;
  onOpenReview: () => void;
  onOpenRules: () => void;
  onOpenSettingsExecution?: () => void;
  onOpenStorageAnalysis?: (mountPoint?: string, tab?: StorageTab) => void;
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

function DriveCardIcon({ tone }: { tone: string }) {
  return (
    <svg className={`home-drive-svg ${tone}`} viewBox="0 0 28 28" aria-hidden="true">
      <rect
        x="3.5"
        y="7.5"
        width="21"
        height="13"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path d="M7.5 14h6.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" opacity="0.6" />
      <circle cx="19.5" cy="14" r="1.8" className="home-drive-svg__led" />
    </svg>
  );
}

export default function OverviewPage({
  volumes = [],
  plan,
  onOpenScan,
  onOpenReview,
  onOpenStorageAnalysis,
}: Props) {
  const { t } = useI18n();
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const totalFree = volumes.reduce((sum, v) => sum + v.freeBytes, 0);
  const totalUsed = volumes.reduce((sum, v) => sum + v.usedBytes, 0);
  const totalCapacity = volumes.reduce((sum, v) => sum + v.totalBytes, 0);
  const usedPct = totalCapacity > 0 ? Math.min(100, (totalUsed / totalCapacity) * 100) : 0;

  const headline =
    totalCapacity > 0
      ? `${formatBytes(totalFree)} ${t("overview.drives.free")}`
      : t("overview.title");

  return (
    <div className="home-canvas">
      <h2 className="sr-only">{t("overview.title")}</h2>
      <span className="sr-only">{t("overview.drives.title")}</span>

      <section className="home-stage" aria-label={t("overview.title")}>
        <LichtjahrEmblem />

        <div className="home-stage__status">
          <span className="home-stage__kicker">{t("overview.metric.free")}</span>
          <p className="home-stage__headline">{headline}</p>

          {totalCapacity > 0 ? (
            <div
              className="home-horizon"
              title={`${formatBytes(totalUsed)} / ${formatBytes(totalCapacity)} (${usedPct.toFixed(0)}%)`}
              aria-hidden="true"
            >
              <span
                className={`home-horizon__fill${usedPct >= 90 ? " is-danger" : usedPct >= 80 ? " is-warning" : ""}`}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          ) : null}
        </div>

        <div className="home-stage__actions">
          <button type="button" className="bento-cta" onClick={onOpenScan}>
            <span className="bento-cta__icon" aria-hidden="true">
              {MenuIcons.sparkles}
            </span>
            <span>{t("action.startScan")}</span>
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
      </section>

      {volumes.length > 0 ? (
        <section className="home-drives-grid" aria-label={t("overview.drives.title")}>
          {volumes.map((volume) => {
            const pct = Math.max(0, Math.min(100, volume.usedPercent));
            const tone = pct >= 92 ? "is-danger" : pct >= 80 ? "is-warning" : "";
            return (
              <div
                key={volume.mountPoint}
                className="home-drive-card"
                onDoubleClick={() => onOpenStorageAnalysis?.(volume.mountPoint, "categories")}
                onContextMenu={(event) => {
                  if (!onOpenStorageAnalysis) return;
                  event.preventDefault();
                  setContextMenu({
                    x: event.clientX,
                    y: event.clientY,
                    items: [
                      {
                        id: "analyse",
                        label: t("action.analyse"),
                        icon: MenuIcons.drive,
                        onSelect: () => onOpenStorageAnalysis(volume.mountPoint, "categories"),
                      },
                      {
                        id: "relocations",
                        label: t("overview.drives.relocationAdvice"),
                        icon: MenuIcons.relocate,
                        onSelect: () => onOpenStorageAnalysis(volume.mountPoint, "relocations"),
                      },
                    ],
                  });
                }}
              >
                <button
                  type="button"
                  className="home-drive-card__btn"
                  aria-label={t("action.analyse")}
                  title={`${volume.mountPoint}${volume.label ? ` ${volume.label}` : ""} · ${formatBytes(volume.freeBytes)} ${t("overview.drives.free")} (${pct.toFixed(0)}%)`}
                  onClick={() => onOpenStorageAnalysis?.(volume.mountPoint, "categories")}
                >
                  <span className="home-drive-card__icon" aria-hidden="true">
                    <DriveCardIcon tone={tone} />
                  </span>
                  <span className="home-drive-card__body">
                    <span className="home-drive-card__top">
                      <strong className="mono">{volume.mountPoint}</strong>
                      {volume.label ? (
                        <span className="home-drive-card__label">{volume.label}</span>
                      ) : null}
                    </span>
                    <span className="home-drive-card__bar" aria-hidden="true">
                      <span className={`home-tile__bar-fill ${tone}`} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="home-drive-card__sub">
                      <strong>{formatBytes(volume.freeBytes)} {t("overview.drives.free")}</strong>
                      <span className="muted"> · {pct.toFixed(0)}%</span>
                    </span>
                  </span>
                </button>
              </div>
            );
          })}
        </section>
      ) : null}

      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}
