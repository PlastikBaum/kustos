import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exportScanCandidatesCSV, exportScanCandidatesJSON } from "../../lib/export";
import { computeDynamicEta, formatEtaText, recordTaskDuration } from "../../lib/eta";
import {
  translatePresetName,
  translateRisk,
  translateRuleName,
  useI18n,
} from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ContextMenu,
  Dialog,
  DockWorkbench,
  Drawer,
  EmptyState,
  Input,
  Menu,
  MenuIcons,
  NodeDotRail,
  PathDisplay,
  Progress,
  TaskProgress,
  Select,
  VirtualList,
  type BadgeTone,
  type ContextMenuState,
  type DockLayoutState,
  type DotRailNode,
  type MenuItem,
} from "../../components/ui";
import {
  bridge,
  Risk,
  ScanStatus,
  type Candidate,
  type Plan,
  type PolicyRule,
  type PresetSummary,
  type QuickCleanResult,
  type ScanPage as ScanPageResult,
  type SystemGiant,
} from "../../lib/bridge";
import { formatBytes, formatDateTime } from "../../lib/format";
import { hasBlockingDialogOpen, isEditableTarget } from "../../lib/keybindings";

const DEFAULT_PAGE_SIZE = 100;
const PAGE_SIZE_OPTIONS = [50, 100, 200, 500];
const POLL_MS = 400;

