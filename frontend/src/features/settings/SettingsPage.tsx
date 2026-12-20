import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Field,
  Input,
  PathDisplay,
  ScrollBox,
  Select,
  Textarea,
} from "../../components/ui";
import {
  bridge,
  type Info,
  type OnlineStatus,
  type PolicySettings,
  type QuarantineCleanupPreview,
  type QuarantineCleanupResult,
  type QuarantineSummary,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";
import {
  ACCENT_PRESETS,
  DEFAULT_THEME,
  FONT_SIZE_PRESETS,
  THEME_MODES,
  readWallpaperFile,
  type ThemeConfig,
} from "../../lib/theme";

type Props = {
  info: Info;
  policy: PolicySettings | null;
  onlineStatus?: OnlineStatus | null;
  theme?: ThemeConfig;
  onThemeChange?: (next: ThemeConfig) => void;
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
  quarantineSummary?: QuarantineSummary | null;
  onExportProfile?: () => void | Promise<void>;
  onImportProfile?: () => void | Promise<void>;
  profileBundleBusy?: boolean;
  profileBundleNotice?: string | null;
  profileBundleError?: string | null;
  initialTab?: "appearance" | "scope" | "profile" | "execution" | "storage";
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
  onlineStatus = null,
  theme = DEFAULT_THEME,
  onThemeChange,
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
  quarantineSummary = null,
  onExportProfile,
  onImportProfile,
  profileBundleBusy = false,
  profileBundleNotice = null,
  profileBundleError = null,
  initialTab = "appearance",
}: Props) {
  const [rootsText, setRootsText] = useState("");
  const [extensionsText, setExtensionsText] = useState("");
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupPhrase, setCleanupPhrase] = useState("");
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"appearance" | "scope" | "profile" | "execution" | "storage">(initialTab);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const isCustomTheme =
    theme.mode !== DEFAULT_THEME.mode ||
    theme.fontSize !== DEFAULT_THEME.fontSize ||
    theme.accent.toLowerCase() !== DEFAULT_THEME.accent.toLowerCase() ||
    theme.wallpaperDataUrl !== null ||
    theme.wallpaperScrim !== DEFAULT_THEME.wallpaperScrim ||
    theme.wallpaperBlur !== DEFAULT_THEME.wallpaperBlur;

  const updateTheme = (patch: Partial<ThemeConfig>) => {
    onThemeChange?.({ ...theme, ...patch });
  };

  const handleWallpaperSelect = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    setWallpaperError(null);
    try {
      const dataUrl = await readWallpaperFile(file);
      updateTheme({ wallpaperDataUrl: dataUrl, wallpaperName: file.name });
    } catch (cause) {
      setWallpaperError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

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
    <div className="settings-window__body">
      <nav className="settings-window__nav" role="tablist" aria-label="Settings categories" aria-orientation="vertical">
        {(
          [
            { id: "appearance", label: "Appearance" },
            { id: "scope", label: "Scan scope" },
            { id: "profile", label: "Profile" },
            { id: "execution", label: "Execution" },
            { id: "storage", label: "Storage & build" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={activeTab === item.id}
            className={`settings-window__nav-item${activeTab === item.id ? " is-active" : ""}`}
            onClick={() => setActiveTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="settings-window__pane" role="tabpanel">
      {activeTab === "appearance" ? (
      <section className="section" id="settings-sec-appearance">
        <div className="panel-head">
          <div>
            <h3>Appearance</h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!isCustomTheme}
            onClick={() => {
              setWallpaperError(null);
              onThemeChange?.({ ...DEFAULT_THEME });
            }}
          >
            Reset appearance
          </Button>
        </div>
        <p className="muted panel-intro">
          Customise the theme, text size, accent colour, and optional background image locally on
          this device. Semantic risk colours remain fixed for readability.
        </p>

        <div className="appearance-controls">
          <div className="appearance-block">
            <span className="k-field__label">Theme</span>
            <div className="theme-modes" role="group" aria-label="Surface theme">
              {THEME_MODES.map((entry) => {
                const active = theme.mode === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`theme-mode-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ mode: entry.id })}
                  >
                    <span
                      className="theme-mode-btn__swatch"
                      style={{ background: entry.previewBg, borderColor: entry.previewBorder }}
                    />
                    <span>{entry.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">Text size</span>
            <div className="font-size-group" role="group" aria-label="Text size">
              {FONT_SIZE_PRESETS.map((preset) => {
                const active = theme.fontSize === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ fontSize: preset.id })}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">Accent colour</span>
            <div className="accent-swatches" role="group" aria-label="Accent colour presets">
              {ACCENT_PRESETS.map((preset) => {
                const active = theme.accent.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`accent-swatch${active ? " is-active" : ""}`}
                    aria-label={preset.label}
                    aria-pressed={active}
                    title={preset.label}
                    onClick={() => updateTheme({ accent: preset.hex })}
                  >
                    <span className="accent-swatch__dot" style={{ background: preset.hex }} />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <label className="accent-picker" title="Choose any custom colour">
                <input
                  type="color"
                  aria-label="Custom accent colour"
                  value={theme.accent}
                  onChange={(event) => updateTheme({ accent: event.target.value })}
                />
                <span className="mono">{theme.accent.toUpperCase()}</span>
              </label>
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">Background image</span>
            <div className="wallpaper-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Choose background image"
                onChange={(event) => void handleWallpaperSelect(event.target.files?.[0])}
              />
              <Button onClick={() => fileInputRef.current?.click()}>
                {theme.wallpaperDataUrl ? "Change image…" : "Choose image…"}
              </Button>
              {theme.wallpaperDataUrl ? (
                <Button
                  variant="ghost"
                  onClick={() => updateTheme({ wallpaperDataUrl: null, wallpaperName: null })}
                >
                  Remove image
                </Button>
              ) : null}
              <span className="muted wallpaper-filename">
                {theme.wallpaperDataUrl
                  ? theme.wallpaperName || "Custom image active"
                  : "None — solid surface"}
              </span>
            </div>

            {wallpaperError ? (
              <Alert tone="danger" title="Could not load image">
                {wallpaperError}
              </Alert>
            ) : null}

            {theme.wallpaperDataUrl ? (
              <div className="wallpaper-sliders">
                <label className="slider-field" htmlFor="wallpaper-scrim-slider">
                  <span className="slider-field__head">
                    <span>Backdrop dim</span>
                    <span className="mono">{Math.round(theme.wallpaperScrim * 100)}%</span>
                  </span>
                  <input
                    id="wallpaper-scrim-slider"
                    type="range"
                    min={40}
                    max={92}
                    step={2}
                    value={Math.round(theme.wallpaperScrim * 100)}
                    onChange={(event) =>
                      updateTheme({ wallpaperScrim: Number(event.target.value) / 100 })
                    }
                  />
                </label>

                <label className="slider-field" htmlFor="wallpaper-blur-slider">
                  <span className="slider-field__head">
                    <span>Background blur</span>
                    <span className="mono">{theme.wallpaperBlur}px</span>
                  </span>
                  <input
                    id="wallpaper-blur-slider"
                    type="range"
                    min={0}
                    max={18}
                    step={1}
                    value={theme.wallpaperBlur}
                    onChange={(event) =>
                      updateTheme({ wallpaperBlur: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </section>
      ) : null}

      {activeTab === "scope" ? (
      <section className="section" id="settings-sec-scope">
        <div className="panel-head">
          <div>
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
              data-cmd-field="scope-roots"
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
              data-cmd-field="scope-ext"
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
            <Button
              disabled={!policy || busy}
              onClick={() => {
                void bridge.pickDirectory("Choose scan root folder").then((picked) => {
                  if (!picked) {
                    return;
                  }
                  setRootsText((prev) => {
                    const existing = parseRoots(prev);
                    if (existing.some((item) => item.toLowerCase() === picked.toLowerCase())) {
                      return prev;
                    }
                    return existing.length > 0 ? `${prev.trimEnd()}\n${picked}` : picked;
                  });
                });
              }}
            >
              Add folder…
            </Button>
          </div>
        </div>
      </section>
      ) : null}

      {activeTab === "profile" ? (
      <>
      <section className="section" id="settings-sec-profile">
        <div className="panel-head">
          <div>
            <h3>Profile</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          A profile chooses which installed presets start selected in a new scan. It does not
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

      <section className="section" id="settings-sec-portability">
        <div className="panel-head">
          <div>
            <h3>Offline backup &amp; portability</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          Export your theme, scan scope, rule overrides, and custom rules to a local JSON file, or
          import a bundle on another PC—no account or server required.
        </p>
        <div className="action-row">
          <Button
            loading={profileBundleBusy}
            disabled={!policy || !onExportProfile}
            onClick={() => void onExportProfile?.()}
          >
            Export profile…
          </Button>
          <Button
            variant="ghost"
            loading={profileBundleBusy}
            disabled={!policy || !onImportProfile}
            onClick={() => void onImportProfile?.()}
          >
            Import profile…
          </Button>
        </div>
        {profileBundleNotice ? (
          <Alert tone="success" title="Profile bundle">
            {profileBundleNotice}
          </Alert>
        ) : null}
        {profileBundleError ? (
          <Alert tone="danger" title="Profile bundle failed">
            {profileBundleError}
          </Alert>
        ) : null}
      </section>

      <section className="section" id="settings-sec-online">
        <div className="panel-head">
          <div>
            <h3>Account &amp; sync</h3>
          </div>
          <Badge tone={onlineStatus?.available ? "success" : "neutral"}>
            {onlineStatus?.available ? onlineStatus.providerName : "Offline only"}
          </Badge>
        </div>
        <p className="muted panel-intro">
          {onlineStatus?.offlineNotice ||
            "Optional account sign-in lets you sync appearance, profiles, rule overrides, and subscribed Regelwerk packs across devices. Scan results, file paths, and execution journals never leave this device."}
        </p>
        <dl className="detail-grid">
          <div>
            <dt>Provider</dt>
            <dd>{onlineStatus?.providerName ?? "Local only"}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{onlineStatus?.accountLabel || "Not connected"}</dd>
          </div>
          <div>
            <dt>Preference sync</dt>
            <dd>{onlineStatus?.supportsSync ? "Available" : "Local only"}</dd>
          </div>
          <div>
            <dt>Pack hub</dt>
            <dd>{onlineStatus?.supportsPackHub ? "Available" : "Local import only"}</dd>
          </div>
        </dl>
        <div className="action-row">
          <Button disabled={!onlineStatus?.available}>
            Sign in
          </Button>
          <Button variant="ghost" disabled={!onlineStatus?.available || !onlineStatus.supportsSync}>
            Sync preferences
          </Button>
        </div>
      </section>
      </>
      ) : null}

      {activeTab === "execution" ? (
      <section className="section" id="settings-sec-execution">
        <div className="panel-head">
          <div>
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
        {quarantineSummary ? (
          <div className="quarantine-usage-banner" aria-label="Quarantine storage summary">
            <strong>
              Quarantine currently holds {quarantineSummary.items} item
              {quarantineSummary.items === 1 ? "" : "s"} ({formatBytes(quarantineSummary.bytes)})
            </strong>
            <span className="muted">
              {quarantineSummary.executions > 0
                ? `Across ${quarantineSummary.executions} execution${quarantineSummary.executions === 1 ? "" : "s"}`
                : "No active quarantined files on disk."}
            </span>
          </div>
        ) : null}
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
      ) : null}

      {activeTab === "storage" ? (
      <>
      <section className="section" id="settings-sec-storage">
        <div className="panel-head">
          <div>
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
      </>
      ) : null}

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
      </div>
    </div>
  );
}

