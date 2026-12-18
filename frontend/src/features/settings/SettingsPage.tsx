import { Alert, Field, Select } from "../../components/ui";
import type { Info, PolicySettings } from "../../lib/bridge";

type Props = {
  info: Info;
  policy: PolicySettings | null;
  busy?: boolean;
  error?: string | null;
  onProfileChange: (profile: string) => void | Promise<void>;
};

const profileOptions = [
  { value: "both", label: "Both — core, office and developer" },
  { value: "office", label: "Office — core and office" },
  { value: "developer", label: "Developer — core and developer" },
];

export default function SettingsPage({
  info,
  policy,
  busy = false,
  error = null,
  onProfileChange,
}: Props) {
  return (
    <>
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Scan defaults</p>
            <h3>Profile</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          A profile only chooses which installed presets start selected in a new scan. It does not
          enable rules or grant permission to execute a plan.
        </p>
        <div className="settings-profile">
          <Field label="Default scan profile" htmlFor="settings-profile">
            <Select
              id="settings-profile"
              value={policy?.profile ?? "both"}
              disabled={!policy || busy}
              options={profileOptions}
              onChange={(event) => void onProfileChange(event.target.value)}
            />
          </Field>
          <p className="muted settings-profile__defaults">
            Default packs:{" "}
            <span className="mono">
              {(policy?.defaultPresetIds ?? []).join(", ") || "loading"}
            </span>
          </p>
          {error ? (
            <Alert tone="danger" title="Settings update failed">
              {error}
            </Alert>
          ) : null}
        </div>
      </section>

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
        <h2>Scan roots and protection policy are next.</h2>
        <p className="muted">
          Profiles, local rule overrides, effective risk raises and reset actions are stored now.
          Scan roots, protection extensions, confirmation levels, retention and cleanup strategy
          will be added as explicit user-owned settings. Nothing is enabled or uploaded behind the
          scenes.
        </p>
      </section>
    </>
  );
}