type Props = {
  presets: PresetSummary[];
  policyRules?: PolicyRule[] | null;
  defaultPresetIds?: string[] | null;
  onPlanBuilt: (plan: Plan) => void;
  onOpenRules?: () => void;
  initialScanId?: string | null;
  onScanStarted?: (scanId: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onNewScanTab?: () => void;
  active?: boolean;
  uiMode?: "everyday" | "power";
  autoSmartClean?: boolean;
  reloadToken?: number;
  safeCleanupMode?: "direct" | "quarantine";
  systemGiants?: SystemGiant[];
  dockLayout?: string;
  onDockLayoutChange?: (nextJson: string) => void;
  onAfterQuickClean?: () => void;
};

const DEFAULT_SCAN_DOCK: DockLayoutState = {
  left: ["domains", "giants", "inspector"],
  right: [],
  top: [],
  bottom: [],
};

function riskTone(risk: Risk): BadgeTone {
  switch (risk) {
    case Risk.RiskSafe:
      return "safe";
    case Risk.RiskCaution:
      return "caution";
    case Risk.RiskDangerous:
      return "dangerous";
    case Risk.RiskProtected:
      return "protected";
    default:
      return "neutral";
  }
}

function inferRuleDomain(ruleId: string, explicitDomain?: string): string {
  if (explicitDomain && explicitDomain.trim() !== "") {
    return explicitDomain;
  }
  const lower = ruleId.trim().toLowerCase();
  if (lower.startsWith("core.browser")) return "browsers";
  if (lower.startsWith("core.")) return "system";
  if (lower.startsWith("dev.")) return "developer";
  if (lower.startsWith("office.")) return "office";
  if (lower.startsWith("custom.") || lower.startsWith("user.")) return "custom";
  return "other";
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export default function ScanPage({
  presets,
  policyRules = null,
  defaultPresetIds,
  onPlanBuilt,
  onOpenRules,
  initialScanId = null,
  onScanStarted,
  onBusyChange,
  onNewScanTab,
  active = true,
  uiMode = "power",
  autoSmartClean = false,
  reloadToken = 0,
  safeCleanupMode = "direct",
  systemGiants = [],
  dockLayout = "",
  onDockLayoutChange,
  onAfterQuickClean,
}: Props) {
  const { locale, t } = useI18n();
  const [selectedPresets, setSelectedPresets] = useState<Set<string>>(() => {
    const available = new Set(presets.map((preset) => preset.id));
    const profileDefaults = (defaultPresetIds ?? []).filter((id) => available.has(id));
    return new Set(profileDefaults.length > 0 ? profileDefaults : presets.map((preset) => preset.id));
  });
  const [scanId, setScanId] = useState<string | null>(initialScanId);
  const [scanTab, setScanTab] = useState<"candidates" | "quick">("candidates");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hiddenPanels, setHiddenPanels] = useState<Set<string>>(() => new Set());
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [filterPopoverPos, setFilterPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [activeDotIdx, setActiveDotIdx] = useState(0);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const [ageDaysFilter, setAgeDaysFilter] = useState<string>("0");
  const [selectedOnlyFilter, setSelectedOnlyFilter] = useState(false);
  const [newScanOpen, setNewScanOpen] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [quickCleanBusy, setQuickCleanBusy] = useState(false);
  const [quickCleanResult, setQuickCleanResult] = useState<QuickCleanResult | null>(null);
  const [pageReloadTick, setPageReloadTick] = useState(0);
  const [expandedSimpleDomains, setExpandedSimpleDomains] = useState<Set<string>>(() => new Set());
  const [simpleDomainItems, setSimpleDomainItems] = useState<Record<string, Candidate[]>>({});
  const [simpleDomainLoading, setSimpleDomainLoading] = useState<Record<string, boolean>>({});
  const autoScanTriggeredRef = useRef(false);
  const autoCleanTriggeredRef = useRef(false);
  const lastReloadTokenRef = useRef(reloadToken);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [page, setPage] = useState<ScanPageResult | null>(null);
  const [offset, setOffset] = useState(0);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedTotalBytes, setSelectedTotalBytes] = useState<number>(0);
  const [selectedByDomain, setSelectedByDomain] = useState<Record<string, Set<string>>>({});
  const [wholeScanSelectedDomains, setWholeScanSelectedDomains] = useState<Set<string>>(new Set());
  const [selectedByRule, setSelectedByRule] = useState<Record<string, Set<string>>>({});
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [starting, setStarting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [tipIndex, setTipIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stalledSec, setStalledSec] = useState(0);
  const lastProgressSigRef = useRef<string>("");
  const lastProgressAtRef = useRef<number>(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [riskFilter, setRiskFilter] = useState<string>("all");
  const [ruleFilter, setRuleFilter] = useState<string>("all");
  const [minSizeFilter, setMinSizeFilter] = useState<string>("0");
  const [sortBy, setSortBy] = useState<string>("default");
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const scanScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filterPopoverOpen) return;
    const reposition = () => {
      const btn = filterTriggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = 332;
      const popHeight = 360;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 12));
      const fitsBelow = rect.bottom + 6 + popHeight <= window.innerHeight - 12;
      const top = fitsBelow ? rect.bottom + 6 : Math.max(12, rect.top - popHeight - 6);
      setFilterPopoverPos({ top, left });
    };
    reposition();
    const onDocDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        filterPopoverRef.current &&
        !filterPopoverRef.current.contains(target) &&
        (!filterTriggerRef.current || !filterTriggerRef.current.contains(target))
      ) {
        setFilterPopoverOpen(false);
      }
    };
    const onDocKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setFilterPopoverOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onDocKey);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onDocKey);
      window.removeEventListener("resize", reposition);
    };
  }, [filterPopoverOpen]);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [showRulePreview, setShowRulePreview] = useState(false);
  const [cursorIndex, setCursorIndex] = useState<number>(-1);
  const detailPathRef = useRef<HTMLDivElement | null>(null);

  const selectedPolicyRules = useMemo(() => {
    if (!policyRules) {
      return [];
    }
    return policyRules.filter((rule) => selectedPresets.has(rule.presetId));
  }, [policyRules, selectedPresets]);

  const enabledSelectedRuleCount = useMemo(
    () => selectedPolicyRules.filter((rule) => rule.enabled).length,
    [selectedPolicyRules],
  );

  const running = page?.status === ScanStatus.ScanStatusRunning;
  const scanInFlight = scanId !== null && (page === null || running);
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;
  useEffect(() => {
    onBusyChangeRef.current?.(scanInFlight);
    return () => onBusyChangeRef.current?.(false);
  }, [scanInFlight]);

  const progressSig = `${page?.progress.files ?? 0}:${page?.progress.bytes ?? 0}:${page?.total ?? 0}`;
  useEffect(() => {
    if (!scanInFlight) {
      setStalledSec(0);
      lastProgressSigRef.current = "";
      return;
    }
    if (progressSig !== lastProgressSigRef.current) {
      lastProgressSigRef.current = progressSig;
      lastProgressAtRef.current = Date.now();
      setStalledSec(0);
    }
  }, [scanInFlight, progressSig]);

  useEffect(() => {
    if (!scanInFlight) return;
    const id = window.setInterval(() => {
      const gap = Math.floor((Date.now() - lastProgressAtRef.current) / 1000);
      setStalledSec(gap);
    }, 1000);
    return () => window.clearInterval(id);
  }, [scanInFlight]);
  const completed = page?.status === ScanStatus.ScanStatusCompleted;
  const candidates = page?.candidates ?? [];
  const warnings = page?.summary.warnings ?? [];
  const total = page?.total ?? 0;
  const pageLimit = page?.limit ?? pageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));
  const currentPage = total === 0 ? 1 : Math.floor(offset / pageLimit) + 1;
  const candidateSummary = page?.candidateSummary;
  const selectedCount = selectedIds.size;

  useEffect(() => {
    if (!scanId) {
      return;
    }
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const request: {
          scanId: string;
          offset: number;
          limit: number;
          query?: string;
          domain?: string;
          risk?: string;
          ruleId?: string;
          minBytes?: number;
          sortBy?: string;
        } = { scanId, offset, limit: pageSize };
        if (query.trim() !== "") request.query = query.trim();
        if (domainFilter !== "all") request.domain = domainFilter;
        if (riskFilter !== "all") request.risk = riskFilter;
        if (ruleFilter !== "all") request.ruleId = ruleFilter;
        if (Number(minSizeFilter) > 0) request.minBytes = Number(minSizeFilter);
        if (sortBy !== "default") request.sortBy = sortBy;

        const next = await bridge.getScanPage(request);
        if (cancelled) {
          return;
        }
        setPage(next);
        if (next.status === ScanStatus.ScanStatusRunning) {
          timer = window.setTimeout(() => {
            void poll();
          }, POLL_MS * 3);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(errorMessage(cause));
        }
      }
    };

    const unsubscribe = bridge.onScanProgress((ev) => {
      if (cancelled || ev.scanId !== scanId) {
        return;
      }
      if (ev.status === ScanStatus.ScanStatusRunning) {
        setPage((prev) =>
          prev
            ? {
                ...prev,
                progress: {
                  ...prev.progress,
                  files: ev.files,
                  dirs: ev.dirs,
                  bytes: ev.bytes,
                  completedRules: ev.completedRules ?? prev.progress.completedRules,
                  totalRules: ev.totalRules ?? prev.progress.totalRules,
                },
              }
            : prev,
        );
      } else {
        if (timer !== undefined) {
          window.clearTimeout(timer);
          timer = undefined;
        }
        void poll();
      }
    });

    void poll();
    return () => {
      cancelled = true;
      unsubscribe();
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [scanId, offset, pageSize, query, domainFilter, riskFilter, ruleFilter, minSizeFilter, sortBy, pageReloadTick]);

  // Propagate global TitleBar Refresh into the active ScanPage.
  useEffect(() => {
    if (reloadToken === lastReloadTokenRef.current) return;
    lastReloadTokenRef.current = reloadToken;
    if (active && scanId) {
      setPageReloadTick((tick) => tick + 1);
    }
  }, [reloadToken, active, scanId]);

  const scanStartedAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!scanInFlight) {
      if (scanStartedAtRef.current !== null && completed) {
        recordTaskDuration("scan:cleanup", (Date.now() - scanStartedAtRef.current) / 1000);
      }
      scanStartedAtRef.current = null;
      setTipIndex(0);
      setElapsedSec(0);
      return;
    }
    if (scanStartedAtRef.current === null) {
      scanStartedAtRef.current = Date.now();
    }
    const tipTimer = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % 4);
    }, 5000);
    const clockTimer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(tipTimer);
      window.clearInterval(clockTimer);
    };
  }, [scanInFlight, completed]);

  const breakdown = page?.breakdown;

  const ruleRiskMap = useMemo(() => {
    const map = new Map<string, Risk>();
    for (const entry of breakdown?.byRule ?? []) {
      map.set(entry.ruleId, entry.risk);
    }
    for (const candidate of candidates) {
      for (const ruleId of candidate.ruleIds ?? []) {
        if (!map.has(ruleId)) {
          map.set(ruleId, candidate.risk);
        }
      }
    }
    return map;
  }, [breakdown, candidates]);

  const ruleCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of breakdown?.byRule ?? []) {
      map.set(entry.ruleId, entry.candidates);
    }
    return map;
  }, [breakdown]);

  const ruleBytesMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of breakdown?.byRule ?? []) {
      map.set(entry.ruleId, entry.bytes);
    }
    return map;
  }, [breakdown]);

  const domainGroups = useMemo(() => {
    type RuleEntry = NonNullable<NonNullable<ScanPageResult["breakdown"]>["byRule"]>[number];
    const map = new Map<
      string,
      {
        domain: string;
        bytes: number;
        candidates: number;
        hasSafe: boolean;
        rules: RuleEntry[];
      }
    >();
    for (const entry of breakdown?.byRule ?? []) {
      const dom = inferRuleDomain(entry.ruleId, (entry as { domain?: string }).domain);
      const existing = map.get(dom) ?? {
        domain: dom,
        bytes: 0,
        candidates: 0,
        hasSafe: false,
        rules: [],
      };
      existing.bytes += entry.bytes;
      existing.candidates += entry.candidates;
      if (entry.risk === Risk.RiskSafe) {
        existing.hasSafe = true;
      }
      existing.rules.push(entry);
      map.set(dom, existing);
    }
    return Array.from(map.values())
      .map((group) => ({
        ...group,
        rules: [...group.rules].sort((a, b) => b.bytes - a.bytes || a.ruleId.localeCompare(b.ruleId)),
      }))
      .sort((a, b) => b.bytes - a.bytes || a.domain.localeCompare(b.domain));
  }, [breakdown]);

  const domainLabel = (domain: string): string => {
    switch (domain) {
      case "system":
        return t("scan.domain.system");
      case "browsers":
        return t("scan.domain.browsers");
      case "developer":
        return t("scan.domain.developer");
      case "office":
        return t("scan.domain.office");
      case "custom":
        return t("scan.domain.custom");
      default:
        return t("scan.domain.other");
    }
  };

  const availableRuleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of breakdown?.byRule ?? []) {
      if (riskFilter === "all" || entry.risk === riskFilter) {
        ids.add(entry.ruleId);
      }
    }
    for (const candidate of candidates) {
      if (riskFilter !== "all" && candidate.risk !== riskFilter) {
        continue;
      }
      for (const ruleId of candidate.ruleIds ?? []) {
        ids.add(ruleId);
      }
    }
    return Array.from(ids).sort((a, b) => {
      const diff = (ruleBytesMap.get(b) ?? 0) - (ruleBytesMap.get(a) ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  }, [breakdown, candidates, riskFilter, ruleBytesMap]);

  const hasActiveFilters =
    query.trim() !== "" ||
    domainFilter !== "all" ||
    riskFilter !== "all" ||
    ruleFilter !== "all" ||
    minSizeFilter !== "0" ||
    sortBy !== "default";

  const clearFilters = () => {
    setQuery("");
    setDomainFilter("all");
    setRiskFilter("all");
    setRuleFilter("all");
    setMinSizeFilter("0");
    setSortBy("default");
    setOffset(0);
  };

  const applyFilter = (updater: () => void) => {
    updater();
    setOffset(0);
  };

  const selectDomainFilter = (nextDomain: string) => {
    applyFilter(() => {
      setDomainFilter(nextDomain);
      setRuleFilter("all");
    });
  };

  const selectRiskFilter = (nextRisk: string) => {
    applyFilter(() => {
      setRiskFilter(nextRisk);
      if (nextRisk !== "all" && ruleFilter !== "all") {
        const selectedRuleRisk = ruleRiskMap.get(ruleFilter);
        if (selectedRuleRisk && selectedRuleRisk !== nextRisk) {
          setRuleFilter("all");
        }
      }
    });
  };

  const selectRuleFilter = (nextRule: string) => {
    applyFilter(() => {
      setRuleFilter(nextRule);
      if (nextRule !== "all") {
        setDomainFilter("all");
      }
      if (nextRule !== "all" && riskFilter !== "all") {
        const nextRuleRisk = ruleRiskMap.get(nextRule);
        if (nextRuleRisk && nextRuleRisk !== riskFilter) {
          setRiskFilter("all");
        }
      }
    });
  };

  const filteredCandidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const minBytes = Number(minSizeFilter) || 0;
    const filtered = candidates.filter((candidate) => {
      if (domainFilter !== "all") {
        const matchesDomain = (candidate.ruleIds ?? []).some(
          (id) => inferRuleDomain(id) === domainFilter,
        );
        if (!matchesDomain) {
          return false;
        }
      }
      if (riskFilter !== "all" && candidate.risk !== riskFilter) {
        return false;
      }
      if (ruleFilter !== "all" && !(candidate.ruleIds ?? []).includes(ruleFilter)) {
        return false;
      }
      if (minBytes > 0 && candidate.size < minBytes) {
        return false;
      }
      const minAgeDays = Number(ageDaysFilter) || 0;
      if (minAgeDays > 0 && candidate.modified) {
        const modMs = Date.parse(candidate.modified);
        if (!Number.isNaN(modMs)) {
          const cutoff = Date.now() - minAgeDays * 86_400_000;
          if (modMs > cutoff) {
            return false;
          }
        }
      }
      if (selectedOnlyFilter && !selectedIds.has(candidate.id)) {
        return false;
      }
      if (needle) {
        const pathMatch = candidate.path.toLowerCase().includes(needle);
        const ruleMatch = (candidate.ruleIds ?? []).some((id) =>
          id.toLowerCase().includes(needle),
        );
        if (!pathMatch && !ruleMatch) {
          return false;
        }
      }
      return true;
    });

    if (sortBy === "size-desc") {
      return [...filtered].sort((a, b) => b.size - a.size);
    }
    if (sortBy === "size-asc") {
      return [...filtered].sort((a, b) => a.size - b.size);
    }
    if (sortBy === "path-asc") {
      return [...filtered].sort((a, b) => a.path.localeCompare(b.path));
    }
    return filtered;
  }, [candidates, query, domainFilter, riskFilter, ruleFilter, minSizeFilter, ageDaysFilter, selectedOnlyFilter, selectedIds, sortBy]);

  const selectedSummary = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    const onPage = candidates
      .filter((candidate) => selectedIds.has(candidate.id))
      .reduce((sum, candidate) => sum + candidate.size, 0);
    return Math.max(selectedTotalBytes, onPage);
  }, [candidates, selectedIds, selectedTotalBytes]);

  const toggleCandidate = (candidateId: string, checked: boolean) => {
    const wasSelected = selectedIds.has(candidateId);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (checked) {
        next.add(candidateId);
      } else {
        next.delete(candidateId);
      }
      if (next.size === 0) {
        setSelectedTotalBytes(0);
      }
      return next;
    });
    let matched = candidates.find((c) => c.id === candidateId);
    if (!matched) {
      for (const list of Object.values(simpleDomainItems)) {
        const found = list.find((c) => c.id === candidateId);
        if (found) {
          matched = found;
          break;
        }
      }
    }
    if (matched) {
      if (checked !== wasSelected) {
        setSelectedTotalBytes((prev) =>
          Math.max(0, prev + (checked ? matched!.size : -matched!.size)),
        );
      }
      const ruleId = (matched.ruleIds ?? [])[0] ?? "unclassified";
      const dom = inferRuleDomain(ruleId);
      if (!checked && wholeScanSelectedDomains.has(dom)) {
        setWholeScanSelectedDomains((prev) => {
          const next = new Set(prev);
          next.delete(dom);
          return next;
        });
      }
      setSelectedByDomain((prev) => {
        const next = { ...prev };
        const seeded =
          !checked && wholeScanSelectedDomains.has(dom) && simpleDomainItems[dom]
            ? new Set(simpleDomainItems[dom].map((item) => item.id))
            : new Set(next[dom] ?? []);
        if (checked) seeded.add(candidateId);
        else seeded.delete(candidateId);
        next[dom] = seeded;
        return next;
      });
      setSelectedByRule((prev) => {
        const next = { ...prev };
        const set = new Set(next[ruleId] ?? []);
        if (checked) set.add(candidateId);
        else set.delete(candidateId);
        next[ruleId] = set;
        return next;
      });
    }
  };

  const clearAllSelection = () => {
    setSelectedIds(new Set());
    setSelectedTotalBytes(0);
    setSelectedByDomain({});
    setWholeScanSelectedDomains(new Set());
    setSelectedByRule({});
  };

  useEffect(() => {
    if (filteredCandidates.length === 0) {
      setCursorIndex(-1);
    } else if (cursorIndex >= filteredCandidates.length) {
      setCursorIndex(filteredCandidates.length - 1);
    }
  }, [filteredCandidates.length, cursorIndex]);

  useEffect(() => {
    if (cursorIndex < 0) {
      return;
    }
    const row = document.querySelector<HTMLElement>('.scan-page tr[data-cursor="true"]');
    if (typeof row?.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
  }, [cursorIndex]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const onVimAction = (event: Event) => {
      if (filteredCandidates.length === 0) {
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.closest(".virtual-list")) {
        return;
      }
      const evDetail = (event as CustomEvent<{ action?: string; pane?: string }>).detail;
      if (evDetail?.pane === "console") {
        return;
      }
      const action = evDetail?.action;
      if (action === "down") {
        event.preventDefault();
        setCursorIndex((prev) =>
          prev < 0 ? 0 : Math.min(filteredCandidates.length - 1, prev + 1),
        );
      } else if (action === "up") {
        event.preventDefault();
        setCursorIndex((prev) =>
          prev < 0 ? filteredCandidates.length - 1 : Math.max(0, prev - 1),
        );
      } else if (action === "top") {
        event.preventDefault();
        setCursorIndex(0);
      } else if (action === "bottom") {
        event.preventDefault();
        setCursorIndex(filteredCandidates.length - 1);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      if (event.key === "Escape") {
        if (detail) {
          event.preventDefault();
          setDetail(null);
          return;
        }
        if (cursorIndex >= 0 && !hasBlockingDialogOpen()) {
          event.preventDefault();
          setCursorIndex(-1);
        }
        return;
      }
      if (hasBlockingDialogOpen() || filteredCandidates.length === 0) {
        return;
      }

      const active = cursorIndex >= 0 ? filteredCandidates[cursorIndex] : null;

      if (event.key === "n" && offset + pageSize < (page?.total ?? 0)) {
        event.preventDefault();
        setOffset(offset + pageSize);
        setCursorIndex(0);
        return;
      }
      if (event.key === "p" && offset > 0) {
        event.preventDefault();
        setOffset(Math.max(0, offset - pageSize));
        setCursorIndex(0);
        return;
      }

      if (!active) {
        return;
      }

      if (event.key === "x" || event.key === " ") {
        event.preventDefault();
        toggleCandidate(active.id, !selectedIds.has(active.id));
        return;
      }
      if (event.key === "Enter" || event.key === "o") {
        event.preventDefault();
        setDetail((current) => (current?.id === active.id ? null : active));
        return;
      }
      if (event.key === "y") {
        event.preventDefault();
        void navigator.clipboard?.writeText(active.path).catch(() => {});
        setCopiedPath(true);
        window.setTimeout(() => setCopiedPath(false), 1400);
        return;
      }
      if (event.key === "e") {
        event.preventDefault();
        void bridge.revealPath(active.path).catch((cause) => {
          setRevealError(errorMessage(cause));
        });
      }
    };

    window.addEventListener("kustos:vim-action", onVimAction);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("kustos:vim-action", onVimAction);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active, filteredCandidates, cursorIndex, detail, selectedIds, offset, pageSize, page?.total]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const onScanCmd = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          action: string;
          value?: string;
          reply?: (msg: string, ok?: boolean) => void;
        }>
      ).detail;
      if (!detail) {
        return;
      }
      const reply = detail.reply ?? (() => {});

      const resolveRow = (
        rawArg?: string,
      ): { index: number; candidate: Candidate } | null => {
        if (filteredCandidates.length === 0) {
          reply("No candidates on this page.", false);
          return null;
        }
        const trimmed = (rawArg ?? "").trim();
        if (trimmed) {
          const rowNum = Number.parseInt(trimmed, 10);
          if (!Number.isFinite(rowNum) || rowNum < 1 || rowNum > filteredCandidates.length) {
            reply(`Row out of range (1–${filteredCandidates.length}).`, false);
            return null;
          }
          return { index: rowNum - 1, candidate: filteredCandidates[rowNum - 1] };
        }
        if (cursorIndex >= 0 && cursorIndex < filteredCandidates.length) {
          return { index: cursorIndex, candidate: filteredCandidates[cursorIndex] };
        }
        const firstSelectedIdx = filteredCandidates.findIndex((c) => selectedIds.has(c.id));
        if (firstSelectedIdx >= 0) {
          return { index: firstSelectedIdx, candidate: filteredCandidates[firstSelectedIdx] };
        }
        reply(
          "No row focused. Move with j/k, click a row, or pass a row number (e.g. 'row open 1').",
          false,
        );
        return null;
      };

      switch (detail.action) {
        case "start":
          if (selectedPresets.size === 0) {
            reply("No presets selected to scan.", false);
          } else if (starting || scanInFlight) {
            reply("A scan is already running.", false);
          } else {
            void startScan();
            reply(`Started read-only scan (${selectedPresets.size} pack${selectedPresets.size === 1 ? "" : "s"}).`, true);
          }
          break;
        case "cancel":
          if (!scanInFlight || !scanId) {
            reply("No scan is currently running.", false);
          } else {
            void cancelScan();
            reply("Requested scan cancellation.", true);
          }
          break;
        case "preview": {
          if (scanId) {
            setNewScanOpen(true);
          }
          const mode = (detail.value ?? "toggle").trim().toLowerCase();
          if (mode === "on" || mode === "open" || mode === "show") {
            setShowRulePreview(true);
            reply("Opened included rules preview.", true);
          } else if (mode === "off" || mode === "close" || mode === "hide") {
            setShowRulePreview(false);
            reply("Closed included rules preview.", true);
          } else {
            setShowRulePreview((prev) => !prev);
            reply("Toggled included rules preview.", true);
          }
          break;
        }
        case "open-row":
        case "row-open": {
          const target = resolveRow(detail.value);
          if (target) {
            setCursorIndex(target.index);
            setDetail(target.candidate);
            reply(`Inspecting row #${target.index + 1}: ${target.candidate.path}`, true);
          }
          break;
        }
        case "row-close":
          setDetail(null);
          reply("Closed candidate details drawer.", true);
          break;
        case "row-toggle": {
          const target = resolveRow(detail.value);
          if (target) {
            const nextChecked = !selectedIds.has(target.candidate.id);
            setCursorIndex(target.index);
            toggleCandidate(target.candidate.id, nextChecked);
            reply(
              `${nextChecked ? "Selected" : "Deselected"} row #${target.index + 1}: ${target.candidate.path}`,
              true,
            );
          }
          break;
        }
        case "row-copy": {
          const target = resolveRow(detail.value);
          if (target) {
            setCursorIndex(target.index);
            void navigator.clipboard?.writeText(target.candidate.path).catch(() => {});
            setCopiedPath(true);
            window.setTimeout(() => setCopiedPath(false), 1400);
            reply(`Copied row #${target.index + 1} path: ${target.candidate.path}`, true);
          }
          break;
        }
        case "row-reveal": {
          const target = resolveRow(detail.value);
          if (target) {
            setCursorIndex(target.index);
            void bridge.revealPath(target.candidate.path).catch((cause) => {
              setRevealError(errorMessage(cause));
            });
            reply(`Revealing row #${target.index + 1} in File Explorer.`, true);
          }
          break;
        }
        case "filter-text": {
          const text = (detail.value ?? "").trim();
          applyFilter(() => setQuery(text));
          reply(text ? `Filtered scan by '${text}'.` : "Cleared search filter.", true);
          break;
        }
        case "filter-risk": {
          const level = (detail.value ?? "all").trim().toLowerCase();
          const valid = new Set(["all", Risk.RiskSafe, Risk.RiskCaution, Risk.RiskDangerous, Risk.RiskProtected]);
          if (!valid.has(level)) {
            reply("Expected risk: safe, caution, dangerous, protected, or all.", false);
          } else {
            selectRiskFilter(level);
            reply(`Filtered scan risk: ${level}.`, true);
          }
          break;
        }
        case "filter-rule": {
          const rawRule = (detail.value ?? "all").trim();
          const lower = rawRule.toLowerCase();
          if (!rawRule || lower === "all") {
            selectRuleFilter("all");
            reply("Cleared rule filter (all rules).", true);
          } else {
            const exact = availableRuleIds.find((id) => id.toLowerCase() === lower);
            const partial =
              exact ?? availableRuleIds.find((id) => id.toLowerCase().includes(lower));
            if (!partial) {
              reply(`Rule '${rawRule}' not found in current scan results.`, false);
            } else {
              selectRuleFilter(partial);
              reply(`Filtered scan rule: ${partial}.`, true);
            }
          }
          break;
        }
        case "filter-size": {
          const raw = (detail.value ?? "0").trim().toLowerCase().replace(/\s+/g, "");
          const map: Record<string, string> = {
            "0": "0",
            any: "0",
            all: "0",
            "1mb": String(1024 * 1024),
            "1m": String(1024 * 1024),
            "10mb": String(10 * 1024 * 1024),
            "10m": String(10 * 1024 * 1024),
            "100mb": String(100 * 1024 * 1024),
            "100m": String(100 * 1024 * 1024),
          };
          const mapped = map[raw];
          if (!mapped) {
            reply("Expected minimum size: 0 (or any), 1mb, 10mb, or 100mb.", false);
          } else {
            applyFilter(() => setMinSizeFilter(mapped));
            reply(
              mapped === "0"
                ? "Cleared minimum size filter."
                : `Filtered minimum size: ≥ ${formatBytes(Number(mapped))}.`,
              true,
            );
          }
          break;
        }
        case "sort": {
          const raw = (detail.value ?? "default").trim().toLowerCase();
          const map: Record<string, { value: string; label: string }> = {
            default: { value: "default", label: "Default order" },
            largest: { value: "size-desc", label: "Largest first" },
            "size-desc": { value: "size-desc", label: "Largest first" },
            smallest: { value: "size-asc", label: "Smallest first" },
            "size-asc": { value: "size-asc", label: "Smallest first" },
            path: { value: "path-asc", label: "Path (A–Z)" },
            "path-asc": { value: "path-asc", label: "Path (A–Z)" },
          };
          const choice = map[raw];
          if (!choice) {
            reply("Expected sort: default, largest, smallest, or path.", false);
          } else {
            applyFilter(() => setSortBy(choice.value));
            reply(`Sorted scan candidates: ${choice.label}.`, true);
          }
          break;
        }
        case "page-next": {
          const totalItems = page?.total ?? 0;
          if (offset + pageSize >= totalItems) {
            reply("Already on the last page.", false);
          } else {
            const nextOffset = offset + pageSize;
            setOffset(nextOffset);
            setCursorIndex(0);
            reply(`Moved to page ${Math.floor(nextOffset / pageSize) + 1}.`, true);
          }
          break;
        }
        case "page-prev": {
          if (offset <= 0) {
            reply("Already on page 1.", false);
          } else {
            const prevOffset = Math.max(0, offset - pageSize);
            setOffset(prevOffset);
            setCursorIndex(0);
            reply(`Moved to page ${Math.floor(prevOffset / pageSize) + 1}.`, true);
          }
          break;
        }
        case "page-goto": {
          const totalItems = page?.total ?? 0;
          const maxPage = Math.max(1, Math.ceil(totalItems / pageSize));
          const targetPage = Number.parseInt((detail.value ?? "1").trim(), 10);
          if (!Number.isFinite(targetPage) || targetPage < 1 || targetPage > maxPage) {
            reply(`Page out of range (1–${maxPage}).`, false);
          } else {
            setOffset((targetPage - 1) * pageSize);
            setCursorIndex(0);
            reply(`Moved to page ${targetPage} of ${maxPage}.`, true);
          }
          break;
        }
        case "filter-clear":
          clearFilters();
          reply("Cleared all scan filters.", true);
          break;
        case "select-safe": {
          const safeIds = filteredCandidates
            .filter((c) => c.risk === Risk.RiskSafe)
            .map((c) => c.id);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of safeIds) {
              next.add(id);
            }
            return next;
          });
          reply(`Selected ${safeIds.length} safe candidate${safeIds.length === 1 ? "" : "s"} on this page.`, true);
          break;
        }
        case "select-none":
          setSelectedIds(new Set());
          reply("Cleared candidate selection.", true);
          break;
        case "plan-build":
          if (!scanId || selectedIds.size === 0) {
            reply("Select at least one candidate before building a plan.", false);
          } else if (building) {
            reply("Plan build already in progress.", false);
          } else {
            void buildPlan();
            reply(`Building immutable plan for ${selectedIds.size} candidate${selectedIds.size === 1 ? "" : "s"}…`, true);
          }
          break;
      }
    };

    window.addEventListener("kustos:scan-cmd", onScanCmd);
    return () => window.removeEventListener("kustos:scan-cmd", onScanCmd);
  }, [
    active,
    selectedPresets,
    starting,
    scanInFlight,
    filteredCandidates,
    availableRuleIds,
    cursorIndex,
    offset,
    pageSize,
    page?.total,
    scanId,
    selectedIds,
    building,
  ]);

  const startScan = async () => {
    if (selectedPresets.size === 0) {
      return;
    }
    setError(null);
    setStarting(true);
    setNewScanOpen(false);
    clearAllSelection();
    setDetail(null);
    setOffset(0);
    setPage(null);
    clearFilters();
    try {
      const result = await bridge.startScan({ presetIds: Array.from(selectedPresets) });
      setScanId(result.scanId);
      setScanTab("candidates");
      onScanStarted?.(result.scanId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting(false);
    }
  };

  const cancelScan = async () => {
    if (!scanId) {
      return;
    }
    setError(null);
    try {
      await bridge.cancelScan(scanId);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const buildPlan = async () => {
    if (!scanId || selectedIds.size === 0) {
      return;
    }
    setError(null);
    setPlanError(null);
    setBuilding(true);
    try {
      const plan = await bridge.buildPlan({ scanId, selected: Array.from(selectedIds), skipStale: true });
      onPlanBuilt(plan);
    } catch (cause) {
      setPlanError(errorMessage(cause));
    } finally {
      setBuilding(false);
    }
  };

  const runQuickCleanSafe = async () => {
    if (!scanId || quickCleanBusy) {
      return;
    }
    setError(null);
    setPlanError(null);
    setQuickCleanResult(null);
    setQuickCleanBusy(true);
    try {
      const selected = await bridge.selectScanCandidates({ scanId, risk: Risk.RiskSafe });
      const ids = selected.ids ?? [];
      if (ids.length === 0) {
        setError(t("scan.quickClean.none"));
        return;
      }
      const res = await bridge.quickCleanSafeCandidates(
        scanId,
        ids,
        safeCleanupMode === "direct",
      );
      setQuickCleanResult(res);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) {
          next.delete(id);
        }
        return next;
      });
      setOffset(0);
      setPageReloadTick((tick) => tick + 1);
      onAfterQuickClean?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setQuickCleanBusy(false);
    }
  };

  // Simple Mode 1-Click Smart Clean: auto-start scan immediately, then auto-free verified Safe items once scan completes.
  useEffect(() => {
    if (!autoSmartClean || scanId || starting || autoScanTriggeredRef.current || presets.length === 0) {
      return;
    }
    autoScanTriggeredRef.current = true;
    void startScan();
  }, [autoSmartClean, scanId, starting, presets.length]);

  useEffect(() => {
    if (
      !autoSmartClean ||
      !completed ||
      !scanId ||
      quickCleanBusy ||
      autoCleanTriggeredRef.current ||
      (breakdown?.riskSafeBytes ?? 0) <= 0
    ) {
      return;
    }
    autoCleanTriggeredRef.current = true;
    void runQuickCleanSafe();
  }, [autoSmartClean, completed, scanId, quickCleanBusy, breakdown?.riskSafeBytes]);

  const applyBatchSelect = async (
    mode: "add" | "remove",
    scope: { query?: string; domain?: string; ruleId?: string; risk?: string; minBytes?: number },
    busyKey: string,
  ) => {
    if (!scanId) {
      return;
    }
    setBatchBusy(busyKey);
    setError(null);
    try {
      const result = await bridge.selectScanCandidates({
        scanId,
        query: scope.query,
        domain: scope.domain,
        ruleId: scope.ruleId,
        risk: scope.risk,
        minBytes: scope.minBytes,
      });
      const ids = result.ids ?? [];
      const resultBytes = result.bytes ?? 0;
      const isWholeScan =
        !scope.query && !scope.domain && !scope.ruleId && !scope.risk && !scope.minBytes;
      setSelectedIds((previous) => {
        const next = new Set(previous);
        let deltaCount = 0;
        for (const id of ids) {
          if (mode === "add") {
            if (!next.has(id)) {
              next.add(id);
              deltaCount++;
            }
          } else if (next.has(id)) {
            next.delete(id);
            deltaCount++;
          }
        }
        if (next.size === 0) {
          setSelectedTotalBytes(0);
        } else if (mode === "add" && isWholeScan) {
          setSelectedTotalBytes(resultBytes);
        } else if (ids.length > 0 && deltaCount > 0) {
          const deltaBytes = Math.round((resultBytes * deltaCount) / ids.length);
          setSelectedTotalBytes((prev) =>
            Math.max(0, prev + (mode === "add" ? deltaBytes : -deltaBytes)),
          );
        }
        return next;
      });
      const targetDomain = scope.domain ?? (scope.ruleId ? inferRuleDomain(scope.ruleId) : undefined);
      if (isWholeScan) {
        if (mode === "add") {
          setWholeScanSelectedDomains(new Set(domainGroups.map((g) => g.domain)));
        } else {
          setWholeScanSelectedDomains(new Set());
          setSelectedByDomain({});
          setSelectedByRule({});
        }
      } else if (targetDomain) {
        if (mode === "remove") {
          setWholeScanSelectedDomains((prev) => {
            if (!prev.has(targetDomain)) return prev;
            const next = new Set(prev);
            next.delete(targetDomain);
            return next;
          });
        }
        setSelectedByDomain((prev) => {
          const next = { ...prev };
          const set = new Set(next[targetDomain] ?? []);
          for (const id of ids) {
            if (mode === "add") set.add(id);
            else set.delete(id);
          }
          next[targetDomain] = set;
          return next;
        });
      }
      if (scope.ruleId) {
        const rid = scope.ruleId;
        setSelectedByRule((prev) => {
          const next = { ...prev };
          const set = new Set(next[rid] ?? []);
          for (const id of ids) {
            if (mode === "add") set.add(id);
            else set.delete(id);
          }
          next[rid] = set;
          return next;
        });
      } else if (scope.domain) {
        const domGroup = domainGroups.find((g) => g.domain === scope.domain);
        if (domGroup) {
          setSelectedByRule((prev) => {
            const next = { ...prev };
            for (const r of domGroup.rules) {
              if (mode === "remove") {
                const set = new Set(next[r.ruleId] ?? []);
                for (const id of ids) set.delete(id);
                next[r.ruleId] = set;
              } else if (!scope.risk || r.risk === scope.risk) {
                const set = new Set(next[r.ruleId] ?? []);
                // Track domain-level selection count on matching rules when only 1 rule matches,
                // or mark every rule in the domain so the user sees which rules were picked.
                if (domGroup.rules.length === 1) {
                  for (const id of ids) set.add(id);
                } else {
                  set.add(`__domain_${scope.domain}__`);
                }
                next[r.ruleId] = set;
              }
            }
            return next;
          });
        }
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBatchBusy(null);
    }
  };

  const buildCandidateMenuItems = (candidate: Candidate, index: number): MenuItem[] => {
    const isSelected = selectedIds.has(candidate.id);
    return [
      {
        id: "details",
        label: t("scan.drawer.title"),
        icon: MenuIcons.inspect,
        onSelect: () => {
          setCursorIndex(index);
          setDetail(candidate);
        },
      },
      {
        id: "toggle",
        label: isSelected ? t("scan.drawer.remove") : t("scan.drawer.add"),
        icon: MenuIcons.check,
        onSelect: () => toggleCandidate(candidate.id, !isSelected),
      },
      {
        id: "reveal",
        label: t("scan.drawer.reveal"),
        icon: MenuIcons.folder,
        onSelect: () => {
          void bridge.revealPath(candidate.path).catch((cause) => {
            setRevealError(errorMessage(cause));
          });
        },
      },
      {
        id: "copy",
        label: t("scan.drawer.copyPath"),
        icon: MenuIcons.copy,
        onSelect: () => {
          void navigator.clipboard?.writeText(candidate.path).catch(() => {});
          setCopiedPath(true);
          window.setTimeout(() => setCopiedPath(false), 1400);
        },
      },
    ];
  };

  const selectedDomainsList = domainGroups.filter(
    (g) => (selectedByDomain[g.domain]?.size ?? 0) > 0,
  );

  const scanningTips = [
    t("scan.quick.tip1"),
    t("scan.quick.tip2"),
    t("scan.quick.tip3"),
    t("scan.quick.tip4"),
  ];

  const toggleSimpleDomain = async (domain: string) => {
    const isCurrentlyOpen = expandedSimpleDomains.has(domain);
    setExpandedSimpleDomains((prev) => {
      const next = new Set(prev);
      if (isCurrentlyOpen) next.delete(domain);
      else next.add(domain);
      return next;
    });
    if (!isCurrentlyOpen && scanId && !simpleDomainItems[domain] && !simpleDomainLoading[domain]) {
      setSimpleDomainLoading((prev) => ({ ...prev, [domain]: true }));
      try {
        const res = await bridge.getScanPage({
          scanId,
          domain,
          offset: 0,
          limit: 40,
          sortBy: "largest",
        });
        setSimpleDomainItems((prev) => ({ ...prev, [domain]: res.candidates ?? [] }));
      } catch {
        // Ignore individual accordion fetch errors; user can re-toggle.
      } finally {
        setSimpleDomainLoading((prev) => ({ ...prev, [domain]: false }));
      }
    }
  };

  return (
    <div className="scan-page">
      {scanId && !scanInFlight && uiMode !== "everyday" ? (
        <div className="scan-topbar">
          <div className="subtabs" role="tablist" aria-label="Scan views">
            <button
              type="button"
              role="tab"
              aria-selected
              className="subtab is-active"
              onClick={() => setScanTab("candidates")}
            >
              {t("scan.tab.candidates")} ({total})
            </button>
          </div>
          <div className="scan-topbar__actions">
            {completed ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={starting || quickCleanBusy}
                onClick={() => {
                  autoCleanTriggeredRef.current = false;
                  void startScan();
                }}
              >
                <span className="btn-icon" aria-hidden="true">{MenuIcons.refresh}</span>
                {t("scan.rescan")}
              </Button>
            ) : null}
            {scanTab === "candidates" && domainGroups.length > 0 ? (
              <Menu
                align="right"
                ariaLabel={t("dock.panelsMenu")}
                label={MenuIcons.sidebar}
                items={[
                  {
                    id: "panel-domains",
                    label: `${!hiddenPanels.has("domains") && sidebarOpen ? "✓ " : ""}${t("dock.panel.domains")}`,
                    onSelect: () => {
                      setSidebarOpen(true);
                      setHiddenPanels((prev) => {
                        const next = new Set(prev);
                        if (next.has("domains")) next.delete("domains");
                        else next.add("domains");
                        return next;
                      });
                    },
                  },
                  ...(systemGiants.length > 0
                    ? [
                        {
                          id: "panel-giants",
                          label: `${!hiddenPanels.has("giants") && sidebarOpen ? "✓ " : ""}${t("dock.panel.giants")}`,
                          onSelect: () => {
                            setSidebarOpen(true);
                            setHiddenPanels((prev) => {
                              const next = new Set(prev);
                              if (next.has("giants")) next.delete("giants");
                              else next.add("giants");
                              return next;
                            });
                          },
                        },
                      ]
                    : []),
                  {
                    id: "panel-inspector",
                    label: `${!hiddenPanels.has("inspector") && sidebarOpen ? "✓ " : ""}${t("dock.panel.inspector")}`,
                    onSelect: () => {
                      setSidebarOpen(true);
                      setHiddenPanels((prev) => {
                        const next = new Set(prev);
                        if (next.has("inspector")) next.delete("inspector");
                        else next.add("inspector");
                        return next;
                      });
                    },
                  },
                  {
                    id: "panel-hide-all",
                    label: sidebarOpen ? t("dock.panelsHideAll") : t("dock.panelsShowAll"),
                    dividerBefore: true,
                    onSelect: () => {
                      if (sidebarOpen) {
                        setSidebarOpen(false);
                      } else {
                        setSidebarOpen(true);
                        setHiddenPanels(new Set());
                      }
                    },
                  },
                  {
                    id: "panel-reset",
                    label: t("activity.resetDock"),
                    onSelect: () => {
                      setSidebarOpen(true);
                      setHiddenPanels(new Set());
                      onDockLayoutChange?.("");
                    },
                  },
                ]}
              />
            ) : null}
            {warnings.length > 0 ? (
              <button
                type="button"
                className="icon-action-btn icon-action-btn--badge"
                aria-label={t("scan.warningsTitle", { count: warnings.length })}
                title={t("scan.warningsTitle", { count: warnings.length })}
                onClick={() => setWarningsOpen(true)}
              >
                {MenuIcons.warning}
                <span className="icon-action-btn__count">{warnings.length}</span>
              </button>
            ) : null}
            {candidates.length > 0 && scanId ? (
              <Menu
                ariaLabel={t("action.export")}
                label={MenuIcons.open}
                items={[
                  {
                    id: "export-csv",
                    label: `${t("action.export")} CSV`,
                    icon: MenuIcons.copy,
                    onSelect: () => exportScanCandidatesCSV(scanId, filteredCandidates),
                  },
                  {
                    id: "export-json",
                    label: `${t("action.export")} JSON`,
                    icon: MenuIcons.code,
                    onSelect: () => exportScanCandidatesJSON(scanId, filteredCandidates),
                  },
                ]}
              />
            ) : null}
            <Button size="sm" onClick={() => (onNewScanTab ? onNewScanTab() : setNewScanOpen(true))}>
              <span className="btn-icon" aria-hidden="true">{MenuIcons.plus}</span>
              {t("action.newScan")}
            </Button>
          </div>
        </div>
      ) : null}

      {!scanId ? (
      <section className="section scan-setup-section">
        <div className="scan-setup-bar">
          <div className="scan-setup-bar__title">
            <span className="seg-dot seg-dot--safe" aria-hidden="true" />
            <h3>{t("scan.setupTitle")}</h3>
            <span className="sr-only">{t("scan.kicker")}</span>
          </div>
          <span className="mono muted" style={{ fontSize: "0.78rem" }}>
            {selectedPresets.size} / {presets.length}
          </span>
        </div>

        <div className="scan-target-list" aria-label="Preset selection">
          {presets.map((preset) => {
            const packRules = policyRules
              ? policyRules.filter((rule) => rule.presetId === preset.id)
              : null;
            const packEnabled = packRules ? packRules.filter((rule) => rule.enabled).length : null;
            const countLabel =
              packRules && packEnabled !== null
                ? `${packEnabled}/${packRules.length}`
                : `${preset.ruleCount}`;
            const lowerId = preset.id.toLowerCase();
            const targetIcon = lowerId.includes("dev")
              ? MenuIcons.code
              : lowerId.includes("office")
                ? MenuIcons.briefcase
                : lowerId.includes("core")
                  ? MenuIcons.layers
                  : MenuIcons.sliders;
            const targetTags = lowerId.includes("dev")
              ? ["Go", "npm", "pnpm", "VS Code", "pip"]
              : lowerId.includes("office")
                ? ["OneDrive", "Teams", "Office Logs"]
                : lowerId.includes("core")
                  ? ["Temp", "Chrome", "Edge", "Thumbnails", "CrashDumps"]
                  : [preset.id];
            return (
              <div key={preset.id} className="scan-target-row">
                <Checkbox
                  checked={selectedPresets.has(preset.id)}
                  disabled={starting || scanInFlight}
                  onCheckedChange={(checked) =>
                    setSelectedPresets((previous) => {
                      const next = new Set(previous);
                      if (checked) {
                        next.add(preset.id);
                      } else {
                        next.delete(preset.id);
                      }
                      return next;
                    })
                  }
                  label={translatePresetName(locale, preset.id, preset.name)}
                />
                <span className="scan-target-row__icon" aria-hidden="true">
                  {targetIcon}
                </span>
                <span className="scan-target-row__tags">
                  {targetTags.map((tag) => (
                    <span key={tag} className="scan-app-tag">
                      {tag}
                    </span>
                  ))}
                </span>
                <span className="mono faint scan-target-row__count">
                  {t("scan.packRules", { count: countLabel })}
                </span>
              </div>
            );
          })}
        </div>

        <div className="action-row">
          <Button
            variant="primary"
            loading={starting}
            disabled={selectedPresets.size === 0 || starting || scanInFlight}
            onClick={() => void startScan()}
          >
            {t("scan.startReadOnly")}
          </Button>
          {scanInFlight ? (
            <Button onClick={() => void cancelScan()}>{t("scan.cancelScan")}</Button>
          ) : null}
          {selectedPolicyRules.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showRulePreview}
              onClick={() => setShowRulePreview((open) => !open)}
            >
              {showRulePreview
                ? t("scan.hideRulePreview")
                : t("scan.previewRulesCount", {
                    enabled: enabledSelectedRuleCount,
                    total: selectedPolicyRules.length,
                  })}
            </Button>
          ) : null}
          {scanId ? <span className="muted mono">Scan ID: {scanId}</span> : null}
        </div>

        {showRulePreview && selectedPolicyRules.length > 0 ? (
          <div className="rule-preview" aria-label="Included rules preview">
            <div className="rule-preview__head">
              <span className="muted">
                {t("scan.rulesEnabledSummary", {
                  enabled: enabledSelectedRuleCount,
                  total: selectedPolicyRules.length,
                })}
              </span>
              {onOpenRules ? (
                <Button variant="ghost" size="sm" onClick={onOpenRules}>
                  {t("scan.editInRegelwerk")}
                </Button>
              ) : null}
            </div>
            <ul className="rule-preview__list">
              {selectedPolicyRules.map((rule) => (
                <li
                  key={`${rule.presetId}/${rule.ruleId}`}
                  className={`rule-preview__row${rule.enabled ? "" : " is-disabled"}`}
                >
                  <div className="rule-preview__identity">
                    <strong>{translateRuleName(locale, rule.ruleId, rule.ruleName)}</strong>
                    <span className="mono muted">{rule.ruleId}</span>
                  </div>
                  <div className="rule-preview__meta">
                    <Badge tone={riskTone(rule.risk)}>{translateRisk(locale, rule.risk)}</Badge>
                    {!rule.enabled ? <span className="pill">{t("scan.disabled")}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <Alert tone="danger" title="Request failed">
            {error}
          </Alert>
        ) : null}
        {page?.status === ScanStatus.ScanStatusFailed ? (
          <Alert tone="danger" title="Scan failed">
            {page.error || "The scanner returned an error."}
          </Alert>
        ) : null}
        {scanInFlight ? (() => {
          const completedRules = page?.progress.completedRules ?? 0;
          const totalRules = page?.progress.totalRules ?? 0;
          const progressFraction = totalRules > 0 ? completedRules / totalRules : 0;
          const liveEta = formatEtaText(
            computeDynamicEta({
              key: "scan:cleanup",
              elapsedSec,
              progressFraction,
              fallbackRangeSec: [5, 12],
            }),
            t,
          );
          return (
            <TaskProgress
              title={t("scan.working")}
              showTimer
              percent={totalRules > 0 && completedRules > 0 ? Math.min(99, Math.round(progressFraction * 100)) : undefined}
              etaText={liveEta}
              meta={`${t("scan.stat.filesDirs", {
                files: page?.progress.files ?? 0,
                dirs: page?.progress.dirs ?? 0,
              })} · ${formatBytes(page?.progress.bytes ?? 0)}`}
              cancelLabel={t("scan.cancelScan")}
              onCancel={() => void cancelScan()}
            />
          );
        })() : null}
      </section>
      ) : null}

      {scanId ? (
        <section className="section scan-results-section">
          {quickCleanResult ? (
            quickCleanResult.failed > 0 ? (
              <div className="plan-error-recovery" role="alert">
                <div>
                  <strong>{t("cleanup.partialFailureTitle", { failed: quickCleanResult.failed })}</strong>
                  <p className="muted" style={{ margin: "3px 0 0" }}>
                    {t("cleanup.partialFailureDesc", {
                      cleaned: quickCleanResult.cleaned.toLocaleString(locale),
                      size: formatBytes(quickCleanResult.bytes),
                    })}
                  </p>
                </div>
                <div className="plan-error-recovery__actions">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={quickCleanBusy}
                    onClick={() => void runQuickCleanSafe()}
                  >
                    {t("cleanup.retryFailed")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setQuickCleanResult(null)}>
                    {t("cleanup.skipContinue")}
                  </Button>
                </div>
              </div>
            ) : (
              <Alert tone="success" title={t("scan.quickClean.doneTitle")}>
                {t("scan.quickClean.doneDesc", {
                  count: quickCleanResult.cleaned.toLocaleString(locale),
                  size: formatBytes(quickCleanResult.bytes),
                })}
                {quickCleanResult.mode === "direct"
                  ? ` · ${t("scan.quickClean.directNote")}`
                  : ` · ${t("scan.quickClean.quarantineNote")}`}
              </Alert>
            )
          ) : null}

          {planError ? (
            <div className="plan-error-recovery" role="alert">
              <div>
                <strong>{t("scan.planError.title")}</strong>
                <p className="muted" style={{ margin: "3px 0 0" }}>{planError}</p>
              </div>
              <div className="plan-error-recovery__actions">
                <Button size="sm" variant="primary" onClick={() => { setPlanError(null); void startScan(); }}>
                  {t("scan.scanAgain")}
                </Button>
                <Button size="sm" onClick={() => void buildPlan()} disabled={building || selectedCount === 0}>
                  {t("scan.planError.retry")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setSelectedByDomain({});
                    setPlanError(null);
                  }}
                >
                  {t("scan.planError.clearSelection")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void navigator.clipboard?.writeText(planError).catch(() => {})}
                >
                  {t("action.copy")}
                </Button>
              </div>
            </div>
          ) : null}

          {error ? (
            <Alert tone="danger" title="Request failed">
              {error}
            </Alert>
          ) : null}

          {scanInFlight ? (() => {
            const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
            const secs = String(elapsedSec % 60).padStart(2, "0");
            const activePacks = presets.filter((p) => selectedPresets.has(p.id));
            const packIcon = (id: string) => {
              if (id.includes("dev")) return MenuIcons.code;
              if (id.includes("office")) return MenuIcons.briefcase;
              if (id.includes("core")) return MenuIcons.layers;
              return MenuIcons.sliders;
            };
            return (
              <div className="scan-stage" role="status" aria-live="polite">
                {stalledSec >= 15 ? (
                  <div className="plan-error-recovery" role="alert">
                    <div>
                      <strong>{t("stall.title", { seconds: stalledSec })}</strong>
                      <p className="muted" style={{ margin: "3px 0 0" }}>{t("stall.desc")}</p>
                    </div>
                    <div className="plan-error-recovery__actions">
                      <Button
                        size="sm"
                        onClick={() => {
                          lastProgressAtRef.current = Date.now();
                          setStalledSec(0);
                        }}
                      >
                        {t("stall.keepWaiting")}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void cancelScan()}
                      >
                        {t("stall.cancelTask")}
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="bento-card scan-stage-hero">
                  <div className="scan-stage-hero__emblem" aria-hidden="true">
                    <svg className="scan-stage-hero__ring" viewBox="0 0 64 64">
                      <circle cx="32" cy="32" r="26" fill="none" stroke="var(--border-strong)" strokeWidth="2" />
                      <path d="M32 6 A26 26 0 0 1 58 32" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
                    </svg>
                    <span className="scan-stage-hero__icon">{MenuIcons.scan}</span>
                  </div>
                  <div className="scan-stage-hero__body">
                    {(() => {
                      const completedRules = page?.progress.completedRules ?? 0;
                      const totalRules = page?.progress.totalRules ?? 0;
                      const progressFraction = totalRules > 0 ? completedRules / totalRules : 0;
                      const rulePct = totalRules > 0 && completedRules > 0
                        ? Math.min(99, Math.round(progressFraction * 100))
                        : undefined;
                      const liveEta = formatEtaText(
                        computeDynamicEta({
                          key: "scan:cleanup",
                          elapsedSec,
                          progressFraction,
                          fallbackRangeSec: [5, 12],
                        }),
                        t,
                      );
                      return (
                        <>
                          <div className="scan-stage-hero__top">
                            <h3 className="scan-stage-hero__title">{t("scan.working")}</h3>
                            <div className="scan-stage-hero__clock-row">
                              <span className="scan-stage-hero__eta muted">{liveEta}</span>
                              <div className="digit-clock" aria-label={`Elapsed ${mins}:${secs}`}>
                                <span className="digit-cell">{mins[0]}</span>
                                <span className="digit-cell">{mins[1]}</span>
                                <span className="digit-sep">:</span>
                                <span className="digit-cell">{secs[0]}</span>
                                <span className="digit-cell">{secs[1]}</span>
                              </div>
                            </div>
                          </div>
                          <Progress
                            value={rulePct}
                            indeterminate={rulePct === undefined}
                            label="Scan progress"
                          />
                        </>
                      );
                    })()}
                    <div className="scan-stage-hero__meta">
                      <span>
                        {t("scan.stat.filesDirs", {
                          files: page?.progress.files ?? 0,
                          dirs: page?.progress.dirs ?? 0,
                        })}
                      </span>
                      <strong>{formatBytes(page?.progress.bytes ?? 0)}</strong>
                      <span className="scan-stage-hero__tip">{scanningTips[tipIndex]}</span>
                    </div>
                  </div>
                  <div className="scan-stage-hero__actions">
                    <button
                      type="button"
                      className="pill-action-btn"
                      onClick={() => void cancelScan()}
                    >
                      <span aria-hidden="true">{MenuIcons.stop}</span>
                      <span>{t("scan.cancelScan")}</span>
                    </button>
                  </div>
                </div>

                {activePacks.length > 0 ? (
                  <div className="bento-card scan-stage-packs">
                    {activePacks.map((preset) => {
                      const packRules = policyRules
                        ? policyRules.filter((rule) => rule.presetId === preset.id)
                        : null;
                      const packEnabled = packRules ? packRules.filter((rule) => rule.enabled).length : preset.ruleCount;
                      return (
                        <div key={preset.id} className="scan-stage-pack">
                          <span className="scan-stage-pack__icon" aria-hidden="true">
                            {packIcon(preset.id)}
                          </span>
                          <div className="scan-stage-pack__info">
                            <strong>{translatePresetName(locale, preset.id, preset.name)}</strong>
                            <span className="muted mono">
                              {preset.id} · {t("scan.packRules", { count: packEnabled })}
                            </span>
                          </div>
                          <span className="scan-stage-pack__status">
                            <span className="scan-spinner" aria-hidden="true" />
                            <span>{t("scan.working")}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })() : null}

          {!scanInFlight && scanTab === "candidates" ? (
            uiMode === "everyday" && completed ? (
              <div className="everyday-scan-view">
                <div className="simple-result-hero">
                  <div className={`simple-result-hero__badge${quickCleanResult && quickCleanResult.cleaned > 0 ? " is-done" : ""}`} aria-hidden="true">
                    {quickCleanResult && quickCleanResult.cleaned > 0 ? "✓" : MenuIcons.sparkles}
                  </div>
                  <h2 className="simple-result-hero__title">
                    {quickCleanResult && quickCleanResult.cleaned > 0
                      ? t("scan.simple.cleanedHero", { size: formatBytes(quickCleanResult.bytes) })
                      : (breakdown?.riskSafeBytes ?? 0) > 0
                        ? t("scan.simple.foundHero", { size: formatBytes(breakdown?.riskSafeBytes ?? 0) })
                        : t("scan.simple.allCleanHero")}
                  </h2>
                  <p className="muted simple-result-hero__sub">
                    {domainGroups.length > 0
                      ? t("scan.simple.reviewRemainingHint", { count: total.toLocaleString(locale) })
                      : t("scan.empty.noneDesc")}
                  </p>
                  <div className="simple-result-hero__actions">
                    {selectedCount > 0 ? (
                      <Button
                        variant="primary"
                        loading={building}
                        disabled={building}
                        onClick={() => void buildPlan()}
                      >
                        {t("scan.simple.cleanSelected", {
                          count: selectedCount.toLocaleString(locale),
                          size: formatBytes(selectedSummary),
                        })}
                      </Button>
                    ) : (breakdown?.riskSafeBytes ?? 0) > 0 ? (
                      <Button
                        variant="primary"
                        loading={quickCleanBusy}
                        disabled={quickCleanBusy}
                        onClick={() => void runQuickCleanSafe()}
                      >
                        {t("scan.quickClean.button", { size: formatBytes(breakdown?.riskSafeBytes ?? 0) })}
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        disabled={starting || quickCleanBusy}
                        onClick={() => {
                          autoCleanTriggeredRef.current = false;
                          setExpandedSimpleDomains(new Set());
                          setSimpleDomainItems({});
                          clearAllSelection();
                          void startScan();
                        }}
                      >
                        <span className="btn-icon" aria-hidden="true">{MenuIcons.refresh}</span>
                        {t("scan.rescan")}
                      </Button>
                    )}
                  </div>
                </div>

                {domainGroups.length > 0 ? (
                  <div className="everyday-scan-list">
                    <div className="simple-batch-bar">
                      <span className="muted" style={{ fontSize: "0.82rem" }}>
                        {selectedCount > 0
                          ? t("scan.quick.selectedBadge", { selected: selectedCount, total })
                          : t("scan.simple.batchHint")}
                      </span>
                      <div className="simple-batch-bar__actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={batchBusy === "simple:all"}
                          disabled={batchBusy !== null}
                          onClick={() => void applyBatchSelect("add", {}, "simple:all")}
                        >
                          {t("scan.batch.selectAllRemaining")}
                        </Button>
                        {selectedCount > 0 ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={batchBusy !== null}
                            onClick={clearAllSelection}
                          >
                            {t("scan.batch.clearAll")}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {domainGroups.map((group) => {
                      const isExpanded = expandedSimpleDomains.has(group.domain);
                      const items = simpleDomainItems[group.domain] ?? [];
                      const isLoadingGroup = !!simpleDomainLoading[group.domain];
                      const isDomainAll = wholeScanSelectedDomains.has(group.domain);
                      const domSelCount = isDomainAll
                        ? group.candidates
                        : (selectedByDomain[group.domain]?.size ?? 0);
                      const groupChecked = domSelCount > 0 && domSelCount >= group.candidates;
                      return (
                        <div key={group.domain} className={`simple-group-card${isExpanded ? " is-expanded" : ""}`}>
                          <div className="simple-group-card__row">
                            <span
                              className="simple-group-card__check"
                              onClick={(ev) => ev.stopPropagation()}
                            >
                              <Checkbox
                                checked={groupChecked}
                                disabled={batchBusy !== null}
                                label=""
                                onCheckedChange={(next) =>
                                  void applyBatchSelect(
                                    next ? "add" : "remove",
                                    { domain: group.domain },
                                    `simple:${group.domain}`,
                                  )
                                }
                              />
                            </span>
                            <button
                              type="button"
                              className="simple-group-card__head"
                              aria-expanded={isExpanded}
                              onClick={() => void toggleSimpleDomain(group.domain)}
                            >
                              <span className="simple-group-card__chev" aria-hidden="true">
                                {isExpanded ? "▾" : "▸"}
                              </span>
                              <span className="everyday-scan-row__info">
                                <strong>{domainLabel(group.domain)}</strong>
                                <span className="muted">
                                  {group.candidates.toLocaleString(locale)} {t("scan.stat.candidates").toLowerCase()}
                                  {domSelCount > 0
                                    ? ` · ${t("scan.quick.selectedBadge", { selected: domSelCount, total: group.candidates })}`
                                    : ""}
                                </span>
                              </span>
                              <strong className="mono">{formatBytes(group.bytes)}</strong>
                            </button>
                          </div>
                          {isExpanded ? (
                            <div className="simple-group-card__body">
                              {isLoadingGroup ? (
                                <p className="muted" style={{ margin: "6px 0", fontSize: "0.82rem" }}>
                                  {t("scan.working")}
                                </p>
                              ) : items.length === 0 ? (
                                <p className="muted" style={{ margin: "6px 0", fontSize: "0.82rem" }}>
                                  {t("scan.empty.noneTitle")}
                                </p>
                              ) : (
                                <ul className="simple-group-items">
                                  {items.map((cand) => {
                                    const checked = selectedIds.has(cand.id);
                                    return (
                                      <li key={cand.id} className="simple-group-item">
                                        <Checkbox
                                          checked={checked}
                                          disabled={cand.protected}
                                          label=""
                                          onCheckedChange={(next) => toggleCandidate(cand.id, next)}
                                        />
                                        <span className="simple-group-item__path mono" title={cand.path}>
                                          {cand.path}
                                        </span>
                                        <Badge tone={riskTone(cand.risk)}>
                                          {translateRisk(locale, cand.risk)}
                                        </Badge>
                                        <span className="mono simple-group-item__size">
                                          {formatBytes(cand.size)}
                                        </span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : completed && candidates.length === 0 && !hasActiveFilters ? (
              <EmptyState
                eyebrow={t("scan.empty.noneEyebrow")}
                title={t("scan.empty.noneTitle")}
                description={t("scan.empty.noneDesc")}
              >
                <Button onClick={() => void startScan()}>{t("scan.scanAgain")}</Button>
              </EmptyState>
            ) : (
              <div className="scan-workspace">
                <DockWorkbench
                  defaultLayout={DEFAULT_SCAN_DOCK}
                  layoutJson={dockLayout}
                  onLayoutChange={onDockLayoutChange}
                  onClosePanel={(pid) =>
                    setHiddenPanels((prev) => {
                      const next = new Set(prev);
                      next.add(pid);
                      return next;
                    })
                  }
                  closePanelLabel={t("dock.panel.hide")}
                  anchorLabels={{
                    left: t("dock.anchor.left"),
                    right: t("dock.anchor.right"),
                    top: t("dock.anchor.top"),
                    bottom: t("dock.anchor.bottom"),
                  }}
                  panels={
                    (sidebarOpen && domainGroups.length > 0 && candidateSummary
                      ? [
                          {
                            id: "domains",
                            title: t("dock.panel.domains"),
                            content: (
                              <div className="scan-breakdown-rail scan-breakdown-rail--docked" aria-label="Scan breakdown">
                                <div className="scan-rail-summary">
                                  <div className="scan-rail-summary__row">
                                    <span className="muted">{t("scan.stat.candidateSize")}</span>
                                    <strong>{formatBytes(candidateSummary.bytes)}</strong>
                                  </div>
                                  <div className="scan-rail-summary__row">
                                    <span className="muted">{t("scan.stat.scanned")}</span>
                                    <span>{formatBytes(page?.summary.bytes ?? 0)}</span>
                                  </div>
                                  {breakdown && candidateSummary.bytes > 0 ? (
                                    <div className="composition-bar" aria-label="Matched size by risk">
                                      {[
                                        { key: "safe", bytes: breakdown.riskSafeBytes, label: translateRisk(locale, "safe") },
                                        { key: "caution", bytes: breakdown.riskCautionBytes, label: translateRisk(locale, "caution") },
                                        { key: "dangerous", bytes: breakdown.riskDangerousBytes, label: translateRisk(locale, "dangerous") },
                                        { key: "protected", bytes: breakdown.riskProtectedBytes, label: translateRisk(locale, "protected") },
                                      ]
                                        .filter((seg) => seg.bytes > 0)
                                        .map((seg) => (
                                          <span
                                            key={seg.key}
                                            className={`composition-bar__seg composition-bar__seg--${seg.key}`}
                                            style={{ width: `${(seg.bytes / candidateSummary.bytes) * 100}%` }}
                                            title={`${seg.label}: ${formatBytes(seg.bytes)} (${((seg.bytes / candidateSummary.bytes) * 100).toFixed(1)}%)`}
                                          />
                                        ))}
                                    </div>
                                  ) : null}
                                </div>

                                <button
                                  type="button"
                                  className={`scan-rail-domain${domainFilter === "all" && ruleFilter === "all" ? " is-active" : ""}`}
                                  onClick={() => {
                                    setDomainFilter("all");
                                    setRuleFilter("all");
                                    setOffset(0);
                                  }}
                                >
                                  <span className="scan-rail-domain__top">
                                    <span>{t("scan.sidebar.allDomains")}</span>
                                    <span className="scan-rail-domain__size">{candidateSummary.candidates}</span>
                                  </span>
                                </button>

                                {domainGroups.map((group) => {
                                  const share =
                                    candidateSummary.bytes > 0
                                      ? (group.bytes / candidateSummary.bytes) * 100
                                      : 0;
                                  const domainActive = domainFilter === group.domain && ruleFilter === "all";
                                  return (
                                    <div key={group.domain} className="scan-rail-group">
                                      <button
                                        type="button"
                                        className={`scan-rail-domain${domainActive ? " is-active" : ""}`}
                                        onClick={() =>
                                          selectDomainFilter(domainActive ? "all" : group.domain)
                                        }
                                      >
                                        <span className="scan-rail-domain__top">
                                          <span>{domainLabel(group.domain)}</span>
                                          <span className="scan-rail-domain__size">
                                            {formatBytes(group.bytes)}
                                          </span>
                                        </span>
                                        <span className="scan-rail-bar" aria-hidden="true">
                                          <span style={{ width: `${Math.max(3, share)}%` }} />
                                        </span>
                                      </button>
                                      <div className="scan-rail-rules">
                                        {group.rules.map((entry) => {
                                          const ruleActive = ruleFilter === entry.ruleId;
                                          return (
                                            <button
                                              key={entry.ruleId}
                                              type="button"
                                              className={`scan-rail-rule${ruleActive ? " is-active" : ""}`}
                                              title={`${entry.ruleId} · ${entry.candidates} · ${formatBytes(entry.bytes)}`}
                                              onClick={() =>
                                                selectRuleFilter(ruleActive ? "all" : entry.ruleId)
                                              }
                                            >
                                              <span className="mono scan-rail-rule__id">{entry.ruleId}</span>
                                              <span className="scan-rail-rule__size">
                                                {formatBytes(entry.bytes)}
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ),
                          },
                          ...(systemGiants.length > 0
                            ? [
                                {
                                  id: "giants",
                                  title: t("dock.panel.giants"),
                                  content: (
                                    <div className="giants-panel">
                                      <p className="muted" style={{ fontSize: "0.76rem", margin: "0 0 8px" }}>
                                        {t("dock.panel.giantsDesc")}
                                      </p>
                                      {systemGiants.map((giant) => (
                                        <div key={giant.id} className="giant-row">
                                          <div className="giant-row__head">
                                            <strong>{giant.name}</strong>
                                            <span className="mono">{formatBytes(giant.bytes)}</span>
                                          </div>
                                          <div className="mono faint" style={{ fontSize: "0.72rem" }}>
                                            {giant.path}
                                          </div>
                                          <p className="muted" style={{ fontSize: "0.75rem", margin: "3px 0 0" }}>
                                            {giant.guidance}
                                          </p>
                                        </div>
                                      ))}
                                    </div>
                                  ),
                                },
                              ]
                            : []),
                          {
                            id: "inspector",
                            title: t("dock.panel.inspector"),
                            content: (() => {
                              const current =
                                detail ??
                                (cursorIndex >= 0 ? filteredCandidates[cursorIndex] : null) ??
                                filteredCandidates[0] ??
                                null;
                              if (!current) {
                                return <p className="muted" style={{ fontSize: "0.78rem" }}>{t("dock.panel.inspectorEmpty")}</p>;
                              }
                              return (
                                <div className="inspector-panel">
                                  <div className="inspector-panel__head">
                                    <Badge tone={riskTone(current.risk)}>
                                      {translateRisk(locale, current.risk)}
                                    </Badge>
                                    <strong className="mono">{formatBytes(current.size)}</strong>
                                  </div>
                                  <div className="inspector-panel__path mono" title={current.path}>
                                    {current.path}
                                  </div>
                                  <dl className="inspector-panel__meta">
                                    <div>
                                      <dt>{t("scan.col.files")}</dt>
                                      <dd className="mono">{current.files}</dd>
                                    </div>
                                    <div>
                                      <dt>{t("scan.col.rules")}</dt>
                                      <dd className="mono">{(current.ruleIds ?? []).join(", ") || "—"}</dd>
                                    </div>
                                    {current.modified ? (
                                      <div>
                                        <dt>{t("dock.panel.inspectorModified")}</dt>
                                        <dd className="mono">{formatDateTime(current.modified)}</dd>
                                      </div>
                                    ) : null}
                                    {(current.evidence ?? []).length > 0 ? (
                                      <div>
                                        <dt>{t("scan.drawer.evidence")}</dt>
                                        <dd className="muted">{(current.evidence ?? []).join(" · ")}</dd>
                                      </div>
                                    ) : null}
                                  </dl>
                                  <div className="inspector-panel__actions">
                                    <Button size="sm" onClick={() => void bridge.revealPath(current.path)}>
                                      {t("storage.action.openFolder")}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => void navigator.clipboard?.writeText(current.path)}
                                    >
                                      {t("action.copy")}
                                    </Button>
                                  </div>
                                </div>
                              );
                            })(),
                          },
                        ]
                      : []
                    ).filter((p) => !hiddenPanels.has(p.id))
                  }
                >

                <div className="scan-table-pane">
                  <div className="scan-filters scan-filters--compact" role="region" aria-label="Filter scan results">
                    <Input
                      aria-label="Filter candidates by path or rule"
                      placeholder={t("scan.filterPlaceholder")}
                      data-kustos-search="true"
                      data-cmd-field="scan-filter"
                      value={query}
                      onChange={(event) => applyFilter(() => setQuery(event.target.value))}
                    />
                    <div className="filter-popover-anchor">
                      {(() => {
                        const activeFilterCount =
                          (riskFilter !== "all" ? 1 : 0) +
                          (minSizeFilter !== "0" ? 1 : 0) +
                          (ruleFilter !== "all" ? 1 : 0) +
                          (ageDaysFilter !== "0" ? 1 : 0) +
                          (selectedOnlyFilter ? 1 : 0);
                        return (
                          <>
                            <button
                              ref={filterTriggerRef}
                              type="button"
                              className={`filter-popover-trigger${activeFilterCount > 0 || filterPopoverOpen ? " is-active" : ""}`}
                              aria-expanded={filterPopoverOpen}
                              aria-haspopup="dialog"
                              onClick={() => setFilterPopoverOpen((open) => !open)}
                            >
                              {MenuIcons.sliders}
                              <span>{t("filter.button")}</span>
                              {activeFilterCount > 0 ? (
                                <span className="filter-popover-trigger__badge">{activeFilterCount}</span>
                              ) : null}
                            </button>
                            {filterPopoverOpen
                              ? createPortal(
                              <div
                                ref={filterPopoverRef}
                                className="filter-popover filter-popover--portal"
                                role="dialog"
                                aria-label={t("filter.button")}
                                style={{ top: `${filterPopoverPos.top}px`, left: `${filterPopoverPos.left}px` }}
                              >
                                <div className="filter-popover__section">
                                  <span className="filter-popover__label">{t("filter.presetsLabel")}</span>
                                  <div className="filter-popover__chips">
                                    <button
                                      type="button"
                                      className={`filter-chip${riskFilter === Risk.RiskSafe && minSizeFilter === String(10 * 1024 * 1024) ? " is-active" : ""}`}
                                      onClick={() =>
                                        applyFilter(() => {
                                          const active = riskFilter === Risk.RiskSafe && minSizeFilter === String(10 * 1024 * 1024);
                                          setRiskFilter(active ? "all" : Risk.RiskSafe);
                                          setMinSizeFilter(active ? "0" : String(10 * 1024 * 1024));
                                          setSortBy("size-desc");
                                        })
                                      }
                                    >
                                      {t("filter.preset.safeLarge")}
                                    </button>
                                    <button
                                      type="button"
                                      className={`filter-chip${riskFilter === Risk.RiskSafe && minSizeFilter === "0" ? " is-active" : ""}`}
                                      onClick={() =>
                                        applyFilter(() => {
                                          setRiskFilter(riskFilter === Risk.RiskSafe && minSizeFilter === "0" ? "all" : Risk.RiskSafe);
                                          setMinSizeFilter("0");
                                        })
                                      }
                                    >
                                      {t("filter.preset.safeOnly")}
                                    </button>
                                    <button
                                      type="button"
                                      className={`filter-chip${riskFilter === Risk.RiskCaution ? " is-active" : ""}`}
                                      onClick={() =>
                                        applyFilter(() => {
                                          setRiskFilter(riskFilter === Risk.RiskCaution ? "all" : Risk.RiskCaution);
                                        })
                                      }
                                    >
                                      {t("filter.preset.cautionOnly")}
                                    </button>
                                  </div>
                                </div>

                                <div className="filter-popover__section">
                                  <span className="filter-popover__label">{t("scan.col.risk")}</span>
                                  <div className="filter-popover__chips">
                                    {[
                                      { value: "all", label: t("filter.allRisks") },
                                      { value: Risk.RiskSafe, label: translateRisk(locale, Risk.RiskSafe) },
                                      { value: Risk.RiskCaution, label: translateRisk(locale, Risk.RiskCaution) },
                                      { value: Risk.RiskDangerous, label: translateRisk(locale, Risk.RiskDangerous) },
                                      { value: Risk.RiskProtected, label: translateRisk(locale, Risk.RiskProtected) },
                                    ].map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        className={`filter-chip${riskFilter === opt.value ? " is-active" : ""}`}
                                        onClick={() => selectRiskFilter(opt.value)}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="filter-popover__section">
                                  <span className="filter-popover__label">{t("scan.col.size")}</span>
                                  <div className="filter-popover__chips">
                                    {[
                                      { value: "0", label: t("filter.anySize") },
                                      { value: String(1024 * 1024), label: "≥ 1 MB" },
                                      { value: String(10 * 1024 * 1024), label: "≥ 10 MB" },
                                      { value: String(100 * 1024 * 1024), label: "≥ 100 MB" },
                                    ].map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        className={`filter-chip${minSizeFilter === opt.value ? " is-active" : ""}`}
                                        onClick={() => applyFilter(() => setMinSizeFilter(opt.value))}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="filter-popover__section">
                                  <span className="filter-popover__label">{t("filter.ageLabel")}</span>
                                  <div className="filter-popover__chips">
                                    {[
                                      { value: "0", label: t("filter.ageAny") },
                                      { value: "7", label: t("filter.age7d") },
                                      { value: "30", label: t("filter.age30d") },
                                      { value: "90", label: t("filter.age90d") },
                                    ].map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        className={`filter-chip${ageDaysFilter === opt.value ? " is-active" : ""}`}
                                        onClick={() => applyFilter(() => setAgeDaysFilter(opt.value))}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="filter-popover__section">
                                  <span className="filter-popover__label">{t("filter.selectionLabel")}</span>
                                  <div className="filter-popover__chips">
                                    <button
                                      type="button"
                                      className={`filter-chip${!selectedOnlyFilter ? " is-active" : ""}`}
                                      onClick={() => applyFilter(() => setSelectedOnlyFilter(false))}
                                    >
                                      {t("filter.selectionAll")}
                                    </button>
                                    <button
                                      type="button"
                                      className={`filter-chip${selectedOnlyFilter ? " is-active" : ""}`}
                                      onClick={() => applyFilter(() => setSelectedOnlyFilter(true))}
                                    >
                                      {t("filter.selectionOnly")} ({selectedIds.size})
                                    </button>
                                  </div>
                                </div>

                                {(!sidebarOpen || hiddenPanels.has("domains") || domainGroups.length === 0) ? (
                                  <div className="filter-popover__section">
                                    <span className="filter-popover__label">{t("scan.col.rules")}</span>
                                    <Select
                                      aria-label="Filter by rule"
                                      value={ruleFilter}
                                      options={[
                                        { value: "all", label: t("filter.allRules") },
                                        ...availableRuleIds.map((id) => {
                                          const count = ruleCountMap.get(id);
                                          return {
                                            value: id,
                                            label: count !== undefined ? `${id} (${count})` : id,
                                          };
                                        }),
                                      ]}
                                      onChange={(event) => selectRuleFilter(event.target.value)}
                                    />
                                  </div>
                                ) : null}

                                <div className="filter-popover__foot">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={!hasActiveFilters && ageDaysFilter === "0" && !selectedOnlyFilter}
                                    onClick={() => {
                                      setAgeDaysFilter("0");
                                      setSelectedOnlyFilter(false);
                                      clearFilters();
                                    }}
                                  >
                                    {t("filter.clear")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => setFilterPopoverOpen(false)}
                                  >
                                    {t("action.done")}
                                  </Button>
                                </div>
                              </div>,
                              document.body,
                            ) : null}
                          </>
                        );
                      })()}
                    </div>
                    <Select
                      aria-label="Sort candidates"
                      value={sortBy}
                      options={[
                        { value: "default", label: t("sort.default") },
                        { value: "size-desc", label: t("sort.largest") },
                        { value: "size-asc", label: t("sort.smallest") },
                        { value: "path-asc", label: t("sort.pathAsc") },
                      ]}
                      onChange={(event) => applyFilter(() => setSortBy(event.target.value))}
                    />
                    <button
                      type="button"
                      className="sort-dir-btn"
                      aria-label={t("filter.toggleSortDir")}
                      title={t("filter.toggleSortDir")}
                      onClick={() =>
                        applyFilter(() =>
                          setSortBy((cur) => (cur === "size-asc" ? "size-desc" : "size-asc")),
                        )
                      }
                    >
                      {sortBy === "size-asc" ? "↑" : "↓"}
                    </button>
                    {completed && total > 0 ? (() => {
                      const activeScope = {
                        query: query.trim() || undefined,
                        domain: domainFilter !== "all" ? domainFilter : undefined,
                        risk: riskFilter !== "all" ? riskFilter : undefined,
                        ruleId: ruleFilter !== "all" ? ruleFilter : undefined,
                        minBytes: Number(minSizeFilter) > 0 ? Number(minSizeFilter) : undefined,
                      };
                      return (
                        <div className="scan-batch-inline">
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={batchBusy === "filtered:add"}
                            disabled={batchBusy !== null}
                            onClick={() => void applyBatchSelect("add", activeScope, "filtered:add")}
                          >
                            {t("scan.batch.selectMatching", { count: total.toLocaleString(locale) })}
                          </Button>
                          {selectedCount > 0 && hasActiveFilters ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={batchBusy === "filtered:rm"}
                              disabled={batchBusy !== null}
                              onClick={() => void applyBatchSelect("remove", activeScope, "filtered:rm")}
                            >
                              {t("scan.batch.deselectMatching")}
                            </Button>
                          ) : null}
                          {selectedCount > 0 ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={batchBusy !== null}
                              onClick={clearAllSelection}
                            >
                              {t("scan.batch.clearAll")} ({selectedCount})
                            </Button>
                          ) : null}
                        </div>
                      );
                    })() : null}
                    {domainFilter !== "all" ? (
                      <button
                        type="button"
                        className="filter-chip is-active"
                        aria-label="Remove domain filter"
                        onClick={() => selectDomainFilter("all")}
                      >
                        {domainLabel(domainFilter)} ×
                      </button>
                    ) : null}
                    {hasActiveFilters ? (
                      <Button variant="ghost" size="sm" onClick={clearFilters}>
                        {t("filter.clear")}
                      </Button>
                    ) : null}
                    <span className="muted scan-filters__count">
                      {filteredCandidates.length} / {total}
                    </span>
                  </div>

                  {filteredCandidates.length === 0 ? (
                    <EmptyState
                      eyebrow={t("scan.empty.filteredEyebrow")}
                      title={t("scan.empty.filteredTitle")}
                      description={t("scan.empty.filteredDesc")}
                    >
                      <Button onClick={clearFilters}>{t("filter.clear")}</Button>
                    </EmptyState>
                  ) : (
                    <div className="scan-table-stage">
                    <div
                      ref={scanScrollRef}
                      className="data-table-wrap scan-table-scroll"
                      aria-label="Scan candidates"
                      onScroll={(event) => {
                        const el = event.currentTarget;
                        const max = el.scrollHeight - el.clientHeight;
                        if (max <= 0 || filteredCandidates.length === 0) return;
                        const ratio = Math.max(0, Math.min(1, el.scrollTop / max));
                        const approxIdx = Math.round(ratio * (filteredCandidates.length - 1));
                        setActiveDotIdx(approxIdx);
                      }}
                    >
                      <table className="data-table">
                        <colgroup>
                          <col className="col-select" />
                          <col className="col-index" />
                          <col />
                          <col className="col-risk" />
                          <col className="col-size" />
                          <col className="col-files" />
                          <col className="col-rules" />
                          <col className="col-actions" />
                        </colgroup>
                        <thead>
                          <tr>
                            <th aria-label="Select" />
                            <th className="index-cell" aria-label="Row number">#</th>
                            <th>{t("scan.col.path")}</th>
                            <th>{t("scan.col.risk")}</th>
                            <th className="num">{t("scan.col.size")}</th>
                            <th className="num">{t("scan.col.files")}</th>
                            <th>{t("scan.col.rules")}</th>
                            <th aria-label="Actions" />
                          </tr>
                        </thead>
                        <tbody>
                          {filteredCandidates.map((candidate, index) => {
                            const isSelected = selectedIds.has(candidate.id);
                            const isCursor = index === cursorIndex;
                            const rowClass = [
                              isSelected ? "is-selected" : "",
                              isCursor ? "is-cursor" : "",
                            ]
                              .filter(Boolean)
                              .join(" ");
                            const rowMenuItems = buildCandidateMenuItems(candidate, index);
                            return (
                              <tr
                                key={candidate.id}
                                data-row-index={index}
                                data-cursor={isCursor ? "true" : undefined}
                                className={rowClass || undefined}
                                onClick={() => setCursorIndex(index)}
                                onDoubleClick={() => {
                                  setCursorIndex(index);
                                  setDetail(candidate);
                                }}
                                onContextMenu={(event) => {
                                  event.preventDefault();
                                  setCursorIndex(index);
                                  setContextMenu({
                                    x: event.clientX,
                                    y: event.clientY,
                                    items: rowMenuItems,
                                  });
                                }}
                              >
                                <td
                                  className="select-cell"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <Checkbox
                                    checked={selectedIds.has(candidate.id)}
                                    onCheckedChange={(checked) =>
                                      toggleCandidate(candidate.id, checked)
                                    }
                                    label={<span className="sr-only">Select {candidate.path}</span>}
                                  />
                                </td>
                                <td className="index-cell">{index + 1}</td>
                                <td>
                                  <PathDisplay path={candidate.path} />
                                </td>
                                <td>
                                  <Badge tone={riskTone(candidate.risk)}>
                                    {translateRisk(locale, candidate.risk)}
                                  </Badge>
                                </td>
                                <td className="num">{formatBytes(candidate.size)}</td>
                                <td className="num">{candidate.files}</td>
                                <td
                                  className="rule-cell"
                                  title={(candidate.ruleIds ?? []).join(", ")}
                                >
                                  {(candidate.ruleIds ?? [])[0] ?? "—"}
                                  {(candidate.ruleIds?.length ?? 0) > 1
                                    ? ` +${(candidate.ruleIds?.length ?? 1) - 1}`
                                    : ""}
                                </td>
                                <td className="actions-cell" onClick={(event) => event.stopPropagation()}>
                                  <Menu
                                    label={MenuIcons.more}
                                    ariaLabel={`Actions for ${candidate.path}`}
                                    items={rowMenuItems}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {(() => {
                      const count = filteredCandidates.length;
                      const maxDots = Math.min(7, count);
                      const positionalNodes: DotRailNode[] =
                        maxDots >= 2
                          ? Array.from({ length: maxDots }, (_, slot) => {
                              const idx =
                                slot === maxDots - 1
                                  ? count - 1
                                  : Math.round((slot / (maxDots - 1)) * (count - 1));
                              const item = filteredCandidates[idx];
                              return {
                                id: String(idx),
                                label: `#${offset + idx + 1}`,
                                meta: item ? formatBytes(item.size) : undefined,
                              };
                            })
                          : [];
                      const nearestNode =
                        positionalNodes.length > 0
                          ? positionalNodes.reduce((best, node) =>
                              Math.abs(Number(node.id) - activeDotIdx) <
                              Math.abs(Number(best.id) - activeDotIdx)
                                ? node
                                : best,
                            )
                          : null;
                      return (
                        <div className="scan-table-gutter">
                          <NodeDotRail
                            floating={false}
                            ariaLabel={t("rail.positions")}
                            topLabel={t("rail.jumpTop")}
                            bottomLabel={t("rail.jumpBottom")}
                            onScrollTop={() => {
                              setActiveDotIdx(0);
                              scanScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            onScrollBottom={() => {
                              setActiveDotIdx(Math.max(0, count - 1));
                              scanScrollRef.current?.scrollTo({
                                top: scanScrollRef.current.scrollHeight,
                                behavior: "smooth",
                              });
                            }}
                            activeId={nearestNode?.id ?? null}
                            nodes={positionalNodes}
                            onSelect={(id) => {
                              const targetIdx = Number(id);
                              setActiveDotIdx(targetIdx);
                              setCursorIndex(targetIdx);
                              const rowEl = scanScrollRef.current?.querySelector<HTMLElement>(
                                `tr[data-row-index="${targetIdx}"]`,
                              );
                              rowEl?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                          />
                        </div>
                      );
                    })()}
                    </div>
                  )}

                  {selectedDomainsList.length > 0 ? (
                    <div className="active-filters" aria-label={t("scan.quick.selectedDomains")}>
                      <span className="muted">{t("scan.quick.selectedDomains")}:</span>
                      {selectedDomainsList.map((g) => (
                        <button
                          key={g.domain}
                          type="button"
                          className="filter-chip"
                          onClick={() =>
                            void applyBatchSelect("remove", { domain: g.domain }, `rm:${g.domain}`)
                          }
                        >
                          {domainLabel(g.domain)} ({selectedByDomain[g.domain]?.size ?? 0}) ×
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div className="scan-footer">
                    <div className="scan-footer__left">
                      <span className="muted">
                        {t("scan.pager", {
                          page: currentPage,
                          pages: totalPages,
                          range:
                            total === 0
                              ? "0"
                              : `${offset + 1}–${Math.min(offset + pageLimit, total)}`,
                          total,
                        })}
                        {cursorIndex >= 0 ? ` · #${cursorIndex + 1}` : ""}
                      </span>
                      <Select
                        aria-label="Items per page"
                        value={String(pageSize)}
                        options={PAGE_SIZE_OPTIONS.map((count) => ({
                          value: String(count),
                          label: t("scan.perPage", { count }),
                        }))}
                        onChange={(event) => {
                          const nextSize = Number(event.target.value) || DEFAULT_PAGE_SIZE;
                          setPageSize(nextSize);
                          setOffset(0);
                          setCursorIndex(-1);
                        }}
                      />
                      <Button
                        size="sm"
                        disabled={offset === 0}
                        onClick={() => setOffset(Math.max(0, offset - pageLimit))}
                      >
                        {t("scan.prev")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={offset + pageLimit >= total}
                        onClick={() => setOffset(offset + pageLimit)}
                      >
                        {t("scan.next")}
                      </Button>
                    </div>
                    <div className="scan-footer__right">
                      <span className="muted">
                        {t("scan.selectedOnPage", {
                          count: selectedCount,
                          size: formatBytes(selectedSummary),
                        })}
                      </span>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={building}
                        disabled={!completed || selectedCount === 0}
                        onClick={() => void buildPlan()}
                      >
                        {t("scan.buildPlanCount", { count: selectedCount })}
                      </Button>
                    </div>
                  </div>
                </div>
                </DockWorkbench>
              </div>
            )
          ) : null}

          {!scanInFlight && scanTab === "quick" ? (
            <>
              {selectedDomainsList.length > 0 ? (
                <div className="active-filters" style={{ flexShrink: 0 }} aria-label={t("scan.quick.selectedDomains")}>
                  <span className="muted">{t("scan.quick.selectedDomains")}:</span>
                  {selectedDomainsList.map((g) => {
                    const count = selectedByDomain[g.domain]?.size ?? 0;
                    return (
                      <button
                        key={g.domain}
                        type="button"
                        className="filter-chip"
                        onClick={() =>
                          void applyBatchSelect("remove", { domain: g.domain }, `rm:${g.domain}`)
                        }
                      >
                        {domainLabel(g.domain)} ({count}) ×
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="scan-quick-scroll" aria-label="Quick select by domain">
                <p className="muted">{t("scan.quick.intro")}</p>
                {domainGroups.length === 0 ? (
                  <EmptyState
                    eyebrow={t("scan.empty.noneEyebrow")}
                    title={t("scan.empty.noneTitle")}
                    description={t("scan.empty.noneDesc")}
                  />
                ) : (
                  domainGroups.map((group) => {
                    const share =
                      candidateSummary && candidateSummary.bytes > 0
                        ? (group.bytes / candidateSummary.bytes) * 100
                        : 0;
                    const domSelected = selectedByDomain[group.domain]?.size ?? 0;
                    return (
                      <div
                        key={group.domain}
                        className={`quick-domain-card${domSelected > 0 ? " is-selected" : ""}`}
                      >
                        <div className="quick-domain-card__head">
                          <div className="quick-domain-card__meta">
                            <strong>{domainLabel(group.domain)}</strong>
                            {domSelected > 0 ? (
                              <Badge tone="info">
                                {t("scan.quick.selectedBadge", {
                                  selected: domSelected,
                                  total: group.candidates,
                                })}
                              </Badge>
                            ) : null}
                            <span className="meta-count">
                              {formatBytes(group.bytes)} ({share.toFixed(0)}%) ·{" "}
                              {t("overview.note.itemsCount", { count: group.candidates })}
                            </span>
                          </div>
                          <div className="quick-domain-card__actions">
                            {group.hasSafe ? (
                              <Button
                                size="sm"
                                variant="primary"
                                loading={batchBusy === `safe:${group.domain}`}
                                disabled={batchBusy !== null}
                                onClick={() =>
                                  void applyBatchSelect(
                                    "add",
                                    { domain: group.domain, risk: Risk.RiskSafe },
                                    `safe:${group.domain}`,
                                  )
                                }
                              >
                                {t("scan.quick.selectSafe")}
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              loading={batchBusy === `all:${group.domain}`}
                              disabled={batchBusy !== null}
                              onClick={() =>
                                void applyBatchSelect(
                                  "add",
                                  { domain: group.domain },
                                  `all:${group.domain}`,
                                )
                              }
                            >
                              {t("scan.quick.selectAll")}
                            </Button>
                            {domSelected > 0 ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={batchBusy === `rm:${group.domain}`}
                                disabled={batchBusy !== null}
                                onClick={() =>
                                  void applyBatchSelect(
                                    "remove",
                                    { domain: group.domain },
                                    `rm:${group.domain}`,
                                  )
                                }
                              >
                                {t("scan.quick.clearGroup")}
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                selectDomainFilter(group.domain);
                                setScanTab("candidates");
                              }}
                            >
                              {t("scan.quick.viewItems")}
                            </Button>
                          </div>
                        </div>

                        <div className="scan-rail-bar" aria-hidden="true">
                          <span style={{ width: `${Math.max(2, share)}%` }} />
                        </div>

                        <div className="quick-domain-rules">
                          {group.rules.map((entry) => {
                            const ruleSet = selectedByRule[entry.ruleId];
                            const hasRuleSelected = (ruleSet?.size ?? 0) > 0;
                            return (
                              <div key={entry.ruleId} className="quick-rule-row">
                                <div className="quick-rule-row__left">
                                  <span className="mono">{entry.ruleId}</span>
                                  <Badge tone={riskTone(entry.risk)}>
                                    {translateRisk(locale, entry.risk)}
                                  </Badge>
                                  {hasRuleSelected ? (
                                    <Badge tone="info">
                                      {ruleSet?.has(`__domain_${group.domain}__`)
                                        ? t("scan.quick.selectedBadge", {
                                            selected: entry.candidates,
                                            total: entry.candidates,
                                          })
                                        : t("scan.quick.selectedBadge", {
                                            selected: ruleSet?.size ?? 0,
                                            total: entry.candidates,
                                          })}
                                    </Badge>
                                  ) : null}
                                </div>
                                <div className="quick-rule-row__right">
                                  <span className="muted">
                                    {t("overview.note.itemsCount", { count: entry.candidates })}
                                  </span>
                                  <strong>{formatBytes(entry.bytes)}</strong>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    loading={batchBusy === `rule:${entry.ruleId}`}
                                    disabled={batchBusy !== null}
                                    onClick={() =>
                                      void applyBatchSelect(
                                        "add",
                                        { ruleId: entry.ruleId },
                                        `rule:${entry.ruleId}`,
                                      )
                                    }
                                  >
                                    {t("scan.quick.selectAll")}
                                  </Button>
                                  {hasRuleSelected ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      loading={batchBusy === `rmrule:${entry.ruleId}`}
                                      disabled={batchBusy !== null}
                                      onClick={() =>
                                        void applyBatchSelect(
                                          "remove",
                                          { ruleId: entry.ruleId },
                                          `rmrule:${entry.ruleId}`,
                                        )
                                      }
                                    >
                                      {t("scan.quick.clearGroup")}
                                    </Button>
                                  ) : null}
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      selectRuleFilter(entry.ruleId);
                                      setScanTab("candidates");
                                    }}
                                  >
                                    {t("scan.quick.viewItems")}
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="sticky-actions">
                <span className="muted">
                  {t("scan.quick.selectedTotal", { count: selectedCount })}
                </span>
                <div className="action-row compact">
                  {selectedCount > 0 ? (
                    <Button variant="ghost" onClick={clearAllSelection}>
                      {t("scan.quick.clearSelection")}
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    loading={building}
                    disabled={!completed || selectedCount === 0}
                    onClick={() => void buildPlan()}
                  >
                    {t("scan.buildPlanCount", { count: selectedCount })}
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <Drawer
        open={detail !== null}
        initialFocusRef={detailPathRef}
        onOpenChange={(open) => {
          if (!open) {
            setDetail(null);
            setCopiedPath(false);
            setCopiedField(null);
            setRevealError(null);
          }
        }}
        title={t("scan.drawer.title")}
        description={t("scan.drawer.desc")}
        footer={
          detail ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setRevealError(null);
                  void bridge.revealPath(detail.path).catch((cause) => {
                    setRevealError(errorMessage(cause));
                  });
                }}
              >
                {t("scan.drawer.reveal")} <kbd className="btn-kbd" aria-hidden="true">e</kbd>
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(detail.path).then(() => {
                    setCopiedPath(true);
                    window.setTimeout(() => setCopiedPath(false), 1600);
                  });
                }}
              >
                {copiedPath ? t("scan.drawer.copied") : t("scan.drawer.copyPath")}{" "}
                <kbd className="btn-kbd" aria-hidden="true">y</kbd>
              </Button>
              <Button
                variant={selectedIds.has(detail.id) ? "secondary" : "primary"}
                onClick={() => {
                  toggleCandidate(detail.id, !selectedIds.has(detail.id));
                }}
              >
                {selectedIds.has(detail.id) ? t("scan.drawer.remove") : t("scan.drawer.add")}{" "}
                <kbd className="btn-kbd" aria-hidden="true">x</kbd>
              </Button>
            </>
          ) : null
        }
      >
        {revealError ? (
          <Alert tone="danger" title="Could not open Explorer">
            {revealError}
          </Alert>
        ) : null}
        {detail ? (
          <dl
            className="detail-list"
            onKeyDown={(event) => {
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>('[tabindex="0"]'),
              );
              const idx = items.indexOf(document.activeElement as HTMLElement);
              if (idx < 0) {
                return;
              }
              if (event.key === "j" || event.key === "ArrowDown") {
                event.preventDefault();
                event.stopPropagation();
                items[Math.min(items.length - 1, idx + 1)]?.focus();
              } else if (event.key === "k" || event.key === "ArrowUp") {
                event.preventDefault();
                event.stopPropagation();
                items[Math.max(0, idx - 1)]?.focus();
              } else if (event.key === "y" || event.key === "Enter") {
                const value = items[idx]?.dataset.copyValue;
                if (value) {
                  event.preventDefault();
                  event.stopPropagation();
                  void navigator.clipboard?.writeText(value).catch(() => {});
                  const label = items[idx]?.dataset.fieldLabel ?? "value";
                  setCopiedField(label);
                  window.setTimeout(() => setCopiedField(null), 1500);
                }
              }
            }}
          >
            <div
              ref={detailPathRef}
              tabIndex={0}
              data-field-label="Path"
              data-copy-value={detail.path}
            >
              <dt>{t("scan.col.path")} {copiedField === "Path" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>
                <PathDisplay path={detail.path} />
              </dd>
            </div>
            <div tabIndex={0} data-field-label="Risk" data-copy-value={translateRisk(locale, detail.risk)}>
              <dt>{t("scan.col.risk")} {copiedField === "Risk" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>
                <Badge tone={riskTone(detail.risk)}>{translateRisk(locale, detail.risk)}</Badge>
              </dd>
            </div>
            <div tabIndex={0} data-field-label="Size" data-copy-value={formatBytes(detail.size)}>
              <dt>{t("scan.col.size")} {copiedField === "Size" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{formatBytes(detail.size)}</dd>
            </div>
            <div tabIndex={0} data-field-label="Files" data-copy-value={String(detail.files)}>
              <dt>{t("scan.col.files")} {copiedField === "Files" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{detail.files}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Modified"
              data-copy-value={formatDateTime(detail.modified)}
            >
              <dt>{t("scan.drawer.modified")} {copiedField === "Modified" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{formatDateTime(detail.modified)}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Rules"
              data-copy-value={(detail.ruleIds ?? []).join(", ")}
            >
              <dt>{t("scan.col.rules")} {copiedField === "Rules" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{(detail.ruleIds ?? []).join(", ") || "—"}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Evidence"
              data-copy-value={(detail.evidence ?? []).join(", ")}
            >
              <dt>{t("scan.drawer.evidence")} {copiedField === "Evidence" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{(detail.evidence ?? []).join(", ") || "—"}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Requires elevation"
              data-copy-value={detail.requires?.elevation ? t("scan.drawer.yes") : t("scan.drawer.no")}
            >
              <dt>{t("scan.drawer.elevation")} {copiedField === "Requires elevation" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{detail.requires?.elevation ? t("scan.drawer.yes") : t("scan.drawer.no")}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Apps to close"
              data-copy-value={(detail.requires?.appClosed ?? []).join(", ")}
            >
              <dt>{t("scan.drawer.appsToClose")} {copiedField === "Apps to close" ? `· ${t("scan.drawer.copied")}` : ""}</dt>
              <dd>{(detail.requires?.appClosed ?? []).join(", ") || "—"}</dd>
            </div>
          </dl>
        ) : null}
      </Drawer>

      <Dialog
        open={newScanOpen}
        onOpenChange={setNewScanOpen}
        title={t("action.newScan")}
        description={t("scan.intro")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewScanOpen(false)}>
              {t("action.cancel")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
            </Button>
            <Button
              variant="primary"
              loading={starting}
              disabled={selectedPresets.size === 0 || starting || scanInFlight}
              onClick={() => void startScan()}
            >
              {t("scan.startReadOnly")} <kbd className="btn-kbd" aria-hidden="true">Enter</kbd>
            </Button>
          </>
        }
      >
        <div className="preset-choice-grid" aria-label="Preset selection">
          {presets.map((preset) => {
            const packRules = policyRules
              ? policyRules.filter((rule) => rule.presetId === preset.id)
              : null;
            const packEnabled = packRules ? packRules.filter((rule) => rule.enabled).length : null;
            const description =
              packRules && packEnabled !== null
                ? `${preset.id} · ${t("scan.packEnabled", { enabled: packEnabled, total: packRules.length })}`
                : `${preset.id} · ${t("scan.packRules", { count: preset.ruleCount })}`;
            return (
              <Checkbox
                key={preset.id}
                checked={selectedPresets.has(preset.id)}
                disabled={starting || scanInFlight}
                onCheckedChange={(checked) =>
                  setSelectedPresets((previous) => {
                    const next = new Set(previous);
                    if (checked) {
                      next.add(preset.id);
                    } else {
                      next.delete(preset.id);
                    }
                    return next;
                  })
                }
                label={translatePresetName(locale, preset.id, preset.name)}
                description={description}
              />
            );
          })}
        </div>
        {selectedPolicyRules.length > 0 ? (
          <div className="action-row">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showRulePreview}
              onClick={() => setShowRulePreview((open) => !open)}
            >
              {showRulePreview
                ? t("scan.hideRulePreview")
                : t("scan.previewRulesCount", {
                    enabled: enabledSelectedRuleCount,
                    total: selectedPolicyRules.length,
                  })}
            </Button>
          </div>
        ) : null}
        {showRulePreview && selectedPolicyRules.length > 0 ? (
          <div className="rule-preview" aria-label="Included rules preview">
            <div className="rule-preview__head">
              <span className="muted">
                {t("scan.rulesEnabledSummary", {
                  enabled: enabledSelectedRuleCount,
                  total: selectedPolicyRules.length,
                })}
              </span>
              {onOpenRules ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setNewScanOpen(false);
                    onOpenRules();
                  }}
                >
                  {t("scan.editInRegelwerk")}
                </Button>
              ) : null}
            </div>
            <ul className="rule-preview__list">
              {selectedPolicyRules.map((rule) => (
                <li
                  key={`${rule.presetId}/${rule.ruleId}`}
                  className={`rule-preview__row${rule.enabled ? "" : " is-disabled"}`}
                >
                  <div className="rule-preview__identity">
                    <strong>{translateRuleName(locale, rule.ruleId, rule.ruleName)}</strong>
                    <span className="mono muted">{rule.ruleId}</span>
                  </div>
                  <div className="rule-preview__meta">
                    <Badge tone={riskTone(rule.risk)}>{translateRisk(locale, rule.risk)}</Badge>
                    {!rule.enabled ? <span className="pill">{t("scan.disabled")}</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={warningsOpen}
        onOpenChange={setWarningsOpen}
        title={t("scan.warningsTitle", { count: warnings.length })}
        footer={
          <Button size="sm" onClick={() => setWarningsOpen(false)}>
            {t("action.close")} <kbd className="btn-kbd" aria-hidden="true">Esc</kbd>
          </Button>
        }
      >
        <VirtualList
          items={warnings}
          itemHeight={28}
          maxHeight={360}
          ariaLabel="Scan warnings"
          renderItem={(warning) => <span title={warning}>• {warning}</span>}
        />
      </Dialog>
      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
}

