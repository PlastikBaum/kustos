import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  PathDisplay,
  ScrollBox,
  VirtualList,
  type BadgeTone,
} from "../../components/ui";
import { bridge, Risk, type Plan } from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash, titleCase } from "../../lib/format";

type Props = {
  plan: Plan | null;
  onOpenScan: () => void;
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

export default function ReviewPage({ plan, onOpenScan }: Props) {
  const [challenge, setChallenge] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [tokenIssued, setTokenIssued] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setChallenge(null);
    setAnswer("");
    setTokenIssued(false);
    setError(null);
    setConfirmOpen(false);
  }, [plan?.id]);

  if (!plan) {
    return (
      <EmptyState
        eyebrow="The gate"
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

  const requestChallenge = async () => {
    setError(null);
    setRequesting(true);
    try {
      const phrase = await bridge.planChallenge(plan.id);
      setChallenge(phrase);
      setAnswer("");
      setTokenIssued(false);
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
    setConfirming(true);
    try {
      await bridge.confirmPlan(plan.id, answer);
      setTokenIssued(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="review-page">
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Immutable plan</p>
            <h3>Review {plan.id}</h3>
          </div>
          <div className="header-actions">
            <Badge tone={riskTone(plan.risk)}>{titleCase(plan.risk)} risk</Badge>
          </div>
        </div>
        <p className="muted panel-intro">
          Review the frozen selection and its preconditions. Building a plan does not execute it;
          execution is not available in this build.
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
            <p className="eyebrow">Frozen selection</p>
            <h3>Candidates</h3>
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
              <p className="eyebrow">Checked at build time</p>
              <h3>Preconditions</h3>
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
            <p className="eyebrow">Explicit consent</p>
            <h3>Confirm this plan</h3>
          </div>
          <Button variant="primary" onClick={() => setConfirmOpen(true)}>
            Review confirmation…
          </Button>
        </div>
        <p className="muted panel-intro">
          Confirmation is a separate, focused step. It binds a single-use token to this exact plan
          hash; execution is not implemented in this build, so a token cannot perform a file action.
        </p>

        {tokenIssued && !confirmOpen ? (
          <Alert tone="success" title="Confirmation token issued">
            The challenge was accepted. Execution and file-change verification are not available
            in this build.
          </Alert>
        ) : null}
      </section>

      <Dialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirm this plan"
        description={`Plan ${shortHash(plan.hash, 16)} · ${candidates.length} candidate${candidates.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}`}
        footer={
          <>
            <Button onClick={() => setConfirmOpen(false)}>Close</Button>
            {challenge ? (
              <>
                <Button disabled={requesting || tokenIssued} onClick={() => void requestChallenge()}>
                  New phrase
                </Button>
                <Button
                  variant="primary"
                  loading={confirming}
                  disabled={answer.trim() === "" || tokenIssued}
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
        {!challenge ? (
          <p className="muted dialog-lede">
            This step only issues a single-use confirmation token. No file action runs in this
            build.
          </p>
        ) : (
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
        )}

        {tokenIssued ? (
          <Alert tone="success" title="Confirmation token issued">
            The challenge was accepted. Execution and file-change verification are not available
            in this build.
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

