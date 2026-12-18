import { useId } from "react";
import type { ReactNode } from "react";
import { cx } from "./utils";

type Props = {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
};

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id,
  name,
  className,
}: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <label
      className={cx("k-checkbox", disabled && "is-disabled", className)}
      htmlFor={inputId}
    >
      <input
        id={inputId}
        name={name}
        type="checkbox"
        className="k-checkbox__input"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onCheckedChange?.(event.target.checked)}
      />
      <span className="k-checkbox__box" aria-hidden="true">
        <svg viewBox="0 0 16 16" focusable="false">
          <path d="M3.2 8.3 6.5 11.5 12.8 4.8" />
        </svg>
      </span>
      <span className="k-checkbox__text">
        <span className="k-checkbox__label">{label}</span>
        {description ? <span className="k-checkbox__description">{description}</span> : null}
      </span>
    </label>
  );
}
