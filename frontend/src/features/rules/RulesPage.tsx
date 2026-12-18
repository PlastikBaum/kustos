import type { PresetSummary } from "../../lib/bridge";

type Props = {
  presets: PresetSummary[];
};

export default function RulesPage({ presets }: Props) {
  return (
    <>
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Rule-set layer</p>
            <h3>Built-in Regelwerk presets</h3>
          </div>
          <span className="pill">{presets.length} packs</span>
        </div>
        <p className="muted panel-intro">
          Presets are versioned, declarative JSON files. Built-in packs use the same schema that
          community packs will use. Rules cannot contain scripts or commands.
        </p>
        <div className="preset-grid">
          {presets.map((preset) => (
            <article className="preset-card" key={preset.id}>
              <div className="preset-card-head">
                <span className="preset-id">{preset.id}</span>
                <span className="pill">v{preset.version}</span>
              </div>
              <h4>{preset.name}</h4>
              <p>{preset.description}</p>
              <div className="preset-card-foot">
                <span className="muted">{preset.ruleCount} rules</span>
                <span className="pill pill-accent">built-in</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Not yet exposed</p>
            <h3>Preset management</h3>
          </div>
        </div>
        <p className="muted">
          Import, export, pinning and diff review are part of the next milestone. Until then,
          previews are validated by the Go layer before the app starts.
        </p>
      </section>
    </>
  );
}

