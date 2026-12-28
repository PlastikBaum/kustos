import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Dialog, MenuIcons, type MenuItem } from "../components/ui";
import CommandConsole from "../components/CommandConsole";
import VimCommandBar from "../components/VimCommandBar";
import ShortcutsHelpDialog from "../components/ShortcutsHelpDialog";
import {
  executeCommandLine,
  type ConsoleLogEntry,
  type PaletteCommand,
} from "../lib/commands";
import {
  findTopmostOverlayScroller,
  focusCommandField,
  focusPageSearchInput,
  hasBlockingDialogOpen,
  isEditableTarget,
  scrollActiveTarget,
  type ActivePane,
} from "../lib/keybindings";
import {
  bridge,
  Risk,
  type ExecutionDetail,
  type ExecutionSummary,
  type Info,
  type OnlineStatus,
  type Plan,
  type PlanListEntry,
  type PolicySettings,
  type PresetSummary,
  type QuarantineCleanupPreview,
  type QuarantineCleanupResult,
  type QuarantineSummary,
  type ScanListEntry,
  type SystemGiant,
  type UpdateCheckResult,
  type VolumeUsage,
} from "../lib/bridge";
import TitleBar, { type ChromeTab } from "./TitleBar";
import OverviewPage from "../features/overview/OverviewPage";
import ScanPage from "../features/scan/ScanPage";
import ReviewPage from "../features/review/ReviewPage";
import HistoryPage from "../features/history/HistoryPage";
import RulesPage from "../features/rules/RulesPage";
import SettingsPage from "../features/settings/SettingsPage";
import QuarantinePage from "../features/quarantine/QuarantinePage";
import StorageAnalysisWindow, {
  type StorageTab,
} from "../features/storage/StorageAnalysisWindow";
import { formatBytes } from "../lib/format";
import { windowControls } from "../lib/window";
import {
  I18nProvider,
  LOCALE_OPTIONS,
  isValidLocaleInput,
  localeDisplayName,
  normalizeLocale,
  translate,
  type Locale,
} from "../lib/i18n";
import {
  applyTheme,
  detectSystemLocale,
  detectSystemThemeMode,
  hasStoredTheme,
  isDefaultTheme,
  loadTheme,
  matchesShortcut,
  normalizeTheme,
  parseShortcuts,
  saveTheme,
  type ThemeConfig,
} from "../lib/theme";

type SectionId = "overview" | "scan" | "review" | "history" | "rules" | "quarantine";
type WorkspaceTabKind = SectionId | "storage" | "settings";
type WorkspaceTab = {
  id: string;
  kind: WorkspaceTabKind;
  pinned?: boolean;
  mountPoint?: string;
  scanId?: string | null;
  scanIndex?: number;
};

function KustosBrandMark() {
  return (
    <svg
      className="sidebar-brand__svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <rect x="13" y="10" width="9.5" height="44" rx="2.5" fill="currentColor" />
      <path d="M51 10H39.5L26 30.5L32.2 36.2L51 10Z" fill="var(--accent, #2563eb)" />
      <path d="M31.2 34L51 54H39.5L25.2 39.2L31.2 34Z" fill="currentColor" />
    </svg>
  );
}

const pageMeta: Record<SectionId, { label: string }> = {
  overview: { label: "Overview" },
  scan: { label: "Scan" },
  review: { label: "Review" },
  history: { label: "History" },
  rules: { label: "Regelwerk" },
  quarantine: { label: "Quarantine" },
};

