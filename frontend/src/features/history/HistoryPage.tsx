import { Alert, Badge, Button, type BadgeTone } from "../../components/ui";
import {
  Risk,
  ScanStatus,
  type PlanListEntry,
  type ScanListEntry,
} from "../../lib/bridge";
import { formatBytes, formatDateTime, shortHash, titleCase } from "../../lib/format";

type Props = {
  scans: ScanListEntry[];
  plans: PlanListEntry[];
  error?: string | null;
  onOpenScan: (scanID: string) => void;
  onOpenPlan: (planID: string) => void | Promise<void>;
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
    case ScanStatus.ScanStatusFailed:
      return "dangerous";
    case ScanStatus.ScanStatusCancelled:
      return "warning";
    default:
      return "info";
  }
}

export default function HistoryPage({
  scans,
  plans,
  error = null,
  onOpenScan,
  onOpenPlan,
}: Props) {
  return (
    <>
      {error ? (
        <Alert tone="danger" title="History could not be opened">
          {error}
        </Alert>
      ) : null}

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Persisted tasks</p>
            <h3>Recent scans</h3>
          </div>
          <span className="pill">{scans.length} sessions</span>
        </div>
        {scans.length === 0 ? (
          <p className="muted">No scan sessions are stored yet. Completed scans appear here after they finish.</p>
        ) : (
          <div className="history-list">
            {scans.map((scan) => (
              <div className="history-row" key={scan.scanId}>
                <div className="history-row__identity">
                  <span className="mono">{scan.scanId}</span>
                  <span className="muted">{formatDateTime(scan.startedAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone={statusTone(scan.status)}>{titleCase(scan.status)}</Badge>
                  <span className="muted">
                    {scan.total} candidate{scan.total === 1 ? "" : "s"} · {formatBytes(scan.candidateSummary.bytes)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => onOpenScan(scan.scanId)}>
                    Open scan
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Persisted plans</p>
            <h3>Recent plans</h3>
          </div>
          <span className="pill">{plans.length} plans</span>
        </div>
        {plans.length === 0 ? (
          <p className="muted">No valid plans are stored for the current policy.</p>
        ) : (
          <div className="history-list">
            {plans.map((plan) => (
              <div className="history-row" key={plan.id}>
                <div className="history-row__identity">
                  <span className="mono">{plan.id}</span>
                  <span className="muted">{shortHash(plan.hash, 16)}</span>
                  <span className="muted">{formatDateTime(plan.createdAt)}</span>
                </div>
                <div className="history-row__meta">
                  <Badge tone={riskTone(plan.risk)}>{titleCase(plan.risk)}</Badge>
                  <span className="muted">
                    {plan.candidateCount} candidate{plan.candidateCount === 1 ? "" : "s"} · {formatBytes(plan.estimatedBytes)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => void onOpenPlan(plan.id)}>
                    Open plan
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
