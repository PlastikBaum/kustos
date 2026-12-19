import { useEffect, useState } from "react";
import { Alert, Button, Field, Select, Textarea } from "../../components/ui";
import type { Info, PolicySettings } from "../../lib/bridge";

type Props = {
  info: Info;
  policy: PolicySettings | null;
  busy?: boolean;
  error?: string | null;
  onProfileChange: (profile: string) => void | Promise<void>;
  onConfirmationLevelChange: (level: string) => void | Promise<void>;
  onExecutionStrategyChange: (strategy: string) => void | Promise<void>;
  onScopeChange: (roots: string[], extensions: string[]) => void | Promise<void>;
};

const confirmationOptions = [
  { value: "standard", label: "Risk-based — current phrase rules" },
  { value: "strict", label: "Strict — always type the dangerous phrase" },
];

const executionStrategyOptions = [
  { value: "quarantine", label: "Kustos quarantine — restore from History" },
  { value: "recycle-bin", label: "Windows Recycle Bin — restore in Explorer" },
];

const profileOptions = [
  { value: "both", label: "Both — core, office and developer" },
  { value: "office", label: "Office — core and office" },
  { value: "developer", label: "Developer — core and developer" },
];

function parseRoots(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseExtensions(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function SettingsPage({
  info,
  policy,
  busy = false,
  error = null,
  onProfileChange,
  onConfirmationLevelChange,
  onExecutionStrategyChange,
  onScopeChange,
}: Props) {
  const [rootsText, setRootsText] = useState("");
  const [extensionsText, setExtensionsText] = useState("");

  useEffect(() => {
    setRootsText((policy?.scanRoots ?? []).join("\n"));
    setExtensionsText((policy?.protectedExtensions ?? []).join(", "));
  }, [policy?.scanRoots, policy?.protectedExtensions]);

  return (
    <>
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Scan scope</p>
            <h3>Roots and protection</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          Empty scan roots allow every Regelwerk path. Added extensions sit on top of the built-in
          hard protection and apply to future scans; they never lower protection.
        </p>
        <div className="settings-scope">
          <Field
            label="Scan roots"
            htmlFor="settings-scan-roots"
            hint="One path or %VAR% pattern per line. Invalid roots reject the whole save."
          >
            <Textarea
              id="settings-scan-roots"
              value={rootsText}
              disabled={!policy || busy}
              placeholder={"%TEMP%\n%LOCALAPPDATA%"}
              onChange={(event) => setRootsText(event.target.value)}
            />
          </Field>
          <Field
            label="Protected extensions"
            htmlFor="settings-protected-extensions"
            hint="Comma or whitespace separated, e.g. .docx, .xlsx, .pst."
          >
            <Textarea
              id="settings-protected-extensions"
              value={extensionsText}
              disabled={!policy || busy}
              placeholder=".docx, .xlsx"
              onChange={(event) => setExtensionsText(event.target.value)}
            />
          </Field>
          <div className="settings-scope__actions">
            <Button
              variant="primary"
              loading={busy}
              disabled={!policy}
              onClick={() => void onScopeChange(parseRoots(rootsText), parseExtensions(extensionsText))}
            >
              Save scope
            </Button>
          </div>
        </div>
      </section>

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
            <p className="eyebrow">Execution policy</p>
            <h3>Strategy and confirmation</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          Kustos quarantine is private to Kustos and restorable from History. Windows Recycle Bin
          is managed by Windows and must be restored in Explorer; Kustos cannot restore it. Permanent
          deletion is not available. Changing confirmation clears challenges and tokens; changing
          strategy invalidates existing plans and tokens.
        </p>
        <div className="settings-profile">
          <Field
            label="Execution strategy"
            htmlFor="settings-execution-strategy"
            hint="Windows decides whether a recycle-bin item is preserved; Kustos only verifies the source disappears."
          >
            <Select
              id="settings-execution-strategy"
              value={policy?.executionStrategy ?? "quarantine"}
              disabled={!policy || busy}
              options={executionStrategyOptions}
              onChange={(event) => void onExecutionStrategyChange(event.target.value)}
            />
          </Field>
          <Field
            label="Confirmation level"
            htmlFor="settings-confirmation-level"
            hint="Strict requires the dangerous phrase for every risk level."
          >
            <Select
              id="settings-confirmation-level"
              value={policy?.confirmationLevel ?? "standard"}
              disabled={!policy || busy}
              options={confirmationOptions}
              onChange={(event) => void onConfirmationLevelChange(event.target.value)}
            />
          </Field>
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
        <h2>Confirmation and cleanup policy are next.</h2>
        <p className="muted">
          Profiles, rule overrides, risk raises, scan roots and protected extensions are stored now.
          Confirmation levels, trash strategy, retention and audit export will be added as explicit
          user-owned settings. Nothing is enabled or uploaded behind the scenes.
        </p>
      </section>
    </>
  );
}

