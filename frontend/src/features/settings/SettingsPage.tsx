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
  type UpdateCheckResult,
  type UpdateSettingsDTO,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";
import { LOCALE_OPTIONS, useI18n } from "../../lib/i18n";
import {
  ACCENT_PRESETS,
  DEFAULT_SHORTCUTS,
  DEFAULT_THEME,
  FONT_SIZE_PRESETS,
  THEME_MODES,
  applyTheme,
  formatKeyCombo,
  parseShortcuts,
  readWallpaperFile,
  type ShortcutMap,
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
  onPreviewAllCleanup?: () => void | Promise<void>;
  cleanupMode?: "expired" | "all";
  onCloseCleanup: () => void;
  onPurgeCleanup: (phrase: string) => void | Promise<void>;
  onScopeChange: (roots: string[], extensions: string[]) => void | Promise<void>;
  quarantineSummary?: QuarantineSummary | null;
  onExportProfile?: () => void | Promise<void>;
  onImportProfile?: () => void | Promise<void>;
  profileBundleBusy?: boolean;
  profileBundleNotice?: string | null;
  profileBundleError?: string | null;
  initialTab?: "appearance" | "language" | "shortcuts" | "scope" | "profile" | "execution" | "storage" | "updates";
  initialUpdateCheck?: UpdateCheckResult | null;
  onUpdateFound?: (res: UpdateCheckResult | null) => void;
  onClose?: () => void;
};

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
  onPreviewAllCleanup,
  cleanupMode = "expired",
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
  initialUpdateCheck = null,
  onUpdateFound,
  onClose,
}: Props) {
  const { t } = useI18n();
  const profileOptions = [
    { value: "both", label: t("settings.opt.profileBoth") },
    { value: "office", label: t("settings.opt.profileOffice") },
    { value: "developer", label: t("settings.opt.profileDeveloper") },
  ];
  const executionStrategyOptions = [
    { value: "quarantine", label: t("settings.opt.strategyQuarantine") },
    { value: "recycle-bin", label: t("settings.opt.strategyRecycle") },
  ];
  const confirmationOptions = [
    { value: "standard", label: t("settings.opt.confirmStandard") },
    { value: "strict", label: t("settings.opt.confirmStrict") },
  ];
  const retentionOptions = [
    { value: "0", label: t("settings.opt.retentionForever") },
    { value: "7", label: t("settings.opt.retentionDays", { days: 7 }) },
    { value: "30", label: t("settings.opt.retentionDays", { days: 30 }) },
    { value: "90", label: t("settings.opt.retentionDays", { days: 90 }) },
    { value: "180", label: t("settings.opt.retentionDays", { days: 180 }) },
    { value: "365", label: t("settings.opt.retentionDays", { days: 365 }) },
  ];
  const [rootsText, setRootsText] = useState("");
  const [extensionsText, setExtensionsText] = useState("");
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupPhrase, setCleanupPhrase] = useState("");
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "appearance" | "language" | "shortcuts" | "scope" | "profile" | "execution" | "storage" | "updates"
  >(initialTab);
  const [draftTheme, setDraftTheme] = useState<ThemeConfig>(theme);
  const [updatePrefs, setUpdatePrefs] = useState<UpdateSettingsDTO>({
    autoCheck: true,
    includePrereleases: true,
    mirrorUrl: "",
  });
  const [updateMirrorDraft, setUpdateMirrorDraft] = useState("");
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(initialUpdateCheck);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateApplying, setUpdateApplying] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [recordingShortcut, setRecordingShortcut] = useState<keyof ShortcutMap | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUpdateCheck(initialUpdateCheck);
  }, [initialUpdateCheck]);

  useEffect(() => {
    let active = true;
    void bridge
      .getUpdateSettings()
      .then((prefs) => {
        if (!active || !prefs) return;
        setUpdatePrefs(prefs);
        setUpdateMirrorDraft(prefs.mirrorUrl ?? "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const saveUpdatePrefs = async (next: UpdateSettingsDTO) => {
    setUpdateError(null);
    try {
      const saved = await bridge.setUpdateSettings(next);
      setUpdatePrefs(saved);
      setUpdateMirrorDraft(saved.mirrorUrl ?? "");
    } catch (cause) {
      setUpdateError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const runUpdateCheck = async () => {
    setUpdateChecking(true);
    setUpdateError(null);
    setUpdateNotice(null);
    try {
      const res = await bridge.checkForUpdate(updatePrefs.includePrereleases);
      setUpdateCheck(res);
      onUpdateFound?.(res.available ? res : null);
    } catch (cause) {
      setUpdateError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setUpdateChecking(false);
    }
  };

  const runApplyUpdate = async () => {
    if (!updateCheck?.downloadUrl || !updateCheck?.checksumUrl) {
      return;
    }
    setUpdateApplying(true);
    setUpdateError(null);
    setUpdateNotice(null);
    try {
      const res = await bridge.applyUpdate(updateCheck.downloadUrl, updateCheck.checksumUrl);
      setUpdateNotice(res.message || t("updates.installing"));
    } catch (cause) {
      setUpdateError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setUpdateApplying(false);
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setDraftTheme(theme);
  }, [theme]);

  // Live visual preview of draft changes; cleanly revert on unmount if not applied.
  useEffect(() => {
    applyTheme(draftTheme);
  }, [draftTheme]);

  useEffect(() => {
    return () => {
      applyTheme(theme);
    };
  }, [theme]);

  const hasDraftChanges =
    draftTheme.mode !== theme.mode ||
    draftTheme.fontSize !== theme.fontSize ||
    draftTheme.accent.toLowerCase() !== theme.accent.toLowerCase() ||
    draftTheme.language !== theme.language ||
    draftTheme.wallpaperDataUrl !== theme.wallpaperDataUrl ||
    draftTheme.wallpaperScrim !== theme.wallpaperScrim ||
    draftTheme.wallpaperBlur !== theme.wallpaperBlur ||
    draftTheme.uiMode !== theme.uiMode ||
    draftTheme.controlStyle !== theme.controlStyle ||
    draftTheme.density !== theme.density ||
    draftTheme.safeCleanupMode !== theme.safeCleanupMode ||
    draftTheme.shortcuts !== theme.shortcuts;

  const isCustomTheme =
    draftTheme.mode !== DEFAULT_THEME.mode ||
    draftTheme.fontSize !== DEFAULT_THEME.fontSize ||
    draftTheme.accent.toLowerCase() !== DEFAULT_THEME.accent.toLowerCase() ||
    draftTheme.language !== DEFAULT_THEME.language ||
    draftTheme.wallpaperDataUrl !== null ||
    draftTheme.wallpaperScrim !== DEFAULT_THEME.wallpaperScrim ||
    draftTheme.wallpaperBlur !== DEFAULT_THEME.wallpaperBlur ||
    draftTheme.controlStyle !== DEFAULT_THEME.controlStyle ||
    draftTheme.density !== DEFAULT_THEME.density;

  const updateTheme = (patch: Partial<ThemeConfig>) => {
    setDraftTheme((prev) => ({ ...prev, ...patch }));
  };

  const applyDraft = (closeAfter = false) => {
    onThemeChange?.(draftTheme);
    if (closeAfter) {
      onClose?.();
    }
  };

  const cancelDraft = () => {
    setDraftTheme(theme);
    applyTheme(theme);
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
            { id: "appearance", label: t("settings.tab.appearance") },
            { id: "language", label: t("settings.tab.language") },
            { id: "shortcuts", label: t("settings.tab.shortcuts") },
            { id: "scope", label: t("settings.tab.scope") },
            { id: "profile", label: t("settings.tab.profile") },
            { id: "execution", label: t("settings.tab.execution") },
            { id: "storage", label: t("settings.tab.storage") },
            { id: "updates", label: t("settings.tab.updates") },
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
            <h3>{t("settings.tab.appearance")}</h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!isCustomTheme}
            onClick={() => {
              setWallpaperError(null);
              setDraftTheme({ ...DEFAULT_THEME, modeChosen: theme.modeChosen, uiMode: draftTheme.uiMode });
            }}
          >
            {t("action.reset")}
          </Button>
        </div>
        <p className="muted panel-intro">
          {t("settings.appearance.intro")}
        </p>

        <div className="appearance-controls">
          <div className="appearance-block">
            <span className="k-field__label">{t("settings.workspaceMode.title")}</span>
            <div className="font-size-group" role="group" aria-label={t("settings.workspaceMode.title")}>
              {(
                [
                  { id: "everyday", label: t("settings.workspaceMode.everyday") },
                  { id: "power", label: t("settings.workspaceMode.power") },
                ] as const
              ).map((opt) => {
                const active = draftTheme.uiMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ uiMode: opt.id, modeChosen: true })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="muted" style={{ fontSize: "0.78rem", margin: "4px 0 0" }}>
              {t("settings.workspaceMode.hint")}
            </p>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.safeCleanup.title")}</span>
            <div className="font-size-group" role="group" aria-label={t("settings.safeCleanup.title")}>
              {(
                [
                  { id: "direct", label: t("settings.safeCleanup.direct") },
                  { id: "quarantine", label: t("settings.safeCleanup.quarantine") },
                ] as const
              ).map((opt) => {
                const active = draftTheme.safeCleanupMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ safeCleanupMode: opt.id })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="muted" style={{ fontSize: "0.78rem", margin: "4px 0 0" }}>
              {t("settings.safeCleanup.hint")}
            </p>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.controlStyle.title")}</span>
            <div className="font-size-group" role="group" aria-label={t("settings.controlStyle.title")}>
              {(
                [
                  { id: "sharp", label: t("settings.controlStyle.sharp") },
                  { id: "soft", label: t("settings.controlStyle.soft") },
                  { id: "flat", label: t("settings.controlStyle.flat") },
                ] as const
              ).map((opt) => {
                const active = draftTheme.controlStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ controlStyle: opt.id })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.density.title")}</span>
            <div className="font-size-group" role="group" aria-label={t("settings.density.title")}>
              {(
                [
                  { id: "compact", label: t("settings.density.compact") },
                  { id: "standard", label: t("settings.density.standard") },
                ] as const
              ).map((opt) => {
                const active = draftTheme.density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ density: opt.id })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.dockLayout.title")}</span>
            <div className="wallpaper-actions">
              <Button
                size="sm"
                onClick={() => onThemeChange?.({ ...theme, dockLayout: "" })}
                disabled={!theme.dockLayout}
              >
                {t("activity.resetDock")}
              </Button>
            </div>
            <p className="muted" style={{ fontSize: "0.78rem", margin: "4px 0 0" }}>
              {t("settings.dockLayout.hint")}
            </p>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.theme.title")}</span>
            <div className="theme-modes" role="group" aria-label="Surface theme">
              {THEME_MODES.map((entry) => {
                const active = draftTheme.mode === entry.id;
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
                    <span>
                      {entry.id === "light"
                        ? t("settings.theme.light")
                        : entry.id === "blush"
                          ? t("settings.theme.blush")
                          : t("settings.theme.dark")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.font.title")}</span>
            <div className="font-size-group" role="group" aria-label="Text size">
              {FONT_SIZE_PRESETS.map((preset) => {
                const active = draftTheme.fontSize === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ fontSize: preset.id })}
                  >
                    {preset.id === "compact"
                      ? t("settings.font.compact")
                      : preset.id === "default"
                        ? t("settings.font.default")
                        : preset.id === "large"
                          ? t("settings.font.large")
                          : t("settings.font.xlarge")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.accent.title")}</span>
            <div className="accent-swatches" role="group" aria-label="Accent colour presets">
              {ACCENT_PRESETS.map((preset) => {
                const active = draftTheme.accent.toLowerCase() === preset.hex.toLowerCase();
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
                  value={draftTheme.accent}
                  onChange={(event) => updateTheme({ accent: event.target.value })}
                />
                <span className="mono">{draftTheme.accent.toUpperCase()}</span>
              </label>
            </div>
          </div>

          <div className="appearance-block">
            <span className="k-field__label">{t("settings.wallpaper.title")}</span>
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
                {draftTheme.wallpaperDataUrl ? t("settings.wallpaper.change") : t("settings.wallpaper.choose")}
              </Button>
              {draftTheme.wallpaperDataUrl ? (
                <Button
                  variant="ghost"
                  onClick={() => updateTheme({ wallpaperDataUrl: null, wallpaperName: null })}
                >
                  {t("settings.wallpaper.remove")}
                </Button>
              ) : null}
              <span className="muted wallpaper-filename">
                {draftTheme.wallpaperDataUrl
                  ? draftTheme.wallpaperName || t("settings.wallpaper.title")
                  : t("settings.wallpaper.none")}
              </span>
            </div>

            {wallpaperError ? (
              <Alert tone="danger" title="Could not load image">
                {wallpaperError}
              </Alert>
            ) : null}

            {draftTheme.wallpaperDataUrl ? (
              <div className="wallpaper-sliders">
                <label className="slider-field" htmlFor="wallpaper-scrim-slider">
                  <span className="slider-field__head">
                    <span>{t("settings.wallpaper.dim")}</span>
                    <span className="mono">{Math.round(draftTheme.wallpaperScrim * 100)}%</span>
                  </span>
                  <input
                    id="wallpaper-scrim-slider"
                    type="range"
                    min={40}
                    max={92}
                    step={2}
                    value={Math.round(draftTheme.wallpaperScrim * 100)}
                    onChange={(event) =>
                      updateTheme({ wallpaperScrim: Number(event.target.value) / 100 })
                    }
                  />
                </label>

                <label className="slider-field" htmlFor="wallpaper-blur-slider">
                  <span className="slider-field__head">
                    <span>{t("settings.wallpaper.blur")}</span>
                    <span className="mono">{draftTheme.wallpaperBlur}px</span>
                  </span>
                  <input
                    id="wallpaper-blur-slider"
                    type="range"
                    min={0}
                    max={18}
                    step={1}
                    value={draftTheme.wallpaperBlur}
                    onChange={(event) =>
                      updateTheme({ wallpaperBlur: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
            ) : null}
          </div>
        </div>
        {hasDraftChanges ? (
          <div className="settings-apply-bar" role="status">
            <span className="muted">{t("settings.apply.unsaved")}</span>
            <div className="settings-apply-bar__actions">
              <Button size="sm" variant="ghost" onClick={cancelDraft}>
                {t("action.cancel")}
              </Button>
              <Button size="sm" onClick={() => applyDraft(false)}>
                {t("settings.apply.button")}
              </Button>
              {onClose ? (
                <Button size="sm" variant="primary" onClick={() => applyDraft(true)}>
                  {t("settings.apply.applyClose")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
      ) : null}

      {activeTab === "language" ? (
      <section className="section" id="settings-sec-language">
        <div className="panel-head">
          <div>
            <h3>{t("settings.tab.language")}</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          {t("settings.language.intro")}
        </p>

        <div className="appearance-controls">
          <div className="appearance-block">
            <span className="k-field__label">{t("settings.language.title")}</span>
            <div className="font-size-group" role="group" aria-label={t("settings.language.title")}>
              {LOCALE_OPTIONS.map((opt) => {
                const active = draftTheme.language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`font-size-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateTheme({ language: opt.id })}
                  >
                    {opt.nativeLabel}
                  </button>
                );
              })}
            </div>
            <p className="muted" style={{ fontSize: "0.78rem", margin: "6px 0 0" }}>
              {t("settings.language.hint")}
            </p>
          </div>
        </div>

        {hasDraftChanges ? (
          <div className="settings-apply-bar" role="status">
            <span className="muted">{t("settings.apply.unsaved")}</span>
            <div className="settings-apply-bar__actions">
              <Button size="sm" variant="ghost" onClick={cancelDraft}>
                {t("action.cancel")}
              </Button>
              <Button size="sm" onClick={() => applyDraft(false)}>
                {t("settings.apply.button")}
              </Button>
              {onClose ? (
                <Button size="sm" variant="primary" onClick={() => applyDraft(true)}>
                  {t("settings.apply.applyClose")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
      ) : null}

      {activeTab === "shortcuts" ? (() => {
        const draftShortcuts = parseShortcuts(draftTheme.shortcuts);
        const setKey = (field: keyof ShortcutMap, combo: string) => {
          const next = { ...draftShortcuts, [field]: combo };
          updateTheme({ shortcuts: JSON.stringify(next) });
        };
        const rows: { id: keyof ShortcutMap; title: string; desc: string }[] = [
          { id: "focusCmd", title: t("settings.shortcuts.focusCmd"), desc: t("settings.shortcuts.focusCmdDesc") },
          { id: "toggleConsole", title: t("settings.shortcuts.toggleConsole"), desc: t("settings.shortcuts.toggleConsoleDesc") },
          { id: "newScan", title: t("settings.shortcuts.newScan"), desc: t("settings.shortcuts.newScanDesc") },
          { id: "toggleRail", title: t("settings.shortcuts.toggleRail"), desc: t("settings.shortcuts.toggleRailDesc") },
          { id: "openSettings", title: t("settings.shortcuts.openSettings"), desc: t("settings.shortcuts.openSettingsDesc") },
          { id: "refresh", title: t("settings.shortcuts.refresh"), desc: t("settings.shortcuts.refreshDesc") },
        ];
        return (
          <section className="section" id="settings-sec-shortcuts">
            <div className="panel-head">
              <div>
                <h3>{t("settings.tab.shortcuts")}</h3>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => updateTheme({ shortcuts: JSON.stringify(DEFAULT_SHORTCUTS) })}
              >
                {t("action.reset")}
              </Button>
            </div>
            <p className="muted panel-intro">{t("settings.shortcuts.intro")}</p>
            <div className="shortcut-editor-list">
              {rows.map((row) => (
                <div key={row.id} className="shortcut-editor-row">
                  <div>
                    <strong>{row.title}</strong>
                    <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.8rem" }}>{row.desc}</p>
                  </div>
                  <input
                    type="text"
                    readOnly
                    className={`shortcut-recorder-input mono${recordingShortcut === row.id ? " is-recording" : ""}`}
                    aria-label={row.title}
                    value={
                      recordingShortcut === row.id
                        ? t("settings.shortcuts.recording")
                        : draftShortcuts[row.id]
                    }
                    onFocus={() => setRecordingShortcut(row.id)}
                    onBlur={() => setRecordingShortcut((prev) => (prev === row.id ? null : prev))}
                    onKeyDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      if (event.key === "Escape") {
                        setRecordingShortcut(null);
                        event.currentTarget.blur();
                        return;
                      }
                      const combo = formatKeyCombo(event);
                      if (combo) {
                        setKey(row.id, combo);
                        setRecordingShortcut(null);
                        event.currentTarget.blur();
                      }
                    }}
                  />
                </div>
              ))}
            </div>
            {hasDraftChanges ? (
              <div className="settings-apply-bar" role="status">
                <span className="muted">{t("settings.apply.unsaved")}</span>
                <div className="settings-apply-bar__actions">
                  <Button size="sm" variant="ghost" onClick={cancelDraft}>
                    {t("action.cancel")}
                  </Button>
                  <Button size="sm" onClick={() => applyDraft(false)}>
                    {t("settings.apply.button")}
                  </Button>
                  {onClose ? (
                    <Button size="sm" variant="primary" onClick={() => applyDraft(true)}>
                      {t("settings.apply.applyClose")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
        );
      })() : null}

      {activeTab === "scope" ? (
      <section className="section" id="settings-sec-scope">
        <div className="panel-head">
          <div>
            <h3>{t("settings.scope.title")}</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          {t("settings.scope.intro")}
        </p>
        <div className="settings-scope">
          <Field
            label={t("settings.scope.roots")}
            htmlFor="settings-scan-roots"
            hint={t("settings.scope.rootsHint")}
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
            label={t("settings.scope.extensions")}
            htmlFor="settings-protected-extensions"
            hint={t("settings.scope.extensionsHint")}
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
              {t("settings.scope.save")}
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
              {t("settings.scope.addFolder")}
            </Button>
          </div>
        </div>
        {hasDraftChanges ? (
          <div className="settings-apply-bar" role="status">
            <span className="muted">{t("settings.apply.unsaved")}</span>
            <div className="settings-apply-bar__actions">
              <Button size="sm" variant="ghost" onClick={cancelDraft}>
                {t("action.cancel")}
              </Button>
              <Button size="sm" onClick={() => applyDraft(false)}>
                {t("settings.apply.button")}
              </Button>
              {onClose ? (
                <Button size="sm" variant="primary" onClick={() => applyDraft(true)}>
                  {t("settings.apply.applyClose")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
      ) : null}

      {activeTab === "profile" ? (
      <>
      <section className="section" id="settings-sec-profile">
        <div className="panel-head">
          <div>
            <h3>{t("settings.profile.title")}</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          {t("settings.profile.intro")}
        </p>
        <div className="settings-profile">
          <Field label={t("settings.profile.defaultLabel")} htmlFor="settings-profile">
            <Select
              id="settings-profile"
              value={policy?.profile ?? "both"}
              disabled={!policy || busy}
              options={profileOptions}
              onChange={(event) => void onProfileChange(event.target.value)}
            />
          </Field>
          <p className="muted settings-profile__defaults">
            {t("settings.profile.defaultPacks")}{" "}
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
            <h3>{t("settings.portability.title")}</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          {t("settings.portability.intro")}
        </p>
        <div className="action-row">
          <Button
            loading={profileBundleBusy}
            disabled={!policy || !onExportProfile}
            onClick={() => void onExportProfile?.()}
          >
            {t("settings.profile.export")}
          </Button>
          <Button
            variant="ghost"
            loading={profileBundleBusy}
            disabled={!policy || !onImportProfile}
            onClick={() => void onImportProfile?.()}
          >
            {t("settings.profile.import")}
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
            <h3>{t("settings.online.title")}</h3>
          </div>
          <Badge tone={onlineStatus?.available ? "success" : "neutral"}>
            {onlineStatus?.available ? onlineStatus.providerName : t("settings.online.offline")}
          </Badge>
        </div>
        <p className="muted panel-intro">
          {onlineStatus?.available && onlineStatus.offlineNotice
            ? onlineStatus.offlineNotice
            : t("settings.online.notice")}
        </p>
        <dl className="detail-grid">
          <div>
            <dt>{t("settings.online.provider")}</dt>
            <dd>{onlineStatus?.available ? onlineStatus.providerName : t("status.localOnly")}</dd>
          </div>
          <div>
            <dt>{t("settings.online.status")}</dt>
            <dd>{onlineStatus?.accountLabel || t("settings.online.notConnected")}</dd>
          </div>
          <div>
            <dt>{t("settings.online.sync")}</dt>
            <dd>{onlineStatus?.supportsSync ? "Available" : t("status.localOnly")}</dd>
          </div>
          <div>
            <dt>{t("settings.online.packHub")}</dt>
            <dd>{onlineStatus?.supportsPackHub ? "Available" : t("status.localOnly")}</dd>
          </div>
        </dl>
        <div className="action-row">
          <Button disabled={!onlineStatus?.available}>
            {t("settings.online.signIn")}
          </Button>
          <Button variant="ghost" disabled={!onlineStatus?.available || !onlineStatus.supportsSync}>
            {t("settings.online.syncBtn")}
          </Button>
        </div>
      </section>
      </>
      ) : null}

      {activeTab === "updates" ? (
      <section className="section" id="settings-sec-updates">
        <div className="panel-head">
          <div>
            <h3>{t("settings.tab.updates")}</h3>
          </div>
          <Badge tone="neutral">{info.version}</Badge>
        </div>
        <p className="muted panel-intro">{t("updates.intro")}</p>

        <div className="appearance-controls">
          <label className="settings-toggle-row">
            <span>
              <strong>{t("updates.autoCheck")}</strong>
              <span className="muted">{t("updates.autoCheckHint")}</span>
            </span>
            <input
              type="checkbox"
              checked={updatePrefs.autoCheck}
              onChange={(event) =>
                void saveUpdatePrefs({ ...updatePrefs, autoCheck: event.target.checked })
              }
            />
          </label>

          <label className="settings-toggle-row">
            <span>
              <strong>{t("updates.includeBeta")}</strong>
              <span className="muted">{t("updates.includeBetaHint")}</span>
            </span>
            <input
              type="checkbox"
              checked={updatePrefs.includePrereleases}
              onChange={(event) =>
                void saveUpdatePrefs({ ...updatePrefs, includePrereleases: event.target.checked })
              }
            />
          </label>

          <div className="appearance-block">
            <Field label={t("updates.mirrorLabel")} htmlFor="update-mirror-url">
              <div className="wallpaper-actions">
                <Input
                  id="update-mirror-url"
                  value={updateMirrorDraft}
                  placeholder={t("updates.mirrorPlaceholder")}
                  onChange={(event) => setUpdateMirrorDraft(event.target.value)}
                />
                <Button
                  size="sm"
                  disabled={updateMirrorDraft.trim() === (updatePrefs.mirrorUrl ?? "")}
                  onClick={() =>
                    void saveUpdatePrefs({ ...updatePrefs, mirrorUrl: updateMirrorDraft.trim() })
                  }
                >
                  {t("settings.apply.button")}
                </Button>
              </div>
            </Field>
          </div>

          <div className="wallpaper-actions">
            <Button
              variant="primary"
              disabled={updateChecking || updateApplying}
              onClick={() => void runUpdateCheck()}
            >
              {updateChecking ? t("updates.checking") : t("updates.checkNow")}
            </Button>
          </div>

          {updateError ? (
            <Alert tone="danger" title={t("settings.tab.updates")}>
              {updateError}
            </Alert>
          ) : null}

          {updateNotice ? (
            <Alert tone="success" title={t("settings.tab.updates")}>
              {updateNotice}
            </Alert>
          ) : null}

          {updateCheck ? (
            updateCheck.available ? (
              <div className="update-release-card">
                <div className="update-release-card__head">
                  <div>
                    <strong>{t("updates.availableTitle", { version: updateCheck.latestVersion })}</strong>
                    <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
                      {t("updates.availableDesc")}
                      {updateCheck.assetSize ? ` · ${formatBytes(updateCheck.assetSize)}` : ""}
                    </p>
                  </div>
                  {updateCheck.downloadUrl && updateCheck.checksumUrl ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={updateApplying}
                      onClick={() => void runApplyUpdate()}
                    >
                      {updateApplying ? t("updates.installing") : t("updates.installRestart")}
                    </Button>
                  ) : null}
                </div>
                {!updateCheck.downloadUrl || !updateCheck.checksumUrl ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                    {t("updates.noAsset")}
                  </p>
                ) : null}
                {updateCheck.notes ? (
                  <pre className="update-release-card__notes">{updateCheck.notes}</pre>
                ) : null}
              </div>
            ) : (
              <Alert tone="info" title={t("settings.tab.updates")}>
                {t("updates.upToDate", { version: updateCheck.currentVersion || info.version })}
              </Alert>
            )
          ) : null}
        </div>
      </section>
      ) : null}

      {activeTab === "execution" ? (
      <section className="section" id="settings-sec-execution">
        <div className="panel-head">
          <div>
            <h3>{t("settings.execution.title")}</h3>
          </div>
        </div>
        <p className="muted panel-intro">
          {t("settings.execution.intro")}
        </p>
        {quarantineSummary ? (
          <div className="quarantine-usage-banner" aria-label="Quarantine storage summary">
            <strong>
              {t("settings.execution.quarantineHolds", {
                items: quarantineSummary.items,
                size: formatBytes(quarantineSummary.bytes),
              })}
            </strong>
            <span className="muted">
              {quarantineSummary.executions > 0
                ? t("settings.execution.acrossExecutions", { count: quarantineSummary.executions })
                : t("settings.execution.noQuarantine")}
            </span>
          </div>
        ) : null}
        <div className="settings-profile">
          <Field
            label={t("settings.execution.strategy")}
            htmlFor="settings-execution-strategy"
            hint={t("settings.execution.strategyHint")}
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
            label={t("settings.execution.confirmation")}
            htmlFor="settings-confirmation-level"
            hint={t("settings.execution.confirmHint")}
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
            label={t("settings.execution.retention")}
            htmlFor="settings-quarantine-retention"
            hint={t("settings.execution.retentionHint")}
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
              {t("settings.execution.previewCleanup")}
            </Button>
            {onPreviewAllCleanup ? (
              <Button
                variant="danger"
                loading={cleanupBusy}
                disabled={!policy || busy || !quarantineSummary || quarantineSummary.items === 0}
                onClick={() => void onPreviewAllCleanup()}
              >
                {t("settings.execution.emptyNow")}
              </Button>
            ) : null}
          </div>
        </div>
        {hasDraftChanges ? (
          <div className="settings-apply-bar" role="status">
            <span className="muted">{t("settings.apply.unsaved")}</span>
            <div className="settings-apply-bar__actions">
              <Button size="sm" variant="ghost" onClick={cancelDraft}>
                {t("action.cancel")}
              </Button>
              <Button size="sm" onClick={() => applyDraft(false)}>
                {t("settings.apply.button")}
              </Button>
              {onClose ? (
                <Button size="sm" variant="primary" onClick={() => applyDraft(true)}>
                  {t("settings.apply.applyClose")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
      ) : null}

      {activeTab === "storage" ? (
      <>
      <section className="section" id="settings-sec-storage">
        <div className="panel-head">
          <div>
            <h3>{t("settings.storage.title")}</h3>
          </div>
          <span className="pill">{t("status.localOnly")}</span>
        </div>
        <dl className="detail-grid">
          <div>
            <dt>{t("settings.storage.dataFolder")}</dt>
            <dd className="mono">{policy?.dataDir || "In-memory only"}</dd>
          </div>
          <div>
            <dt>{t("settings.storage.version")}</dt>
            <dd>{policy?.version ?? "—"}</dd>
          </div>
          <div>
            <dt>{t("settings.storage.overrides")}</dt>
            <dd>{policy?.ruleOverrideCount ?? 0}</dd>
          </div>
          <div>
            <dt>{t("settings.storage.packs")}</dt>
            <dd>{info.presetCount}</dd>
          </div>
        </dl>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <h3>{t("settings.app.title")}</h3>
          </div>
        </div>
        <dl className="detail-grid">
          <div>
            <dt>{t("settings.app.name")}</dt>
            <dd>{info.name}</dd>
          </div>
          <div>
            <dt>{t("settings.app.version")}</dt>
            <dd>{info.version}</dd>
          </div>
          <div>
            <dt>{t("settings.app.commit")}</dt>
            <dd>{info.commit}</dd>
          </div>
          <div>
            <dt>{t("settings.app.buildDate")}</dt>
            <dd>{info.buildDate}</dd>
          </div>
          <div>
            <dt>{t("settings.app.platform")}</dt>
            <dd>{info.os} / {info.arch}</dd>
          </div>
          <div>
            <dt>{t("settings.app.elevation")}</dt>
            <dd>{info.elevated ? t("settings.app.elevated") : t("settings.app.standardUser")}</dd>
          </div>
          <div>
            <dt>Go</dt>
            <dd>{info.goVersion}</dd>
          </div>
          <div>
            <dt>{t("settings.app.ruleSystem")}</dt>
            <dd>{info.ruleSystem}</dd>
          </div>
          <div>
            <dt>{t("settings.app.telemetry")}</dt>
            <dd>{t("settings.app.none")}</dd>
          </div>
        </dl>
      </section>
      </>
      ) : null}

      {activeTab === "updates" ? (
      <section className="section" id="settings-sec-updates">
        <div className="panel-head">
          <div>
            <h3>{t("settings.tab.updates")}</h3>
          </div>
          <Badge tone="neutral">{info.version}</Badge>
        </div>
        <p className="muted panel-intro">{t("updates.intro")}</p>

        <div className="appearance-controls">
          <label className="settings-toggle-row">
            <span>
              <strong>{t("updates.autoCheck")}</strong>
              <span className="muted">{t("updates.autoCheckHint")}</span>
            </span>
            <input
              type="checkbox"
              checked={updatePrefs.autoCheck}
              onChange={(event) =>
                void saveUpdatePrefs({ ...updatePrefs, autoCheck: event.target.checked })
              }
            />
          </label>

          <label className="settings-toggle-row">
            <span>
              <strong>{t("updates.includeBeta")}</strong>
              <span className="muted">{t("updates.includeBetaHint")}</span>
            </span>
            <input
              type="checkbox"
              checked={updatePrefs.includePrereleases}
              onChange={(event) =>
                void saveUpdatePrefs({ ...updatePrefs, includePrereleases: event.target.checked })
              }
            />
          </label>

          <div className="appearance-block">
            <Field label={t("updates.mirrorLabel")} htmlFor="update-mirror-url">
              <div className="wallpaper-actions">
                <Input
                  id="update-mirror-url"
                  value={updateMirrorDraft}
                  placeholder={t("updates.mirrorPlaceholder")}
                  onChange={(event) => setUpdateMirrorDraft(event.target.value)}
                />
                <Button
                  size="sm"
                  disabled={updateMirrorDraft.trim() === (updatePrefs.mirrorUrl ?? "")}
                  onClick={() =>
                    void saveUpdatePrefs({ ...updatePrefs, mirrorUrl: updateMirrorDraft.trim() })
                  }
                >
                  {t("settings.apply.button")}
                </Button>
              </div>
            </Field>
          </div>

          <div className="wallpaper-actions">
            <Button
              variant="primary"
              disabled={updateChecking || updateApplying}
              onClick={() => void runUpdateCheck()}
            >
              {updateChecking ? t("updates.checking") : t("updates.checkNow")}
            </Button>
          </div>

          {updateError ? (
            <Alert tone="danger" title={t("settings.tab.updates")}>
              {updateError}
            </Alert>
          ) : null}

          {updateNotice ? (
            <Alert tone="success" title={t("settings.tab.updates")}>
              {updateNotice}
            </Alert>
          ) : null}

          {updateCheck ? (
            updateCheck.available ? (
              <div className="update-release-card">
                <div className="update-release-card__head">
                  <div>
                    <strong>{t("updates.availableTitle", { version: updateCheck.latestVersion })}</strong>
                    <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
                      {t("updates.availableDesc")}
                      {updateCheck.assetSize ? ` · ${formatBytes(updateCheck.assetSize)}` : ""}
                    </p>
                  </div>
                  {updateCheck.downloadUrl && updateCheck.checksumUrl ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={updateApplying}
                      onClick={() => void runApplyUpdate()}
                    >
                      {updateApplying ? t("updates.installing") : t("updates.installRestart")}
                    </Button>
                  ) : null}
                </div>
                {!updateCheck.downloadUrl || !updateCheck.checksumUrl ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                    {t("updates.noAsset")}
                  </p>
                ) : null}
                {updateCheck.notes ? (
                  <pre className="update-release-card__notes">{updateCheck.notes}</pre>
                ) : null}
              </div>
            ) : (
              <Alert tone="info" title={t("settings.tab.updates")}>
                {t("updates.upToDate", { version: updateCheck.currentVersion || info.version })}
              </Alert>
            )
          ) : null}
        </div>
      </section>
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
        title={
          cleanupMode === "all"
            ? t("settings.cleanup.emptyTitle")
            : t("settings.cleanup.title")
        }
        description={
          cleanupPreview
            ? cleanupMode === "all"
              ? `${cleanupPreview.total} item${cleanupPreview.total === 1 ? "" : "s"} · ${formatBytes(cleanupPreview.bytes)}`
              : `Retention ${cleanupPreview.retentionDays} day${cleanupPreview.retentionDays === 1 ? "" : "s"} · ${cleanupPreview.total} expired item${cleanupPreview.total === 1 ? "" : "s"}`
            : t("settings.cleanup.title")
        }
        footer={
          <>
            <Button disabled={cleanupBusy} onClick={onCloseCleanup}>
              {t("action.close")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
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
                Delete {cleanupPreview.total} item{cleanupPreview.total === 1 ? "" : "s"} permanently{" "}
                <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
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
            <Alert tone="danger" title={t("settings.cleanup.irreversibleTitle")}>
              {cleanupMode === "all"
                ? t("settings.cleanup.emptyBody")
                : t("settings.cleanup.irreversibleBody")}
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
              <p className="muted">{t("settings.cleanup.noneExpired")}</p>
            ) : (
              <>
                <ScrollBox maxHeight={240} className="data-table-wrap" ariaLabel="Expired quarantine items">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t("settings.cleanup.col.execution")}</th>
                        <th>{t("settings.cleanup.col.candidate")}</th>
                        <th>{t("settings.cleanup.col.source")}</th>
                        <th>{t("settings.cleanup.col.applied")}</th>
                        <th className="num">{t("settings.cleanup.col.size")}</th>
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
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !cleanupBusy &&
                        cleanupPhrase.trim() === cleanupPreview.phrase
                      ) {
                        event.preventDefault();
                        void onPurgeCleanup(cleanupPhrase);
                      }
                    }}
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

