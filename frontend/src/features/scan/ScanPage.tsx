import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  PathDisplay,
  Progress,
  ScrollBox,
  VirtualList,
  type BadgeTone,
} from "../../components/ui";
import {
  bridge,
  Risk,
  ScanStatus,
  type Candidate,
  type Plan,
  type PresetSummary,
  type ScanPage as ScanPageResult,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, titleCase } from "../../lib/format";

const PAGE_SIZE = 20;
const POLL_MS = 400;

type Props = {
  presets: PresetSummary[];
  defaultPresetIds?: string[] | null;
  onPlanBuilt: (plan: Plan) => void;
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
  defaultPresetIds,
  onPlanBuilt,
  initialScanId = null,
  onScanStarted,
}: Props) {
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
        const next = await bridge.getScanPage({ scanId, offset, limit: PAGE_SIZE });
        if (cancelled) {
          return;
        }
        setPage(next);
        if (next.status === ScanStatus.ScanStatusRunning) {
          timer = window.setTimeout(() => {
            void poll();
          }, POLL_MS);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(errorMessage(cause));
        }
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [scanId, offset]);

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
            <p className="eyebrow">Read-only discovery</p>
            <h3>Scan</h3>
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
          {presets.map((preset) => (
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
              description={`${preset.id} · ${preset.ruleCount} rules`}
            />
          ))}
        </div>

        <div className="action-row">
          <Button
            variant="primary"
            loading={starting}
            disabled={selectedPresets.size === 0 || starting || scanInFlight}
            onClick={() => void startScan()}
          >
            Start read-only scan
          </Button>
          {scanInFlight ? (
            <Button onClick={() => void cancelScan()}>Cancel scan</Button>
          ) : null}
          {scanId ? <span className="muted mono">Scan ID: {scanId}</span> : null}
        </div>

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
              <p className="eyebrow">Candidates</p>
              <h3>{completed ? "Scan results" : "Working…"}</h3>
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
                <Badge tone="safe">Safe {candidateSummary.riskSafe}</Badge>
                <Badge tone="caution">Caution {candidateSummary.riskCaution}</Badge>
                <Badge tone="dangerous">Dangerous {candidateSummary.riskDangerous}</Badge>
                <Badge tone="protected">Protected {candidateSummary.riskProtected}</Badge>
              </div>
            </div>
          ) : null}

          {completed && candidates.length === 0 ? (
            <EmptyState
              eyebrow="No matches"
              title="No candidates found."
              description="No enabled rule matched the selected roots. Check Regelwerk or rescan with a different profile."
            >
              <Button onClick={() => void startScan()}>Scan again</Button>
            </EmptyState>
          ) : (
            <ScrollBox maxHeight={430} className="data-table-wrap" ariaLabel="Scan candidates">
              <table className="data-table">
                <colgroup>
                  <col className="col-select" />
                  <col />
                  <col className="col-risk" />
                  <col className="col-size" />
                  <col className="col-files" />
                  <col className="col-rules" />
                </colgroup>
                <thead>
                  <tr>
                    <th aria-label="Select" />
                    <th>Path</th>
                    <th>Risk</th>
                    <th>Size</th>
                    <th>Files</th>
                    <th>Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((candidate) => (
                    <tr
                      key={candidate.id}
                      className={selectedIds.has(candidate.id) ? "is-selected" : undefined}
                      onClick={() => setDetail(candidate)}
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
                  ))}
                </tbody>
              </table>
            </ScrollBox>
          )}

          <div className="pager">
            <span className="muted">
              Page {currentPage} of {totalPages} ·{" "}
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
        onOpenChange={(open) => {
          if (!open) {
            setDetail(null);
          }
        }}
        title="Candidate details"
        description="A candidate is evidence, not authorization."
        footer={
          detail ? (
            <Button
              variant={selectedIds.has(detail.id) ? "secondary" : "primary"}
              onClick={() => {
                toggleCandidate(detail.id, !selectedIds.has(detail.id));
              }}
            >
              {selectedIds.has(detail.id) ? "Remove from selection" : "Add to selection"}
            </Button>
          ) : null
        }
      >
        {detail ? (
          <dl className="detail-list">
            <div>
              <dt>Path</dt>
              <dd>
                <PathDisplay path={detail.path} />
              </dd>
            </div>
            <div>
              <dt>Risk</dt>
              <dd>
                <Badge tone={riskTone(detail.risk)}>{titleCase(detail.risk)}</Badge>
              </dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>{formatBytes(detail.size)}</dd>
            </div>
            <div>
              <dt>Files</dt>
              <dd>{detail.files}</dd>
            </div>
            <div>
              <dt>Modified</dt>
              <dd>{formatDateTime(detail.modified)}</dd>
            </div>
            <div>
              <dt>Rules</dt>
              <dd>{(detail.ruleIds ?? []).join(", ") || "—"}</dd>
            </div>
            <div>
              <dt>Evidence</dt>
              <dd>{(detail.evidence ?? []).join(", ") || "—"}</dd>
            </div>
            <div>
              <dt>Requires elevation</dt>
              <dd>{detail.requires?.elevation ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Apps to close</dt>
              <dd>{(detail.requires?.appClosed ?? []).join(", ") || "—"}</dd>
            </div>
          </dl>
        ) : null}
      </Drawer>
    </div>
  );
}

