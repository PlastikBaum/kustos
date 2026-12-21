import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Input,
  PathDisplay,
  Progress,
  ScrollBox,
  Select,
  VirtualList,
  type BadgeTone,
} from "../../components/ui";
import {
  bridge,
  Risk,
  ScanStatus,
  type Candidate,
  type Plan,
  type PolicyRule,
  type PresetSummary,
  type ScanPage as ScanPageResult,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, titleCase } from "../../lib/format";
import { hasBlockingDialogOpen, isEditableTarget } from "../../lib/keybindings";

const PAGE_SIZE = 20;
const POLL_MS = 400;

type Props = {
  presets: PresetSummary[];
  policyRules?: PolicyRule[] | null;
  defaultPresetIds?: string[] | null;
  onPlanBuilt: (plan: Plan) => void;
  onOpenRules?: () => void;
  initialScanId?: string | null;
  onScanStarted?: (scanId: string) => void;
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

function statusTone(status: ScanStatus): BadgeTone {
  switch (status) {
    case ScanStatus.ScanStatusCompleted:
      return "success";
    case ScanStatus.ScanStatusCancelled:
      return "warning";
    case ScanStatus.ScanStatusFailed:
      return "danger";
    default:
      return "info";
  }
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
}: Props) {
  const { t } = useI18n();
  const [selectedPresets, setSelectedPresets] = useState<Set<string>>(() => {
    const available = new Set(presets.map((preset) => preset.id));
    const profileDefaults = (defaultPresetIds ?? []).filter((id) => available.has(id));
    return new Set(profileDefaults.length > 0 ? profileDefaults : presets.map((preset) => preset.id));
  });
  const [scanId, setScanId] = useState<string | null>(initialScanId);
  const [page, setPage] = useState<ScanPageResult | null>(null);
  const [offset, setOffset] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Candidate | null>(null);
  const [starting, setStarting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState<string>("all");
  const [ruleFilter, setRuleFilter] = useState<string>("all");
  const [minSizeFilter, setMinSizeFilter] = useState<string>("0");
  const [sortBy, setSortBy] = useState<string>("default");
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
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
  const completed = page?.status === ScanStatus.ScanStatusCompleted;
  const candidates = page?.candidates ?? [];
  const warnings = page?.summary.warnings ?? [];
  const total = page?.total ?? 0;
  const pageLimit = page?.limit ?? PAGE_SIZE;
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
          risk?: string;
          ruleId?: string;
          minBytes?: number;
          sortBy?: string;
        } = { scanId, offset, limit: PAGE_SIZE };
        if (query.trim() !== "") request.query = query.trim();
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
  }, [scanId, offset, query, riskFilter, ruleFilter, minSizeFilter, sortBy]);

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
    return Array.from(ids).sort();
  }, [breakdown, candidates, riskFilter]);

  const hasActiveFilters =
    query.trim() !== "" ||
    riskFilter !== "all" ||
    ruleFilter !== "all" ||
    minSizeFilter !== "0" ||
    sortBy !== "default";

  const clearFilters = () => {
    setQuery("");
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
      if (riskFilter !== "all" && candidate.risk !== riskFilter) {
        return false;
      }
      if (ruleFilter !== "all" && !(candidate.ruleIds ?? []).includes(ruleFilter)) {
        return false;
      }
      if (minBytes > 0 && candidate.size < minBytes) {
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
  }, [candidates, query, riskFilter, ruleFilter, minSizeFilter, sortBy]);

  const selectedSummary = useMemo(() => {
    const selected = candidates.filter((candidate) => selectedIds.has(candidate.id));
    return selected.reduce((sum, candidate) => sum + candidate.size, 0);
  }, [candidates, selectedIds]);

  const toggleCandidate = (candidateId: string, checked: boolean) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (checked) {
        next.add(candidateId);
      } else {
        next.delete(candidateId);
      }
      return next;
    });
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

      if (event.key === "n" && offset + PAGE_SIZE < (page?.total ?? 0)) {
        event.preventDefault();
        setOffset(offset + PAGE_SIZE);
        setCursorIndex(0);
        return;
      }
      if (event.key === "p" && offset > 0) {
        event.preventDefault();
        setOffset(Math.max(0, offset - PAGE_SIZE));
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
  }, [filteredCandidates, cursorIndex, detail, selectedIds, offset, page?.total]);

  useEffect(() => {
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
          if (offset + PAGE_SIZE >= totalItems) {
            reply("Already on the last page.", false);
          } else {
            const nextOffset = offset + PAGE_SIZE;
            setOffset(nextOffset);
            setCursorIndex(0);
            reply(`Moved to page ${Math.floor(nextOffset / PAGE_SIZE) + 1}.`, true);
          }
          break;
        }
        case "page-prev": {
          if (offset <= 0) {
            reply("Already on page 1.", false);
          } else {
            const prevOffset = Math.max(0, offset - PAGE_SIZE);
            setOffset(prevOffset);
            setCursorIndex(0);
            reply(`Moved to page ${Math.floor(prevOffset / PAGE_SIZE) + 1}.`, true);
          }
          break;
        }
        case "page-goto": {
          const totalItems = page?.total ?? 0;
          const maxPage = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
          const targetPage = Number.parseInt((detail.value ?? "1").trim(), 10);
          if (!Number.isFinite(targetPage) || targetPage < 1 || targetPage > maxPage) {
            reply(`Page out of range (1–${maxPage}).`, false);
          } else {
            setOffset((targetPage - 1) * PAGE_SIZE);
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
    selectedPresets,
    starting,
    scanInFlight,
    filteredCandidates,
    availableRuleIds,
    cursorIndex,
    offset,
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
    setSelectedIds(new Set());
    setDetail(null);
    setOffset(0);
    setPage(null);
    clearFilters();
    try {
      const result = await bridge.startScan({ presetIds: Array.from(selectedPresets) });
      setScanId(result.scanId);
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
    setBuilding(true);
    try {
      const plan = await bridge.buildPlan({ scanId, selected: Array.from(selectedIds) });
      onPlanBuilt(plan);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="scan-page">
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("scan.kicker")}</p>
            <h3>{t("scan.title")}</h3>
          </div>
          <Badge tone={page ? statusTone(page.status) : "neutral"}>
            {page ? titleCase(page.status) : "Not started"}
          </Badge>
        </div>
        <p className="muted panel-intro">
          Select Regelwerk packs, then start a read-only scan. Scanning never changes files and
          never grants permission to execute a plan.
        </p>

        <div className="preset-choice-grid" aria-label="Preset selection">
          {presets.map((preset) => {
            const packRules = policyRules
              ? policyRules.filter((rule) => rule.presetId === preset.id)
              : null;
            const packEnabled = packRules ? packRules.filter((rule) => rule.enabled).length : null;
            const description =
              packRules && packEnabled !== null
                ? `${preset.id} · ${packEnabled} of ${packRules.length} enabled`
                : `${preset.id} · ${preset.ruleCount} rules`;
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
                label={preset.name}
                description={description}
              />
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
            <Button onClick={() => void cancelScan()}>Cancel scan</Button>
          ) : null}
          {selectedPolicyRules.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showRulePreview}
              onClick={() => setShowRulePreview((open) => !open)}
            >
              {showRulePreview
                ? "Hide rule preview"
                : `Preview included rules (${enabledSelectedRuleCount}/${selectedPolicyRules.length})`}
            </Button>
          ) : null}
          {scanId ? <span className="muted mono">Scan ID: {scanId}</span> : null}
        </div>

        {showRulePreview && selectedPolicyRules.length > 0 ? (
          <div className="rule-preview" aria-label="Included rules preview">
            <div className="rule-preview__head">
              <span className="muted">
                {enabledSelectedRuleCount} of {selectedPolicyRules.length} rules enabled in selected packs
              </span>
              {onOpenRules ? (
                <Button variant="ghost" size="sm" onClick={onOpenRules}>
                  Edit in Regelwerk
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
                    <strong>{rule.ruleName}</strong>
                    <span className="mono muted">{rule.ruleId}</span>
                  </div>
                  <div className="rule-preview__meta">
                    <Badge tone={riskTone(rule.risk)}>{titleCase(rule.risk)}</Badge>
                    {!rule.enabled ? <span className="pill">Disabled</span> : null}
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
        {scanInFlight ? (
          <div className="scan-progress">
            <Progress indeterminate label="Scan progress" />
            <span className="muted">
              {page?.progress.files ?? 0} files · {page?.progress.dirs ?? 0} dirs ·{" "}
              {formatBytes(page?.progress.bytes ?? 0)}
            </span>
          </div>
        ) : null}
      </section>

      {scanId ? (
        <section className="section">
          <div className="panel-head">
            <div>
              <p className="eyebrow">{t("scan.candidates")}</p>
              <h3>{completed ? t("scan.results") : t("scan.working")}</h3>
            </div>
            <span className="muted">
              {total} candidates · {selectedCount} selected
            </span>
          </div>

          {warnings.length > 0 ? (
            <Alert tone="warning" title={`${warnings.length} scan warning${warnings.length === 1 ? "" : "s"}`}>
              <VirtualList
                items={warnings}
                itemHeight={26}
                maxHeight={160}
                ariaLabel="Scan warnings"
                renderItem={(warning) => <span title={warning}>• {warning}</span>}
              />
            </Alert>
          ) : null}

          {page?.policyVersions && page.policyVersions.length > 0 ? (
            <p className="muted mono policy-line">
              Policy: {page.policyVersions.map((version) => `${version.id}@${version.version}`).join(" · ")}
            </p>
          ) : null}

          {completed && candidateSummary ? (
            <div className="scan-summary" aria-label="Scan summary">
              <div className="scan-summary-grid">
                <article className="scan-summary-card">
                  <span className="stat-label">Candidates</span>
                  <strong>{candidateSummary.candidates}</strong>
                  <span className="stat-note">
                    {candidateSummary.fileCandidates} files · {candidateSummary.treeCandidates} trees
                  </span>
                </article>
                <article className="scan-summary-card">
                  <span className="stat-label">Candidate size</span>
                  <strong>{formatBytes(candidateSummary.bytes)}</strong>
                  <span className="stat-note">sum of matched candidates</span>
                </article>
                <article className="scan-summary-card">
                  <span className="stat-label">Scanned</span>
                  <strong>{formatBytes(page?.summary.bytes ?? 0)}</strong>
                  <span className="stat-note">
                    {page?.summary.files ?? 0} files · {page?.summary.dirs ?? 0} dirs
                  </span>
                </article>
                <article className="scan-summary-card">
                  <span className="stat-label">Warnings</span>
                  <strong>{warnings.length}</strong>
                  <span className="stat-note">see details above</span>
                </article>
              </div>
              <div className="risk-summary" aria-label="Risk distribution">
                <span className="muted">Risk</span>
                <button
                  type="button"
                  className={`risk-chip${riskFilter === Risk.RiskSafe ? " is-active" : ""}`}
                  onClick={() =>
                    selectRiskFilter(riskFilter === Risk.RiskSafe ? "all" : Risk.RiskSafe)
                  }
                >
                  <Badge tone="safe">Safe {candidateSummary.riskSafe}</Badge>
                </button>
                <button
                  type="button"
                  className={`risk-chip${riskFilter === Risk.RiskCaution ? " is-active" : ""}`}
                  onClick={() =>
                    selectRiskFilter(riskFilter === Risk.RiskCaution ? "all" : Risk.RiskCaution)
                  }
                >
                  <Badge tone="caution">Caution {candidateSummary.riskCaution}</Badge>
                </button>
                <button
                  type="button"
                  className={`risk-chip${riskFilter === Risk.RiskDangerous ? " is-active" : ""}`}
                  onClick={() =>
                    selectRiskFilter(riskFilter === Risk.RiskDangerous ? "all" : Risk.RiskDangerous)
                  }
                >
                  <Badge tone="dangerous">Dangerous {candidateSummary.riskDangerous}</Badge>
                </button>
                <button
                  type="button"
                  className={`risk-chip${riskFilter === Risk.RiskProtected ? " is-active" : ""}`}
                  onClick={() =>
                    selectRiskFilter(riskFilter === Risk.RiskProtected ? "all" : Risk.RiskProtected)
                  }
                >
                  <Badge tone="protected">Protected {candidateSummary.riskProtected}</Badge>
                </button>
              </div>

              {breakdown && (breakdown.byRule?.length ?? 0) > 0 && candidateSummary.bytes > 0 ? (
                <div className="scan-composition" aria-label="Scan composition">
                  <div className="scan-composition__head">
                    <strong>What this scan consists of</strong>
                    <span className="muted">Click a rule to filter the whole scan</span>
                  </div>

                  <div className="composition-bar" aria-label="Matched size by risk">
                    {[
                      { key: "safe", bytes: breakdown.riskSafeBytes, label: "Safe" },
                      { key: "caution", bytes: breakdown.riskCautionBytes, label: "Caution" },
                      { key: "dangerous", bytes: breakdown.riskDangerousBytes, label: "Dangerous" },
                      { key: "protected", bytes: breakdown.riskProtectedBytes, label: "Protected" },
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

                  <div className="composition-rules">
                    {(breakdown.byRule ?? []).slice(0, 6).map((entry) => {
                      const share =
                        candidateSummary.bytes > 0
                          ? (entry.bytes / candidateSummary.bytes) * 100
                          : 0;
                      const active = ruleFilter === entry.ruleId;
                      return (
                        <button
                          key={entry.ruleId}
                          type="button"
                          className={`composition-rule${active ? " is-active" : ""}`}
                          onClick={() => selectRuleFilter(active ? "all" : entry.ruleId)}
                        >
                          <span className="mono composition-rule__id">{entry.ruleId}</span>
                          <Badge tone={riskTone(entry.risk)}>{titleCase(entry.risk)}</Badge>
                          <span className="composition-rule__meter" aria-hidden="true">
                            <span style={{ width: `${Math.max(2, share)}%` }} />
                          </span>
                          <span className="muted composition-rule__count">
                            {entry.candidates} item{entry.candidates === 1 ? "" : "s"}
                          </span>
                          <strong className="composition-rule__bytes">
                            {formatBytes(entry.bytes)} ({share.toFixed(0)}%)
                          </strong>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {completed && candidates.length === 0 && !hasActiveFilters ? (
            <EmptyState
              eyebrow="No matches"
              title="No candidates found."
              description="No enabled rule matched the selected roots. Check Regelwerk or rescan with a different profile."
            >
              <Button onClick={() => void startScan()}>Scan again</Button>
            </EmptyState>
          ) : (
            <>
              <div className="scan-filters" role="region" aria-label="Filter scan results">
                <Input
                  aria-label="Filter candidates by path or rule"
                  placeholder={t("scan.filterPlaceholder")}
                  data-kustos-search="true"
                  data-cmd-field="scan-filter"
                  value={query}
                  onChange={(event) => applyFilter(() => setQuery(event.target.value))}
                />
                <Select
                  aria-label="Filter by risk"
                  value={riskFilter}
                  options={[
                    { value: "all", label: "All risks" },
                    { value: Risk.RiskSafe, label: "Safe" },
                    { value: Risk.RiskCaution, label: "Caution" },
                    { value: Risk.RiskDangerous, label: "Dangerous" },
                    { value: Risk.RiskProtected, label: "Protected" },
                  ]}
                  onChange={(event) => selectRiskFilter(event.target.value)}
                />
                <Select
                  aria-label="Filter by rule"
                  value={ruleFilter}
                  options={[
                    { value: "all", label: "All rules" },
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
                <Select
                  aria-label="Minimum size"
                  value={minSizeFilter}
                  options={[
                    { value: "0", label: "Any size" },
                    { value: String(1024 * 1024), label: "≥ 1 MB" },
                    { value: String(10 * 1024 * 1024), label: "≥ 10 MB" },
                    { value: String(100 * 1024 * 1024), label: "≥ 100 MB" },
                  ]}
                  onChange={(event) => applyFilter(() => setMinSizeFilter(event.target.value))}
                />
                <Select
                  aria-label="Sort candidates"
                  value={sortBy}
                  options={[
                    { value: "default", label: "Default order" },
                    { value: "size-desc", label: "Largest first" },
                    { value: "size-asc", label: "Smallest first" },
                    { value: "path-asc", label: "Path (A–Z)" },
                  ]}
                  onChange={(event) => applyFilter(() => setSortBy(event.target.value))}
                />
                {hasActiveFilters ? (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : null}
              </div>

              {hasActiveFilters ? (
                <div className="active-filters" aria-label="Active filters">
                  <span className="muted scan-filter-summary">
                    Showing {filteredCandidates.length} of {total} matching item
                    {total === 1 ? "" : "s"}
                  </span>
                  {query.trim() !== "" ? (
                    <button
                      type="button"
                      className="filter-chip"
                      aria-label="Remove search filter"
                      onClick={() => applyFilter(() => setQuery(""))}
                    >
                      Search: {query.trim()} ×
                    </button>
                  ) : null}
                  {riskFilter !== "all" ? (
                    <button
                      type="button"
                      className="filter-chip"
                      aria-label="Remove risk filter"
                      onClick={() => selectRiskFilter("all")}
                    >
                      Risk: {titleCase(riskFilter)} ×
                    </button>
                  ) : null}
                  {ruleFilter !== "all" ? (
                    <button
                      type="button"
                      className="filter-chip"
                      aria-label="Remove rule filter"
                      onClick={() => selectRuleFilter("all")}
                    >
                      Rule: {ruleFilter} ×
                    </button>
                  ) : null}
                  {minSizeFilter !== "0" ? (
                    <button
                      type="button"
                      className="filter-chip"
                      aria-label="Remove minimum size filter"
                      onClick={() => applyFilter(() => setMinSizeFilter("0"))}
                    >
                      Size: ≥ {formatBytes(Number(minSizeFilter))} ×
                    </button>
                  ) : null}
                </div>
              ) : null}

              {filteredCandidates.length === 0 ? (
                <EmptyState
                  eyebrow="Filtered"
                  title="No items match these filters."
                  description="Adjust or clear the filters above to view candidates on this page."
                >
                  <Button onClick={clearFilters}>Clear filters</Button>
                </EmptyState>
              ) : (
                <ScrollBox maxHeight={430} className="data-table-wrap" ariaLabel="Scan candidates">
                  <table className="data-table">
                    <colgroup>
                      <col className="col-select" />
                      <col className="col-index" />
                      <col />
                      <col className="col-risk" />
                      <col className="col-size" />
                      <col className="col-files" />
                      <col className="col-rules" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th aria-label="Select" />
                        <th className="index-cell" aria-label="Row number">#</th>
                        <th>Path</th>
                        <th>Risk</th>
                        <th>Size</th>
                        <th>Files</th>
                        <th>Rules</th>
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
                        return (
                        <tr
                          key={candidate.id}
                          data-cursor={isCursor ? "true" : undefined}
                          className={rowClass || undefined}
                          onClick={() => {
                            setCursorIndex(index);
                            setDetail(candidate);
                          }}
                        >
                          <td
                            className="select-cell"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Checkbox
                              checked={selectedIds.has(candidate.id)}
                              onCheckedChange={(checked) => toggleCandidate(candidate.id, checked)}
                              label={<span className="sr-only">Select {candidate.path}</span>}
                            />
                          </td>
                          <td className="index-cell">{index + 1}</td>
                          <td>
                            <PathDisplay path={candidate.path} />
                          </td>
                          <td>
                            <Badge tone={riskTone(candidate.risk)}>{titleCase(candidate.risk)}</Badge>
                          </td>
                          <td className="num">{formatBytes(candidate.size)}</td>
                          <td className="num">{candidate.files}</td>
                          <td className="rule-cell" title={(candidate.ruleIds ?? []).join(", ")}>
                            {(candidate.ruleIds ?? [])[0] ?? "—"}
                            {(candidate.ruleIds?.length ?? 0) > 1 ? ` +${(candidate.ruleIds?.length ?? 1) - 1}` : ""}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ScrollBox>
              )}
            </>
          )}

          <div className="pager">
            <span className="muted">
              Page {currentPage} of {totalPages}
              {cursorIndex >= 0 ? ` · Row #${cursorIndex + 1}` : ""} ·{" "}
              {total === 0 ? "0" : `${offset + 1}–${Math.min(offset + pageLimit, total)}`} of {total}
            </span>
            <div className="action-row compact">
              <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageLimit))}>
                Previous
              </Button>
              <Button
                disabled={offset + pageLimit >= total}
                onClick={() => setOffset(offset + pageLimit)}
              >
                Next
              </Button>
            </div>
          </div>

          <div className="sticky-actions">
            <span className="muted">
              {selectedCount} selected · {formatBytes(selectedSummary)} on this page
            </span>
            <Button
              variant="primary"
              loading={building}
              disabled={!completed || selectedCount === 0}
              onClick={() => void buildPlan()}
            >
              Build plan ({selectedCount})
            </Button>
          </div>
          <p className="muted">Build plan only freezes the selection. Review and confirmation are separate.</p>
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
        title="Candidate details"
        description="A candidate is evidence, not authorisation. Use Tab or j/k to inspect fields; press y to copy the focused value."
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
                Reveal in Explorer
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
                {copiedPath ? "Copied" : "Copy path"}
              </Button>
              <Button
                variant={selectedIds.has(detail.id) ? "secondary" : "primary"}
                onClick={() => {
                  toggleCandidate(detail.id, !selectedIds.has(detail.id));
                }}
              >
                {selectedIds.has(detail.id) ? "Remove from selection" : "Add to selection"}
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
              <dt>Path {copiedField === "Path" ? "· Copied" : ""}</dt>
              <dd>
                <PathDisplay path={detail.path} />
              </dd>
            </div>
            <div tabIndex={0} data-field-label="Risk" data-copy-value={titleCase(detail.risk)}>
              <dt>Risk {copiedField === "Risk" ? "· Copied" : ""}</dt>
              <dd>
                <Badge tone={riskTone(detail.risk)}>{titleCase(detail.risk)}</Badge>
              </dd>
            </div>
            <div tabIndex={0} data-field-label="Size" data-copy-value={formatBytes(detail.size)}>
              <dt>Size {copiedField === "Size" ? "· Copied" : ""}</dt>
              <dd>{formatBytes(detail.size)}</dd>
            </div>
            <div tabIndex={0} data-field-label="Files" data-copy-value={String(detail.files)}>
              <dt>Files {copiedField === "Files" ? "· Copied" : ""}</dt>
              <dd>{detail.files}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Modified"
              data-copy-value={formatDateTime(detail.modified)}
            >
              <dt>Modified {copiedField === "Modified" ? "· Copied" : ""}</dt>
              <dd>{formatDateTime(detail.modified)}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Rules"
              data-copy-value={(detail.ruleIds ?? []).join(", ")}
            >
              <dt>Rules {copiedField === "Rules" ? "· Copied" : ""}</dt>
              <dd>{(detail.ruleIds ?? []).join(", ") || "—"}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Evidence"
              data-copy-value={(detail.evidence ?? []).join(", ")}
            >
              <dt>Evidence {copiedField === "Evidence" ? "· Copied" : ""}</dt>
              <dd>{(detail.evidence ?? []).join(", ") || "—"}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Requires elevation"
              data-copy-value={detail.requires?.elevation ? "Yes" : "No"}
            >
              <dt>Requires elevation {copiedField === "Requires elevation" ? "· Copied" : ""}</dt>
              <dd>{detail.requires?.elevation ? "Yes" : "No"}</dd>
            </div>
            <div
              tabIndex={0}
              data-field-label="Apps to close"
              data-copy-value={(detail.requires?.appClosed ?? []).join(", ")}
            >
              <dt>Apps to close {copiedField === "Apps to close" ? "· Copied" : ""}</dt>
              <dd>{(detail.requires?.appClosed ?? []).join(", ") || "—"}</dd>
            </div>
          </dl>
        ) : null}
      </Drawer>
    </div>
  );
}

