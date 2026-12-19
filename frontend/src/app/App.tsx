import { useEffect, useState } from "react";
import { Button, Dialog } from "../components/ui";
import {
  bridge,
  Risk,
  type ExecutionDetail,
  type ExecutionSummary,
  type Info,
  type Plan,
  type PlanListEntry,
  type PolicySettings,
  type PresetSummary,
  type QuarantineCleanupPreview,
  type QuarantineCleanupResult,
  type ScanListEntry,
} from "../lib/bridge";
import TitleBar from "./TitleBar";
import OverviewPage from "../features/overview/OverviewPage";
import ScanPage from "../features/scan/ScanPage";
import ReviewPage from "../features/review/ReviewPage";
import HistoryPage from "../features/history/HistoryPage";
import RulesPage from "../features/rules/RulesPage";
import CommunityPage from "../features/community/CommunityPage";
import SettingsPage from "../features/settings/SettingsPage";

type SectionId = "overview" | "scan" | "review" | "history" | "rules" | "community" | "settings";

const navSections: { id: SectionId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "history", label: "History" },
  { id: "rules", label: "Regelwerk" },
  { id: "community", label: "Community" },
];

function NavIcon({ id }: { id: SectionId }) {
  if (id === "history") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" />
        <path d="M8 4.6V8l2.4 1.5" />
      </svg>
    );
  }
  if (id === "rules") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 5h4M10.5 5h3M2.5 11h2M7 11h6.5" />
        <circle cx="8.5" cy="5" r="1.5" />
        <circle cx="5" cy="11" r="1.5" />
      </svg>
    );
  }
  if (id === "community") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="6" cy="6" r="2.2" />
        <path d="M2.5 13c.2-2.2 1.7-3.4 3.5-3.4s3.3 1.2 3.5 3.4" />
        <path d="M10.1 5.2a2 2 0 0 1 0 3.5M11.2 10.2c1.6.4 2.6 1.4 2.8 2.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </svg>
  );
}

const pageMeta: Record<SectionId, { label: string; index: string }> = {
  overview: { label: "Overview", index: "01" },
  scan: { label: "Scan", index: "Task 1" },
  review: { label: "Review", index: "Task 2" },
  history: { label: "History", index: "02" },
  rules: { label: "Regelwerk", index: "03" },
  community: { label: "Community", index: "04" },
  settings: { label: "Settings", index: "Options" },
};

