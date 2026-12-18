import { useEffect, useState } from "react";
import { Button, Dialog } from "../components/ui";
import { bridge, type Info, type Plan, type PresetSummary } from "../lib/bridge";
import TitleBar from "./TitleBar";
import OverviewPage from "../features/overview/OverviewPage";
import ScanPage from "../features/scan/ScanPage";
import ReviewPage from "../features/review/ReviewPage";
import HistoryPage from "../features/history/HistoryPage";
import RulesPage from "../features/rules/RulesPage";
import CommunityPage from "../features/community/CommunityPage";
import SettingsPage from "../features/settings/SettingsPage";

type SectionId = "overview" | "scan" | "review" | "history" | "rules" | "community" | "settings";

const navSections: { id: SectionId; label: string; index: string }[] = [
  { id: "overview", label: "Overview", index: "01" },
  { id: "history", label: "History", index: "02" },
  { id: "rules", label: "Regelwerk", index: "03" },
  { id: "community", label: "Community", index: "04" },
];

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
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [backStack, setBackStack] = useState<SectionId[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    async function load() {
      try {
        const [nextInfo, nextPresets] = await Promise.all([bridge.info(), bridge.listPresets()]);
        if (!cancelled) {
          setInfo(nextInfo);
          setPresets(nextPresets ?? []);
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

  const isTask = section === "scan" || section === "review";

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
            <nav className="nav" aria-label="Main navigation">
          {navSections.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`nav-button${section === entry.id ? " is-active" : ""}`}
              aria-current={section === entry.id ? "page" : undefined}
              onClick={() => navigate(entry.id)}
            >
              <span className="nav-index">{entry.index}</span>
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
                  onScanStarted={setScanId}
                  onPlanBuilt={(nextPlan) => {
                    setPlan(nextPlan);
                    navigate("review", true);
                  }}
                />
              )}
              {section === "review" && (
                <ReviewPage plan={plan} onOpenScan={() => navigate("scan", true)} />
              )}
              {section === "history" && <HistoryPage />}
              {section === "rules" && <RulesPage presets={presets} />}
              {section === "community" && <CommunityPage />}
              {section === "settings" && <SettingsPage info={info} />}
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
            <dd>Read-only in this build; plan execution is not available.</dd>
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
