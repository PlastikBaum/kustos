import { useEffect, useState } from "react";
import { useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Input,
  PathDisplay,
  ScrollBox,
  Select,
  type BadgeTone,
} from "../../components/ui";
import {
  Risk,
  ScanStatus,
  type ExecutionDetail,
  type ExecutionSummary,
  type PlanListEntry,
  type ScanListEntry,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash, titleCase } from "../../lib/format";

type Props = {
  scans: ScanListEntry[];
  plans: PlanListEntry[];
  executions: ExecutionSummary[];
  execution: ExecutionDetail | null;
  executionBusy?: boolean;
  executionError?: string | null;
  error?: string | null;
  onOpenScan: (scanID: string) => void;
  onOpenPlan: (planID: string) => void | Promise<void>;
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
  onOpenPlan,
  onOpenExecution,
  onCloseExecution,
  onUndoExecution,
  onUndoExecutionItem,
}: Props) {
  const { t } = useI18n();
  const [executionQuery, setExecutionQuery] = useState("");
  const [executionStatus, setExecutionStatus] = useState("all");
  const [executionStrategy, setExecutionStrategy] = useState("all");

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
    <>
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

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("history.kicker")}</p>
            <h3>{t("history.scans")}</h3>
          </div>
          <span className="pill">{scans.length} sessions</span>
        </div>
        {scans.length === 0 ? (
          <p className="muted">No scan sessions are stored yet. Completed scans appear here after they finish.</p>
        ) : (
          <div className="history-list">
            {scans.map((scan) => (
              <div className="history-row" key={scan.scanId}>
                <div className="history-row__identity">
                  <span className="mono">{scan.scanId}</span>
                  <span className="muted">{formatDateTime(scan.startedAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone={statusTone(scan.status)}>{titleCase(scan.status)}</Badge>
                  <span className="muted">
                    {scan.total} candidate{scan.total === 1 ? "" : "s"} · {formatBytes(scan.candidateSummary.bytes)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => onOpenScan(scan.scanId)}>
                    Open scan
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("history.persistedPlans")}</p>
            <h3>{t("history.plans")}</h3>
          </div>
          <span className="pill">{plans.length} plans</span>
        </div>
        {plans.length === 0 ? (
          <p className="muted">No valid plans are stored for the current policy.</p>
        ) : (
          <div className="history-list">
            {plans.map((plan) => (
              <div className="history-row" key={plan.id}>
                <div className="history-row__identity">
                  <span className="mono">{plan.id}</span>
                  <span className="muted">{shortHash(plan.hash, 16)}</span>
                  <span className="muted">{formatDateTime(plan.createdAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone={riskTone(plan.risk)}>{titleCase(plan.risk)}</Badge>
                  <span className="muted">
                    {plan.candidateCount} candidate{plan.candidateCount === 1 ? "" : "s"} · {formatBytes(plan.estimatedBytes)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => void onOpenPlan(plan.id)}>
                    Open plan
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("history.quarantineJournal")}</p>
            <h3>{t("history.executions")}</h3>
          </div>
          <span className="pill">
            {visibleExecutions.length} of {executions.length} executions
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
              { value: "all", label: "All statuses" },
              { value: "completed", label: "Completed" },
              { value: "failed", label: "Failed" },
              { value: "incomplete", label: "Incomplete" },
            ]}
            onChange={(event) => setExecutionStatus(event.target.value)}
          />
          <Select
            aria-label="Execution strategy filter"
            value={executionStrategy}
            options={[
              { value: "all", label: "All strategies" },
              { value: "quarantine", label: "Kustos quarantine" },
              { value: "recycle-bin", label: "Windows Recycle Bin" },
            ]}
            onChange={(event) => setExecutionStrategy(event.target.value)}
          />
        </div>
        {executions.length === 0 ? (
          <p className="muted">No execution journals are stored yet.</p>
        ) : visibleExecutions.length === 0 ? (
          <p className="muted">No executions match these filters.</p>
        ) : (
          <div className="history-list">
            {visibleExecutions.map((entry) => (
              <div className="history-row" key={entry.id}>
                <div className="history-row__identity">
                  <span className="mono">{entry.id}</span>
                  <span className="muted">{formatDateTime(entry.startedAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone={executionTone(entry.status)}>{titleCase(entry.status)}</Badge>
                  <Badge tone={riskTone(entry.risk)}>{titleCase(entry.risk)}</Badge>
                  <span className="muted">
                    {entry.strategy === "recycle-bin" ? `${entry.recycled} recycled` : `${entry.applied} quarantined`} · {entry.restored} restored · {entry.failed} failed
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => void onOpenExecution(entry.id)}>
                    Open execution
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Dialog
        open={execution !== null}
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
            <Button onClick={onCloseExecution}>Close</Button>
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
            <dl className="detail-grid">
              <div>
                <dt>Plan</dt>
                <dd className="mono">{execution.summary.planId}</dd>
              </div>
              <div>
                <dt>Plan hash</dt>
                <dd className="mono" title={execution.summary.planHash}>
                  {shortHash(execution.summary.planHash, 16)}
                </dd>
              </div>
              <div>
                <dt>Started</dt>
                <dd>{formatDateTime(execution.summary.startedAt)}</dd>
              </div>
              <div>
                <dt>Completed</dt>
                <dd>{formatDateTime(execution.summary.completedAt)}</dd>
              </div>
              <div>
                <dt>Strategy</dt>
                <dd>{execution.summary.strategy === "recycle-bin" ? "Recycle Bin" : "Kustos quarantine"}</dd>
              </div>
              <div>
                <dt>{execution.summary.strategy === "recycle-bin" ? "Recycled" : "Quarantined"}</dt>
                <dd>{execution.summary.applied}</dd>
              </div>
              <div>
                <dt>Restored</dt>
                <dd>{execution.summary.restored}</dd>
              </div>
              <div>
                <dt>Skipped</dt>
                <dd>{execution.summary.skipped}</dd>
              </div>
              <div>
                <dt>Failed</dt>
                <dd>{execution.summary.failed + execution.summary.rollbackFailed}</dd>
              </div>
              <div>
                <dt>Moved size</dt>
                <dd>{formatBytes(execution.summary.estimatedBytes ?? 0)}</dd>
              </div>
            </dl>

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

            <ScrollBox maxHeight={320} className="data-table-wrap" ariaLabel="Execution items">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Path</th>
                    <th>Status</th>
                    <th>Detail</th>
                    {execution.summary.strategy !== "recycle-bin" && onUndoExecutionItem ? (
                      <th>Action</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {(execution.items ?? []).map((item) => (
                    <tr key={item.candidateId}>
                      <td className="mono">{item.candidateId}</td>
                      <td>
                        <PathDisplay path={item.path} />
                      </td>
                      <td>
                        <Badge tone={executionTone(item.status)}>{titleCase(item.status)}</Badge>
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
                              Restore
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
            </ScrollBox>

            {(execution.events ?? []).length > 0 ? (
              <div className="execution-audit">
                <p className="eyebrow">{t("history.appendOnlyAudit")}</p>
                <ScrollBox maxHeight={240} className="data-table-wrap" ariaLabel="Execution audit events">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Status</th>
                        <th>Action</th>
                        <th>Candidate</th>
                        <th>Path</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(execution.events ?? []).map((event, index) => (
                        <tr key={`${event.timestamp}-${event.status}-${event.candidateId ?? ""}-${index}`}>
                          <td>{formatDateTime(event.timestamp)}</td>
                          <td>
                            <Badge tone={executionTone(event.status)}>{titleCase(event.status)}</Badge>
                          </td>
                          <td>{event.action || "—"}</td>
                          <td className="mono">{event.candidateId || "—"}</td>
                          <td>
                            {event.path ? <PathDisplay path={event.path} /> : "—"}
                          </td>
                          <td className="precondition-warnings" title={event.error}>
                            {event.error || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollBox>
              </div>
            ) : null}
          </>
        ) : null}
      </Dialog>
    </>
  );
}