export default function App() {
  const [section, setSection] = useState<SectionId>("overview");
  const [info, setInfo] = useState<Info | null>(null);
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [policySettings, setPolicySettings] = useState<PolicySettings | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState<QuarantineCleanupPreview | null>(null);
  const [cleanupResult, setCleanupResult] = useState<QuarantineCleanupResult | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [historyScans, setHistoryScans] = useState<ScanListEntry[]>([]);
  const [historyPlans, setHistoryPlans] = useState<PlanListEntry[]>([]);
  const [historyExecutions, setHistoryExecutions] = useState<ExecutionSummary[]>([]);
  const [executionDetail, setExecutionDetail] = useState<ExecutionDetail | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionBusy, setExecutionBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [backStack, setBackStack] = useState<SectionId[]>([]);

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
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const sectionMeta = pageMeta[section];

  const navigate = (next: SectionId, pushHistory = false) => {
    if (next === section) {
      return;
    }
    if (pushHistory) {
      setBackStack((previous) => [...previous, section]);
    } else {
      setBackStack([]);
    }
    setSection(next);
  };

  const goBack = () => {
    if (backStack.length === 0) {
      return;
    }
    const previous = backStack[backStack.length - 1];
    setBackStack(backStack.slice(0, -1));
    setSection(previous);
  };

  useEffect(() => {
    if (section !== "history" || loading) {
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

  const isTask = section === "scan" || section === "review";

  const handleOpenHistoryScan = (scanID: string) => {
    setScanId(scanID);
    navigate("scan", true);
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
    setCleanupBusy(true);
    try {
      setCleanupPreview(await bridge.previewQuarantineCleanup());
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
      const result = await bridge.purgeExpiredQuarantine(phrase);
      setCleanupResult(result);
      setCleanupPreview(null);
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

  const options = [
    { id: "settings", label: "Settings", onSelect: () => navigate("settings", true) },
    { id: "reload", label: "Reload workspace data", onSelect: () => setReloadToken((value) => value + 1) },
    { id: "about", label: "About Kustos", onSelect: () => setAboutOpen(true) },
  ];

  return (
    <>
      <div className="window-shell">
        <TitleBar options={options} />
        <div className="app-shell">
          <aside className="sidebar">
            <div className="sidebar-brand" aria-label="Kustos">
              <span className="sidebar-brand__mark" aria-hidden="true">K</span>
              <span className="sidebar-brand__text">
                <span className="sidebar-brand__name">Kustos</span>
                <span className="sidebar-brand__sub">Regelwerk</span>
              </span>
            </div>

            <nav className="nav" aria-label="Main navigation">
          {navSections.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`nav-button${section === entry.id ? " is-active" : ""}`}
              aria-current={section === entry.id ? "page" : undefined}
              onClick={() => navigate(entry.id)}
            >
              <span className="nav-icon"><NavIcon id={entry.id} /></span>
              <span>{entry.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
              <span className="status-dot" aria-hidden="true" />
              <span>Local only</span>
              <span className="sidebar-version">{info ? `v${info.version}` : "loading"}</span>
            </div>
          </aside>

          <main className="main">
        <header className="topbar">
          <div className="topbar-heading">
            <button
              type="button"
              className="page-back"
              aria-label="Back"
              title={backStack.length === 0 ? "No previous page" : "Back"}
              disabled={backStack.length === 0}
              onClick={goBack}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10 3 5 8l5 5" />
              </svg>
            </button>
            <div>
              <p className="eyebrow">{sectionMeta.index} / Kustos</p>
              <h1>{sectionMeta.label === "Regelwerk" ? "Regelwerk rules" : sectionMeta.label}</h1>
            </div>
          </div>
          <div className="topbar-meta">
            {isTask ? <span className="pill">Task</span> : null}
            <span className="pill">Preview build</span>
            <span className="topbar-version">{info ? `${info.os}/${info.arch}` : "—"}</span>
          </div>
        </header>

        <div className="content">
          {loading && (
            <section className="card empty-card">
              <p className="eyebrow">Connecting</p>
              <h2>Loading Kustos…</h2>
              <p className="muted">Reading the embedded Regelwerk presets.</p>
            </section>
          )}

          {!loading && error && (
            <section className="card empty-card" role="alert">
              <p className="eyebrow">Backend unavailable</p>
              <h2>Kustos could not reach its Go service.</h2>
              <p className="muted">{error}</p>
            </section>
          )}

          {!loading && !error && info && (
            <>
              {section === "overview" && (
                <OverviewPage
                  info={info}
                  presets={presets}
                  plan={plan}
                  onOpenScan={() => navigate("scan", true)}
                  onOpenReview={() => navigate("review", true)}
                  onOpenRules={() => navigate("rules", true)}
                />
              )}
              {section === "scan" && (
                <ScanPage
                  presets={presets}
                  initialScanId={scanId}
                  defaultPresetIds={policySettings?.defaultPresetIds}
                  onScanStarted={setScanId}
                  onPlanBuilt={(nextPlan) => {
                    setPlan(nextPlan);
                    navigate("review", true);
                  }}
                />
              )}
              {section === "review" && (
                <ReviewPage
                  plan={plan}
                  executionStrategy={policySettings?.executionStrategy}
                  elevated={info.elevated}
                  onOpenScan={() => navigate("scan", true)}
                  onOpenHistory={() => navigate("history", true)}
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
                  onOpenPlan={handleOpenHistoryPlan}
                  onOpenExecution={handleOpenExecution}
                  onCloseExecution={handleCloseExecution}
                  onUndoExecution={handleUndoExecution}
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
                />
              )}
              {section === "community" && <CommunityPage onImported={handlePresetImported} />}
              {section === "settings" && (
                <SettingsPage
                  info={info}
                  policy={policySettings}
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
                  onCloseCleanup={handleCloseCleanup}
                  onPurgeCleanup={handlePurgeCleanup}
                  onScopeChange={handleScopeChange}
                />
              )}
            </>
          )}
            </div>
          </main>
        </div>
      </div>

      <Dialog
        open={aboutOpen}
        onOpenChange={setAboutOpen}
        title="About Kustos"
        description="A local-only custodian for this Windows user."
        footer={<Button onClick={() => setAboutOpen(false)}>Close</Button>}
      >
        <dl className="detail-list">
          <div>
            <dt>Version</dt>
            <dd>{info?.version ?? "—"}</dd>
          </div>
          <div>
            <dt>Rule system</dt>
            <dd>{info?.ruleSystem ?? "Regelwerk"}</dd>
          </div>
          <div>
            <dt>Platform</dt>
            <dd>{info ? `${info.os}/${info.arch}` : "—"}</dd>
          </div>
          <div>
            <dt>Execution</dt>
            <dd>Confirmed plans can use Kustos quarantine or the Windows Recycle Bin. Kustos can restore only quarantine items; permanent deletion is not available.</dd>
          </div>
          <div>
            <dt>Data</dt>
            <dd>Local only. No telemetry or network access is used by this build.</dd>
          </div>
        </dl>
      </Dialog>
    </>
  );
}
