import type { ReactNode } from "react";
import { cx } from "./utils";

export type AlertTone = "info" | "success" | "warning" | "danger";

type Props = {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function Alert({ tone = "info", title, children, className }: Props) {
  const role = tone === "danger" || tone === "warning" ? "alert" : "status";
  return (
    <div className={cx("k-alert", `k-alert--${tone}`, className)} role={role}>
      {title ? <strong className="k-alert__title">{title}</strong> : null}
      {children ? <div className="k-alert__body">{children}</div> : null}
    </div>
  );
}
