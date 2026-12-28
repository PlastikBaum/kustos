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
  uiMode?: "everyday" | "power";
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

function localizeWarning(
  raw: string,
  t: (key: any, params?: Record<string, string | number>) => string,
): string {
  const runningMatch = raw.match(/required applications are running:\s*(.+)$/i);
  if (runningMatch) {
    return t("review.precond.runningApps", { apps: runningMatch[1].trim() });
  }
  if (/tree root checked;\s*hard links inside the tree are not fully validated/i.test(raw)) {
    return t("review.precond.treeRootNote");
  }
  return raw;
}

export default function ReviewPage({
  plan,
  uiMode = "power",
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
        eyebrow={t("review.kicker")}
        title={t("review.emptyTitle")}
        description={t("review.emptyDesc")}
      >
        <Button variant="primary" onClick={onOpenScan}>
          {t("review.openScan")}
        </Button>
      </EmptyState>
    );
  }

  const candidates = plan.candidates ?? [];
  const preconditions = plan.preconditions ?? [];
  const warnings = plan.warnings ?? [];
  const totalSize = candidates.reduce((sum, candidate) => sum + candidate.size, 0);
  const recycleBin = executionStrategy === "recycle-bin";
  const actionVerb = recycleBin ? t("review.verb.recycle") : t("review.verb.quarantine");
  const needsElevation = plan.requiresRoot && !elevated;
  const runningApps = Array.from(
    new Set(preconditions.flatMap((p) => p.runningApps ?? []).filter(Boolean)),
  );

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

  const executePlanWithToken = async (activeToken: string) => {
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
      const result = await bridge.executePlan(plan.id, activeToken);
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

  const executePlan = async () => {
    if (!token) return;
    await executePlanWithToken(token);
  };

  const runSimpleOneClickClean = async () => {
    if (needsElevation || plan.risk === Risk.RiskDangerous) {
      setConfirmOpen(true);
      return;
    }
    setError(null);
    setExecutionError(null);
    setExecuting(true);
    try {
      const phrase = await bridge.planChallenge(plan.id);
      const issued = await bridge.confirmPlan(plan.id, phrase);
      await executePlanWithToken(issued);
    } catch (cause) {
      setExecutionError(errorMessage(cause));
      setExecuting(false);
    }
  };

  const confirmDialog = (
    <Dialog
      open={confirmOpen}
      onOpenChange={(open) => {
        if (!open && (executing || elevationBusy)) {
          return;
        }
        setConfirmOpen(open);
      }}
      title={t("review.dialog.title")}
      description={t("review.dialog.desc", {
        risk: translateRisk(locale, plan.risk),
        hash: shortHash(plan.hash, 12),
        count: candidates.length,
        size: formatBytes(totalSize),
      })}
      footer={
        <>
          {executing ? (
            <Button variant="danger" onClick={() => void bridge.cancelExecution()}>
              {t("review.dialog.cancelExecution")}
            </Button>
          ) : (
            <Button disabled={elevationBusy} onClick={() => setConfirmOpen(false)}>
              {t("action.close")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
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
                {t("review.dialog.runElevated")} <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={executing}
                disabled={executing}
                onClick={() => void executePlan()}
              >
                {candidates.length === 1
                  ? t("review.dialog.executeActionOne", { verb: actionVerb })
                  : t("review.dialog.executeAction", { verb: actionVerb, count: candidates.length })}{" "}
                <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            )
          ) : challenge ? (
            <>
              <Button disabled={requesting} onClick={() => void requestChallenge()}>
                {t("review.dialog.newPhrase")}
              </Button>
              <Button
                variant="primary"
                loading={confirming}
                disabled={answer.trim() === ""}
                onClick={() => void confirmPlan()}
              >
                {t("review.dialog.confirmPlan")} <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
              </Button>
            </>
          ) : (
            <Button variant="primary" loading={requesting} onClick={() => void requestChallenge()}>
              {t("review.dialog.requestPhrase")} <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
            </Button>
          )}
        </>
      }
    >
      {token ? (
        <>
          <Alert tone="success" title={t("review.dialog.tokenIssuedTitle")}>
            {t("review.dialog.tokenIssuedDesc")}
          </Alert>
          {needsElevation ? (
            <Alert tone="warning" title={t("review.dialog.elevationHelperTitle")}>
              {t("review.dialog.elevationHelperDesc")}
            </Alert>
          ) : null}
          <Alert
            tone="warning"
            title={
              recycleBin
                ? t("review.dialog.strategyRecycleTitle")
                : t("review.dialog.strategyQuarantineTitle")
            }
          >
            {recycleBin
              ? t("review.dialog.strategyRecycleDesc", { count: candidates.length })
              : t("review.dialog.strategyQuarantineDesc", { count: candidates.length })}
          </Alert>
        </>
      ) : challenge ? (
        <div className="challenge-form">
          <p className="muted">{t("review.dialog.typePhrase")}</p>
          <code className="challenge-phrase">{challenge}</code>
          <Field label={t("review.dialog.phraseLabel")} htmlFor="plan-answer">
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
          {recycleBin ? t("review.dialog.ledeRecycle") : t("review.dialog.ledeQuarantine")}
        </p>
      )}

      {executing ? (
        <TaskProgress
          title={t("review.dialog.progressTitle", { verb: actionVerb })}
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
        <Alert tone="danger" title={t("review.error.elevation")}>
          {elevationError}
        </Alert>
      ) : null}
      {executionError ? (
        <Alert tone="danger" title={t("review.error.execution")}>
          {executionError}
        </Alert>
      ) : null}
      {error ? (
        <Alert tone="danger" title={t("review.error.confirmation")}>
          {error}
        </Alert>
      ) : null}
    </Dialog>
  );

  // Dedicated cohesive Simple Mode confirmation & completion view
  if (uiMode === "everyday") {
    return (
      <div className="simple-review-page">
        <div className="simple-result-hero">
          <div className="simple-result-hero__badge" aria-hidden="true">
            {execution ? MenuIcons.check : MenuIcons.shield}
          </div>
          {execution ? (
            <>
              <h2 className="simple-result-hero__title">
                {t("review.simple.doneTitle", {
                  count: execution.applied,
                  size: formatBytes(execution.estimatedBytes ?? 0),
                })}
              </h2>
              <p className="simple-result-hero__sub muted">
                {t("review.simple.doneSubtitle", {
                  skipped: execution.skipped,
                  failed: execution.failed,
                })}
              </p>
              <div className="simple-result-hero__actions">
                <Button variant="primary" onClick={onOpenScan}>
                  {t("review.simple.backToScan")}
                </Button>
                {onOpenHistory ? (
                  <Button variant="ghost" onClick={onOpenHistory}>
                    {t("review.simple.openQuarantine")}
                  </Button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <h2 className="simple-result-hero__title">
                {t("review.simple.title", { size: formatBytes(totalSize) })}
              </h2>
              <p className="simple-result-hero__sub muted">
                {recycleBin
                  ? t("review.simple.subtitleRecycle", { count: candidates.length })
                  : t("review.simple.subtitleQuarantine", { count: candidates.length })}
              </p>
              {runningApps.length > 0 ? (
                <Alert tone="warning" title={t("review.precond.runningApps", { apps: runningApps.join(", ") })}>
                  {t("review.simple.runningAppsNotice", { apps: runningApps.join(", ") })}
                </Alert>
              ) : null}
              {executionError ? (
                <Alert tone="danger" title={t("review.error.execution")}>
                  {executionError}
                </Alert>
              ) : null}
              {executing ? (
                <div style={{ width: "100%", maxWidth: 480, marginTop: 12 }}>
                  <TaskProgress
                    title={t("review.dialog.progressTitle", { verb: actionVerb })}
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
                    meta={`${executionProgress?.processed ?? 0} / ${executionProgress?.total ?? candidates.length}`}
                    currentPath={executionProgress?.current}
                    cancelLabel={t("review.dialog.cancelExecution")}
                    onCancel={() => void bridge.cancelExecution()}
                  />
                </div>
              ) : (
                <div className="simple-result-hero__actions">
                  <Button
                    variant="primary"
                    loading={executing}
                    onClick={() => void runSimpleOneClickClean()}
                  >
                    {t("review.simple.confirmBtn", {
                      count: candidates.length,
                      size: formatBytes(totalSize),
                    })}
                  </Button>
                  <Button variant="ghost" onClick={onOpenScan}>
                    {t("review.simple.backToScan")}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        {!execution ? (
          <div className="everyday-scan-list simple-review-list">
            {candidates.slice(0, 60).map((candidate) => (
              <div key={candidate.id} className="simple-item-row">
                <div className="simple-item-row__info">
                  <PathDisplay path={candidate.path} />
                </div>
                <Badge tone={riskTone(candidate.risk)}>
                  {translateRisk(locale, candidate.risk)}
                </Badge>
                <span className="mono">{formatBytes(candidate.size)}</span>
              </div>
            ))}
          </div>
        ) : null}

        {confirmDialog}
      </div>
    );
  }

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
          {recycleBin ? t("review.intro.recycleBin") : t("review.intro.quarantine")}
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
              <Badge tone="caution">{t("review.elevationRequired")}</Badge>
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
          <Alert tone="warning" title={t("review.elevationRequired")}>
            {t("review.elevationDesc")}
          </Alert>
        ) : null}
      </section>

      {!execution && !elevationJob ? (
        <section className="section review-table-section">
          <div className="scan-topbar">
            <div className="subtabs" role="tablist" aria-label={t("review.title")}>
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
                {t("review.action.reviewConfirm")}
              </Button>
            </div>
          </div>

          <div
            className="data-table-wrap scan-table-scroll"
            aria-label={reviewTab === "candidates" ? t("review.candidates") : t("review.preconditions")}
          >
            {reviewTab === "candidates" ? (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("scan.col.path")}</th>
                    <th>{t("scan.col.risk")}</th>
                    <th className="num">{t("scan.col.size")}</th>
                    <th className="num">{t("scan.col.files")}</th>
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
                    <th className="num">{t("review.col.links")}</th>
                    <th>{t("review.col.runningApps")}</th>
                    <th>{t("review.col.warnings")}</th>
                  </tr>
                </thead>
                <tbody>
                  {preconditions.slice(reviewOffset, reviewOffset + REVIEW_PAGE_SIZE).map((precondition) => (
                    <tr key={precondition.candidateId}>
                      <td className="mono">{precondition.candidateId}</td>
                      <td className="mono" title={precondition.fileId}>
                        {shortHash(precondition.fileId || "", 18) || t("review.precond.unavailable")}
                      </td>
                      <td className="num">{precondition.linkCount ?? 0}</td>
                      <td>{precondition.runningApps?.join(", ") || "—"}</td>
                      <td className="precondition-warnings">
                        {precondition.warnings && precondition.warnings.length > 0
                          ? precondition.warnings.map((w) => localizeWarning(w, t)).join(" ")
                          : "—"}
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
              <p className="eyebrow">{t("review.result.eyebrow")}</p>
              <h3>
                {execution
                  ? recycleBin
                    ? t("review.result.recycleDone")
                    : t("review.result.quarantineDone")
                  : t("review.result.elevationDone")}
              </h3>
            </div>
          </div>

          {elevationJob ? (
            <>
              <Alert tone="success" title={t("review.result.elevationDone")}>
                {t("review.result.elevationBody", { job: elevationJob })}
              </Alert>
              <p className="muted panel-intro">{t("review.result.elevationNote")}</p>
              {onOpenHistory ? (
                <div className="execution-result-actions">
                  <Button variant="primary" onClick={onOpenHistory}>
                    {t("review.result.openHistory")}
                  </Button>
                </div>
              ) : null}
            </>
          ) : execution ? (
            <>
              <dl className="detail-grid">
                <div>
                  <dt>{t("review.result.execution")}</dt>
                  <dd className="mono">{execution.id}</dd>
                </div>
                <div>
                  <dt>{t("review.result.status")}</dt>
                  <dd>{titleCase(execution.status)}</dd>
                </div>
                <div>
                  <dt>{recycleBin ? t("review.result.recycled") : t("review.result.quarantined")}</dt>
                  <dd>{execution.applied}</dd>
                </div>
                <div>
                  <dt>{t("review.result.skipped")}</dt>
                  <dd>{execution.skipped}</dd>
                </div>
                <div>
                  <dt>{t("review.result.failed")}</dt>
                  <dd>{execution.failed}</dd>
                </div>
                <div>
                  <dt>{t("review.result.movedSize")}</dt>
                  <dd>{formatBytes(execution.estimatedBytes ?? 0)}</dd>
                </div>
                <div>
                  <dt>{t("review.result.freeSpaceDelta")}</dt>
                  <dd>
                    {execution.reclaimedBytes && execution.reclaimedBytes > 0
                      ? `+${formatBytes(execution.reclaimedBytes)}`
                      : t("review.result.unchangedOnVolume")}
                  </dd>
                </div>
                <div>
                  <dt>{t("review.result.started")}</dt>
                  <dd>{formatDateTime(execution.startedAt)}</dd>
                </div>
              </dl>
              <p className="muted panel-intro">
                {recycleBin ? t("review.result.footerRecycle") : t("review.result.footerQuarantine")}
              </p>
              {onOpenHistory ? (
                <div className="execution-result-actions">
                  <Button variant="primary" onClick={onOpenHistory}>
                    {t("review.result.openHistory")}
                  </Button>
                </div>
              ) : null}
            </>
          ) : tokenIssued && !confirmOpen ? (
            <Alert tone="success" title={t("review.dialog.tokenIssuedTitle")}>
              {t("review.dialog.tokenIssuedDesc")}
            </Alert>
          ) : null}
        </section>
      )}

      {confirmDialog}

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
          ariaLabel={t("review.warningsTitle", { count: warnings.length })}
          renderItem={(warning) => {
            const text = localizeWarning(warning, t);
            return <span title={text}>• {text}</span>;
          }}
        />
      </Dialog>
    </div>
  );
}
