import { useEffect, useState } from "react";
import { Progress } from "./Progress";

type Props = {
  title: string;
  /** Determinate percentage (0-100). Omit for indeterminate traversal scans. */
  percent?: number;
  /** Only show an elapsed mm:ss timer on indeterminate traversal scans, never on determinate cleanup. */
  showTimer?: boolean;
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
  meta,
  currentPath,
  cancelLabel = "Cancel",
  onCancel,
  cancelling = false,
}: Props) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!showTimer) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [showTimer]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");
  const isDeterminate = typeof percent === "number" && Number.isFinite(percent);

  return (
    <div className="task-progress-surface" role="status" aria-live="polite">
      <div className="task-progress-surface__head">
        <div className="task-progress-surface__title-wrap">
          <strong>{title}</strong>
          {isDeterminate ? (
            <span className="mono task-progress-surface__metric">{Math.max(0, Math.min(100, Math.round(percent)))}%</span>
          ) : showTimer ? (
            <span className="mono task-progress-surface__metric" aria-label={`Elapsed ${mins}:${secs}`}>
              {mins}:{secs}
            </span>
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
        value={isDeterminate ? Math.max(0, Math.min(100, Math.round(percent))) : undefined}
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
