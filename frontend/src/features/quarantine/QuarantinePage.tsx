import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  MenuIcons,
  Progress,
  type BadgeTone,
} from "../../components/ui";
import { translateRisk, translateStatus, useI18n } from "../../lib/i18n";
import {
  bridge,
  Risk,
  type ExecutionSummary,
  type PolicySettings,
  type QuarantineCleanupPreview,
  type QuarantineCleanupProgress,
  type QuarantineCleanupResult,
  type QuarantineSummary,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";
import { exportQuarantineCleanupReceipt } from "../../lib/export";

type Props = {
  summary: QuarantineSummary | null;
  policy: PolicySettings | null;
  executions: ExecutionSummary[];
  busy: boolean;
  cleanupPreview: QuarantineCleanupPreview | null;
  cleanupMode: "expired" | "all";
  cleanupResult: QuarantineCleanupResult | null;
  cleanupBusy: boolean;
  cleanupError: string | null;
  onPreviewExpired: () => void;
  onPreviewAll: () => void;
  onCloseCleanup: () => void;
  onPurgeCleanup: (phrase: string) => void;
  onOpenExecution: (executionID: string) => void;
  onUndoExecution: (executionID: string) => void;
  onOpenSettingsExecution: () => void;
};

function riskTone(risk: Risk): BadgeTone {
  switch (risk) {
    case Risk.RiskSafe:
      return "safe";
    case Risk.RiskCaution:
      return "caution";
    case Risk.RiskDangerous:
      return "danger";
    case Risk.RiskProtected:
      return "protected";
    default:
      return "neutral";
  }
}

export default function QuarantinePage({
  summary,
  policy,
  executions,
  busy,
  cleanupPreview,
  cleanupMode,
  cleanupResult,
  cleanupBusy,
  cleanupError,
  onPreviewExpired,
  onPreviewAll,
  onCloseCleanup,
  onPurgeCleanup,
  onOpenExecution,
  onUndoExecution,
  onOpenSettingsExecution,
}: Props) {
  const { locale, t } = useI18n();
  const [phrase, setPhrase] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [cleanupProgress, setCleanupProgress] = useState<QuarantineCleanupProgress | null>(null);

  useEffect(() => {
    if (!cleanupBusy) {
      setCleanupProgress(null);
      return;
    }
    return bridge.onQuarantineCleanupProgress((progress) => {
      setCleanupProgress(progress);
    });
  }, [cleanupBusy]);

  const restorableExecutions = executions.filter((entry) => entry.restorable > 0);
  const hasItems = (summary?.items ?? 0) > 0;
  const retentionDays = policy?.quarantineRetentionDays ?? 14;
  const exactMatch = cleanupPreview !== null && phrase.trim() === cleanupPreview.phrase;

  const submitCleanup = () => {
    if (!cleanupPreview || !exactMatch || cleanupBusy) {
      return;
    }
    onPurgeCleanup(phrase.trim());
  };

  return (
    <div className="quarantine-page">
      <section className="bento-card quarantine-hero">
        <div className="quarantine-hero__info">
          <span className="quarantine-hero__icon" aria-hidden="true">
            {MenuIcons.shield}
          </span>
          <div>
            <h2>{t("quarantine.title")}</h2>
            <p className="muted">
              {hasItems && summary
                ? t("quarantine.summaryLine", {
                    size: formatBytes(summary.bytes),
                    items: summary.items.toLocaleString(locale),
                    days: retentionDays,
                  })
                : t("quarantine.emptyDesc", { days: retentionDays })}
            </p>
          </div>
        </div>

        <div className="quarantine-hero__actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={cleanupBusy || !hasItems}
            onClick={() => {
              setPhrase("");
              onPreviewExpired();
            }}
          >
            <span className="btn-icon" aria-hidden="true">{MenuIcons.history}</span>
            {t("quarantine.purgeExpired")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={cleanupBusy || !hasItems}
            onClick={() => {
              setPhrase("");
              onPreviewAll();
            }}
          >
            <span className="btn-icon" aria-hidden="true">{MenuIcons.trash}</span>
            {t("quarantine.emptyNow")}
          </Button>
          <button
            type="button"
            className="icon-action-btn"
            aria-label={t("nav.settings")}
            title={t("nav.settings")}
            onClick={onOpenSettingsExecution}
          >
            {MenuIcons.settings}
          </button>
        </div>
      </section>

      {cleanupResult ? (
        <section className="bento-card cleanup-receipt" role="status" aria-live="polite">
          <div className="cleanup-receipt__head">
            <div className="cleanup-receipt__title-wrap">
              <span className="cleanup-receipt__badge" aria-hidden="true">
                {MenuIcons.check}
              </span>
              <div>
                <h3>{t("quarantine.receipt.title")}</h3>
                <p className="muted">
                  {t("quarantine.receipt.summary", {
                    purged: cleanupResult.purged.toLocaleString(locale),
                    size: formatBytes(cleanupResult.bytes),
                  })}
                  {cleanupResult.completedAt ? ` · ${formatDateTime(cleanupResult.completedAt)}` : ""}
                </p>
              </div>
              {cleanupResult.failed > 0 ? (
                <Badge tone="danger">
                  {t("quarantine.progress.failed", { count: cleanupResult.failed })}
                </Badge>
              ) : null}
            </div>
            <div className="cleanup-receipt__actions">
              {(cleanupResult.executionIds ?? []).length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onOpenExecution(cleanupResult.executionIds![0])}
                >
                  <span className="btn-icon" aria-hidden="true">{MenuIcons.open}</span>
                  {t("quarantine.receipt.viewAudit")}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => exportQuarantineCleanupReceipt(cleanupResult, cleanupMode)}
              >
                <span className="btn-icon" aria-hidden="true">{MenuIcons.download}</span>
                {t("quarantine.receipt.export")}
              </Button>
            </div>
          </div>
          {(cleanupResult.executionIds ?? []).length > 0 ? (
            <div className="cleanup-receipt__execs">
              <span className="muted">{t("quarantine.receipt.executions")}:</span>
              {(cleanupResult.executionIds ?? []).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="cleanup-receipt__exec-chip mono"
                  onClick={() => onOpenExecution(id)}
                  title={t("quarantine.receipt.viewAudit")}
                >
                  {id}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {cleanupError && !cleanupPreview ? (
        <Alert tone="danger" title="Quarantine cleanup failed">
          {cleanupError}
        </Alert>
      ) : null}

      <section className="section quarantine-list-section">
        <div className="panel-head">
          <h3>{t("quarantine.activeExecutions")}</h3>
          <span className="meta-count">{restorableExecutions.length}</span>
        </div>

        {restorableExecutions.length === 0 ? (
          <EmptyState
            eyebrow={t("quarantine.title")}
            title={t("quarantine.emptyTitle")}
            description={t("quarantine.emptyDesc", { days: retentionDays })}
          />
        ) : (
          <div className="history-list">
            {restorableExecutions.map((entry) => {
              const openExec = () => {
                setOpeningId(entry.id);
                void Promise.resolve(onOpenExecution(entry.id)).finally(() => setOpeningId(null));
              };
              return (
                <div
                  key={entry.id}
                  className="history-row"
                  style={{ cursor: "pointer" }}
                  onDoubleClick={openExec}
                >
                  <div className="history-row__identity">
                    <span className="mono">{entry.id}</span>
                    <span className="muted">{formatDateTime(entry.startedAt)}</span>
                  </div>
                  <div className="history-row__meta">
                    <Badge tone={riskTone(entry.risk)}>{translateRisk(locale, entry.risk)}</Badge>
                    <span className="muted">
                      {entry.restorable.toLocaleString(locale)} {translateStatus(locale, "applied").toLowerCase()}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => onUndoExecution(entry.id)}
                    >
                      <span className="btn-icon" aria-hidden="true">{MenuIcons.check}</span>
                      {t("action.restore")}
                    </Button>
                    <button
                      type="button"
                      className="icon-action-btn"
                      aria-label={t("history.openExecution")}
                      title={t("history.openExecution")}
                      disabled={openingId !== null}
                      onClick={openExec}
                    >
                      {MenuIcons.open}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Dialog
        open={cleanupPreview !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPhrase("");
            onCloseCleanup();
          }
        }}
        title={
          cleanupMode === "all"
            ? t("quarantine.emptyDialogTitle")
            : t("quarantine.expiredDialogTitle")
        }
        description={
          cleanupPreview
            ? `${cleanupPreview.total.toLocaleString(locale)} items · ${formatBytes(cleanupPreview.bytes)}`
            : undefined
        }
        footer={
          <>
            <Button
              onClick={() => {
                setPhrase("");
                onCloseCleanup();
              }}
            >
              {t("action.cancel")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
            </Button>
            {cleanupPreview && cleanupPreview.total > 0 ? (
              <Button
                variant="danger"
                loading={cleanupBusy}
                disabled={!exactMatch || cleanupBusy}
                onClick={submitCleanup}
              >
                {t("quarantine.confirmDelete", { count: cleanupPreview.total })}{" "}
                <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            ) : null}
          </>
        }
      >
        {cleanupPreview && cleanupPreview.total === 0 ? (
          <p className="muted">{t("quarantine.nothingToClean")}</p>
        ) : cleanupPreview ? (
          <div className="confirm-body">
            <Alert tone="warning" title={t("quarantine.permanentWarningTitle")}>
              {t("quarantine.permanentWarningDesc")}
            </Alert>
            <div className="phrase-box">
              <span className="muted">{t("quarantine.typePhrase")}</span>
              <code className="mono">{cleanupPreview.phrase}</code>
            </div>
            <Field label={t("quarantine.phraseLabel")} htmlFor="quarantine-page-phrase">
              <Input
                id="quarantine-page-phrase"
                value={phrase}
                placeholder={cleanupPreview.phrase}
                onChange={(event) => setPhrase(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && exactMatch && !cleanupBusy) {
                    event.preventDefault();
                    submitCleanup();
                  }
                }}
              />
            </Field>
            {cleanupBusy ? (
              <div className="cleanup-progress-box" role="status" aria-live="polite">
                <div className="cleanup-progress-box__head">
                  <span>{t("quarantine.progress.deleting")}</span>
                  <span className="mono cleanup-progress-box__pct">
                    {cleanupProgress && cleanupProgress.total > 0
                      ? `${Math.min(100, Math.round((cleanupProgress.done / cleanupProgress.total) * 100))}%`
                      : "0%"}
                  </span>
                </div>
                <Progress
                  value={
                    cleanupProgress && cleanupProgress.total > 0
                      ? Math.round((cleanupProgress.done / cleanupProgress.total) * 100)
                      : undefined
                  }
                  indeterminate={!cleanupProgress || cleanupProgress.total <= 0}
                  label={t("quarantine.progress.deleting")}
                />
                <div className="cleanup-progress-box__meta">
                  <span className="muted mono">
                    {cleanupProgress
                      ? `${cleanupProgress.done.toLocaleString(locale)} / ${cleanupProgress.total.toLocaleString(locale)} · ${formatBytes(cleanupProgress.bytes)}`
                      : `0 / ${cleanupPreview.total.toLocaleString(locale)}`}
                  </span>
                  {cleanupProgress && cleanupProgress.failed > 0 ? (
                    <Badge tone="danger">
                      {t("quarantine.progress.failed", { count: cleanupProgress.failed })}
                    </Badge>
                  ) : null}
                </div>
                {cleanupProgress?.currentPath ? (
                  <div className="cleanup-progress-box__current">
                    <span className="muted">{t("quarantine.progress.current")}:</span>
                    <span className="cleanup-progress-box__path mono" title={cleanupProgress.currentPath}>
                      {cleanupProgress.currentPath}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
            {cleanupError ? (
              <Alert tone="danger" title="Cleanup failed">
                {cleanupError}
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
