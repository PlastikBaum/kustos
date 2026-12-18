import type { InputHTMLAttributes } from "react";
import { cx } from "./utils";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
};

export function Input({ invalid = false, className, ...rest }: InputProps) {
  return <input {...rest} className={cx("k-input", invalid && "is-invalid", className)} aria-invalid={invalid || undefined} />;
}
