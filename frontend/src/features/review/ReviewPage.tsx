import { useEffect, useState } from "react";
import { translateRisk, useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  MenuIcons,
  PathDisplay,
  TaskProgress,
  VirtualList,
  type BadgeTone,
} from "../../components/ui";
import {
  bridge,
  Risk,
  type ExecutionProgress,
  type ExecutionSummary,
  type Plan,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash, titleCase } from "../../lib/format";

const REVIEW_PAGE_SIZE = 100;

type Props = {
  plan: Plan | null;
  executionStrategy?: string;
  elevated?: boolean;
  onOpenScan: () => void;
  onOpenHistory?: () => void;
  onDiscardPlan?: (planID: string) => void | Promise<void>;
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

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export default function ReviewPage({
  plan,
  executionStrategy = "quarantine",
  elevated = false,
  onOpenScan,
  onOpenHistory,
  onDiscardPlan,
}: Props) {
  const { locale, t } = useI18n();
  const [reviewTab, setReviewTab] = useState<"candidates" | "preconditions">("candidates");
  const [reviewOffset, setReviewOffset] = useState(0);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionProgress, setExecutionProgress] = useState<ExecutionProgress | null>(null);
  const [execution, setExecution] = useState<ExecutionSummary | null>(null);
  const [elevationJob, setElevationJob] = useState<string | null>(null);
  const [elevationBusy, setElevationBusy] = useState(false);
  const [elevationError, setElevationError] = useState<string | null>(null);

  useEffect(() => {
    setReviewTab("candidates");
    setReviewOffset(0);
    setWarningsOpen(false);
    setDiscarding(false);
    setChallenge(null);
    setAnswer("");
    setToken(null);
    setError(null);
    setConfirmOpen(false);
    setExecuting(false);
    setExecutionError(null);
    setExecutionProgress(null);
    setExecution(null);
    setElevationJob(null);
    setElevationBusy(false);
    setElevationError(null);
  }, [plan?.id]);

  useEffect(() => {
    const unsubscribe = bridge.onExecutionProgress((update) => {
      setExecutionProgress(update);
    });
    return unsubscribe;
  }, []);

  const tokenIssued = token !== null;

  if (!plan) {
    return (
      <EmptyState
        eyebrow="Review"
        title="No plan is awaiting review."
        description="Build a plan from scan candidates first. Plans are immutable; changing the selection creates a new plan instead of editing this one."
      >
        <Button variant="primary" onClick={onOpenScan}>
          Open scan
        </Button>
      </EmptyState>
    );
  }

  const candidates = plan.candidates ?? [];
  const preconditions = plan.preconditions ?? [];
  const warnings = plan.warnings ?? [];
  const totalSize = candidates.reduce((sum, candidate) => sum + candidate.size, 0);
  const recycleBin = executionStrategy === "recycle-bin";
  const strategyLabel = recycleBin ? "Windows Recycle Bin" : "Kustos quarantine";
  const actionVerb = recycleBin ? "Recycle" : "Quarantine";
  const needsElevation = plan.requiresRoot && !elevated;

  const requestChallenge = async () => {
    setError(null);
    setRequesting(true);
    try {
      const phrase = await bridge.planChallenge(plan.id);
      setChallenge(phrase);
      setAnswer("");
      setToken(null);
      setExecutionError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRequesting(false);
    }
  };

  const confirmPlan = async () => {
    if (!challenge || answer.trim() === "") {
      return;
    }
    setError(null);
    setExecutionError(null);
    setConfirming(true);
    try {
      const nextToken = await bridge.confirmPlan(plan.id, answer);
      setToken(nextToken);
      setExecution(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setConfirming(false);
    }
  };

  const runElevated = async () => {
    if (!token) {
      return;
    }
    setError(null);
    setElevationError(null);
    setElevationBusy(true);
    try {
      const jobID = await bridge.prepareElevationJob(plan.id, token);
      await bridge.launchElevationJob(jobID);
      setElevationJob(jobID);
      setToken(null);
      setChallenge(null);
      setAnswer("");
      setConfirmOpen(false);
    } catch (cause) {
      setElevationError(errorMessage(cause));
      setToken(null);
      setChallenge(null);
      setAnswer("");
    } finally {
      setElevationBusy(false);
    }
  };

  const executePlan = async () => {
    if (!token) {
      return;
    }
    setError(null);
    setExecutionError(null);
    setExecution(null);
    setExecutionProgress({
      processed: 0,
      total: candidates.length,
      message: recycleBin ? "starting recycle" : "starting quarantine",
    });
    setExecuting(true);
    try {
      const result = await bridge.executePlan(plan.id, token);
      setExecution(result);
      setToken(null);
      setChallenge(null);
      setAnswer("");
      setExecutionProgress(null);
      setConfirmOpen(false);
    } catch (cause) {
      setExecutionError(errorMessage(cause));
      setToken(null);
      setChallenge(null);
      setAnswer("");
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="review-page">
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("review.kicker")}</p>
            <h3>{t("review.title")} {plan.id}</h3>
          </div>
          <div className="header-actions">
            <Badge tone={riskTone(plan.risk)}>{translateRisk(locale, plan.risk)}</Badge>
          </div>
        </div>
        <p className="muted panel-intro">
          Review the frozen selection and its preconditions. Building a plan does not execute it;
          execution requires a separate confirmation token and an explicit
          {recycleBin ? " recycle-bin" : " quarantine"} action.
        </p>

        <div className="review-meta-strip">
          <span className="mono" title={plan.hash}>
            {shortHash(plan.hash, 12)}
          </span>
          <span>·</span>
          <span>{t("overview.note.itemsCount", { count: candidates.length })}</span>
          <span>·</span>
          <strong>{formatBytes(totalSize)}</strong>
          <span>·</span>
          <span>{formatDateTime(plan.createdAt)}</span>
          {plan.requiresRoot && !needsElevation ? (
            <>
              <span>·</span>
              <Badge tone="caution">Elevation required</Badge>
            </>
          ) : null}
          {warnings.length > 0 ? (
            <button
              type="button"
              className="icon-action-btn icon-action-btn--badge"
              aria-label={t("review.warningsTitle", { count: warnings.length })}
              title={t("review.warningsTitle", { count: warnings.length })}
              onClick={() => setWarningsOpen(true)}
            >
              {MenuIcons.warning}
              <span className="icon-action-btn__count">{warnings.length}</span>
            </button>
          ) : null}
        </div>

        {needsElevation ? (
          <Alert tone="warning" title="Elevation required">
            This plan contains items that require administrator rights. Confirmation will create a
            job-scoped elevation request; the separate helper will execute only this plan through a
            UAC prompt. Kustos never silently elevates itself.
          </Alert>
        ) : null}
      </section>

      {!execution && !elevationJob ? (
        <section className="section review-table-section">
          <div className="scan-topbar">
            <div className="subtabs" role="tablist" aria-label="Plan details">
              <button
                type="button"
                role="tab"
                aria-selected={reviewTab === "candidates"}
                className={`subtab${reviewTab === "candidates" ? " is-active" : ""}`}
                onClick={() => {
                  setReviewTab("candidates");
                  setReviewOffset(0);
                }}
              >
                {t("review.candidates")} ({candidates.length})
              </button>
              {preconditions.length > 0 ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === "preconditions"}
                  className={`subtab${reviewTab === "preconditions" ? " is-active" : ""}`}
                  onClick={() => {
                    setReviewTab("preconditions");
                    setReviewOffset(0);
                  }}
                >
                  {t("review.preconditions")} ({preconditions.length})
                </button>
              ) : null}
            </div>
            <div className="scan-topbar__actions">
              {onDiscardPlan ? (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={discarding}
                  disabled={discarding}
                  onClick={() => {
                    setDiscarding(true);
                    void Promise.resolve(onDiscardPlan(plan.id)).finally(() => setDiscarding(false));
                  }}
                >
                  <span className="btn-icon" aria-hidden="true">{MenuIcons.trash}</span>
                  {t("review.discardPlan")}
                </Button>
              ) : null}
              <Button variant="primary" size="sm" onClick={() => setConfirmOpen(true)}>
                <span className="btn-icon" aria-hidden="true">{MenuIcons.shield}</span>
                Review confirmation…
              </Button>
            </div>
          </div>

          <div className="data-table-wrap scan-table-scroll" aria-label={reviewTab === "candidates" ? "Plan candidates" : "Plan preconditions"}>
            {reviewTab === "candidates" ? (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("scan.col.path")}</th>
                    <th>{t("scan.col.risk")}</th>
                    <th>{t("scan.col.size")}</th>
                    <th>{t("scan.col.files")}</th>
                    <th>{t("scan.col.rules")}</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.slice(reviewOffset, reviewOffset + REVIEW_PAGE_SIZE).map((candidate) => (
                    <tr key={candidate.id}>
                      <td>
                        <PathDisplay path={candidate.path} />
                      </td>
                      <td>
                        <Badge tone={riskTone(candidate.risk)}>
                          {translateRisk(locale, candidate.risk)}
                        </Badge>
                      </td>
                      <td className="num">{formatBytes(candidate.size)}</td>
                      <td className="num">{candidate.files}</td>
                      <td className="rule-cell">{(candidate.ruleIds ?? []).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("review.col.candidate")}</th>
                    <th>{t("review.col.fileId")}</th>
                    <th>{t("review.col.links")}</th>
                    <th>{t("review.col.runningApps")}</th>
                    <th>{t("review.col.warnings")}</th>
                  </tr>
                </thead>
                <tbody>
                  {preconditions.slice(reviewOffset, reviewOffset + REVIEW_PAGE_SIZE).map((precondition) => (
                    <tr key={precondition.candidateId}>
                      <td className="mono">{precondition.candidateId}</td>
                      <td className="mono" title={precondition.fileId}>
                        {shortHash(precondition.fileId || "", 18) || "unavailable"}
                      </td>
                      <td className="num">{precondition.linkCount ?? 0}</td>
                      <td>{precondition.runningApps?.join(", ") || "—"}</td>
                      <td className="precondition-warnings">
                        {precondition.warnings?.join(" ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {(() => {
            const activeTotal = reviewTab === "candidates" ? candidates.length : preconditions.length;
            const activePages = Math.max(1, Math.ceil(activeTotal / REVIEW_PAGE_SIZE));
            const activePage = activeTotal === 0 ? 1 : Math.floor(reviewOffset / REVIEW_PAGE_SIZE) + 1;
            return (
              <div className="scan-footer">
                <div className="scan-footer__left">
                  <span className="muted">
                    {t("scan.pager", {
                      page: activePage,
                      pages: activePages,
                      range:
                        activeTotal === 0
                          ? "0"
                          : `${reviewOffset + 1}–${Math.min(reviewOffset + REVIEW_PAGE_SIZE, activeTotal)}`,
                      total: activeTotal,
                    })}
                  </span>
                </div>
                <div className="scan-footer__right">
                  <Button
                    size="sm"
                    disabled={reviewOffset === 0}
                    onClick={() => setReviewOffset(Math.max(0, reviewOffset - REVIEW_PAGE_SIZE))}
                  >
                    {t("scan.prev")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={reviewOffset + REVIEW_PAGE_SIZE >= activeTotal}
                    onClick={() => setReviewOffset(reviewOffset + REVIEW_PAGE_SIZE)}
                  >
                    {t("scan.next")}
                  </Button>
                </div>
              </div>
            );
          })()}
        </section>
      ) : (
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Execution result</p>
            <h3>
              {execution
                ? recycleBin
                  ? "Recycle completed"
                  : "Quarantine completed"
                : "Elevation requested"}
            </h3>
          </div>
        </div>

        {elevationJob ? (
          <>
            <Alert tone="success" title="Elevation requested">
              The job-scoped elevation request <span className="mono">{elevationJob}</span> was
              launched through UAC. Accept the prompt to let the helper execute only this plan. The
              helper runs separately; results and audit events will appear in History.
            </Alert>
            <p className="muted panel-intro">
              Kustos did not change its own privileges. No silent elevation occurred.
            </p>
            {onOpenHistory ? (
              <div className="execution-result-actions">
                <Button variant="primary" onClick={onOpenHistory}>
                  Open execution history
                </Button>
              </div>
            ) : null}
          </>
        ) : execution ? (
          <>
            <dl className="detail-grid">
              <div>
                <dt>Execution</dt>
                <dd className="mono">{execution.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{titleCase(execution.status)}</dd>
              </div>
              <div>
                <dt>{recycleBin ? "Recycled" : "Quarantined"}</dt>
                <dd>{execution.applied}</dd>
              </div>
              <div>
                <dt>Skipped</dt>
                <dd>{execution.skipped}</dd>
              </div>
              <div>
                <dt>Failed</dt>
                <dd>{execution.failed}</dd>
              </div>
              <div>
                <dt>Moved size</dt>
                <dd>{formatBytes(execution.estimatedBytes ?? 0)}</dd>
              </div>
              <div>
                <dt>Free-space delta</dt>
                <dd>
                  {execution.reclaimedBytes && execution.reclaimedBytes > 0
                    ? `+${formatBytes(execution.reclaimedBytes)}`
                    : "Unchanged (quarantined on volume)"}
                </dd>
              </div>
              <div>
                <dt>Started</dt>
                <dd>{formatDateTime(execution.startedAt)}</dd>
              </div>
            </dl>
            <p className="muted panel-intro">
              {recycleBin
                ? "Recycle Bin items are managed by Windows and must be restored from Explorer. Skipped items were not moved because their revalidated preconditions changed."
                : "Quarantined items can be restored from History. Skipped items were not moved because their revalidated preconditions changed."}
            </p>
            {onOpenHistory ? (
              <div className="execution-result-actions">
                <Button variant="primary" onClick={onOpenHistory}>
                  Open execution history
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p className="muted panel-intro">
              Confirmation is a separate, focused step. It binds a single-use token to this exact
              plan hash. A separate action then moves the items to {strategyLabel}. Nothing is
              permanently deleted;{" "}
              {recycleBin
                ? "Windows manages the Recycle Bin and Kustos cannot restore from it."
                : "applied items can be restored from History."}
            </p>

            {tokenIssued && !confirmOpen ? (
              <Alert tone="success" title="Confirmation token issued">
                Reopen confirmation to run the execution action, or close the dialog and return to
                the plan.
              </Alert>
            ) : null}
          </>
        )}
      </section>
      )}

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && (executing || elevationBusy)) {
            return;
          }
          setConfirmOpen(open);
        }}
        title="Confirm this plan"
        description={`${titleCase(plan.risk)} risk · Plan ${shortHash(plan.hash, 16)} · ${candidates.length} candidate${candidates.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}`}
        footer={
          <>
            {executing ? (
              <Button
                variant="danger"
                onClick={() => void bridge.cancelExecution()}
              >
                Cancel execution
              </Button>
            ) : (
              <Button disabled={elevationBusy} onClick={() => setConfirmOpen(false)}>
                Close <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
              </Button>
            )}
            {token ? (
              needsElevation ? (
                <Button
                  variant="primary"
                  loading={elevationBusy}
                  disabled={elevationBusy}
                  onClick={() => void runElevated()}
                >
                  Run elevated <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={executing}
                  disabled={executing}
                  onClick={() => void executePlan()}
                >
                  {actionVerb} {candidates.length} item{candidates.length === 1 ? "" : "s"}{" "}
                  <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
                </Button>
              )
            ) : challenge ? (
              <>
                <Button disabled={requesting} onClick={() => void requestChallenge()}>
                  New phrase
                </Button>
                <Button
                  variant="primary"
                  loading={confirming}
                  disabled={answer.trim() === ""}
                  onClick={() => void confirmPlan()}
                >
                  Confirm plan <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
                </Button>
              </>
            ) : (
              <Button variant="primary" loading={requesting} onClick={() => void requestChallenge()}>
                Request confirmation phrase <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            )}
          </>
        }
      >
        {token ? (
          <>
            <Alert tone="success" title="Confirmation token issued">
              The challenge was accepted. No file action has run yet.
            </Alert>
            {needsElevation ? (
              <Alert tone="warning" title="Elevation helper">
                This will write a job-scoped request and open a UAC prompt. The helper can only
                execute this plan; no silent elevation or arbitrary command is possible.
              </Alert>
            ) : null}
            <Alert
              tone="warning"
              title={recycleBin ? "Recycle Bin strategy" : "Quarantine strategy"}
            >
              {recycleBin
                ? `This will send ${candidates.length} item${candidates.length === 1 ? "" : "s"} to the Windows Recycle Bin. Kustos cannot restore them; use Windows Explorer. Items that changed since the plan was built are skipped. Windows decides whether the items are retained; this is not a permanent-delete action.`
                : `This will move ${candidates.length} item${candidates.length === 1 ? "" : "s"} into the Kustos quarantine. Nothing is permanently deleted. Items that changed since the plan was built are skipped; applied items can be restored from History.`}
            </Alert>
          </>
        ) : challenge ? (
          <div className="challenge-form">
            <p className="muted">Type this phrase exactly:</p>
            <code className="challenge-phrase">{challenge}</code>
            <Field label="Confirmation phrase" htmlFor="plan-answer">
              <Input
                id="plan-answer"
                value={answer}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setAnswer(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && answer.trim() !== "" && !confirming) {
                    event.preventDefault();
                    void confirmPlan();
                  }
                }}
              />
            </Field>
          </div>
        ) : (
          <p className="muted dialog-lede">
            This step issues a single-use confirmation token. A separate
            {recycleBin ? " recycle-bin" : " quarantine"} action is enabled after confirmation.
          </p>
        )}

        {executing ? (
          <TaskProgress
            title={`${actionVerb} progress`}
            percent={
              (executionProgress?.total || candidates.length) > 0
                ? Math.round(
                    ((executionProgress?.processed ?? 0) /
                      (executionProgress?.total || candidates.length)) *
                      100,
                  )
                : undefined
            }
            showTimer={false}
            meta={`${executionProgress?.processed ?? 0} / ${executionProgress?.total ?? candidates.length}${
              executionProgress?.message ? ` · ${titleCase(executionProgress.message)}` : ""
            }`}
            currentPath={executionProgress?.current}
          />
        ) : null}

        {elevationError ? (
          <Alert tone="danger" title="Elevation request failed">
            {elevationError}
          </Alert>
        ) : null}
        {executionError ? (
          <Alert tone="danger" title="Execution failed">
            {executionError}
          </Alert>
        ) : null}
        {error ? (
          <Alert tone="danger" title="Confirmation failed">
            {error}
          </Alert>
        ) : null}
      </Dialog>

      <Dialog
        open={warningsOpen}
        onOpenChange={setWarningsOpen}
        title={t("review.warningsTitle", { count: warnings.length })}
        footer={
          <Button size="sm" onClick={() => setWarningsOpen(false)}>
            {t("action.close")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
          </Button>
        }
      >
        <VirtualList
          items={warnings}
          itemHeight={26}
          maxHeight={360}
          ariaLabel="Plan warnings"
          renderItem={(warning) => <span title={warning}>• {warning}</span>}
        />
      </Dialog>
    </div>
  );
}

