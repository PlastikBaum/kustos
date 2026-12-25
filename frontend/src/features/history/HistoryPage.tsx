import { useEffect, useState } from "react";
import { translateRisk, translateStatus, translateStrategy, useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  ContextMenu,
  Dialog,
  Input,
  Menu,
  MenuIcons,
  PathDisplay,
  Select,
  type BadgeTone,
  type ContextMenuState,
  type MenuItem,
} from "../../components/ui";

const EXEC_PAGE_SIZE = 100;
import {
  Risk,
  ScanStatus,
  type ExecutionDetail,
  type ExecutionSummary,
  type PlanListEntry,
  type ScanListEntry,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash, titleCase } from "../../lib/format";
import { exportExecutionAuditCSV, exportExecutionAuditJSON } from "../../lib/export";

type Props = {
  scans: ScanListEntry[];
  plans: PlanListEntry[];
  executions: ExecutionSummary[];
  execution: ExecutionDetail | null;
  executionBusy?: boolean;
  executionError?: string | null;
  error?: string | null;
  onOpenScan: (scanID: string) => void;
  onDeleteScan?: (scanID: string) => void | Promise<void>;
  onOpenPlan: (planID: string) => void | Promise<void>;
  onDiscardPlan?: (planID: string) => void | Promise<void>;
  onOpenExecution: (executionID: string) => void | Promise<void>;
  onCloseExecution: () => void;
  onUndoExecution: (executionID: string) => void | Promise<void>;
  onUndoExecutionItem?: (executionID: string, candidateID: string) => void | Promise<void>;
};

function riskTone(risk: Risk): BadgeTone {
  switch (risk) {
    case Risk.RiskSafe:
      return "safe";
    case Risk.RiskCaution:
      return "caution";
    case Risk.RiskDangerous:
      return "dangerous";
    case Risk.RiskProtected:
      return "protected";
    default:
      return "neutral";
  }
}

function statusTone(status: ScanStatus): BadgeTone {
  switch (status) {
    case ScanStatus.ScanStatusCompleted:
      return "success";
    case ScanStatus.ScanStatusFailed:
      return "dangerous";
    case ScanStatus.ScanStatusCancelled:
      return "warning";
    default:
      return "info";
  }
}

function executionTone(status: string): BadgeTone {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
      return "dangerous";
    case "incomplete":
      return "warning";
    default:
      return "info";
  }
}

