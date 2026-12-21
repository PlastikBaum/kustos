import { useState } from "react";
import { Badge, Button } from "../../components/ui";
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
import { formatBytes, formatDateTime, shortHash } from "../../lib/format";
import type { StorageTab } from "../storage/StorageAnalysisWindow";

type WorkflowTone = "success" | "info" | "warning";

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
  onOpenHistoryScan?: (scanID: string) => void;
  onOpenReview: () => void;
  onOpenRules: () => void;
  onOpenSettingsExecution?: () => void;
  onOpenStorageAnalysis?: (mountPoint?: string, tab?: StorageTab) => void;
};

const workflow: { step: string; title: string; detail: string; status: string; tone: WorkflowTone }[] = [
  {
    step: "01",
    title: "Scan",
    detail: "Enumerate candidates from enabled Regelwerk rules. Read-only.",
    status: "Available",
    tone: "success",
  },
  {
    step: "02",
    title: "Select and build plan",
    detail: "Freeze selected candidates into an immutable plan with preconditions and hash.",
    status: "Available",
    tone: "success",
  },
  {
    step: "03",
    title: "Review and confirm",
    detail: "Inspect evidence and type the confirmation phrase. This issues a single-use token.",
    status: "Available",
    tone: "info",
  },
  {
    step: "04",
    title: "Execute and verify",
    detail: "Move confirmed items to Kustos quarantine or Windows Recycle Bin with audit logging.",
    status: "Available",
    tone: "success",
  },
];

