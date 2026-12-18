import { Button } from "../../components/ui";
import type { Info, Plan, PresetSummary } from "../../lib/bridge";
import { shortHash } from "../../lib/format";

type WorkflowTone = "success" | "info" | "warning";

type Props = {
  info: Info;
  presets: PresetSummary[];
  plan: Plan | null;
  onOpenScan: () => void;
  onOpenReview: () => void;
  onOpenRules: () => void;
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
    detail: "Journaled file actions, verification and undo are not implemented yet.",
    status: "Not available",
    tone: "warning",
  },
];

export default function OverviewPage({
  info,
  presets,
  plan,
  onOpenScan,
  onOpenReview,
  onOpenRules,
}: Props) {
  return (
    <>
      <section className="section overview-head">
        <div>
          <p className="eyebrow">Workspace</p>
          <h2>Local cleanup workspace</h2>
          <p className="muted overview-lede">
            Read-only discovery and explicit plan confirmation for this Windows user. No file
            changes are possible in this build.
          </p>
        </div>
        <div className="hero-actions">
          <Button variant="primary" onClick={onOpenScan}>Open scan</Button>
        </div>
      </section>

      {plan ? (
        <section className="section pending-plan" aria-label="Pending plan">
          <div className="pending-plan__body">
            <div>
              <p className="eyebrow">Pending review</p>
              <h3>Plan {shortHash(plan.hash, 16)} is waiting for review</h3>
              <p className="muted">
                The frozen selection is ready. Open it as a separate task to inspect preconditions
                and confirmation without mixing it into the Overview.
              </p>
            </div>
            <Button variant="primary" onClick={onOpenReview}>Open review</Button>
          </div>
        </section>
      ) : null}

      <section className="metric-band" aria-label="Workspace summary">
        <article className="metric">
          <span className="metric-label">Build</span>
          <strong>{info.version}</strong>
          <span className="metric-note">local desktop build</span>
        </article>
        <article className="metric">
          <span className="metric-label">Rule packs</span>
          <strong>{info.presetCount}</strong>
          <span className="metric-note">{info.presetCount === 1 ? "embedded preset" : "embedded presets"}</span>
        </article>
        <article className="metric">
          <span className="metric-label">Rules</span>
          <strong>{info.ruleCount}</strong>
          <span className="metric-note">declarative Regelwerk rules</span>
        </article>
        <article className="metric">
          <span className="metric-label">Execution</span>
          <strong>Off</strong>
          <span className="metric-note">review only in this build</span>
        </article>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Pipeline</p>
            <h3>Available path</h3>
          </div>
        </div>
        <div className="workflow-list">
          {workflow.map((item) => (
            <div className="workflow-row" key={item.step}>
              <span className="workflow-step">{item.step}</span>
              <div className="workflow-detail">
                <strong>{item.title}</strong>
                <p>{item.detail}</p>
              </div>
              <span className={`workflow-status workflow-status--${item.tone}`}>
                <span className="workflow-status__dot" aria-hidden="true" />
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Regelwerk</p>
            <h3>Installed presets</h3>
          </div>
          <Button variant="ghost" size="sm" onClick={onOpenRules}>
            Manage Regelwerk
          </Button>
        </div>
        {presets.length === 0 ? (
          <p className="muted">No presets are loaded.</p>
        ) : (
          <ul className="preset-snapshot" aria-label="Installed presets">
            {presets.map((preset) => (
              <li key={preset.id} className="preset-snapshot__row">
                <div className="preset-snapshot__identity">
                  <strong>{preset.name}</strong>
                  <span className="mono">{preset.id}</span>
                </div>
                <span className="muted">v{preset.version}</span>
                <span className="muted">{preset.ruleCount} rules</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

