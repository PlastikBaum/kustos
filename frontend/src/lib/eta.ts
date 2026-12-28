import type { TranslationKey } from "./i18n/en-GB";

const STORAGE_KEY = "kustos:eta-history:v1";

type HistoryMap = Record<string, number>;

function loadHistory(): HistoryMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as HistoryMap) : {};
  } catch {
    return {};
  }
}

function saveHistory(map: HistoryMap): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

/**
 * Records a completed task duration using EWMA (alpha = 0.45) so recent runs
 * adapt quickly whilst filtering out one-off I/O spikes.
 */
export function recordTaskDuration(key: string, durationSec: number): void {
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > 1800) {
    return;
  }
  const history = loadHistory();
  const prev = history[key];
  history[key] = typeof prev === "number" && prev > 0 ? prev * 0.55 + durationSec * 0.45 : durationSec;
  saveHistory(history);
}

export function getPriorDuration(key: string): number | null {
  const value = loadHistory()[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? value : null;
}

export type EtaResult =
  | { kind: "almost" }
  | { kind: "remaining"; seconds: number }
  | { kind: "range"; min: number; max: number }
  | { kind: "deep" };

export function computeDynamicEta(params: {
  key: string;
  elapsedSec: number;
  progressFraction?: number;
  fallbackRangeSec: [number, number];
}): EtaResult {
  const { key, elapsedSec, progressFraction, fallbackRangeSec } = params;
  const p =
    typeof progressFraction === "number" && Number.isFinite(progressFraction)
      ? Math.max(0, Math.min(1, progressFraction))
      : 0;
  const priorSec = getPriorDuration(key);

  if (p >= 0.96) {
    return { kind: "almost" };
  }

  if (p >= 0.08 && elapsedSec >= 1.5) {
    const liveTotal = elapsedSec / p;
    const liveRemaining = Math.max(1, liveTotal - elapsedSec);
    if (priorSec !== null) {
      const priorRemaining = Math.max(1, priorSec - elapsedSec);
      const liveWeight = Math.min(1, p * 1.4);
      const blended = Math.max(1, Math.round((1 - liveWeight) * priorRemaining + liveWeight * liveRemaining));
      return { kind: "remaining", seconds: blended };
    }
    return { kind: "remaining", seconds: Math.round(liveRemaining) };
  }

  if (priorSec !== null && elapsedSec < priorSec * 1.15) {
    const remaining = Math.max(1, Math.round(priorSec - elapsedSec));
    return { kind: "remaining", seconds: remaining };
  }

  if (elapsedSec <= fallbackRangeSec[1]) {
    return { kind: "range", min: fallbackRangeSec[0], max: fallbackRangeSec[1] };
  }

  return { kind: "deep" };
}

export function formatEtaText(
  eta: EtaResult,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  switch (eta.kind) {
    case "almost":
      return t("progress.eta.almost");
    case "remaining":
      if (eta.seconds >= 60) {
        return t("progress.eta.remainingMin", { minutes: Math.ceil(eta.seconds / 60) });
      }
      return t("progress.eta.remainingSec", { seconds: eta.seconds });
    case "range":
      return t("progress.eta.rangeSec", { min: eta.min, max: eta.max });
    case "deep":
      return t("progress.eta.deep");
  }
}