export default function HistoryPage({
  scans,
  plans,
  executions,
  execution,
  executionBusy = false,
  executionError = null,
  error = null,
  onOpenScan,
  onDeleteScan,
  onOpenPlan,
  onDiscardPlan,
  onOpenExecution,
  onCloseExecution,
  onUndoExecution,
  onUndoExecutionItem,
}: Props) {
  const { locale, t } = useI18n();
  const [historyTab, setHistoryTab] = useState<"scans" | "plans" | "executions">(() =>
    scans.length === 0 && executions.length > 0 ? "executions" : "scans",
  );
  const [openingExecutionId, setOpeningExecutionId] = useState<string | null>(null);
  const [discardingPlanId, setDiscardingPlanId] = useState<string | null>(null);
  const [pendingDeleteScan, setPendingDeleteScan] = useState<ScanListEntry | null>(null);
  const [deletingScanId, setDeletingScanId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [execTab, setExecTab] = useState<"items" | "audit">("items");
  const [execOffset, setExecOffset] = useState(0);
  const [executionQuery, setExecutionQuery] = useState("");
  const [executionStatus, setExecutionStatus] = useState("all");
  const [executionStrategy, setExecutionStrategy] = useState("all");

  useEffect(() => {
    setExecTab("items");
    setExecOffset(0);
  }, [execution?.summary.id]);

  useEffect(() => {
    const onHistoryCmd = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          action: string;
          value?: string;
          reply?: (msg: string, ok?: boolean) => void;
        }>
      ).detail;
      if (!detail) {
        return;
      }
      setHistoryTab("executions");
      const reply = detail.reply ?? (() => {});
      switch (detail.action) {
        case "filter": {
          const text = (detail.value ?? "").trim();
          setExecutionQuery(text);
          reply(text ? `Filtered executions by '${text}'.` : "Cleared execution search.", true);
          break;
        }
        case "status": {
          const val = (detail.value ?? "all").trim().toLowerCase();
          if (!["all", "completed", "failed", "incomplete"].includes(val)) {
            reply("Expected status: all, completed, failed, or incomplete.", false);
          } else {
            setExecutionStatus(val);
            reply(`Filtered execution status: ${val}.`, true);
          }
          break;
        }
        case "strategy": {
          const val = (detail.value ?? "all").trim().toLowerCase();
          if (!["all", "quarantine", "recycle-bin"].includes(val)) {
            reply("Expected strategy: all, quarantine, or recycle-bin.", false);
          } else {
            setExecutionStrategy(val);
            reply(`Filtered execution strategy: ${val}.`, true);
          }
          break;
        }
        case "clear":
          setExecutionQuery("");
          setExecutionStatus("all");
          setExecutionStrategy("all");
          reply("Cleared all History execution filters.", true);
          break;
      }
    };

    window.addEventListener("kustos:history-cmd", onHistoryCmd);
    return () => window.removeEventListener("kustos:history-cmd", onHistoryCmd);
  }, []);
  const normalizedQuery = executionQuery.trim().toLowerCase();
  const visibleExecutions = executions.filter((entry) => {
    const strategy = entry.strategy || "quarantine";
    if (executionStatus !== "all" && entry.status !== executionStatus) {
      return false;
    }
    if (executionStrategy !== "all" && strategy !== executionStrategy) {
      return false;
    }
    if (
      normalizedQuery &&
      !entry.id.toLowerCase().includes(normalizedQuery) &&
      !entry.planId.toLowerCase().includes(normalizedQuery)
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="history-page">
      {error ? (
        <Alert tone="danger" title="History could not be opened">
          {error}
        </Alert>
      ) : null}
      {executionError && !execution ? (
        <Alert tone="danger" title="Execution could not be opened">
          {executionError}
        </Alert>
      ) : null}

      <div className="subtabs" role="tablist" aria-label="History sections">
        <button
          type="button"
          role="tab"
          aria-selected={historyTab === "scans"}
          className={`subtab${historyTab === "scans" ? " is-active" : ""}`}
          onClick={() => setHistoryTab("scans")}
        >
          {t("history.scans")} ({scans.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={historyTab === "plans"}
          className={`subtab${historyTab === "plans" ? " is-active" : ""}`}
          onClick={() => setHistoryTab("plans")}
        >
          {t("history.plans")} ({plans.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={historyTab === "executions"}
          className={`subtab${historyTab === "executions" ? " is-active" : ""}`}
          onClick={() => setHistoryTab("executions")}
        >
          {t("history.executions")} ({executions.length})
        </button>
      </div>

      {historyTab === "scans" ? (
      <section className="section history-section">
        <div className="panel-head">
          <h3>{t("history.scans")}</h3>
          <span className="meta-count">{t("history.sessionsCount", { count: scans.length })}</span>
        </div>
        {scans.length === 0 ? (
          <p className="muted">{t("history.scansEmpty")}</p>
        ) : (
          <div className="history-list">
            {scans.map((scan) => {
              const scanMenuItems: MenuItem[] = [
                {
                  id: "open-scan",
                  label: t("history.openScan"),
                  icon: MenuIcons.open,
                  onSelect: () => onOpenScan(scan.scanId),
                },
                {
                  id: "copy-scan-id",
                  label: t("history.copyScanId"),
                  icon: MenuIcons.copy,
                  onSelect: () => void navigator.clipboard?.writeText(scan.scanId).catch(() => {}),
                },
                ...(onDeleteScan
                  ? [
                      {
                        id: "delete-scan",
                        label: t("history.deleteScan"),
                        icon: MenuIcons.trash,
                        dividerBefore: true,
                        disabled: deletingScanId !== null,
                        onSelect: () => setPendingDeleteScan(scan),
                      },
                    ]
                  : []),
              ];
              return (
                <div
                  className="history-row"
                  key={scan.scanId}
                  style={{ cursor: "pointer" }}
                  onDoubleClick={() => onOpenScan(scan.scanId)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setContextMenu({ x: event.clientX, y: event.clientY, items: scanMenuItems });
                  }}
                >
                  <div className="history-row__identity">
                    <span className="mono">{scan.scanId}</span>
                    <span className="muted">{formatDateTime(scan.startedAt)}</span>
                  </div>
                  <div className="history-row__meta">
                    <Badge tone={statusTone(scan.status)}>{translateStatus(locale, scan.status)}</Badge>
                    <span className="muted">
                      {t("history.candidatesCount", { count: scan.total })} · {formatBytes(scan.candidateSummary.bytes)}
                    </span>
                    <Menu
                      label={MenuIcons.more}
                      ariaLabel={`Actions for ${scan.scanId}`}
                      items={scanMenuItems}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      ) : null}

      {historyTab === "plans" ? (
      <section className="section history-section">
        <div className="panel-head">
          <h3>{t("history.plans")}</h3>
          <span className="meta-count">{t("history.plansCount", { count: plans.length })}</span>
        </div>
        {plans.length === 0 ? (
          <p className="muted">{t("history.plansEmpty")}</p>
        ) : (
          <div className="history-list">
            {plans.map((plan) => {
              const planSecondaryItems: MenuItem[] = [
                {
                  id: "copy-plan-id",
                  label: t("action.copy"),
                  icon: MenuIcons.copy,
                  onSelect: () => void navigator.clipboard?.writeText(plan.id).catch(() => {}),
                },
                ...(onDiscardPlan
                  ? [
                      {
                        id: "discard-plan",
                        label: t("history.discardPlan"),
                        icon: MenuIcons.trash,
                        disabled: discardingPlanId !== null,
                        onSelect: () => {
                          setDiscardingPlanId(plan.id);
                          void Promise.resolve(onDiscardPlan(plan.id)).finally(() =>
                            setDiscardingPlanId(null),
                          );
                        },
                      },
                    ]
                  : []),
              ];
              const planContextItems: MenuItem[] = [
                {
                  id: "open-plan",
                  label: t("history.openPlan"),
                  icon: MenuIcons.open,
                  onSelect: () => void onOpenPlan(plan.id),
                },
                ...planSecondaryItems,
              ];
              return (
                <div
                  className="history-row"
                  key={plan.id}
                  style={{ cursor: "pointer" }}
                  onDoubleClick={() => void onOpenPlan(plan.id)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setContextMenu({ x: event.clientX, y: event.clientY, items: planContextItems });
                  }}
                >
                  <div className="history-row__identity">
                    <span className="mono">{plan.id}</span>
                    <span className="muted">{shortHash(plan.hash, 16)}</span>
                    <span className="muted">{formatDateTime(plan.createdAt)}</span>
                  </div>
                  <div className="history-row__meta">
                    <Badge tone={riskTone(plan.risk)}>{translateRisk(locale, plan.risk)}</Badge>
                    <span className="muted">
                      {t("history.candidatesCount", { count: plan.candidateCount })} · {formatBytes(plan.estimatedBytes)}
                    </span>
                    <button
                      type="button"
                      className="icon-action-btn"
                      aria-label={t("history.openPlan")}
                      title={t("history.openPlan")}
                      onClick={() => void onOpenPlan(plan.id)}
                    >
                      {MenuIcons.open}
                    </button>
                    <Menu
                      label={MenuIcons.more}
                      ariaLabel={`Actions for ${plan.id}`}
                      items={planSecondaryItems}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      ) : null}

      {historyTab === "executions" ? (
      <section className="section history-section">
        <div className="panel-head">
          <h3>{t("history.executions")}</h3>
          <span className="meta-count">
            {t("history.executionsCount", { visible: visibleExecutions.length, total: executions.length })}
          </span>
        </div>
        <div className="history-filters">
          <Input
            aria-label="Search executions"
            placeholder={t("history.searchExecutions")}
            data-kustos-search="true"
            data-cmd-field="history-search"
            value={executionQuery}
            onChange={(event) => setExecutionQuery(event.target.value)}
          />
          <Select
            aria-label="Execution status filter"
            value={executionStatus}
            options={[
              { value: "all", label: t("filter.allStatuses") },
              { value: "completed", label: translateStatus(locale, "completed") },
              { value: "failed", label: translateStatus(locale, "failed") },
              { value: "incomplete", label: t("filter.incomplete") },
            ]}
            onChange={(event) => setExecutionStatus(event.target.value)}
          />
          <Select
            aria-label="Execution strategy filter"
            value={executionStrategy}
            options={[
              { value: "all", label: t("filter.allStrategies") },
              { value: "quarantine", label: translateStrategy(locale, "quarantine") },
              { value: "recycle-bin", label: translateStrategy(locale, "recycle-bin") },
            ]}
            onChange={(event) => setExecutionStrategy(event.target.value)}
          />
        </div>
        {executions.length === 0 ? (
          <p className="muted">{t("history.executionsEmpty")}</p>
        ) : visibleExecutions.length === 0 ? (
          <p className="muted">{t("history.executionsNoMatch")}</p>
        ) : (
          <div className="history-list">
            {visibleExecutions.map((entry) => {
              const openExec = () => {
                setOpeningExecutionId(entry.id);
                void Promise.resolve(onOpenExecution(entry.id)).finally(() =>
                  setOpeningExecutionId(null),
                );
              };
              const execSecondaryItems: MenuItem[] = [
                ...(entry.restorable > 0
                  ? [
                      {
                        id: "restore-exec",
                        label: t("history.restore"),
                        icon: MenuIcons.check,
                        disabled: executionBusy,
                        onSelect: () => void onUndoExecution(entry.id),
                      },
                    ]
                  : []),
                {
                  id: "copy-exec-id",
                  label: t("action.copy"),
                  icon: MenuIcons.copy,
                  onSelect: () => void navigator.clipboard?.writeText(entry.id).catch(() => {}),
                },
              ];
              const execContextItems: MenuItem[] = [
                {
                  id: "open-exec",
                  label: t("history.openExecution"),
                  icon: MenuIcons.open,
                  disabled: openingExecutionId !== null,
                  onSelect: openExec,
                },
                ...execSecondaryItems,
              ];
              return (
                <div
                  className="history-row"
                  key={entry.id}
                  style={{ cursor: "pointer" }}
                  onDoubleClick={openExec}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setContextMenu({ x: event.clientX, y: event.clientY, items: execContextItems });
                  }}
                >
                  <div className="history-row__identity">
                    <span className="mono">{entry.id}</span>
                    <span className="muted">{formatDateTime(entry.startedAt)}</span>
                  </div>
                  <div className="history-row__meta">
                    <Badge tone={executionTone(entry.status)}>{translateStatus(locale, entry.status)}</Badge>
                    <Badge tone={riskTone(entry.risk)}>{translateRisk(locale, entry.risk)}</Badge>
                    <span className="muted">
                      {entry.strategy === "recycle-bin"
                        ? `${entry.recycled}`
                        : `${entry.applied}`} · {entry.restored} {translateStatus(locale, "restored").toLowerCase()} · {entry.failed} {translateStatus(locale, "failed").toLowerCase()}
                    </span>
                    <button
                      type="button"
                      className="icon-action-btn"
                      aria-label={
                        openingExecutionId === entry.id
                          ? t("history.openingExecution")
                          : t("history.openExecution")
                      }
                      title={t("history.openExecution")}
                      disabled={openingExecutionId !== null}
                      onClick={openExec}
                    >
                      {MenuIcons.open}
                    </button>
                    <Menu
                      label={MenuIcons.more}
                      ariaLabel={`Actions for ${entry.id}`}
                      items={execSecondaryItems}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      ) : null}

      <Dialog
        open={execution !== null}
        size="lg"
        onOpenChange={(open) => {
          if (!open) {
            onCloseExecution();
          }
        }}
        title={execution ? `Execution ${shortHash(execution.summary.id, 18)}` : "Execution"}
        description={
          execution
            ? `${execution.summary.candidateCount} candidate${execution.summary.candidateCount === 1 ? "" : "s"} · ${titleCase(execution.summary.status)}`
            : undefined
        }
        footer={
          <>
            {execution ? (
              <Menu
                ariaLabel={t("action.export")}
                label={t("action.export")}
                items={[
                  {
                    id: "export-audit-json",
                    label: `${t("action.export")} JSON`,
                    icon: MenuIcons.code,
                    onSelect: () => exportExecutionAuditJSON(execution),
                  },
                  {
                    id: "export-audit-csv",
                    label: `${t("action.export")} CSV`,
                    icon: MenuIcons.copy,
                    onSelect: () => exportExecutionAuditCSV(execution),
                  },
                ]}
              />
            ) : null}
            <Button onClick={onCloseExecution}>
              {t("action.close")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
            </Button>
            {execution && execution.summary.restorable > 0 ? (
              <Button
                variant="primary"
                loading={executionBusy}
                onClick={() => void onUndoExecution(execution.summary.id)}
              >
                Restore {execution.summary.restorable} item{execution.summary.restorable === 1 ? "" : "s"}
              </Button>
            ) : null}
          </>
        }
      >
        {executionError ? (
          <Alert tone="danger" title="Execution action failed">
            {executionError}
          </Alert>
        ) : null}
        {execution ? (
          <>
            <div className="review-meta-strip">
              <span className="mono" title={execution.summary.planId}>
                {shortHash(execution.summary.planId, 16)}
              </span>
              <span>·</span>
              <span>
                {execution.summary.strategy === "recycle-bin" ? "Recycle Bin" : "Kustos quarantine"}
              </span>
              <span>·</span>
              <strong>
                {execution.summary.applied}{" "}
                {execution.summary.strategy === "recycle-bin" ? "recycled" : "quarantined"}
              </strong>
              <span>·</span>
              <span>{execution.summary.restored} restored</span>
              <span>·</span>
              <span>{execution.summary.skipped} skipped</span>
              <span>·</span>
              <span>{execution.summary.failed + execution.summary.rollbackFailed} failed</span>
              <span>·</span>
              <strong>{formatBytes(execution.summary.estimatedBytes ?? 0)}</strong>
              <span>·</span>
              <span>{formatDateTime(execution.summary.startedAt)}</span>
            </div>

            {execution.summary.strategy === "recycle-bin" && execution.summary.applied > 0 ? (
              <Alert tone="info" title="Managed by Windows">
                Kustos cannot restore Recycle Bin items. Use Windows Explorer to review or restore
                them.
              </Alert>
            ) : null}
            {execution.summary.strategy !== "recycle-bin" && execution.summary.restorable > 0 ? (
              <Alert tone="warning" title="Quarantine still contains items">
                Restoring moves items back to their original paths. If an original path exists again,
                Kustos refuses to overwrite it and reports the item as rollback-failed.
              </Alert>
            ) : null}

            <div className="subtabs" role="tablist" aria-label="Execution details">
              <button
                type="button"
                role="tab"
                aria-selected={execTab === "items"}
                className={`subtab${execTab === "items" ? " is-active" : ""}`}
                onClick={() => {
                  setExecTab("items");
                  setExecOffset(0);
                }}
              >
                {t("history.tab.items")} ({(execution.items ?? []).length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={execTab === "audit"}
                className={`subtab${execTab === "audit" ? " is-active" : ""}`}
                onClick={() => {
                  setExecTab("audit");
                  setExecOffset(0);
                }}
              >
                {t("history.tab.audit")} ({(execution.events ?? []).length})
              </button>
            </div>

            {execTab === "items" ? (
              <div className="data-table-wrap exec-table-scroll" aria-label="Execution items">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("review.col.candidate")}</th>
                      <th>{t("scan.col.path")}</th>
                      <th>{t("history.col.status")}</th>
                      <th>{t("history.col.detail")}</th>
                      {execution.summary.strategy !== "recycle-bin" && onUndoExecutionItem ? (
                        <th>{t("history.col.action")}</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {(execution.items ?? [])
                      .slice(execOffset, execOffset + EXEC_PAGE_SIZE)
                      .map((item) => (
                        <tr key={item.candidateId}>
                          <td className="mono">{item.candidateId}</td>
                          <td>
                            <PathDisplay path={item.path} />
                          </td>
                          <td>
                            <Badge tone={executionTone(item.status)}>
                              {translateStatus(locale, item.status)}
                            </Badge>
                          </td>
                          <td className="precondition-warnings" title={item.error}>
                            {item.error || "—"}
                          </td>
                          {execution.summary.strategy !== "recycle-bin" && onUndoExecutionItem ? (
                            <td>
                              {item.status === "applied" ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={executionBusy}
                                  onClick={() =>
                                    void onUndoExecutionItem(execution.summary.id, item.candidateId)
                                  }
                                >
                                  {t("history.restore")}
                                </Button>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="data-table-wrap exec-table-scroll" aria-label="Execution audit events">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("history.col.time")}</th>
                      <th>{t("history.col.status")}</th>
                      <th>{t("history.col.action")}</th>
                      <th>{t("review.col.candidate")}</th>
                      <th>{t("scan.col.path")}</th>
                      <th>{t("history.col.detail")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(execution.events ?? [])
                      .slice(execOffset, execOffset + EXEC_PAGE_SIZE)
                      .map((event, index) => (
                        <tr key={`${event.timestamp}-${event.status}-${event.candidateId ?? ""}-${index}`}>
                          <td>{formatDateTime(event.timestamp)}</td>
                          <td>
                            <Badge tone={executionTone(event.status)}>
                              {translateStatus(locale, event.status)}
                            </Badge>
                          </td>
                          <td>{event.action || "—"}</td>
                          <td className="mono">{event.candidateId || "—"}</td>
                          <td>{event.path ? <PathDisplay path={event.path} /> : "—"}</td>
                          <td className="precondition-warnings" title={event.error}>
                            {event.error || "—"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {(() => {
              const totalRows =
                execTab === "items"
                  ? (execution.items ?? []).length
                  : (execution.events ?? []).length;
              if (totalRows <= EXEC_PAGE_SIZE) return null;
              const pages = Math.max(1, Math.ceil(totalRows / EXEC_PAGE_SIZE));
              const current = Math.floor(execOffset / EXEC_PAGE_SIZE) + 1;
              return (
                <div className="scan-footer">
                  <span className="muted">
                    {t("scan.pager", {
                      page: current,
                      pages,
                      range: `${execOffset + 1}–${Math.min(execOffset + EXEC_PAGE_SIZE, totalRows)}`,
                      total: totalRows,
                    })}
                  </span>
                  <div className="scan-footer__right">
                    <Button
                      size="sm"
                      disabled={execOffset === 0}
                      onClick={() => setExecOffset(Math.max(0, execOffset - EXEC_PAGE_SIZE))}
                    >
                      {t("scan.prev")}
                    </Button>
                    <Button
                      size="sm"
                      disabled={execOffset + EXEC_PAGE_SIZE >= totalRows}
                      onClick={() => setExecOffset(execOffset + EXEC_PAGE_SIZE)}
                    >
                      {t("scan.next")}
                    </Button>
                  </div>
                </div>
              );
            })()}
          </>
        ) : null}
      </Dialog>
      <Dialog
        open={pendingDeleteScan !== null}
        onOpenChange={(open) => {
          if (!open && deletingScanId === null) {
            setPendingDeleteScan(null);
          }
        }}
        title={t("history.deleteScanConfirmTitle")}
        description={pendingDeleteScan ? pendingDeleteScan.scanId : undefined}
        footer={
          <>
            <Button
              disabled={deletingScanId !== null}
              onClick={() => setPendingDeleteScan(null)}
            >
              {t("action.cancel")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
            </Button>
            {pendingDeleteScan && onDeleteScan ? (
              <Button
                variant="danger"
                loading={deletingScanId !== null}
                disabled={deletingScanId !== null}
                onClick={() => {
                  const id = pendingDeleteScan.scanId;
                  setDeletingScanId(id);
                  void Promise.resolve(onDeleteScan(id)).finally(() => {
                    setDeletingScanId(null);
                    setPendingDeleteScan(null);
                  });
                }}
              >
                {t("history.deleteScan")} <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            ) : null}
          </>
        }
      >
        <p className="muted">{t("history.deleteScanConfirmDesc")}</p>
      </Dialog>
      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}
