const riskLevels = [
  ["Safe", "Re-creatable, small blast radius. Still requires an approved plan."],
  ["Caution", "May need an application closed or a fresh download after cleanup."],
  ["Dangerous", "Irreversible or broad. Requires the strongest confirmation."],
  ["Protected", "Never executable. Enforced by the engine, not by a preset."],
];

export default function ReviewPage() {
  return (
    <>
      <section className="card empty-card">
        <p className="eyebrow">The gate</p>
        <h2>No plan is awaiting review.</h2>
        <p className="muted">
          Plans become immutable once built. If a selection changes, Kustos creates a new plan
          instead of mutating this one. The review screen is the only route to execution.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Language of consequences</p>
            <h3>Risk levels</h3>
          </div>
        </div>
        <div className="risk-list">
          {riskLevels.map(([name, detail]) => (
            <div className="risk-row" key={name}>
              <span className={`risk-badge risk-${name.toLowerCase()}`}>{name}</span>
              <p>{detail}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
