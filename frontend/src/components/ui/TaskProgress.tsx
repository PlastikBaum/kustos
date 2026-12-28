import { useEffect, useState } from "react";
import { Progress } from "./Progress";

type Props = {
  title: string;
  /** Determinate percentage (0-100). Omit for indeterminate traversal scans. */
  percent?: number;
  /** Only show an elapsed mm:ss timer on indeterminate traversal scans, never on determinate cleanup. */
  showTimer?: boolean;
  /** Persistent epoch ms start time so tab switches never reset the elapsed timer. */
  startedAt?: number;
  /** Optional calm ETA text (e.g. "Est. ~15s remaining" or "Usually 10–30s"). */
  etaText?: string;
  /** Compact live counters (e.g. "18,420 files · 4.2 GB"). */
  meta?: string;
  /** Single-line truncated active path readout. */
  currentPath?: string;
  /** Prominent top-right Cancel action. */
  cancelLabel?: string;
  onCancel?: () => void;
  cancelling?: boolean;
};

export function TaskProgress({
  title,
  percent,
  showTimer = false,
  startedAt,
  etaText,
  meta,
  currentPath,
  cancelLabel = "Cancel",
  onCancel,
  cancelling = false,
}: Props) {
  const computeElapsed = (origin: number) => Math.max(0, Math.floor((Date.now() - origin) / 1000));
  const [elapsedSec, setElapsedSec] = useState(() => (startedAt ? computeElapsed(startedAt) : 0));

  useEffect(() => {
    const origin = startedAt ?? Date.now();
    setElapsedSec(computeElapsed(origin));
    const id = window.setInterval(() => {
      setElapsedSec(computeElapsed(origin));
    }, 500);
    return () => window.clearInterval(id);
  }, [title, startedAt]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");
  const isDeterminate = typeof percent === "number" && Number.isFinite(percent);
  const clampedPct = isDeterminate ? Math.max(0, Math.min(100, Math.round(percent))) : 0;

  let resolvedEta = etaText;
  if (!resolvedEta && isDeterminate && clampedPct >= 4 && clampedPct < 100 && elapsedSec >= 2) {
    const remainingSec = Math.max(1, Math.round((elapsedSec * (100 - clampedPct)) / clampedPct));
    resolvedEta = remainingSec >= 60 ? `~${Math.ceil(remainingSec / 60)}m` : `~${remainingSec}s`;
  }

  return (
    <div className="task-progress-surface" role="status" aria-live="polite">
      <div className="task-progress-surface__head">
        <div className="task-progress-surface__title-wrap">
          <strong>{title}</strong>
          {isDeterminate ? (
            <span className="mono task-progress-surface__metric">{clampedPct}%</span>
          ) : showTimer ? (
            <span className="mono task-progress-surface__metric" aria-label={`Elapsed ${mins}:${secs}`}>
              {mins}:{secs}
            </span>
          ) : null}
          {resolvedEta ? (
            <span className="task-progress-surface__eta muted">{resolvedEta}</span>
          ) : null}
        </div>
        {onCancel ? (
          <button
            type="button"
            className="task-progress-surface__cancel"
            disabled={cancelling}
            onClick={onCancel}
          >
            ✕ {cancelLabel}
          </button>
        ) : null}
      </div>

      <Progress
        value={isDeterminate ? clampedPct : undefined}
        indeterminate={!isDeterminate}
        label={title}
      />

      {(meta || currentPath) ? (
        <div className="task-progress-surface__foot">
          {meta ? <span className="mono muted">{meta}</span> : <span />}
          {currentPath ? (
            <span className="task-progress-surface__path mono muted" title={currentPath}>
              {currentPath}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
