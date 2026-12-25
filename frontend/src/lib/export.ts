import type { Candidate, ExecutionDetail, QuarantineCleanupResult } from "./bridge";

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportScanCandidatesCSV(scanId: string, candidates: Candidate[]) {
  const header = ["id", "path", "risk", "size_bytes", "files", "scope", "rules"].join(",");
  const rows = candidates.map((c) =>
    [
      csvCell(c.id),
      csvCell(c.path),
      csvCell(c.risk),
      csvCell(c.size),
      csvCell(c.files),
      csvCell(c.scope),
      csvCell((c.ruleIds ?? []).join("; ")),
    ].join(","),
  );
  triggerDownload(`${scanId}-candidates.csv`, [header, ...rows].join("\n"), "text/csv;charset=utf-8");
}

export function exportScanCandidatesJSON(scanId: string, candidates: Candidate[]) {
  const payload = JSON.stringify({ scanId, count: candidates.length, candidates }, null, 2);
  triggerDownload(`${scanId}-candidates.json`, payload, "application/json;charset=utf-8");
}

export function exportExecutionAuditJSON(detail: ExecutionDetail) {
  const payload = JSON.stringify(detail, null, 2);
  triggerDownload(`${detail.summary.id}-audit.json`, payload, "application/json;charset=utf-8");
}

export function exportExecutionAuditCSV(detail: ExecutionDetail) {
  const header = ["timestamp", "status", "action", "candidate_id", "path", "destination", "error"].join(",");
  const rows = (detail.events ?? []).map((ev) =>
    [
      csvCell(ev.timestamp),
      csvCell(ev.status),
      csvCell(ev.action ?? ""),
      csvCell(ev.candidateId ?? ""),
      csvCell(ev.path ?? ""),
      csvCell(ev.destination ?? ""),
      csvCell(ev.error ?? ""),
    ].join(","),
  );
  triggerDownload(
    `${detail.summary.id}-audit.csv`,
    [header, ...rows].join("\n"),
    "text/csv;charset=utf-8",
  );
}

export function exportQuarantineCleanupReceipt(
  result: QuarantineCleanupResult,
  mode: "expired" | "all",
) {
  const stamp = (result.completedAt || new Date().toISOString()).replace(/[:.]/g, "-");
  const payload = JSON.stringify(
    {
      type: "kustos.quarantine.cleanup.receipt",
      mode,
      completedAt: result.completedAt || new Date().toISOString(),
      purged: result.purged,
      failed: result.failed,
      freedBytes: result.bytes,
      executionIds: result.executionIds ?? [],
    },
    null,
    2,
  );
  triggerDownload(
    `kustos-quarantine-receipt-${stamp}.json`,
    payload,
    "application/json;charset=utf-8",
  );
}