export default function OverviewPage({
  info,
  presets,
  policy = null,
  quarantineSummary = null,
  volumes = [],
  recentScans = [],
  plan,
  executionStrategy = "quarantine",
  onOpenScan,
  onOpenHistoryScan,
  onOpenReview,
  onOpenRules,
  onOpenSettingsExecution,
  onOpenStorageAnalysis,
}: Props) {
  const { t } = useI18n();
  const [showWorkflow, setShowWorkflow] = useState(false);

  const recycleBin = executionStrategy === "recycle-bin";
  const latestScan = recentScans[0] ?? null;
  const totalFree = volumes.reduce((sum, v) => sum + v.freeBytes, 0);
  const totalCapacity = volumes.reduce((sum, v) => sum + v.totalBytes, 0);
  const driveC = volumes.find((v) => v.mountPoint.toUpperCase().startsWith("C:"));

  const allRules = policy?.rules ?? [];
  const enabledRuleCount = allRules.filter((r) => r.enabled).length;
  const totalRuleCount = allRules.length || info.ruleCount;

  return (
    <>
      <section className="section overview-head">
        <div>
          <h2>{t("overview.title")}</h2>
          <p className="muted overview-lede">
            {t("overview.subtitle")}
          </p>
        </div>
        <div className="hero-actions">
          <Button variant="primary" onClick={onOpenScan}>
            {t("action.startScan")}
          </Button>
        </div>
      </section>

      {plan ? (
        <section className="section pending-plan" aria-label="Pending plan">
          <div className="pending-plan__body">
            <div>
              <p className="eyebrow">{t("overview.pendingReview")}</p>
              <h3>Plan {shortHash(plan.hash, 16)} is waiting for review</h3>
              <p className="muted">
                The frozen selection is ready. Open it as a separate task to inspect preconditions
                and confirmation.
              </p>
            </div>
            <Button variant="primary" onClick={onOpenReview}>
              {t("overview.openReview")}
            </Button>
          </div>
        </section>
      ) : null}

      <section className="metric-band" aria-label="Workspace summary">
        <button
          type="button"
          className="metric metric--interactive"
          onClick={() => onOpenStorageAnalysis?.(driveC?.mountPoint ?? volumes[0]?.mountPoint, "categories")}
        >
          <span className="metric-label">{t("overview.metric.free")}</span>
          <strong>{totalCapacity > 0 ? formatBytes(totalFree) : "—"}</strong>
          <span className="metric-note">
            {driveC
              ? `Drive C: ${formatBytes(driveC.freeBytes)} free`
              : `${volumes.length} ${volumes.length === 1 ? "volume" : "volumes"}`}
          </span>
        </button>

        <button
          type="button"
          className="metric metric--interactive"
          onClick={() => {
            if (latestScan && onOpenHistoryScan) {
              onOpenHistoryScan(latestScan.scanId);
            } else {
              onOpenScan();
            }
          }}
        >
          <span className="metric-label">{t("overview.metric.lastScan")}</span>
          <strong>
            {latestScan ? formatBytes(latestScan.candidateSummary.bytes) : t("overview.metric.noScanYet")}
          </strong>
          <span className="metric-note">
            {latestScan
              ? `${latestScan.candidateSummary.candidates} items · reopen scan`
              : t("overview.metric.runScanHint")}
          </span>
        </button>

        <button
          type="button"
          className="metric metric--interactive"
          onClick={() => onOpenSettingsExecution?.()}
        >
          <span className="metric-label">
            {recycleBin ? t("overview.metric.executionMode") : t("overview.metric.quarantine")}
          </span>
          <strong>
            {recycleBin
              ? t("overview.metric.recycleBin")
              : quarantineSummary && quarantineSummary.items > 0
                ? formatBytes(quarantineSummary.bytes)
                : t("overview.metric.empty")}
          </strong>
          <span className="metric-note">
            {recycleBin
              ? "restorable in Explorer"
              : quarantineSummary && quarantineSummary.items > 0
                ? `${quarantineSummary.items} item${quarantineSummary.items === 1 ? "" : "s"} · manage in Settings`
                : "0 quarantined items"}
          </span>
        </button>

        <button
          type="button"
          className="metric metric--interactive"
          onClick={onOpenRules}
        >
          <span className="metric-label">{t("overview.metric.rules")}</span>
          <strong>
            {enabledRuleCount} / {totalRuleCount}
          </strong>
          <span className="metric-note">
            across {presets.length || info.presetCount} Regelwerk packs
          </span>
        </button>
      </section>

      {volumes.length > 0 ? (
        <section className="section" aria-label="Disk storage">
          <div className="panel-head">
            <div>
              <h3>{t("overview.drives.title")}</h3>
            </div>
            <div className="overview-disk-head-actions">
              <span className="muted volume-summary-meta">
                {formatBytes(totalFree)} {t("overview.drives.free")} / {formatBytes(totalCapacity)} ({volumes.length})
              </span>
              {onOpenStorageAnalysis ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenStorageAnalysis(driveC?.mountPoint ?? volumes[0].mountPoint, "relocations")}
                >
                  {t("overview.drives.relocationAdvice")}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="volume-list">
            {volumes.map((volume) => {
              const pct = Math.max(0, Math.min(100, volume.usedPercent));
              const fillTone =
                pct >= 92
                  ? "volume-bar__fill--danger"
                  : pct >= 80
                    ? "volume-bar__fill--warning"
                    : "";

              return (
                <div className="volume-row" key={volume.mountPoint}>
                  <div className="volume-row__head">
                    <div className="volume-row__identity">
                      <strong className="mono">{volume.mountPoint}</strong>
                      {volume.label ? <span>{volume.label}</span> : null}
                      {volume.fileSystem ? <span className="pill">{volume.fileSystem}</span> : null}
                    </div>
                    <div className="volume-row__stats">
                      <strong>{formatBytes(volume.freeBytes)} {t("overview.drives.free")}</strong>
                      <span className="muted">
                        {formatBytes(volume.usedBytes)} / {formatBytes(volume.totalBytes)} (
                        {pct.toFixed(1)}%)
                      </span>
                      {onOpenStorageAnalysis ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenStorageAnalysis(volume.mountPoint, "categories")}
                        >
                          {t("action.analyse")}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="volume-bar" aria-hidden="true">
                    <span
                      className={`volume-bar__fill ${fillTone}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {recentScans.length > 0 ? (
        <section className="section" aria-label="Recent scans">
          <div className="panel-head">
            <h3>{t("overview.recentScans")}</h3>
            <Button variant="ghost" size="sm" onClick={onOpenScan}>
              {t("action.newScan")}
            </Button>
          </div>
          <div className="history-list">
            {recentScans.slice(0, 3).map((scan) => (
              <div key={scan.scanId} className="history-row">
                <div className="history-row__identity">
                  <span className="mono">{scan.scanId}</span>
                  <span className="muted">{formatDateTime(scan.startedAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone="neutral">
                    {scan.candidateSummary.candidates} items ·{" "}
                    {formatBytes(scan.candidateSummary.bytes)}
                  </Badge>
                  {onOpenHistoryScan ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenHistoryScan(scan.scanId)}
                    >
                      {t("action.reopen")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="section overview-workflow-disclosure">
        <div className="panel-head">
          <button
            type="button"
            className="overview-disclosure-btn"
            aria-expanded={showWorkflow}
            onClick={() => setShowWorkflow((open) => !open)}
          >
            <span>{showWorkflow ? "▾" : "▸"} {t("overview.howItWorks")}</span>
          </button>
          <Button variant="ghost" size="sm" onClick={onOpenRules}>
            {t("overview.manageRules")}
          </Button>
        </div>
        {showWorkflow ? (
          <div className="steps">
            {workflow.map((item) => (
              <div className="step" key={item.step}>
                <div className="step__head">
                  <span className="step__index">{item.step}</span>
                  <strong>{item.title}</strong>
                  <span className={`step__dot step__dot--${item.tone}`} aria-hidden="true" />
                </div>
                <p className="muted">{item.detail}</p>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}
