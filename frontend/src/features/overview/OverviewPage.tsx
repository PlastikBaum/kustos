import { Button } from "../../components/ui";
import type { Info, PresetSummary } from "../../lib/bridge";

type Props = {
  info: Info;
  presets: PresetSummary[];
  onOpenScan: () => void;
  onOpenRules: () => void;
};

const safetySteps = [
  ["01", "Scan", "Find candidates from the selected Regelwerk presets. Nothing is changed."],
  ["02", "Plan", "Turn choices into an immutable plan with risk, size and preconditions."],
  ["03", "Approve", "Review the plan and answer the confirmation challenge yourself."],
  ["04", "Execute", "Run only the approved plan. A journal is written before every action."],
  ["05", "Verify", "Check the outcome and restore from the chosen trash strategy when possible."],
];

export default function OverviewPage({ info, presets, onOpenScan, onOpenRules }: Props) {
  return (
    <>
      <section className="hero card">
        <div className="hero-copy">
          <p className="eyebrow">Foundation build</p>
          <h2>A careful custodian for your disk.</h2>
          <p className="lede">
            Kustos identifies cleanup candidates, explains why they match, and waits for your
            explicit approval before anything changes.
          </p>
          <div className="hero-meta">
            <span className="pill pill-accent">No destructive actions in {info.version}</span>
            <span className="muted">{info.os} / {info.arch}</span>
          </div>
          <div className="hero-actions">
            <Button variant="primary" onClick={onOpenScan}>Open scan</Button>
            <Button onClick={onOpenRules}>Open Regelwerk</Button>
          </div>
        </div>
        <div className="hero-mark" aria-hidden="true">K</div>
      </section>

      <section className="stat-grid" aria-label="Build summary">
        <article className="stat">
          <span className="stat-label">Version</span>
          <strong>{info.version}</strong>
          <span className="stat-note">foundation release</span>
        </article>
        <article className="stat">
          <span className="stat-label">Rule packs</span>
          <strong>{info.presetCount}</strong>
          <span className="stat-note">{info.presetCount === 1 ? "embedded preset" : "embedded presets"}</span>
        </article>
        <article className="stat">
          <span className="stat-label">Rules</span>
          <strong>{info.ruleCount}</strong>
          <span className="stat-note">declarative, English metadata</span>
        </article>
        <article className="stat">
          <span className="stat-label">Rule system</span>
          <strong>Regelwerk</strong>
          <span className="stat-note">same format for built-ins and community</span>
        </article>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Consent first</p>
            <h3>Safety contract</h3>
          </div>
          <span className="pill">Read-only foundation</span>
        </div>
        <ol className="steps">
          {safetySteps.map(([index, title, detail]) => (
            <li key={index}>
              <span className="step-index">{index}</span>
              <div>
                <strong>{title}</strong>
                <p>{detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Rule-set layer</p>
            <h3>Installed presets</h3>
          </div>
          <span className="muted">{presets.length} packs</span>
        </div>
        <div className="preset-grid">
          {presets.map((preset) => (
            <article className="preset-card" key={preset.id}>
              <div className="preset-card-head">
                <span className="preset-id">{preset.id}</span>
                <span className="pill">v{preset.version}</span>
              </div>
              <h4>{preset.name}</h4>
              <p>{preset.description}</p>
              <span className="muted">{preset.ruleCount} rules</span>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
