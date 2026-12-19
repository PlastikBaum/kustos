import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Input,
  PathDisplay,
  ScrollBox,
  Select,
  Textarea,
} from "../../components/ui";
import type {
  Info,
  PolicySettings,
  QuarantineCleanupPreview,
  QuarantineCleanupResult,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";

type Props = {
  info: Info;
  policy: PolicySettings | null;
  busy?: boolean;
  error?: string | null;
  cleanupPreview: QuarantineCleanupPreview | null;
  cleanupResult: QuarantineCleanupResult | null;
  cleanupBusy?: boolean;
  cleanupError?: string | null;
  onProfileChange: (profile: string) => void | Promise<void>;
  onConfirmationLevelChange: (level: string) => void | Promise<void>;
  onExecutionStrategyChange: (strategy: string) => void | Promise<void>;
  onRetentionChange: (days: number) => void | Promise<void>;
  onPreviewCleanup: () => void | Promise<void>;
  onCloseCleanup: () => void;
  onPurgeCleanup: (phrase: string) => void | Promise<void>;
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

const retentionOptions = [
  { value: "0", label: "Keep forever — no expiry" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "365 days" },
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
  cleanupPreview,
  cleanupResult,
  cleanupBusy = false,
  cleanupError = null,
  onProfileChange,
  onConfirmationLevelChange,
  onExecutionStrategyChange,
  onRetentionChange,
  onPreviewCleanup,
  onCloseCleanup,
  onPurgeCleanup,
  onScopeChange,
}: Props) {
  const [rootsText, setRootsText] = useState("");
  const [extensionsText, setExtensionsText] = useState("");
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupPhrase, setCleanupPhrase] = useState("");

  useEffect(() => {
    setRootsText((policy?.scanRoots ?? []).join("\n"));
    setExtensionsText((policy?.protectedExtensions ?? []).join(", "));
  }, [policy?.scanRoots, policy?.protectedExtensions]);

  useEffect(() => {
    if (cleanupPreview) {
      setCleanupOpen(true);
      setCleanupPhrase("");
    } else {
      setCleanupOpen(false);
      setCleanupPhrase("");
    }
  }, [cleanupPreview]);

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
          is managed by Windows and must be restored in Explorer; Kustos cannot restore it.
          Permanent deletion is limited to explicit cleanup of expired Kustos quarantine items.
          Changing confirmation clears challenges and tokens; changing strategy invalidates existing
          plans and tokens.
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
          <Field
            label="Quarantine retention"
            htmlFor="settings-quarantine-retention"
            hint="Retention only controls the explicit cleanup preview. Nothing is removed automatically."
          >
            <Select
              id="settings-quarantine-retention"
              value={String(policy?.quarantineRetentionDays ?? 0)}
              disabled={!policy || busy}
              options={retentionOptions}
              onChange={(event) => void onRetentionChange(Number(event.target.value))}
            />
          </Field>

          {cleanupResult ? (
            <Alert tone="success" title="Quarantine cleanup complete">
              Permanently deleted {cleanupResult.purged} item
              {cleanupResult.purged === 1 ? "" : "s"} · {formatBytes(cleanupResult.bytes)}
              {cleanupResult.failed > 0 ? ` · ${cleanupResult.failed} failed` : ""}. This cannot be
              undone; purge events are available in History.
            </Alert>
          ) : null}
          {cleanupError && !cleanupPreview ? (
            <Alert tone="danger" title="Quarantine cleanup failed">
              {cleanupError}
            </Alert>
          ) : null}
          <div className="settings-scope__actions">
            <Button
              variant="secondary"
              loading={cleanupBusy}
              disabled={!policy || busy}
              onClick={() => void onPreviewCleanup()}
            >
              Preview quarantine cleanup
            </Button>
          </div>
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
            <dt>Elevation</dt>
            <dd>{info.elevated ? "Elevated" : "Standard user"}</dd>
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
        <h2>Package imports, elevation and release packaging are next.</h2>
        <p className="muted">
          Profiles, rule overrides, scan roots, protected extensions, confirmation levels, execution
          strategy, retention and explicit quarantine cleanup are user-owned now. Rule-pack import
          and signing, the elevation helper, packaging and audit export remain. Nothing is enabled
          or uploaded behind the scenes.
        </p>
      </section>

      <Dialog
        open={cleanupOpen}
        onOpenChange={(open) => {
          if (!open && cleanupBusy) {
            return;
          }
          setCleanupOpen(open);
          if (!open) {
            onCloseCleanup();
          }
        }}
        title="Cleanup expired quarantine"
        description={
          cleanupPreview
            ? `Retention ${cleanupPreview.retentionDays} day${cleanupPreview.retentionDays === 1 ? "" : "s"} · ${cleanupPreview.total} expired item${cleanupPreview.total === 1 ? "" : "s"}`
            : "Quarantine cleanup"
        }
        footer={
          <>
            <Button disabled={cleanupBusy} onClick={onCloseCleanup}>
              Close
            </Button>
            {cleanupPreview && cleanupPreview.total > 0 ? (
              <Button
                variant="danger"
                loading={cleanupBusy}
                disabled={
                  cleanupBusy ||
                  cleanupPhrase.trim() !== cleanupPreview.phrase
                }
                onClick={() => void onPurgeCleanup(cleanupPhrase)}
              >
                Delete {cleanupPreview.total} item{cleanupPreview.total === 1 ? "" : "s"} permanently
              </Button>
            ) : null}
          </>
        }
      >
        {cleanupError && cleanupPreview ? (
          <Alert tone="danger" title="Quarantine cleanup failed">
            {cleanupError}
          </Alert>
        ) : null}
        {cleanupPreview ? (
          <>
            <Alert tone="danger" title="Irreversible cleanup">
              This permanently deletes only expired Kustos quarantine items. It cannot be undone.
              Windows Recycle Bin items are never included.
            </Alert>
            <dl className="detail-grid">
              <div>
                <dt>Retention</dt>
                <dd>{cleanupPreview.retentionDays} day{cleanupPreview.retentionDays === 1 ? "" : "s"}</dd>
              </div>
              <div>
                <dt>Cutoff</dt>
                <dd>{formatDateTime(cleanupPreview.cutoff)}</dd>
              </div>
              <div>
                <dt>Items</dt>
                <dd>{cleanupPreview.total}</dd>
              </div>
              <div>
                <dt>Reported size</dt>
                <dd>{formatBytes(cleanupPreview.bytes)}</dd>
              </div>
            </dl>

            {cleanupPreview.total === 0 ? (
              <p className="muted">No expired Kustos quarantine items are available.</p>
            ) : (
              <>
                <ScrollBox maxHeight={240} className="data-table-wrap" ariaLabel="Expired quarantine items">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Execution</th>
                        <th>Candidate</th>
                        <th>Source</th>
                        <th>Applied</th>
                        <th>Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(cleanupPreview.items ?? []).map((item) => (
                        <tr key={`${item.executionId}-${item.candidateId}`}>
                          <td className="mono">{item.executionId}</td>
                          <td className="mono">{item.candidateId}</td>
                          <td>
                            <PathDisplay path={item.source} />
                          </td>
                          <td>{formatDateTime(item.appliedAt)}</td>
                          <td className="num">{formatBytes(item.size)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollBox>

                <Field
                  label="Cleanup confirmation phrase"
                  htmlFor="cleanup-answer"
                  hint="Type the phrase exactly. The action stays disabled until it matches."
                >
                  <Input
                    id="cleanup-answer"
                    value={cleanupPhrase}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setCleanupPhrase(event.target.value)}
                  />
                </Field>
                <code className="challenge-phrase">{cleanupPreview.phrase}</code>
              </>
            )}
          </>
        ) : null}
      </Dialog>
    </>
  );
}

