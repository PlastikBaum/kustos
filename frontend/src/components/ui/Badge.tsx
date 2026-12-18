import type { ReactNode } from "react";
import { cx } from "./utils";

export type BadgeTone =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger"
  | "safe"
  | "caution"
  | "dangerous"
  | "protected";

type Props = {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  title?: string;
};

export function Badge({ tone = "neutral", children, className, title }: Props) {
  return (
    <span className={cx("k-badge", `k-badge--${tone}`, className)} title={title}>
      {children}
    </span>
  );
}