export default function App() {
  const [section, setSection] = useState<SectionId>("overview");
  const [info, setInfo] = useState<Info | null>(null);
  const [onlineStatus, setOnlineStatus] = useState<OnlineStatus | null>(null);
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [volumes, setVolumes] = useState<VolumeUsage[]>([]);
  const [systemGiants, setSystemGiants] = useState<SystemGiant[]>([]);
  const [onboardingChoice, setOnboardingChoice] = useState<"everyday" | "power">("everyday");
  const [recentScans, setRecentScans] = useState<ScanListEntry[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [policySettings, setPolicySettings] = useState<PolicySettings | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState<QuarantineCleanupPreview | null>(null);
  const [cleanupMode, setCleanupMode] = useState<"expired" | "all">("expired");
  const [cleanupResult, setCleanupResult] = useState<QuarantineCleanupResult | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [quarantineSummary, setQuarantineSummary] = useState<QuarantineSummary | null>(null);
  const [profileBundleBusy, setProfileBundleBusy] = useState(false);
  const [profileBundleNotice, setProfileBundleNotice] = useState<string | null>(null);
  const [profileBundleError, setProfileBundleError] = useState<string | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [storageMounted, setStorageMounted] = useState(false);
  const [storageMount, setStorageMount] = useState<string | null>(null);
  const [storageTab, setStorageTab] = useState<StorageTab>("categories");
  const [historyScans, setHistoryScans] = useState<ScanListEntry[]>([]);
  const [historyPlans, setHistoryPlans] = useState<PlanListEntry[]>([]);
  const [historyExecutions, setHistoryExecutions] = useState<ExecutionSummary[]>([]);
  const [executionDetail, setExecutionDetail] = useState<ExecutionDetail | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionBusy, setExecutionBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState(0);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "appearance" | "language" | "shortcuts" | "scope" | "profile" | "execution" | "storage" | "updates"
  >("appearance");
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [activePane, setActivePane] = useState<ActivePane>("main");
  const [vimBarOpen, setVimBarOpen] = useState(false);
  const [vimBarPrefix, setVimBarPrefix] = useState<"/" | ":">("/");
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [pendingChord, setPendingChord] = useState<string | null>(null);
  const [vimStatus, setVimStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const chordTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const logIdRef = useRef(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [backStack, setBackStack] = useState<SectionId[]>([]);
  const [forwardStack, setForwardStack] = useState<SectionId[]>([]);
  const titlebarCmdInputRef = useRef<HTMLInputElement>(null);
  const [openTabs, setOpenTabs] = useState<WorkspaceTab[]>([
    { id: "home", kind: "overview", pinned: true },
  ]);
  const [activeScanTabId, setActiveScanTabId] = useState<string | null>(null);
  const [autoSmartCleanTabId, setAutoSmartCleanTabId] = useState<string | null>(null);
  const [runningScanTabs, setRunningScanTabs] = useState<Record<string, boolean>>({});
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [dismissedInterruptedId, setDismissedInterruptedId] = useState<string | null>(null);
  const scanTabSeqRef = useRef(1);
  const [theme, setTheme] = useState<ThemeConfig>(() => loadTheme());
  const userShortcuts = useMemo(() => parseShortcuts(theme.shortcuts), [theme.shortcuts]);

  const ensureTab = useCallback((tab: WorkspaceTab) => {
    setOpenTabs((prev) => (prev.some((item) => item.id === tab.id) ? prev : [...prev, tab]));
  }, []);

  const openScanTab = useCallback(
    (opts?: { scanId?: string | null; preferNew?: boolean; pushHistory?: boolean }) => {
      const targetScanId = opts?.scanId ?? null;
      const preferNew = opts?.preferNew ?? false;
      const pushHistory = opts?.pushHistory ?? true;

      setSettingsOpen(false);
      setStorageOpen(false);

      if (targetScanId) {
        const existing = openTabs.find((tab) => tab.kind === "scan" && tab.scanId === targetScanId);
        if (existing) {
          setActiveScanTabId(existing.id);
          setScanId(targetScanId);
        } else {
          const seq = scanTabSeqRef.current++;
          const id = `scan:${seq}`;
          setOpenTabs((prev) => [...prev, { id, kind: "scan", scanId: targetScanId, scanIndex: seq }]);
          setActiveScanTabId(id);
          setScanId(targetScanId);
        }
      } else if (preferNew) {
        const existingBlank = openTabs.find((tab) => tab.kind === "scan" && !tab.scanId);
        if (existingBlank) {
          setActiveScanTabId(existingBlank.id);
          setScanId(null);
        } else {
          const seq = scanTabSeqRef.current++;
          const id = `scan:${seq}`;
          setOpenTabs((prev) => [...prev, { id, kind: "scan", scanId: null, scanIndex: seq }]);
          setActiveScanTabId(id);
          setScanId(null);
        }
      } else {
        const currentActive = openTabs.find((tab) => tab.kind === "scan" && tab.id === activeScanTabId);
        if (currentActive) {
          setScanId(currentActive.scanId ?? null);
        } else {
          const latestScan = [...openTabs].reverse().find((tab) => tab.kind === "scan");
          if (latestScan) {
            setActiveScanTabId(latestScan.id);
            setScanId(latestScan.scanId ?? null);
          } else {
            const seq = scanTabSeqRef.current++;
            const id = `scan:${seq}`;
            setOpenTabs((prev) => [...prev, { id, kind: "scan", scanId: null, scanIndex: seq }]);
            setActiveScanTabId(id);
            setScanId(null);
          }
        }
      }

      setSection((current) => {
        if (current === "scan") {
          return current;
        }
        if (pushHistory) {
          setBackStack((previous) => [...previous, current]);
        } else {
          setBackStack([]);
        }
        return "scan";
      });
    },
    [openTabs, activeScanTabId],
  );

  const bindScanTab = useCallback((tabId: string, nextScanId: string) => {
    setScanId(nextScanId);
    setOpenTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? { ...tab, scanId: nextScanId } : tab)),
    );
  }, []);

  const activeTabId = settingsOpen
    ? "settings"
    : storageOpen
      ? `storage:${storageMount || volumes[0]?.mountPoint || "drive"}`
      : section === "overview"
        ? "home"
        : section === "scan" && activeScanTabId
          ? activeScanTabId
          : section;

  const showVimNotice = useCallback((message: string, ok = true) => {
    setVimStatus({ text: message, ok });
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setVimStatus(null);
      noticeTimerRef.current = null;
    }, 2400);
  }, []);

  const clearPendingChord = useCallback(() => {
    setPendingChord(null);
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
  }, []);

  const openVimBar = useCallback(
    (prefix: "/" | ":") => {
      clearPendingChord();
      setVimBarPrefix(prefix);
      setVimBarOpen(true);
    },
    [clearPendingChord],
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (storageOpen && !storageMounted) {
      setStorageMounted(true);
    }
  }, [storageOpen, storageMounted]);

  useEffect(() => {
    if (!consoleOpen) {
      setActivePane("main");
    }
  }, [consoleOpen]);

  useEffect(() => {
    return () => {
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const persistAppearanceToBackend = (next: ThemeConfig) => {
    void bridge
      .setAppearance({
        mode: next.mode,
        fontSize: next.fontSize,
        accent: next.accent,
        language: next.language,
        wallpaperDataUrl: next.wallpaperDataUrl ?? "",
        wallpaperName: next.wallpaperName ?? "",
        wallpaperScrim: next.wallpaperScrim,
        wallpaperBlur: next.wallpaperBlur,
        uiMode: next.uiMode,
        modeChosen: next.modeChosen,
        controlStyle: next.controlStyle,
        density: next.density,
        safeCleanupMode: next.safeCleanupMode,
        dockLayout: next.dockLayout,
        shortcuts: next.shortcuts,
        activityBarHidden: next.activityBarHidden,
        persisted: true,
      })
      .catch(() => {
        // Keep localStorage cache intact if backend write fails transiently.
      });
  };

  const handleThemeChange = (next: ThemeConfig) => {
    setTheme(next);
    saveTheme(next);
    persistAppearanceToBackend(next);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    async function load() {
      try {
        const [nextInfo, nextPresets, nextPolicy] = await Promise.all([
          bridge.info(),
          bridge.listPresets(),
          bridge.getPolicySettings(),
        ]);
        if (!cancelled) {
          setInfo(nextInfo);
          setPresets(nextPresets ?? []);
          setPolicySettings(nextPolicy);
          setLoading(false);
        }

        // Load slower disk/journal/appearance metadata in the background so the
        // shell is interactive immediately.
        void bridge
          .listVolumes()
          .then((nextVolumes) => {
            if (!cancelled) setVolumes(nextVolumes ?? []);
          })
          .catch(() => {});
        void bridge
          .systemGiants()
          .then((nextGiants) => {
            if (!cancelled) setSystemGiants(nextGiants ?? []);
          })
          .catch(() => {});
        void bridge
          .listScans()
          .then((nextScans) => {
            if (!cancelled) setRecentScans(nextScans ?? []);
          })
          .catch(() => {});
        void bridge
          .onlineStatus()
          .then((nextOnline) => {
            if (!cancelled) setOnlineStatus(nextOnline);
          })
          .catch(() => {});
        void bridge
          .quarantineSummary()
          .then((nextQuarantine) => {
            if (!cancelled) setQuarantineSummary(nextQuarantine);
          })
          .catch(() => {});
        void bridge
          .getAppearance()
          .then((nextAppearance) => {
            if (cancelled || !nextAppearance) return;
            if (nextAppearance.persisted) {
              const synced = normalizeTheme(nextAppearance);
              setTheme(synced);
              saveTheme(synced);
            } else if (!hasStoredTheme()) {
              const detected: ThemeConfig = {
                ...loadTheme(),
                language: detectSystemLocale(),
                mode: detectSystemThemeMode(),
              };
              setTheme(detected);
              saveTheme(detected);
            } else {
              const local = loadTheme();
              if (!isDefaultTheme(local)) {
                persistAppearanceToBackend(local);
              }
            }
          })
          .catch(() => {});
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const navigate = useCallback((next: SectionId, pushHistory = false) => {
    if (next === "scan") {
      openScanTab({ pushHistory });
      return;
    }
    setSettingsOpen(false);
    setStorageOpen(false);
    if (next !== "overview") {
      ensureTab({ id: next, kind: next });
    }
    setSection((current) => {
      if (next === current) {
        return current;
      }
      if (pushHistory) {
        setBackStack((previous) => [...previous, current]);
        setForwardStack([]);
      } else {
        setBackStack([]);
        setForwardStack([]);
      }
      return next;
    });
  }, [ensureTab, openScanTab]);

  const goBack = useCallback(() => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (storageOpen) {
      setStorageOpen(false);
      return;
    }
    setBackStack((previous) => {
      if (previous.length === 0) {
        return previous;
      }
      const prevSection = previous[previous.length - 1];
      setForwardStack((fwd) => [...fwd, section]);
      setSection(prevSection);
      return previous.slice(0, -1);
    });
  }, [section, settingsOpen, storageOpen]);

  const goForward = useCallback(() => {
    setForwardStack((previous) => {
      if (previous.length === 0) {
        return previous;
      }
      const nextSection = previous[previous.length - 1];
      setBackStack((back) => [...back, section]);
      setSettingsOpen(false);
      setStorageOpen(false);
      setSection(nextSection);
      return previous.slice(0, -1);
    });
  }, [section]);

  const openSettingsTab = useCallback(
    (tab?: "appearance" | "language" | "shortcuts" | "scope" | "profile" | "execution" | "storage" | "updates") => {
      if (tab) {
        setSettingsTab(tab);
      }
      setSettingsOpen(true);
    },
    [],
  );

  const selectWorkspaceTab = useCallback(
    (tabId: string) => {
      const target = openTabs.find((tab) => tab.id === tabId);
      if (!target) {
        return;
      }
      if (target.kind === "settings") {
        setStorageOpen(false);
        setSettingsOpen(true);
        return;
      }
      if (target.kind === "storage") {
        setSettingsOpen(false);
        if (target.mountPoint) {
          setStorageMount(target.mountPoint);
        }
        setStorageOpen(true);
        return;
      }
      if (target.kind === "scan") {
        setSettingsOpen(false);
        setStorageOpen(false);
        setActiveScanTabId(target.id);
        setScanId(target.scanId ?? null);
        setSection("scan");
        return;
      }
      setSettingsOpen(false);
      setStorageOpen(false);
      setSection(target.kind);
    },
    [openTabs],
  );

  const reorderWorkspaceTabs = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setOpenTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.id === sourceId);
      const toIdx = prev.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const closeWorkspaceTab = useCallback(
    (tabId: string) => {
      const target = openTabs.find((tab) => tab.id === tabId);
      if (!target || target.pinned) {
        return;
      }
      const nextTabs = openTabs.filter((tab) => tab.id !== tabId);
      setOpenTabs(nextTabs);
      if (activeTabId === tabId) {
        const idx = openTabs.findIndex((tab) => tab.id === tabId);
        const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
        if (!fallback || fallback.kind === "overview") {
          setSettingsOpen(false);
          setStorageOpen(false);
          setSection("overview");
        } else if (fallback.kind === "settings") {
          setStorageOpen(false);
          setSettingsOpen(true);
        } else if (fallback.kind === "storage") {
          setSettingsOpen(false);
          if (fallback.mountPoint) setStorageMount(fallback.mountPoint);
          setStorageOpen(true);
        } else if (fallback.kind === "scan") {
          setSettingsOpen(false);
          setStorageOpen(false);
          setActiveScanTabId(fallback.id);
          setScanId(fallback.scanId ?? null);
          setSection("scan");
        } else {
          setSettingsOpen(false);
          setStorageOpen(false);
          setSection(fallback.kind);
        }
      }
    },
    [openTabs, activeTabId],
  );

  const dispatchScanCommand = useCallback(
    (action: string, value?: string): { ok: boolean; message: string } => {
      if (section !== "scan") {
        if (action === "start" || action === "preview") {
          navigate("scan", true);
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent("kustos:scan-cmd", {
                detail: { action, value: action === "preview" ? value || "on" : value },
              }),
            );
          }, 80);
          return {
            ok: true,
            message:
              action === "start"
                ? "Opened Scan and started a read-only scan."
                : "Opened Scan and displayed included rules preview.",
          };
        }
        return {
          ok: false,
          message: "Switch to Scan first ('scan') to use this command.",
        };
      }
      let result = { ok: true, message: "Done." };
      window.dispatchEvent(
        new CustomEvent("kustos:scan-cmd", {
          detail: {
            action,
            value,
            reply: (msg: string, ok = true) => {
              result = { ok, message: msg };
            },
          },
        }),
      );
      return result;
    },
    [section, navigate],
  );

  const dispatchRulesCommand = useCallback(
    (action: "tab" | "new", value?: string): { ok: boolean; message: string } => {
      if (section !== "rules") {
        navigate("rules");
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("kustos:rules-cmd", { detail: { action, value } }),
          );
        }, 80);
        return {
          ok: true,
          message:
            action === "new"
              ? "Opened Regelwerk → New Custom Rule editor."
              : `Opened Regelwerk (${value || "builtin"}).`,
        };
      }
      let result = { ok: true, message: "Done." };
      window.dispatchEvent(
        new CustomEvent("kustos:rules-cmd", {
          detail: {
            action,
            value,
            reply: (msg: string, ok = true) => {
              result = { ok, message: msg };
            },
          },
        }),
      );
      return result;
    },
    [section, navigate],
  );

  const openStorageAnalysis = useCallback(
    (mountPoint?: string, tab: StorageTab = "categories") => {
      const targetMount = mountPoint || volumes[0]?.mountPoint || "drive";
      if (mountPoint) {
        setStorageMount(mountPoint);
      }
      setStorageTab(tab);
      setSettingsOpen(false);
      ensureTab({ id: `storage:${targetMount}`, kind: "storage", mountPoint: targetMount });
      setStorageOpen(true);
    },
    [ensureTab, volumes],
  );

  const handleScanFolder = useCallback(
    (folderPath: string) => {
      if (!scanId && recentScans[0]) {
        setScanId(recentScans[0].scanId);
      }
      navigate("scan", true);
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("kustos:scan-cmd", {
            detail: { action: "filter-text", value: folderPath },
          }),
        );
      }, 90);
    },
    [scanId, recentScans, navigate],
  );

  const handleCreateRuleForFolder = useCallback(
    (folderPath: string) => {
      navigate("rules");
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("kustos:rules-cmd", {
            detail: { action: "new-for-path", value: folderPath },
          }),
        );
      }, 90);
    },
    [navigate],
  );

  const handleCreateRuleForFile = useCallback(
    (folderPath: string, ext: string) => {
      navigate("rules");
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("kustos:rules-cmd", {
            detail: {
              action: "new-for-file",
              value: JSON.stringify({ folder: folderPath, ext }),
            },
          }),
        );
      }, 90);
    },
    [navigate],
  );

  const handleExportProfile = useCallback(async () => {
    setProfileBundleError(null);
    setProfileBundleNotice(null);
    setProfileBundleBusy(true);
    try {
      const destPath = await bridge.pickSaveFile(
        "Export Kustos profile bundle",
        "kustos-profile.json",
        "JSON files",
        "*.json",
      );
      if (!destPath) {
        return;
      }
      const res = await bridge.exportProfileBundle(destPath);
      setProfileBundleNotice(
        `Exported profile (${res.profile}, ${res.customRules} custom rule${res.customRules === 1 ? "" : "s"}, ${res.ruleOverrides} override${res.ruleOverrides === 1 ? "" : "s"}) to ${res.path}.`,
      );
    } catch (cause) {
      setProfileBundleError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProfileBundleBusy(false);
    }
  }, []);

  const handleImportProfile = useCallback(async () => {
    setProfileBundleError(null);
    setProfileBundleNotice(null);
    setProfileBundleBusy(true);
    try {
      const srcPath = await bridge.pickFile(
        "Import Kustos profile bundle",
        "JSON files",
        "*.json",
      );
      if (!srcPath) {
        return;
      }
      const res = await bridge.importProfileBundle(srcPath);
      const [nextInfo, nextPresets, nextPolicy, nextAppearance] = await Promise.all([
        bridge.info(),
        bridge.listPresets(),
        bridge.getPolicySettings(),
        bridge.getAppearance().catch(() => null),
      ]);
      setInfo(nextInfo);
      setPresets(nextPresets ?? []);
      setPolicySettings(nextPolicy);
      setPlan(null);
      if (nextAppearance) {
        const synced = normalizeTheme(nextAppearance);
        setTheme(synced);
        saveTheme(synced);
      }
      setProfileBundleNotice(
        `Imported profile (${res.profile}, ${res.customRules} custom rule${res.customRules === 1 ? "" : "s"}, theme: ${res.appearanceMode}).`,
      );
    } catch (cause) {
      setProfileBundleError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProfileBundleBusy(false);
    }
  }, []);

  const dispatchOverviewCommand = useCallback(
    (action: "analyse" | "relocations", value?: string): { ok: boolean; message: string } => {
      if (action === "relocations") {
        openStorageAnalysis(volumes[0]?.mountPoint, "relocations");
        return { ok: true, message: "Opened Disk Storage Analysis → Relocation Advice." };
      }
      const raw = (value ?? "").trim().toUpperCase();
      const target = raw
        ? volumes.find(
            (v) =>
              v.mountPoint.toUpperCase() === raw ||
              v.mountPoint.toUpperCase().startsWith(raw.replace(/[:\\]+$/, "") + ":"),
          )
        : volumes[0];
      if (!target) {
        return {
          ok: false,
          message: raw
            ? `Drive '${value}' was not found.`
            : "No fixed drives available to analyse.",
        };
      }
      openStorageAnalysis(target.mountPoint, "categories");
      return { ok: true, message: `Opened Disk Storage Analysis for ${target.mountPoint}.` };
    },
    [volumes, openStorageAnalysis],
  );

  const dispatchHistoryCommand = useCallback(
    (action: "filter" | "status" | "strategy" | "clear", value?: string): { ok: boolean; message: string } => {
      if (section !== "history") {
        navigate("history");
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("kustos:history-cmd", { detail: { action, value } }),
          );
        }, 80);
        return {
          ok: true,
          message: `Opened History and applied '${action}${value ? ` ${value}` : ""}'.`,
        };
      }
      let result = { ok: true, message: "Done." };
      window.dispatchEvent(
        new CustomEvent("kustos:history-cmd", {
          detail: {
            action,
            value,
            reply: (msg: string, ok = true) => {
              result = { ok, message: msg };
            },
          },
        }),
      );
      return result;
    },
    [section, navigate],
  );

  const openFieldByName = useCallback(
    (rawName: string): { ok: boolean; message: string } => {
      const name = rawName.trim().toLowerCase();
      if (!name) {
        return {
          ok: false,
          message:
            "Specify a field: scan-filter, history-search, scope-roots, scope-ext, rule-paths, or rule-name.",
        };
      }
      const focusLater = (field: string) => {
        window.setTimeout(() => {
          focusCommandField(field);
        }, 90);
      };

      switch (name) {
        case "scan-filter":
        case "scan":
          if (section !== "scan") {
            navigate("scan", true);
          }
          focusLater("scan-filter");
          return { ok: true, message: "Focused Scan filter field." };
        case "history-search":
        case "history":
          if (section !== "history") {
            navigate("history");
          }
          focusLater("history-search");
          return { ok: true, message: "Focused History execution search field." };
        case "scope-roots":
        case "roots":
          setSettingsTab("scope");
          setSettingsOpen(true);
          focusLater("scope-roots");
          return { ok: true, message: "Opened Settings → Scan scope and focused Scan roots." };
        case "scope-ext":
        case "extensions":
          setSettingsTab("scope");
          setSettingsOpen(true);
          focusLater("scope-ext");
          return { ok: true, message: "Opened Settings → Scan scope and focused Protected extensions." };
        case "rule-paths":
        case "rule-name":
          dispatchRulesCommand("new");
          window.setTimeout(() => {
            focusCommandField(name);
          }, 140);
          return { ok: true, message: `Opened Custom Rule editor and focused ${name}.` };
        default:
          if (focusCommandField(name)) {
            return { ok: true, message: `Focused field '${name}'.` };
          }
          return {
            ok: false,
            message: `Unknown field '${name}'. Try: scan-filter, history-search, scope-roots, scope-ext, rule-paths, rule-name.`,
          };
      }
    },
    [section, navigate, dispatchRulesCommand],
  );

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const switchThemeMode = (mode: ThemeConfig["mode"], label: string) => {
      const next: ThemeConfig = { ...theme, mode };
      setTheme(next);
      saveTheme(next);
      persistAppearanceToBackend(next);
      return { ok: true, message: `Theme switched to ${label}.` };
    };

    const switchFontSize = (fontSize: ThemeConfig["fontSize"], label: string) => {
      const next: ThemeConfig = { ...theme, fontSize };
      setTheme(next);
      saveTheme(next);
      persistAppearanceToBackend(next);
      return { ok: true, message: `Font size set to ${label}.` };
    };

    const list: PaletteCommand[] = [
      {
        id: "nav.overview",
        syntax: "overview",
        title: "Go to Overview",
        category: "Navigation",
        aliases: ["go overview", "home", "o"],
        shortcut: ["g", "o"],
        keywords: ["dashboard", "drives", "disks"],
        run: () => {
          navigate("overview");
          return { ok: true, message: "Switched to Overview." };
        },
      },
      {
        id: "nav.scan",
        syntax: "scan",
        title: "Go to Scan",
        category: "Navigation",
        aliases: ["go scan", "s"],
        shortcut: ["g", "s"],
        keywords: ["read-only", "discover", "candidates"],
        run: () => {
          navigate("scan", true);
          return { ok: true, message: "Switched to Scan." };
        },
      },
      {
        id: "nav.rules",
        syntax: "rules <builtin|custom|packs>",
        title: "Go to Regelwerk rules (or a specific sub-tab)",
        category: "Navigation",
        aliases: ["rules", "go rules", "regelwerk", "r"],
        shortcut: ["g", "r"],
        keywords: ["packs", "custom", "policy"],
        run: (args) => {
          const tab = args.trim().toLowerCase();
          if (tab === "new") {
            return dispatchRulesCommand("new");
          }
          if (tab) {
            return dispatchRulesCommand("tab", tab);
          }
          navigate("rules");
          return { ok: true, message: "Switched to Regelwerk rules." };
        },
      },
      {
        id: "rules.new",
        syntax: "rules new",
        title: "Open New Custom Rule editor",
        category: "Navigation",
        aliases: ["custom new", "new rule"],
        run: () => dispatchRulesCommand("new"),
      },
      {
        id: "nav.history",
        syntax: "history",
        title: "Go to History",
        category: "Navigation",
        aliases: ["go history", "h"],
        shortcut: ["g", "h"],
        keywords: ["executions", "plans", "scans", "undo", "quarantine"],
        run: () => {
          navigate("history");
          return { ok: true, message: "Switched to History." };
        },
      },
      {
        id: "nav.review",
        syntax: "review",
        title: "Go to Review",
        subtitle: plan ? "Active plan" : "No plan loaded",
        category: "Navigation",
        aliases: ["go review", "plan", "v"],
        shortcut: ["g", "v"],
        keywords: ["confirm", "execute"],
        run: () => {
          navigate("review", true);
          return { ok: true, message: "Switched to Review." };
        },
      },
      {
        id: "nav.back",
        syntax: "back",
        title: "Go back to previous view",
        category: "Navigation",
        aliases: ["b"],
        shortcut: ["H"],
        disabled: backStack.length === 0,
        run: () => {
          goBack();
          return { ok: true, message: "Navigated back." };
        },
      },
      {
        id: "scan.start",
        syntax: "scan start",
        title: "Start a read-only scan",
        category: "Scan & Triage",
        aliases: ["start scan"],
        run: () => dispatchScanCommand("start"),
      },
      {
        id: "scan.cancel",
        syntax: "scan cancel",
        title: "Cancel the currently running scan",
        category: "Scan & Triage",
        aliases: ["cancel scan"],
        run: () => dispatchScanCommand("cancel"),
      },
      {
        id: "scan.preview",
        syntax: "scan preview",
        title: "Toggle 'Preview included rules' on Scan",
        category: "Scan & Triage",
        aliases: ["preview rules", "preview"],
        run: (args) => dispatchScanCommand("preview", args || "toggle"),
      },
      {
        id: "scan.open",
        syntax: "row open [row#]",
        title: "Open details drawer for focused row (or row #N)",
        category: "Scan & Triage",
        aliases: ["scan open", "inspect"],
        run: (args) => dispatchScanCommand("row-open", args),
      },
      {
        id: "scan.row-close",
        syntax: "row close",
        title: "Close candidate details drawer",
        category: "Scan & Triage",
        run: () => dispatchScanCommand("row-close"),
      },
      {
        id: "scan.row-toggle",
        syntax: "row toggle [row#]",
        title: "Toggle selection on focused row (or row #N)",
        category: "Scan & Triage",
        aliases: ["row select"],
        run: (args) => dispatchScanCommand("row-toggle", args),
      },
      {
        id: "scan.row-copy",
        syntax: "row copy [row#]",
        title: "Copy full path of focused row (or row #N)",
        category: "Scan & Triage",
        aliases: ["yank"],
        run: (args) => dispatchScanCommand("row-copy", args),
      },
      {
        id: "scan.row-reveal",
        syntax: "row reveal [row#]",
        title: "Reveal focused row (or row #N) in File Explorer",
        category: "Scan & Triage",
        aliases: ["explore"],
        run: (args) => dispatchScanCommand("row-reveal", args),
      },
      {
        id: "scan.filter-rule",
        syntax: "filter rule <rule-id|all>",
        title: "Filter scan results by rule ID",
        category: "Scan & Triage",
        run: (args) => dispatchScanCommand("filter-rule", args || "all"),
      },
      {
        id: "scan.filter-size",
        syntax: "filter size <0|1mb|10mb|100mb>",
        title: "Filter scan results by minimum file size",
        category: "Scan & Triage",
        run: (args) => dispatchScanCommand("filter-size", args || "0"),
      },
      {
        id: "scan.sort",
        syntax: "sort <default|largest|smallest|path>",
        title: "Sort scan candidates",
        category: "Scan & Triage",
        run: (args) => dispatchScanCommand("sort", args || "default"),
      },
      {
        id: "scan.page-next",
        syntax: "page next",
        title: "Go to next page of scan results",
        category: "Scan & Triage",
        run: () => dispatchScanCommand("page-next"),
      },
      {
        id: "scan.page-prev",
        syntax: "page prev",
        title: "Go to previous page of scan results",
        category: "Scan & Triage",
        run: () => dispatchScanCommand("page-prev"),
      },
      {
        id: "scan.page-goto",
        syntax: "page <num>",
        title: "Jump to a specific scan results page",
        category: "Scan & Triage",
        run: (args) => dispatchScanCommand("page-goto", args || "1"),
      },
      {
        id: "history.filter",
        syntax: "history filter <text>",
        title: "Filter History executions by execution or plan ID",
        category: "Scan & Triage",
        run: (args) => dispatchHistoryCommand("filter", args),
      },
      {
        id: "history.status",
        syntax: "history status <all|completed|failed|incomplete>",
        title: "Filter History executions by status",
        category: "Scan & Triage",
        run: (args) => dispatchHistoryCommand("status", args || "all"),
      },
      {
        id: "history.strategy",
        syntax: "history strategy <all|quarantine|recycle-bin>",
        title: "Filter History executions by strategy",
        category: "Scan & Triage",
        run: (args) => dispatchHistoryCommand("strategy", args || "all"),
      },
      {
        id: "history.clear",
        syntax: "history clear",
        title: "Clear all History execution filters",
        category: "Scan & Triage",
        run: () => dispatchHistoryCommand("clear"),
      },
      {
        id: "overview.analyse",
        syntax: "analyse [drive]",
        title: "Open floating Disk Storage Analysis (optionally for a drive)",
        category: "Scan & Triage",
        aliases: ["storage", "analyze", "overview analyse"],
        run: (args) => dispatchOverviewCommand("analyse", args),
      },
      {
        id: "overview.relocations",
        syntax: "relocations",
        title: "Open Disk Storage Analysis → Relocation Advice",
        category: "Scan & Triage",
        aliases: ["relocate"],
        run: () => dispatchOverviewCommand("relocations"),
      },
      {
        id: "profile.export",
        syntax: "profile export",
        title: "Export offline Kustos profile bundle (.json)",
        category: "Workspace",
        run: () => {
          void handleExportProfile();
          return { ok: true, message: "Opened profile export save dialogue." };
        },
      },
      {
        id: "profile.import",
        syntax: "profile import",
        title: "Import offline Kustos profile bundle (.json)",
        category: "Workspace",
        run: () => {
          void handleImportProfile();
          return { ok: true, message: "Opened profile import file picker." };
        },
      },
      {
        id: "scan.filter-risk",
        syntax: "filter risk <safe|caution|dangerous|all>",
        title: "Filter scan results by risk level",
        category: "Scan & Triage",
        aliases: ["risk"],
        run: (args) => dispatchScanCommand("filter-risk", args || "all"),
      },
      {
        id: "scan.filter-clear",
        syntax: "filter clear",
        title: "Clear all scan filters",
        category: "Scan & Triage",
        aliases: ["clear filters"],
        run: () => dispatchScanCommand("filter-clear"),
      },
      {
        id: "scan.filter",
        syntax: "filter <text>",
        title: "Filter scan candidates by path or rule ID",
        category: "Scan & Triage",
        aliases: ["find"],
        run: (args) => dispatchScanCommand("filter-text", args),
      },
      {
        id: "scan.select-safe",
        syntax: "select safe",
        title: "Select all safe candidates on current page",
        category: "Scan & Triage",
        run: () => dispatchScanCommand("select-safe"),
      },
      {
        id: "scan.select-none",
        syntax: "select none",
        title: "Clear candidate selection",
        category: "Scan & Triage",
        aliases: ["deselect"],
        run: () => dispatchScanCommand("select-none"),
      },
      {
        id: "scan.plan-build",
        syntax: "plan build",
        title: "Build immutable plan from selected candidates",
        category: "Scan & Triage",
        aliases: ["build plan"],
        run: () => dispatchScanCommand("plan-build"),
      },
      {
        id: "action.settings",
        syntax: "settings <appearance|scope|profile|execution|storage>",
        title: "Open Settings (optionally straight to a tab)",
        category: "Workspace",
        aliases: ["settings", "prefs", "set"],
        shortcut: ["Ctrl", ","],
        keywords: ["appearance", "profile", "scope", "quarantine"],
        run: (args) => {
          const tab = args.trim().toLowerCase();
          const validTabs = new Set(["appearance", "scope", "profile", "execution", "storage"]);
          if (tab && !validTabs.has(tab)) {
            return {
              ok: false,
              message: "Expected Settings tab: appearance, scope, profile, execution, or storage.",
            };
          }
          if (tab) {
            setSettingsTab(tab as "appearance" | "scope" | "profile" | "execution" | "storage");
          }
          setSettingsOpen(true);
          return {
            ok: true,
            message: tab ? `Opened Settings → ${tab}.` : "Opened Settings.",
          };
        },
      },
      {
        id: "action.focus",
        syntax: "focus <field>",
        title: "Jump to and focus a specific form field",
        category: "Workspace",
        aliases: ["field"],
        keywords: ["scan-filter", "history-search", "scope-roots", "scope-ext", "rule-paths", "rule-name"],
        run: (args) => openFieldByName(args),
      },
      {
        id: "workspace.console",
        syntax: "console",
        title: "Toggle docked Command Console",
        category: "Workspace",
        aliases: ["palette", "drawer"],
        shortcut: ["Ctrl", "K"],
        run: () => {
          setConsoleOpen((open) => !open);
          return { ok: true, message: "Toggled Command Console." };
        },
      },
      {
        id: "workspace.status",
        syntax: "status",
        title: "Print current workspace status",
        category: "Workspace",
        aliases: ["stat"],
        run: () => {
          const enabledRules =
            policySettings?.rules?.filter((r) => r.enabled).length ?? 0;
          const totalRules = policySettings?.rules?.length ?? 0;
          const lines = [
            `View: ${pageMeta[section].label}`,
            `Profile: ${policySettings?.profile ?? "—"} · Strategy: ${policySettings?.executionStrategy ?? "—"}`,
            `Rules: ${enabledRules} enabled / ${totalRules} total · Theme: ${theme.mode}`,
            `Quarantine: ${quarantineSummary ? `${quarantineSummary.items} items (${formatBytes(quarantineSummary.bytes)})` : "0 items"}`,
            `Active scan: ${scanId ?? "none"} · Active plan: ${plan ? plan.id : "none"}`,
          ];
          return { ok: true, message: lines.join("\n") };
        },
      },
      {
        id: "workspace.reload",
        syntax: "reload",
        title: "Reload workspace data",
        category: "Workspace",
        aliases: ["refresh"],
        shortcut: ["r"],
        run: () => {
          setReloadToken((value) => value + 1);
          return { ok: true, message: "Reloaded workspace data." };
        },
      },
      {
        id: "workspace.data-folder",
        syntax: "data",
        title: "Open Kustos data folder in Explorer",
        category: "Workspace",
        aliases: ["folder"],
        keywords: ["appdata", "settings.json", "quarantine"],
        run: () => {
          void bridge.openDataFolder().catch((cause) => {
            setPolicyError(cause instanceof Error ? cause.message : String(cause));
          });
          return { ok: true, message: "Opened Kustos data folder." };
        },
      },
      {
        id: "appearance.light",
        syntax: "theme light",
        title: "Switch theme to Light",
        category: "Appearance",
        aliases: ["light"],
        run: () => switchThemeMode("light", "Light"),
      },
      {
        id: "appearance.blush",
        syntax: "theme blush",
        title: "Switch theme to Blush",
        category: "Appearance",
        aliases: ["blush"],
        run: () => switchThemeMode("blush", "Blush"),
      },
      {
        id: "appearance.dark",
        syntax: "theme dark",
        title: "Switch theme to Dark",
        category: "Appearance",
        aliases: ["dark"],
        run: () => switchThemeMode("dark", "Dark"),
      },
      {
        id: "appearance.font-compact",
        syntax: "font compact",
        title: "Font size: Compact",
        category: "Appearance",
        run: () => switchFontSize("compact", "Compact"),
      },
      {
        id: "appearance.font-default",
        syntax: "font default",
        title: "Font size: Default",
        category: "Appearance",
        run: () => switchFontSize("default", "Default"),
      },
      {
        id: "appearance.font-large",
        syntax: "font large",
        title: "Font size: Large",
        category: "Appearance",
        run: () => switchFontSize("large", "Large"),
      },
      {
        id: "appearance.font-xlarge",
        syntax: "font xlarge",
        title: "Font size: Extra large",
        category: "Appearance",
        run: () => switchFontSize("xlarge", "Extra large"),
      },
      {
        id: "appearance.lang",
        syntax: "lang",
        title: "Switch UI language (en-gb | en-us | zh-cn | de-de | ja-jp)",
        category: "Appearance",
        aliases: ["language", "locale"],
        keywords: ["i18n", "uk", "us", "zh", "de", "ja", "chinese", "german", "japanese"],
        run: (args) => {
          const clean = args.trim();
          if (!clean) {
            return {
              ok: true,
              message: `Current language: ${localeDisplayName(theme.language)} (${theme.language}). Available: ${LOCALE_OPTIONS.map((o) => o.id).join(", ")}`,
            };
          }
          if (!isValidLocaleInput(clean)) {
            return {
              ok: false,
              message: `Unknown language '${clean}'. Available: ${LOCALE_OPTIONS.map((o) => o.id).join(", ")}`,
            };
          }
          const nextLocale: Locale = normalizeLocale(clean);
          handleThemeChange({ ...theme, language: nextLocale });
          return {
            ok: true,
            message: translate(nextLocale, "msg.languageChanged", {
              lang: `${localeDisplayName(nextLocale)} (${nextLocale})`,
            }),
          };
        },
      },
      ...LOCALE_OPTIONS.map((opt) => ({
        id: `appearance.lang-${opt.id.toLowerCase()}`,
        syntax: `lang ${opt.id.toLowerCase()}`,
        title: `Language: ${opt.nativeLabel}`,
        category: "Appearance" as const,
        keywords: [opt.label, opt.nativeLabel, ...opt.shortAliases],
        run: () => {
          handleThemeChange({ ...theme, language: opt.id });
          return {
            ok: true,
            message: translate(opt.id, "msg.languageChanged", {
              lang: `${opt.nativeLabel} (${opt.id})`,
            }),
          };
        },
      })),
      {
        id: "help.shortcuts",
        syntax: "shortcuts",
        title: "Show keyboard shortcuts cheatsheet",
        category: "Help",
        aliases: ["keys"],
        shortcut: ["?"],
        run: () => {
          setShortcutsOpen(true);
          return { ok: true, message: "Opened keyboard reference." };
        },
      },
      {
        id: "help.clear",
        syntax: "clear",
        title: "Clear Command Console output",
        category: "Help",
        aliases: ["cls"],
        run: () => {
          setConsoleLogs([]);
          return { ok: true, message: "" };
        },
      },
      {
        id: "help.close",
        syntax: "q",
        title: "Close Command Console",
        category: "Help",
        aliases: ["quit", "close"],
        run: () => {
          setConsoleOpen(false);
          setVimBarOpen(false);
          return { ok: true, message: "Closed console." };
        },
      },
      {
        id: "help.about",
        syntax: "about",
        title: "About Kustos",
        category: "Help",
        aliases: ["version"],
        run: () => {
          setAboutOpen(true);
          return { ok: true, message: "Opened About Kustos." };
        },
      },
      {
        id: "help.list",
        syntax: "help",
        title: "List available commands",
        category: "Help",
        run: () => ({
          ok: true,
          message:
            "Navigation: overview, scan, rules [builtin|custom|packs|new], history, review, back, settings [appearance|scope|profile|execution|storage]\n" +
            "Scan rows: row open|close|toggle|copy|reveal [row#], page next|prev|<num>\n" +
            "Scan filters: scan start|cancel|preview, filter <text>, filter risk <level>, filter rule <id|all>, filter size <0|1mb|10mb|100mb>, filter clear, sort <default|largest|smallest|path>, select safe|none, plan build\n" +
            "History & Overview: history filter|status|strategy|clear, analyse <drive>, relocations\n" +
            "Fields & Panes: focus <field>, Ctrl+W h/l/w (or g w) switch pane\n" +
            "Appearance & Workspace: theme light|blush|dark, font compact|default|large|xlarge, lang en-gb|en-us|zh-cn|de-de|ja-jp, status, reload, data, console, shortcuts, clear, q",
        }),
      },
    ];
    return list;
  }, [
    theme,
    plan,
    scanId,
    section,
    policySettings,
    quarantineSummary,
    backStack.length,
    navigate,
    goBack,
    dispatchScanCommand,
    dispatchRulesCommand,
    dispatchOverviewCommand,
    dispatchHistoryCommand,
    openFieldByName,
    handleExportProfile,
    handleImportProfile,
  ]);

  const runConsoleCommand = useCallback(
    (rawLine: string, source: "vimbar" | "console") => {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        return;
      }
      setCommandHistory((prev) =>
        prev[prev.length - 1] === trimmed ? prev : [...prev.slice(-49), trimmed],
      );
      const result = executeCommandLine(paletteCommands, trimmed);
      const now = new Date();
      const timestamp = now.toTimeString().slice(0, 8);
      if (trimmed.toLowerCase() !== "clear" && trimmed.toLowerCase() !== "cls") {
        setConsoleLogs((prev) => [
          ...prev.slice(-79),
          {
            id: logIdRef.current++,
            command: trimmed,
            message: result.message,
            ok: result.ok,
            timestamp,
          },
        ]);
      }
      if (source === "vimbar") {
        if (result.message.includes("\n")) {
          // Multi-line output (e.g. help or status) opens the docked console so it's readable.
          setConsoleOpen(true);
        } else if (result.message) {
          showVimNotice(result.message, result.ok);
        }
      }
    },
    [paletteCommands, showVimNotice],
  );

  useEffect(() => {
    const dispatchOrScroll = (action: "down" | "up" | "top" | "bottom") => {
      if (findTopmostOverlayScroller()) {
        scrollActiveTarget(activePane, action);
        return;
      }
      const ev = new CustomEvent("kustos:vim-action", {
        cancelable: true,
        detail: { action, pane: activePane },
      });
      if (window.dispatchEvent(ev)) {
        scrollActiveTarget(activePane, action);
      }
    };

    const switchPane = (target: ActivePane | "cycle") => {
      if (!consoleOpen) {
        setActivePane("main");
        showVimNotice("Pane: Main (open Console with Ctrl+K to split)");
        return;
      }
      setActivePane((prev) => {
        const next: ActivePane =
          target === "cycle" ? (prev === "main" ? "console" : "main") : target;
        showVimNotice(`Active pane: ${next === "console" ? "Command Console" : "Main"}`);
        return next;
      });
    };

    const startChord = (chord: "g" | "Ctrl+W") => {
      setPendingChord(chord);
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
      }
      chordTimerRef.current = window.setTimeout(() => {
        setPendingChord(null);
        chordTimerRef.current = null;
      }, 900);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;

      // Global shortcuts that work even from editable fields.
      if (matchesShortcut(event, userShortcuts.focusCmd)) {
        event.preventDefault();
        clearPendingChord();
        setVimBarOpen(false);
        titlebarCmdInputRef.current?.focus();
        return;
      }
      if (matchesShortcut(event, userShortcuts.toggleConsole)) {
        event.preventDefault();
        clearPendingChord();
        setVimBarOpen(false);
        setConsoleOpen((open) => !open);
        return;
      }
      if (mod && event.key.toLowerCase() === "w") {
        event.preventDefault();
        if (!isEditableTarget(event.target) && !hasBlockingDialogOpen()) {
          startChord("Ctrl+W");
        }
        return;
      }
      if (mod && event.key.toLowerCase() === "f") {
        if (focusPageSearchInput()) {
          event.preventDefault();
          return;
        }
      }
      if (mod && event.key === ",") {
        event.preventDefault();
        clearPendingChord();
        setVimBarOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen((open) => !open);
        return;
      }

      if (event.key === "Escape") {
        if (pendingChord) {
          event.preventDefault();
          clearPendingChord();
          return;
        }
        if (vimBarOpen) {
          event.preventDefault();
          setVimBarOpen(false);
          return;
        }
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (storageOpen) {
          event.preventDefault();
          setStorageOpen(false);
          return;
        }
        if (settingsOpen && !cleanupPreview) {
          event.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (isEditableTarget(event.target)) {
          (event.target as HTMLElement).blur();
          showVimNotice("NORMAL");
          return;
        }
        return;
      }

      // Pause Vim Normal-mode keys while typing inside an editable field or the Vim bar.
      if (vimBarOpen || isEditableTarget(event.target)) {
        return;
      }

      // When a modal overlay is open, still allow Vim scroll keys on the overlay body.
      const overlayOpen =
        shortcutsOpen || settingsOpen || storageOpen || aboutOpen || hasBlockingDialogOpen();
      if (overlayOpen) {
        if (event.ctrlKey && !event.altKey && !event.metaKey) {
          const lower = event.key.toLowerCase();
          if (lower === "d") {
            event.preventDefault();
            scrollActiveTarget(activePane, "half-down");
          } else if (lower === "u") {
            event.preventDefault();
            scrollActiveTarget(activePane, "half-up");
          }
          return;
        }
        if (!event.altKey && !event.metaKey) {
          if (event.key === "j") {
            event.preventDefault();
            scrollActiveTarget(activePane, "down");
          } else if (event.key === "k") {
            event.preventDefault();
            scrollActiveTarget(activePane, "up");
          } else if (event.key === "G") {
            event.preventDefault();
            scrollActiveTarget(activePane, "bottom");
          }
        }
        return;
      }

      // Half-page scroll (Ctrl+D / Ctrl+U).
      if (event.ctrlKey && !event.altKey && !event.metaKey) {
        const lower = event.key.toLowerCase();
        if (lower === "d") {
          event.preventDefault();
          scrollActiveTarget(activePane, "half-down");
          return;
        }
        if (lower === "u") {
          event.preventDefault();
          scrollActiveTarget(activePane, "half-up");
          return;
        }
        return;
      }

      if (event.altKey || event.metaKey) {
        return;
      }

      // Complete pending 'Ctrl+W' pane-switching chord.
      if (pendingChord === "Ctrl+W") {
        event.preventDefault();
        clearPendingChord();
        const key = event.key.toLowerCase();
        if (key === "h") {
          switchPane("main");
        } else if (key === "l") {
          switchPane("console");
        } else if (key === "w") {
          switchPane("cycle");
        } else {
          showVimNotice(`Unknown Ctrl+W chord: ${event.key}`, false);
        }
        return;
      }

      // Complete pending 'g' leader chord.
      if (pendingChord === "g") {
        event.preventDefault();
        clearPendingChord();
        switch (event.key) {
          case "o":
            navigate("overview");
            break;
          case "s":
            navigate("scan", true);
            break;
          case "r":
            navigate("rules");
            break;
          case "h":
            navigate("history");
            break;
          case "v":
            navigate("review", true);
            break;
          case ",":
            setSettingsOpen(true);
            break;
          case "w":
            switchPane("cycle");
            break;
          case "g":
            dispatchOrScroll("top");
            break;
          default:
            showVimNotice(`Unknown chord: g ${event.key}`, false);
            break;
        }
        return;
      }

      // Single-key Normal mode bindings.
      switch (event.key) {
        case "g":
          event.preventDefault();
          startChord("g");
          return;
        case "/":
          event.preventDefault();
          openVimBar("/");
          return;
        case ":":
          event.preventDefault();
          openVimBar(":");
          return;
        case "?":
          event.preventDefault();
          setShortcutsOpen((open) => !open);
          return;
        case "j":
          event.preventDefault();
          dispatchOrScroll("down");
          return;
        case "k":
          event.preventDefault();
          dispatchOrScroll("up");
          return;
        case "G":
          event.preventDefault();
          dispatchOrScroll("bottom");
          return;
        case "H":
        case "[":
          if (backStack.length > 0) {
            event.preventDefault();
            goBack();
          }
          return;
        case "r":
          event.preventDefault();
          setReloadToken((value) => value + 1);
          showVimNotice("Reloaded workspace");
          return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    vimBarOpen,
    consoleOpen,
    userShortcuts,
    activePane,
    shortcutsOpen,
    settingsOpen,
    storageOpen,
    aboutOpen,
    cleanupPreview,
    pendingChord,
    backStack.length,
    openVimBar,
    clearPendingChord,
    navigate,
    goBack,
    showVimNotice,
  ]);

  useEffect(() => {
    if ((section !== "history" && section !== "quarantine") || loading) {
      return;
    }
    let cancelled = false;
    setHistoryError(null);
    async function loadHistory() {
      try {
        const [nextScans, nextPlans, nextExecutions] = await Promise.all([
          bridge.listScans(),
          bridge.listPlans(),
          bridge.listExecutions(),
        ]);
        if (!cancelled) {
          setHistoryScans(nextScans ?? []);
          setHistoryPlans(nextPlans ?? []);
          setHistoryExecutions(nextExecutions ?? []);
        }
      } catch (cause) {
        if (!cancelled) {
          setHistoryError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    }
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [section, loading, reloadToken]);

  const handleOpenHistoryScan = (scanID: string) => {
    openScanTab({ scanId: scanID, pushHistory: true });
  };

  const handleDeleteHistoryScan = async (scanID: string) => {
    setHistoryError(null);
    try {
      await bridge.deleteScan(scanID);
      setHistoryScans((previous) => previous.filter((entry) => entry.scanId !== scanID));
      setRecentScans((previous) => previous.filter((entry) => entry.scanId !== scanID));
      const matchingTabs = openTabs.filter((tab) => tab.kind === "scan" && tab.scanId === scanID);
      for (const tab of matchingTabs) {
        closeWorkspaceTab(tab.id);
      }
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleOpenHistoryPlan = async (planID: string) => {
    setHistoryError(null);
    try {
      const nextPlan = await bridge.getPlan(planID);
      setPlan(nextPlan);
      navigate("review", true);
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleDiscardPlan = async (planID: string) => {
    setHistoryError(null);
    try {
      await bridge.discardPlan(planID);
      setHistoryPlans((previous) => previous.filter((entry) => entry.id !== planID));
      if (plan?.id === planID) {
        setPlan(null);
        navigate("scan", true);
      }
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleOpenExecution = async (executionID: string) => {
    setExecutionError(null);
    setExecutionDetail(null);
    try {
      setExecutionDetail(await bridge.getExecution(executionID));
    } catch (cause) {
      setExecutionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleCloseExecution = () => {
    setExecutionDetail(null);
    setExecutionError(null);
  };

  const handleUndoExecution = async (executionID: string) => {
    setExecutionError(null);
    setExecutionBusy(true);
    try {
      const next = await bridge.undoExecution(executionID);
      setHistoryExecutions((previous) =>
        previous.map((entry) => (entry.id === executionID ? next : entry)),
      );
      setExecutionDetail(await bridge.getExecution(executionID));
      setQuarantineSummary(await bridge.quarantineSummary().catch(() => null));
    } catch (cause) {
      setExecutionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExecutionBusy(false);
    }
  };

  const handleUndoExecutionItem = async (executionID: string, candidateID: string) => {
    setExecutionError(null);
    setExecutionBusy(true);
    try {
      const detail = await bridge.undoExecutionItem(executionID, candidateID);
      setExecutionDetail(detail);
      setHistoryExecutions((previous) =>
        previous.map((entry) => (entry.id === executionID ? detail.summary : entry)),
      );
      setQuarantineSummary(await bridge.quarantineSummary().catch(() => null));
    } catch (cause) {
      setExecutionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExecutionBusy(false);
    }
  };

  const handleScopeChange = async (roots: string[], extensions: string[]) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setScanScope(roots, extensions);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handleConfirmationLevelChange = async (level: string) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setConfirmationLevel(level);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handleExecutionStrategyChange = async (strategy: string) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setExecutionStrategy(strategy);
      setPolicySettings(next);
      setCleanupResult(null);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handleRetentionChange = async (days: number) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setQuarantineRetentionDays(days);
      setPolicySettings(next);
      setCleanupResult(null);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handlePreviewCleanup = async () => {
    setCleanupError(null);
    setCleanupResult(null);
    setCleanupMode("expired");
    setCleanupBusy(true);
    try {
      setCleanupPreview(await bridge.previewQuarantineCleanup());
    } catch (cause) {
      setCleanupError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCleanupBusy(false);
    }
  };

  const handlePreviewAllCleanup = async () => {
    setCleanupError(null);
    setCleanupResult(null);
    setCleanupMode("all");
    setCleanupBusy(true);
    try {
      setCleanupPreview(await bridge.previewAllQuarantineCleanup());
    } catch (cause) {
      setCleanupError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCleanupBusy(false);
    }
  };

  const handlePurgeCleanup = async (phrase: string) => {
    setCleanupError(null);
    setCleanupBusy(true);
    try {
      const result =
        cleanupMode === "all"
          ? await bridge.purgeAllQuarantine(phrase)
          : await bridge.purgeExpiredQuarantine(phrase);
      setCleanupResult(result);
      setCleanupPreview(null);
      const [nextSummary, nextExecutions, nextVolumes] = await Promise.all([
        bridge.quarantineSummary().catch(() => null),
        bridge.listExecutions().catch(() => null),
        bridge.listVolumes().catch(() => null),
      ]);
      setQuarantineSummary(nextSummary);
      if (nextExecutions) {
        setHistoryExecutions(nextExecutions);
      }
      if (nextVolumes) {
        setVolumes(nextVolumes);
      }
    } catch (cause) {
      setCleanupError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCleanupBusy(false);
    }
  };

  const handleCloseCleanup = () => {
    setCleanupPreview(null);
    setCleanupError(null);
  };

  const handleProfileChange = async (profile: string) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setProfile(profile);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handleRuleToggle = async (presetID: string, ruleID: string, enabled: boolean) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setRuleEnabled(presetID, ruleID, enabled);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handlePackToggle = async (presetID: string, enabled: boolean) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setPackEnabled(presetID, enabled);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const handleRuleRisk = async (presetID: string, ruleID: string, risk: Risk) => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.setRuleRisk(presetID, ruleID, risk);
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const refreshWorkspaceData = async () => {
    const [nextInfo, nextPresets, nextPolicy] = await Promise.all([
      bridge.info(),
      bridge.listPresets(),
      bridge.getPolicySettings(),
    ]);
    setInfo(nextInfo);
    setPresets(nextPresets ?? []);
    setPolicySettings(nextPolicy);
  };

  const handlePresetImported = async () => {
    await refreshWorkspaceData();
    setPlan(null);
  };

  const handleResetRules = async () => {
    setPolicyError(null);
    setPolicyBusy(true);
    try {
      const next = await bridge.resetRuleOverrides();
      setPolicySettings(next);
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPolicyBusy(false);
    }
  };

  const t = useCallback(
    (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
      translate(theme.language, key, vars),
    [theme.language],
  );

  useEffect(() => {
    if (settingsOpen) {
      ensureTab({ id: "settings", kind: "settings" });
    }
  }, [settingsOpen, ensureTab]);

  // userShortcuts is memoised near theme state above.

  useEffect(() => {
    const onTabHotkeys = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
        return;
      }
      if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        goForward();
        return;
      }
      if (matchesShortcut(event, userShortcuts.toggleRail) && theme.uiMode === "power") {
        event.preventDefault();
        handleThemeChange({ ...theme, activityBarHidden: !theme.activityBarHidden });
        return;
      }
      if (matchesShortcut(event, userShortcuts.newScan)) {
        event.preventDefault();
        openScanTab({ preferNew: true, pushHistory: true });
        return;
      }
      if (matchesShortcut(event, userShortcuts.refresh)) {
        event.preventDefault();
        setReloadToken((v) => v + 1);
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === "w" && activeTabId !== "home") {
        event.preventDefault();
        closeWorkspaceTab(activeTabId);
        return;
      }
      if (lower === "l") {
        event.preventDefault();
        titlebarCmdInputRef.current?.focus();
        return;
      }
      if (event.key >= "1" && event.key <= "9") {
        const idx = Number(event.key) - 1;
        if (idx < openTabs.length) {
          event.preventDefault();
          selectWorkspaceTab(openTabs[idx].id);
        }
      }
    };
    window.addEventListener("keydown", onTabHotkeys);
    return () => window.removeEventListener("keydown", onTabHotkeys);
  }, [activeTabId, closeWorkspaceTab, goBack, goForward, openScanTab, openTabs, selectWorkspaceTab, theme, userShortcuts]);

  // Top-right ⋮ menu: strictly cross-page diagnostic/utility tools (zero overlap with Activity Bar or TitleBar).
  const options: MenuItem[] = [
    {
      id: "console",
      label: t("titlebar.console"),
      icon: MenuIcons.code,
      shortcut: userShortcuts.toggleConsole,
      onSelect: () => setConsoleOpen((open) => !open),
    },
    {
      id: "shortcuts",
      label: t("nav.shortcuts"),
      icon: MenuIcons.inspect,
      shortcut: "?",
      onSelect: () => setShortcutsOpen(true),
    },
    {
      id: "guide",
      label: t("guide.menuLabel"),
      icon: MenuIcons.scan,
      onSelect: () => {
        setGuideStep(0);
        setGuideOpen(true);
      },
    },
    {
      id: "data-folder",
      label: t("menu.openDataFolder"),
      icon: MenuIcons.folder,
      dividerBefore: true,
      onSelect: () => {
        void bridge.openDataFolder().catch((cause) => {
          setPolicyError(cause instanceof Error ? cause.message : String(cause));
        });
      },
    },
    {
      id: "about",
      label: t("nav.about"),
      icon: MenuIcons.info,
      dividerBefore: true,
      onSelect: () => setAboutOpen(true),
    },
  ];

  const navLabel = (id: SectionId) => {
    switch (id) {
      case "overview":
        return t("nav.overview");
      case "scan":
        return t("nav.scan");
      case "review":
        return t("nav.review");
      case "history":
        return t("nav.history");
      case "rules":
        return t("nav.rules");
      case "quarantine":
        return t("quarantine.title");
    }
  };

  const scanTabCount = openTabs.filter((tab) => tab.kind === "scan").length;
  const anyScanRunning = Object.values(runningScanTabs).some(Boolean);
  const hasActiveTasks = anyScanRunning || executionBusy || cleanupBusy;

  useEffect(() => {
    if (!hasActiveTasks) return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasActiveTasks]);

  useEffect(() => {
    void bridge
      .listScans()
      .then((scans) => setHistoryScans(scans ?? []))
      .catch(() => {});
  }, [reloadToken]);

  // Silent background update check on startup when online & enabled (never blocks offline use).
  useEffect(() => {
    let cancelled = false;
    void bridge
      .getUpdateSettings()
      .then((prefs) => {
        if (cancelled || !prefs?.autoCheck) return;
        return bridge.checkForUpdate(prefs.includePrereleases).then((res) => {
          if (!cancelled && res?.available) {
            setAvailableUpdate(res);
          }
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const interruptedScan = useMemo(() => {
    const latest = historyScans[0];
    if (!latest || latest.scanId === dismissedInterruptedId) return null;
    const errLower = (latest.error ?? "").toLowerCase();
    if (latest.status === "failed" && errLower.includes("interrupted")) {
      return latest;
    }
    return null;
  }, [historyScans, dismissedInterruptedId]);
  const chromeTabs: ChromeTab[] = openTabs.map((tab) => {
    switch (tab.kind) {
      case "overview":
        return { id: tab.id, label: t("nav.overview"), pinned: true };
      case "scan": {
        let label = t("nav.scan");
        if (scanTabCount > 1) {
          label = tab.scanId
            ? `${t("nav.scan")} #${tab.scanIndex ?? ""}`.trim()
            : t("action.newScan");
        }
        return { id: tab.id, label, icon: MenuIcons.scan, busy: !!runningScanTabs[tab.id] };
      }
      case "review":
        return { id: tab.id, label: t("nav.review"), icon: MenuIcons.shield };
      case "history":
        return { id: tab.id, label: t("nav.history"), icon: MenuIcons.history };
      case "rules":
        return { id: tab.id, label: t("nav.rules"), icon: MenuIcons.sliders };
      case "quarantine":
        return { id: tab.id, label: t("quarantine.title"), icon: MenuIcons.shield };
      case "settings":
        return { id: tab.id, label: t("nav.settings"), icon: MenuIcons.settings };
      case "storage":
        return {
          id: tab.id,
          label: tab.mountPoint && tab.mountPoint !== "drive"
            ? `${tab.mountPoint} ${t("storage.title")}`
            : t("storage.title"),
          icon: MenuIcons.drive,
        };
    }
  });
  // Task tabs: multi-instance sessions (Scan / Storage) live exclusively in the permanent Task Tab Strip.
  const taskTabs: ChromeTab[] = openTabs
    .filter((tab) => tab.kind === "scan" || tab.kind === "storage")
    .map((tab) => chromeTabs.find((ct) => ct.id === tab.id)!)
    .filter(Boolean);

  const activeBreadcrumb = settingsOpen
    ? t("nav.settings")
    : storageOpen
      ? `${storageMount || volumes[0]?.mountPoint || ""} ${t("storage.title")}`.trim()
      : section === "overview"
        ? t("nav.overview")
        : section === "rules" && theme.language === "en-GB"
          ? "Regelwerk rules"
          : navLabel(section);

  const guideSteps = useMemo(() => {
    if (theme.uiMode === "everyday") {
      return [
        { title: t("guide.everyday.step1.title"), desc: t("guide.everyday.step1.desc"), icon: MenuIcons.drive },
        { title: t("guide.everyday.step2.title"), desc: t("guide.everyday.step2.desc"), icon: MenuIcons.scan },
        { title: t("guide.everyday.step3.title"), desc: t("guide.everyday.step3.desc"), icon: MenuIcons.settings },
      ];
    }
    return [
      { title: t("guide.power.step1.title"), desc: t("guide.power.step1.desc"), icon: MenuIcons.drive },
      { title: t("guide.power.step2.title"), desc: t("guide.power.step2.desc"), icon: MenuIcons.scan },
      { title: t("guide.power.step3.title"), desc: t("guide.power.step3.desc"), icon: MenuIcons.sidebar },
    ];
  }, [theme.uiMode, t]);

  const completeOnboarding = useCallback(() => {
    handleThemeChange({ ...theme, uiMode: onboardingChoice, modeChosen: true });
    setGuideStep(0);
    setGuideOpen(true);
  }, [handleThemeChange, onboardingChoice, theme]);

  const quarantineBadge =
    policySettings?.executionStrategy !== "recycle-bin" &&
    quarantineSummary &&
    quarantineSummary.items > 0
      ? formatBytes(quarantineSummary.bytes)
      : null;

  return (
    <I18nProvider
      locale={theme.language}
      onLocaleChange={(language) => handleThemeChange({ ...theme, language })}
    >
      <div className="wallpaper-layer" aria-hidden="true" />
      <div className="wallpaper-scrim" aria-hidden="true" />
      <div className="window-shell">
        <TitleBar
          uiMode={theme.uiMode}
          brandMark={<KustosBrandMark />}
          homeLabel={t("nav.overview")}
          onGoHome={() => selectWorkspaceTab("home")}
          tabs={chromeTabs}
          activeTabId={activeTabId}
          onSelectTab={selectWorkspaceTab}
          onCloseTab={closeWorkspaceTab}
          breadcrumb={activeBreadcrumb}
          canGoBack={settingsOpen || storageOpen || backStack.length > 0}
          onBack={goBack}
          canGoForward={forwardStack.length > 0}
          onForward={goForward}
          onRefresh={() => setReloadToken((value) => value + 1)}
          refreshLabel={t("action.refresh")}
          activityBarHidden={theme.activityBarHidden}
          onToggleActivityBar={() =>
            handleThemeChange({ ...theme, activityBarHidden: !theme.activityBarHidden })
          }
          sidebarToggleLabel={t("titlebar.toggleSidebar")}
          consoleOpen={consoleOpen}
          consoleLabel={t("titlebar.searchPlaceholder")}
          commandPlaceholder={t("titlebar.cmdPlaceholder")}
          commandInputRef={titlebarCmdInputRef}
          commands={paletteCommands}
          onRunCommand={(line) => {
            runConsoleCommand(line, "vimbar");
          }}
          onToggleConsole={() => setConsoleOpen((open) => !open)}
          quarantineBadge={quarantineBadge}
          quarantineTitle={t("quarantine.title")}
          onOpenQuarantine={() => navigate("quarantine", true)}
          onOpenSettings={() => {
            if (settingsOpen) {
              setSettingsOpen(false);
            } else {
              openSettingsTab(availableUpdate?.available ? "updates" : "appearance");
            }
          }}
          settingsLabel={t("nav.settings")}
          settingsActive={settingsOpen}
          hasUpdateBadge={!!availableUpdate?.available}
          updatePillLabel={
            availableUpdate?.available
              ? t("updates.pillAvailable", { version: availableUpdate.latestVersion })
              : undefined
          }
          updatePillTooltip={
            availableUpdate?.available
              ? t("updates.pillTooltip", { version: availableUpdate.latestVersion })
              : undefined
          }
          onClickUpdatePill={() => openSettingsTab("updates")}
          isDark={theme.mode === "dark"}
          themeLabel={t("titlebar.toggleTheme")}
          onToggleTheme={() =>
            handleThemeChange({
              ...theme,
              mode: theme.mode === "dark" ? "light" : "dark",
            })
          }
          onRequestClose={() => {
            if (hasActiveTasks && !window.confirm(t("guard.closeActiveTasks"))) {
              return;
            }
            void windowControls.close();
          }}
          options={options}
        />
        <div className={`app-shell app-shell--full${consoleOpen ? " has-console" : ""}`}>
          {theme.uiMode === "power" && !theme.activityBarHidden ? (
            <nav className="activity-bar" aria-label={t("activity.ariaLabel")}>
              <div className="activity-bar__group">
                <button
                  type="button"
                  className={`activity-bar__btn${!settingsOpen && !storageOpen && section === "rules" ? " is-active" : ""}`}
                  aria-label={t("nav.rules")}
                  title={t("nav.rules")}
                  onClick={() => navigate("rules", true)}
                >
                  {MenuIcons.sliders}
                </button>
                <button
                  type="button"
                  className={`activity-bar__btn${!settingsOpen && !storageOpen && section === "history" ? " is-active" : ""}`}
                  aria-label={t("nav.history")}
                  title={t("nav.history")}
                  onClick={() => navigate("history", true)}
                >
                  {MenuIcons.history}
                </button>
                <button
                  type="button"
                  className={`activity-bar__btn${!settingsOpen && !storageOpen && section === "quarantine" ? " is-active" : ""}`}
                  aria-label={t("quarantine.title")}
                  title={quarantineBadge ? `${t("quarantine.title")} · ${quarantineBadge}` : t("quarantine.title")}
                  onClick={() => navigate("quarantine", true)}
                >
                  {MenuIcons.shield}
                  {quarantineBadge ? <span className="activity-bar__dot" aria-hidden="true" /> : null}
                </button>
              </div>
            </nav>
          ) : null}
          <div className="workspace-column">
            {theme.uiMode === "power" ? (
              <nav
                className="workbench-tabstrip"
                aria-label="Main navigation"
                onWheel={(event) => {
                  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
                    event.currentTarget.scrollLeft += event.deltaY;
                  }
                }}
              >
                {taskTabs.map((tab) => {
                  const active = tab.id === activeTabId;
                  return (
                    <div
                      key={tab.id}
                      data-tab-id={tab.id}
                      className={`workbench-tab${active ? " is-active" : ""}${draggingTabId === tab.id ? " is-dragging" : ""}`}
                      onPointerDown={(event) => {
                        if (event.button === 1) {
                          event.preventDefault();
                          closeWorkspaceTab(tab.id);
                          return;
                        }
                        if (event.button !== 0 || (event.target as HTMLElement).closest(".chrome-tab__close")) {
                          return;
                        }
                        const startX = event.clientX;
                        let dragging = false;
                        const onMove = (ev: PointerEvent) => {
                          if (!dragging && Math.abs(ev.clientX - startX) >= 6) {
                            dragging = true;
                            setDraggingTabId(tab.id);
                          }
                          if (!dragging) return;
                          const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-tab-id]");
                          const overId = el?.dataset.tabId;
                          if (overId && overId !== tab.id) {
                            reorderWorkspaceTabs(tab.id, overId);
                          }
                        };
                        const onUp = () => {
                          window.removeEventListener("pointermove", onMove);
                          window.removeEventListener("pointerup", onUp);
                          window.removeEventListener("pointercancel", onUp);
                          setDraggingTabId(null);
                        };
                        window.addEventListener("pointermove", onMove);
                        window.addEventListener("pointerup", onUp);
                        window.addEventListener("pointercancel", onUp);
                      }}
                    >
                      <button
                        type="button"
                        className="workbench-tab__btn"
                        aria-current={active ? "page" : undefined}
                        title={tab.label}
                        onClick={() => selectWorkspaceTab(tab.id)}
                      >
                        {tab.busy ? (
                          <span className="scan-spinner chrome-tab__spinner" aria-hidden="true" />
                        ) : tab.icon ? (
                          <span className="chrome-tab__icon" aria-hidden="true">
                            {tab.icon}
                          </span>
                        ) : null}
                        <span className="chrome-tab__label">{tab.label}</span>
                      </button>
                      <button
                        type="button"
                        className="chrome-tab__close"
                        aria-label={`Close ${tab.label}`}
                        title={`Close ${tab.label} (Ctrl+W)`}
                        onClick={(event) => {
                          event.stopPropagation();
                          closeWorkspaceTab(tab.id);
                        }}
                      >
                        <svg viewBox="0 0 12 12" aria-hidden="true">
                          <path d="m3 3 6 6M9 3 3 9" />
                        </svg>
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="workbench-tab-add"
                  title={`${t("action.cleanupScan")} (Ctrl+T)`}
                  onClick={() => openScanTab({ preferNew: true, pushHistory: true })}
                >
                  <span aria-hidden="true">+</span>
                  <span>{t("action.cleanupScan")}</span>
                </button>
              </nav>
            ) : null}
            <main
              className={`main${activePane === "main" ? " is-pane-active" : ""}${!settingsOpen && !storageOpen && section === "overview" ? " main--canvas" : ""}${!settingsOpen && !storageOpen && (section === "scan" || section === "review" || section === "history") ? " main--locked" : ""}${storageOpen ? " main--storage" : ""}`}
              onMouseDown={() => setActivePane("main")}
            >
            {!settingsOpen && !storageOpen ? (
              <h1 className="sr-only">{activeBreadcrumb}</h1>
            ) : null}

        <div className="content">
          {loading && (
            <section className="card empty-card">
              <p className="eyebrow">{t("app.connecting")}</p>
              <h2>{t("app.loadingTitle")}</h2>
              <p className="muted">{t("app.loadingDesc")}</p>
            </section>
          )}

          {!loading && error && (
            <section className="card empty-card" role="alert">
              <p className="eyebrow">{t("app.backendUnavailable")}</p>
              <h2>{t("app.backendUnavailableTitle")}</h2>
              <p className="muted">{error}</p>
            </section>
          )}

          {!loading && !error && info && interruptedScan && !settingsOpen && !storageOpen && section === "overview" ? (
            <div className="recovery-banner" role="status">
              <div className="recovery-banner__copy">
                <strong>{t("recovery.interruptedTitle")}</strong>
                <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.8rem" }}>
                  {t("recovery.interruptedDesc", { count: interruptedScan.total })}
                </p>
              </div>
              <div className="recovery-banner__actions">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setDismissedInterruptedId(interruptedScan.scanId);
                    openScanTab({ scanId: interruptedScan.scanId, pushHistory: true });
                  }}
                >
                  {t("recovery.inspect")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setDismissedInterruptedId(interruptedScan.scanId);
                    openScanTab({ preferNew: true, pushHistory: true });
                  }}
                >
                  {t("recovery.rescan")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDismissedInterruptedId(interruptedScan.scanId)}
                >
                  {t("recovery.dismiss")}
                </Button>
              </div>
            </div>
          ) : null}

          {!loading && !error && info && (storageMounted || storageOpen) && (
            <div className="storage-keepalive-wrap" hidden={!storageOpen}>
              <StorageAnalysisWindow
                open={storageMounted || storageOpen}
                visible={storageOpen}
                embedded
                uiMode={theme.uiMode}
                volumes={volumes}
                initialMountPoint={storageMount}
                initialTab={storageTab}
                reloadToken={reloadToken}
                onMountPointChange={(nextMount) => {
                  const prevMount = storageMount || volumes[0]?.mountPoint || "drive";
                  const prevTabId = `storage:${prevMount}`;
                  const nextTabId = `storage:${nextMount}`;
                  setStorageMount(nextMount);
                  setOpenTabs((prev) => {
                    const alreadyHasTarget = prev.some((t) => t.id === nextTabId);
                    if (alreadyHasTarget) {
                      return prev;
                    }
                    return prev.map((t) =>
                      t.id === prevTabId
                        ? { ...t, id: nextTabId, mountPoint: nextMount }
                        : t,
                    );
                  });
                }}
                onTabChange={(nextTab) => setStorageTab(nextTab)}
                onClose={() => closeWorkspaceTab(activeTabId)}
                onScanFolder={handleScanFolder}
                onCreateRuleForFolder={handleCreateRuleForFolder}
                onCreateRuleForFile={handleCreateRuleForFile}
              />
            </div>
          )}

          {!loading && !error && info && !storageOpen && (
            <>
              {section === "overview" && (
                <OverviewPage
                  info={info}
                  presets={presets}
                  policy={policySettings}
                  quarantineSummary={quarantineSummary}
                  volumes={volumes}
                  systemGiants={systemGiants}
                  recentScans={recentScans.length > 0 ? recentScans : historyScans}
                  plan={plan}
                  executionStrategy={policySettings?.executionStrategy}
                  onOpenScan={() => {
                    if (theme.uiMode === "everyday") {
                      const seq = scanTabSeqRef.current++;
                      const id = `scan:${seq}`;
                      setSettingsOpen(false);
                      setStorageOpen(false);
                      setOpenTabs((prev) => [...prev, { id, kind: "scan", scanId: null, scanIndex: seq }]);
                      setActiveScanTabId(id);
                      setAutoSmartCleanTabId(id);
                      setScanId(null);
                      setBackStack((prev) => [...prev, section]);
                      setSection("scan");
                    } else {
                      navigate("scan", true);
                    }
                  }}
                  onOpenHistory={() => navigate("history", true)}
                  onOpenHistoryScan={handleOpenHistoryScan}
                  onOpenReview={() => navigate("review", true)}
                  onOpenRules={() => navigate("rules", true)}
                  onOpenQuarantine={() => navigate("quarantine", true)}
                  onOpenSettingsExecution={() => openSettingsTab("execution")}
                  onOpenStorageAnalysis={openStorageAnalysis}
                  uiMode={theme.uiMode}
                />
              )}
              {openTabs
                .filter((tab) => tab.kind === "scan")
                .map((tab) => {
                  const isActiveScan = section === "scan" && tab.id === activeScanTabId;
                  return (
                    <div key={tab.id} className="scan-tab-panel" hidden={!isActiveScan}>
                      <ScanPage
                        presets={presets}
                        policyRules={policySettings?.rules}
                        initialScanId={tab.scanId ?? null}
                        defaultPresetIds={policySettings?.defaultPresetIds}
                        active={isActiveScan && !settingsOpen && !storageOpen}
                        uiMode={theme.uiMode}
                        autoSmartClean={theme.uiMode === "everyday" && autoSmartCleanTabId === tab.id}
                        reloadToken={reloadToken}
                        safeCleanupMode={theme.safeCleanupMode}
                        systemGiants={systemGiants}
                        dockLayout={theme.dockLayout}
                        onDockLayoutChange={(nextJson) =>
                          handleThemeChange({ ...theme, dockLayout: nextJson })
                        }
                        onAfterQuickClean={() => {
                          void Promise.all([
                            bridge.listVolumes().catch(() => null),
                            bridge.quarantineSummary().catch(() => null),
                          ]).then(([nextVols, nextQ]) => {
                            if (nextVols) setVolumes(nextVols);
                            setQuarantineSummary(nextQ);
                          });
                        }}
                        onScanStarted={(nextId) => bindScanTab(tab.id, nextId)}
                        onBusyChange={(busy) =>
                          setRunningScanTabs((prev) =>
                            prev[tab.id] === busy ? prev : { ...prev, [tab.id]: busy },
                          )
                        }
                        onNewScanTab={() => openScanTab({ preferNew: true, pushHistory: true })}
                        onOpenRules={() => navigate("rules", true)}
                        onPlanBuilt={(nextPlan) => {
                          setPlan(nextPlan);
                          navigate("review", true);
                        }}
                      />
                    </div>
                  );
                })}
              {section === "review" && (
                <ReviewPage
                  plan={plan}
                  uiMode={theme.uiMode}
                  executionStrategy={policySettings?.executionStrategy}
                  elevated={info.elevated}
                  onOpenScan={() => {
                    if (theme.uiMode === "everyday") {
                      const seq = scanTabSeqRef.current++;
                      const id = `scan:${seq}`;
                      setSettingsOpen(false);
                      setStorageOpen(false);
                      setOpenTabs((prev) => [...prev, { id, kind: "scan", scanId: null, scanIndex: seq }]);
                      setActiveScanTabId(id);
                      setAutoSmartCleanTabId(id);
                      setScanId(null);
                      setBackStack((prev) => [...prev, section]);
                      setSection("scan");
                    } else {
                      navigate("scan", true);
                    }
                  }}
                  onOpenHistory={() => navigate("history", true)}
                  onDiscardPlan={handleDiscardPlan}
                />
              )}
              {section === "history" && (
                <HistoryPage
                  scans={historyScans}
                  plans={historyPlans}
                  executions={historyExecutions}
                  execution={executionDetail}
                  executionBusy={executionBusy}
                  executionError={executionError}
                  error={historyError}
                  onOpenScan={handleOpenHistoryScan}
                  onDeleteScan={handleDeleteHistoryScan}
                  onOpenPlan={handleOpenHistoryPlan}
                  onDiscardPlan={handleDiscardPlan}
                  onOpenExecution={handleOpenExecution}
                  onCloseExecution={handleCloseExecution}
                  onUndoExecution={handleUndoExecution}
                  onUndoExecutionItem={handleUndoExecutionItem}
                />
              )}
              {section === "rules" && (
                <RulesPage
                  presets={presets}
                  policy={policySettings}
                  busy={policyBusy}
                  error={policyError}
                  onRuleToggle={handleRuleToggle}
                  onRuleRisk={handleRuleRisk}
                  onPackToggle={handlePackToggle}
                  onResetRules={handleResetRules}
                  onPresetImported={handlePresetImported}
                />
              )}
              {section === "quarantine" && (
                <QuarantinePage
                  summary={quarantineSummary}
                  policy={policySettings}
                  executions={historyExecutions}
                  busy={executionBusy}
                  cleanupPreview={cleanupPreview}
                  cleanupMode={cleanupMode}
                  cleanupResult={cleanupResult}
                  cleanupBusy={cleanupBusy}
                  cleanupError={cleanupError}
                  onPreviewExpired={handlePreviewCleanup}
                  onPreviewAll={handlePreviewAllCleanup}
                  onCloseCleanup={handleCloseCleanup}
                  onPurgeCleanup={handlePurgeCleanup}
                  onOpenExecution={(id) => {
                    navigate("history", true);
                    void handleOpenExecution(id);
                  }}
                  onUndoExecution={handleUndoExecution}
                  onOpenSettingsExecution={() => openSettingsTab("execution")}
                />
              )}
            </>
          )}
            </div>
          </main>
          </div>
          <CommandConsole
            open={consoleOpen}
            active={activePane === "console"}
            commands={paletteCommands}
            logs={consoleLogs}
            history={commandHistory}
            onActivate={() => setActivePane("console")}
            onExecute={(line) => runConsoleCommand(line, "console")}
            onClearLogs={() => setConsoleLogs([])}
            onClose={() => setConsoleOpen(false)}
          />
        </div>
        <VimCommandBar
          open={vimBarOpen}
          prefix={vimBarPrefix}
          commands={paletteCommands}
          history={commandHistory}
          statusMessage={vimStatus}
          pendingChord={pendingChord}
          onExecute={(line) => runConsoleCommand(line, "vimbar")}
          onClose={() => setVimBarOpen(false)}
        />
      </div>

      <ShortcutsHelpDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <Dialog
        open={!loading && !error && info !== null && !theme.modeChosen}
        onOpenChange={(open) => {
          if (!open) {
            completeOnboarding();
          }
        }}
        title={t("onboarding.title")}
        description={t("onboarding.subtitle")}
        footer={
          <Button variant="primary" onClick={completeOnboarding}>
            {t("onboarding.enter")}
          </Button>
        }
      >
        <div className="onboarding-prefs">
          <div className="onboarding-pref-row">
            <span className="onboarding-pref-label">{t("onboarding.language")}</span>
            <div className="onboarding-pref-pills" role="group" aria-label={t("onboarding.language")}>
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`onboarding-pill${theme.language === opt.id ? " is-active" : ""}`}
                  aria-pressed={theme.language === opt.id}
                  onClick={() => handleThemeChange({ ...theme, language: opt.id })}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>
          </div>
          <div className="onboarding-pref-row">
            <span className="onboarding-pref-label">{t("onboarding.theme")}</span>
            <div className="onboarding-pref-pills" role="group" aria-label={t("onboarding.theme")}>
              {(["light", "dark"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`onboarding-pill${theme.mode === m ? " is-active" : ""}`}
                  aria-pressed={theme.mode === m}
                  onClick={() => handleThemeChange({ ...theme, mode: m })}
                >
                  {m === "light" ? t("settings.theme.light") : t("settings.theme.dark")}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mode-picker-grid">
          <button
            type="button"
            className={`mode-picker-card${onboardingChoice === "everyday" ? " is-selected" : ""}`}
            onClick={() => setOnboardingChoice("everyday")}
          >
            <strong>{t("settings.workspaceMode.everyday")}</strong>
            <p className="muted">{t("onboarding.everydayDesc")}</p>
          </button>
          <button
            type="button"
            className={`mode-picker-card${onboardingChoice === "power" ? " is-selected" : ""}`}
            onClick={() => setOnboardingChoice("power")}
          >
            <strong>{t("settings.workspaceMode.power")}</strong>
            <p className="muted">{t("onboarding.powerDesc")}</p>
          </button>
        </div>
      </Dialog>

      <Dialog
        open={guideOpen && !loading && !error && info !== null && theme.modeChosen}
        onOpenChange={setGuideOpen}
        draggable
        floating
        title={t("guide.title")}
        description={t("guide.stepOf", { step: guideStep + 1, total: guideSteps.length })}
        footer={
          <div className="guide-footer">
            <Button variant="ghost" size="sm" onClick={() => setGuideOpen(false)}>
              {t("guide.skip")}
            </Button>
            <div className="guide-footer__nav">
              {guideStep > 0 ? (
                <Button size="sm" onClick={() => setGuideStep((s) => Math.max(0, s - 1))}>
                  {t("guide.back")}
                </Button>
              ) : null}
              {guideStep < guideSteps.length - 1 ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setGuideStep((s) => Math.min(guideSteps.length - 1, s + 1))}
                >
                  {t("guide.next")}
                </Button>
              ) : (
                <Button variant="primary" size="sm" onClick={() => setGuideOpen(false)}>
                  {t("guide.done")}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="guide-stage">
          <div className="guide-step-card">
            <span className="guide-step-card__icon" aria-hidden="true">
              {guideSteps[guideStep]?.icon}
            </span>
            <div className="guide-step-card__body">
              <strong>{guideSteps[guideStep]?.title}</strong>
              <p className="muted">{guideSteps[guideStep]?.desc}</p>
            </div>
          </div>
          <div className="guide-dots" aria-hidden="true">
            {guideSteps.map((_, idx) => (
              <span
                key={idx}
                className={`guide-dot${idx === guideStep ? " is-active" : ""}`}
              />
            ))}
          </div>
        </div>
      </Dialog>

      <Dialog
        open={settingsOpen && !loading && !error && info !== null}
        onOpenChange={(open) => {
          if (!open) setSettingsOpen(false);
        }}
        size="lg"
        draggable
        floating
        className="k-dialog--settings"
        title={t("nav.settings")}
      >
        {info ? (
          <SettingsPage
            info={info}
            policy={policySettings}
            onlineStatus={onlineStatus}
            theme={theme}
            initialTab={settingsTab}
            initialUpdateCheck={availableUpdate}
            onUpdateFound={setAvailableUpdate}
            onThemeChange={handleThemeChange}
            busy={policyBusy}
            error={policyError}
            cleanupPreview={cleanupPreview}
            cleanupResult={cleanupResult}
            cleanupBusy={cleanupBusy}
            cleanupError={cleanupError}
            onProfileChange={handleProfileChange}
            onConfirmationLevelChange={handleConfirmationLevelChange}
            onExecutionStrategyChange={handleExecutionStrategyChange}
            onRetentionChange={handleRetentionChange}
            onPreviewCleanup={handlePreviewCleanup}
            onPreviewAllCleanup={handlePreviewAllCleanup}
            cleanupMode={cleanupMode}
            onCloseCleanup={handleCloseCleanup}
            onPurgeCleanup={handlePurgeCleanup}
            onScopeChange={handleScopeChange}
            quarantineSummary={quarantineSummary}
            onExportProfile={handleExportProfile}
            onImportProfile={handleImportProfile}
            profileBundleBusy={profileBundleBusy}
            profileBundleNotice={profileBundleNotice}
            profileBundleError={profileBundleError}
            onClose={() => setSettingsOpen(false)}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={aboutOpen}
        onOpenChange={setAboutOpen}
        draggable
        floating
        title={t("about.title")}
        description={t("about.description")}
        footer={<Button onClick={() => setAboutOpen(false)}>{t("action.close")}</Button>}
      >
        <dl className="detail-list">
          <div>
            <dt>{t("about.version")}</dt>
            <dd>{info?.version ?? "—"}</dd>
          </div>
          <div>
            <dt>{t("about.ruleSystem")}</dt>
            <dd>{info?.ruleSystem ?? "Regelwerk"}</dd>
          </div>
          <div>
            <dt>{t("about.platform")}</dt>
            <dd>{info ? `${info.os}/${info.arch}` : "—"}</dd>
          </div>
          <div>
            <dt>{t("about.execution")}</dt>
            <dd>{t("about.executionDesc")}</dd>
          </div>
          <div>
            <dt>{t("about.data")}</dt>
            <dd>{t("about.dataDesc")}</dd>
          </div>
        </dl>
      </Dialog>
    </I18nProvider>
  );
}
