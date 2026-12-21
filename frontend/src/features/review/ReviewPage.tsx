import { useEffect, useState } from "react";
import { useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  PathDisplay,
  Progress,
  ScrollBox,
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

type Props = {
  plan: Plan | null;
  executionStrategy?: string;
  elevated?: boolean;
  onOpenScan: () => void;
  onOpenHistory?: () => void;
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
}: Props) {
  const { t } = useI18n();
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
            <Badge tone={riskTone(plan.risk)}>{titleCase(plan.risk)} risk</Badge>
          </div>
        </div>
        <p className="muted panel-intro">
          Review the frozen selection and its preconditions. Building a plan does not execute it;
          execution requires a separate confirmation token and an explicit
          {recycleBin ? " recycle-bin" : " quarantine"} action.
        </p>

        <dl className="detail-grid">
          <div>
            <dt>Plan hash</dt>
            <dd className="mono" title={plan.hash}>
              {shortHash(plan.hash, 16)}
            </dd>
          </div>
          <div>
            <dt>Scan</dt>
            <dd className="mono">{plan.scanId}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{formatDateTime(plan.createdAt)}</dd>
          </div>
          <div>
            <dt>Elevation</dt>
            <dd>{plan.requiresRoot ? "Required" : "Not required"}</dd>
          </div>
          <div>
            <dt>Candidates</dt>
            <dd>{candidates.length}</dd>
          </div>
          <div>
            <dt>Estimated size</dt>
            <dd>{formatBytes(totalSize)}</dd>
          </div>
          <div>
            <dt>Preset IDs</dt>
            <dd>{(plan.presetIds ?? []).join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>Policy versions</dt>
            <dd>
              {(plan.policyVersions ?? []).map((version) => `${version.id}@${version.version}`).join(" · ") || "—"}
            </dd>
          </div>
        </dl>

        {needsElevation ? (
          <Alert tone="warning" title="Elevation required">
            This plan contains items that require administrator rights. Confirmation will create a
            job-scoped elevation request; the separate helper will execute only this plan through a
            UAC prompt. Kustos never silently elevates itself.
          </Alert>
        ) : null}

        {warnings.length > 0 ? (
          <Alert tone="warning" title={`${warnings.length} plan warning${warnings.length === 1 ? "" : "s"}`}>
            <VirtualList
              items={warnings}
              itemHeight={26}
              maxHeight={180}
              ariaLabel="Plan warnings"
              renderItem={(warning) => <span title={warning}>• {warning}</span>}
            />
          </Alert>
        ) : null}
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("review.frozenSelection")}</p>
            <h3>{t("review.candidates")}</h3>
          </div>
          <span className="muted">{formatBytes(totalSize)}</span>
        </div>
        <ScrollBox maxHeight={360} className="data-table-wrap" ariaLabel="Plan candidates">
          <table className="data-table">
            <thead>
              <tr>
                <th>Path</th>
                <th>Risk</th>
                <th>Size</th>
                <th>Files</th>
                <th>Rules</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((candidate) => (
                <tr key={candidate.id}>
                  <td>
                    <PathDisplay path={candidate.path} />
                  </td>
                  <td>
                    <Badge tone={riskTone(candidate.risk)}>{titleCase(candidate.risk)}</Badge>
                  </td>
                  <td className="num">{formatBytes(candidate.size)}</td>
                  <td className="num">{candidate.files}</td>
                  <td className="rule-cell">{(candidate.ruleIds ?? []).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      </section>

      {preconditions.length > 0 ? (
        <section className="section">
          <div className="panel-head">
            <div>
              <p className="eyebrow">{t("review.checkedAtBuild")}</p>
              <h3>{t("review.preconditions")}</h3>
            </div>
          </div>
          <ScrollBox maxHeight={260} className="data-table-wrap" ariaLabel="Plan preconditions">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>File identity</th>
                  <th>Links</th>
                  <th>Running apps</th>
                  <th>Warnings</th>
                </tr>
              </thead>
              <tbody>
                {preconditions.map((precondition) => (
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
          </ScrollBox>
        </section>
      ) : null}

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">
              {execution || elevationJob ? "Execution result" : "Explicit consent"}
            </p>
            <h3>
              {execution
                ? recycleBin
                  ? "Recycle completed"
                  : "Quarantine completed"
                : elevationJob
                  ? "Elevation requested"
                  : "Confirm this plan"}
            </h3>
          </div>
          {!execution && !elevationJob ? (
            <Button variant="primary" onClick={() => setConfirmOpen(true)}>
              Review confirmation…
            </Button>
          ) : null}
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
                Close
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
                  Run elevated
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={executing}
                  disabled={executing}
                  onClick={() => void executePlan()}
                >
                  {actionVerb} {candidates.length} item{candidates.length === 1 ? "" : "s"}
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
                  Confirm plan
                </Button>
              </>
            ) : (
              <Button variant="primary" loading={requesting} onClick={() => void requestChallenge()}>
                Request confirmation phrase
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
          <div className="execution-progress">
            <Progress
              value={executionProgress?.processed ?? 0}
              max={executionProgress?.total || candidates.length}
              label={`${actionVerb} progress`}
            />
            <p className="muted">
              {executionProgress?.processed ?? 0} / {executionProgress?.total ?? candidates.length}
              {executionProgress?.message ? ` · ${titleCase(executionProgress.message)}` : ""}
            </p>
            {executionProgress?.current ? <PathDisplay path={executionProgress.current} /> : null}
          </div>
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
    </div>
  );
}

