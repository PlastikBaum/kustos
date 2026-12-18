import { Button } from "../../components/ui";
import type { Info } from "../../lib/bridge";

type Props = {
  info: Info;
  onBack: () => void;
};

export default function SettingsPage({ info, onBack }: Props) {
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Local build</p>
            <h3>Application</h3>
          </div>
          <div className="header-actions">
            <Button onClick={onBack}>Back to overview</Button>
            <span className="pill">Local only</span>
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
        <h2>Settings are intentionally small.</h2>
        <p className="muted">
          Profiles, scan roots, protection lists, confirmation levels and retention policy will be
          explicit user-owned settings. Nothing is enabled or uploaded behind the scenes.
        </p>
      </section>
    </>
  );
}
