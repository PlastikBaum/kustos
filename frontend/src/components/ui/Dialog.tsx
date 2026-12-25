import { useId, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";
import { useModalFocus } from "./useModalFocus";
import { cx } from "./utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  dismissOnBackdrop?: boolean;
  initialFocusRef?: RefObject<HTMLElement>;
};

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissOnBackdrop = true,
  initialFocusRef,
}: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  useModalFocus(open, containerRef, () => onOpenChange(false), initialFocusRef);

  if (!open) {
    return null;
  }

  return createPortal(
    <div
      className="k-dialog-backdrop"
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <div
        ref={containerRef}
        className={cx("k-dialog", `k-dialog--${size}`)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header className="k-dialog__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="k-dialog__close"
            aria-label="Close dialog"
            title="Close (Esc)"
            onClick={() => onOpenChange(false)}
          >
            ×
          </Button>
        </header>
        <div className="k-dialog__body">{children}</div>
        {footer ? <footer className="k-dialog__footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
