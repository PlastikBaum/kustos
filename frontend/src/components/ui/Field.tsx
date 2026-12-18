import type { ReactNode } from "react";
import { cx } from "./utils";

export type FieldProps = {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
};

export function Field({ label, htmlFor, hint, error, required = false, children, className }: FieldProps) {
  return (
    <div className={cx("k-field", error ? "is-invalid" : undefined, className)}>
      <label className="k-field__label" htmlFor={htmlFor}>
        {label}
        {required ? <span className="k-field__required" aria-hidden="true"> *</span> : null}
      </label>
      {children}
      {error ? (
        <p className="k-field__error" role="alert">{error}</p>
      ) : hint ? (
        <p className="k-field__hint">{hint}</p>
      ) : null}
    </div>
  );
}
