import { Badge, Button, type BadgeTone } from "../../components/ui";
import type { Info, Plan, PresetSummary } from "../../lib/bridge";
import { shortHash } from "../../lib/format";

type Props = {
  info: Info;
  presets: PresetSummary[];
  plan: Plan | null;
  onOpenScan: () => void;
  onOpenReview: () => void;
  onOpenRules: () => void;
};

const workflow: { step: string; title: string; detail: string; status: string; tone: BadgeTone }[] = [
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
          <Button onClick={onOpenRules}>Open Regelwerk</Button>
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

      <section className="stat-grid" aria-label="Workspace summary">
        <article className="stat">
          <span className="stat-label">Build</span>
          <strong>{info.version}</strong>
          <span className="stat-note">local desktop build</span>
        </article>
        <article className="stat">
          <span className="stat-label">Rule packs</span>
          <strong>{info.presetCount}</strong>
          <span className="stat-note">{info.presetCount === 1 ? "embedded preset" : "embedded presets"}</span>
        </article>
        <article className="stat">
          <span className="stat-label">Rules</span>
          <strong>{info.ruleCount}</strong>
          <span className="stat-note">declarative Regelwerk rules</span>
        </article>
        <article className="stat">
          <span className="stat-label">Execution</span>
          <strong>Off</strong>
          <span className="stat-note">review only in this build</span>
        </article>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Pipeline</p>
            <h3>Available path</h3>
          </div>
          <Badge tone="info">Local only</Badge>
        </div>
        <div className="workflow-list">
          {workflow.map((item) => (
            <div className="workflow-row" key={item.step}>
              <span className="workflow-step">{item.step}</span>
              <div className="workflow-detail">
                <strong>{item.title}</strong>
                <p>{item.detail}</p>
              </div>
              <Badge tone={item.tone}>{item.status}</Badge>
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
          <span className="muted">{presets.length} packs</span>
        </div>
        {presets.length === 0 ? (
          <p className="muted">No presets are loaded.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table overview-presets">
              <colgroup>
                <col className="col-pack" />
                <col />
                <col className="col-version" />
                <col className="col-count" />
                <col className="col-origin" />
              </colgroup>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Version</th>
                  <th>Rules</th>
                  <th>Origin</th>
                </tr>
              </thead>
              <tbody>
                {presets.map((preset) => (
                  <tr key={preset.id}>
                    <td className="mono">{preset.id}</td>
                    <td>{preset.name}</td>
                    <td className="mono">{preset.version}</td>
                    <td className="num">{preset.ruleCount}</td>
                    <td><Badge>built-in</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

