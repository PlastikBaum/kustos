import { cx } from "./utils";

type Props = {
  value?: number;
  max?: number;
  label?: string;
  indeterminate?: boolean;
  className?: string;
};

export function Progress({ value = 0, max = 100, label, indeterminate = false, className }: Props) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(value, safeMax));
  const percent = indeterminate ? 100 : (clamped / safeMax) * 100;

  return (
    <div
      className={cx("k-progress", indeterminate && "is-indeterminate", className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
    >
      <span className="k-progress__bar" style={{ width: `${percent}%` }} />
    </div>
  );
}
