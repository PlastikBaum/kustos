import { cloneElement, useId, useState } from "react";
import type { ReactElement, ReactNode } from "react";

type Props = {
  content: ReactNode;
  children: ReactElement<{ "aria-describedby"?: string }>;
};

export function Tooltip({ content, children }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = cloneElement(children, { "aria-describedby": open ? id : undefined });

  return (
    <span
      className="k-tooltip"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {trigger}
      {open ? (
        <span className="k-tooltip__content" role="tooltip" id={id}>
          {content}
        </span>
      ) : null}
    </span>
  );
}
