import type { Info, PolicySettings } from "../../lib/bridge";

type Props = {
  info: Info;
  policy: PolicySettings | null;
};

export default function SettingsPage({ info, policy }: Props) {
  return (
    <>
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Local storage</p>
            <h3>Settings storage</h3>
          </div>
          <span className="pill">Local only</span>
        </div>
        <dl className="detail-grid">
          <div>
            <dt>Data folder</dt>
            <dd className="mono">{policy?.dataDir || "In-memory only"}</dd>
          </div>
          <div>
            <dt>Settings version</dt>
            <dd>{policy?.version ?? "—"}</dd>
          </div>
          <div>
            <dt>Rule overrides</dt>
            <dd>{policy?.ruleOverrideCount ?? 0}</dd>
          </div>
          <div>
            <dt>Rule packs</dt>
            <dd>{info.presetCount}</dd>
          </div>
        </dl>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Local build</p>
            <h3>Application</h3>
          </div>
        </div>
        <dl className="detail-grid">
          <div>
            <dt>Name</dt>
            <dd>{info.name}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd>{info.version}</dd>
          </div>
          <div>
            <dt>Commit</dt>
            <dd>{info.commit}</dd>
          </div>
          <div>
            <dt>Build date</dt>
            <dd>{info.buildDate}</dd>
          </div>
          <div>
            <dt>Platform</dt>
            <dd>{info.os} / {info.arch}</dd>
          </div>
          <div>
            <dt>Go</dt>
            <dd>{info.goVersion}</dd>
          </div>
          <div>
            <dt>Rule system</dt>
            <dd>{info.ruleSystem}</dd>
          </div>
          <div>
            <dt>Telemetry</dt>
            <dd>None</dd>
          </div>
        </dl>
      </section>

      <section className="card empty-card">
        <p className="eyebrow">Next milestone</p>
        <h2>Profiles and scan policy are next.</h2>
        <p className="muted">
          Rule enablement is already stored locally. Profiles, scan roots, protection lists,
          confirmation levels, retention and cleanup strategy will be added as explicit
          user-owned settings. Nothing is enabled or uploaded behind the scenes.
        </p>
      </section>
    </>
  );
}

