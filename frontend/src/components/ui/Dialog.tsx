import { useEffect, useId, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from "react";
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
  draggable?: boolean;
  floating?: boolean;
  className?: string;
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
  draggable = false,
  floating = false,
  className,
  initialFocusRef,
}: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  useModalFocus(open, containerRef, () => onOpenChange(false), initialFocusRef);

  useEffect(() => {
    if (!open) {
      setOffset({ x: 0, y: 0 });
      setDragging(false);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleHeaderPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!draggable || event.button !== 0) {
      return;
    }
    if ((event.target as HTMLElement).closest("button, input, select, textarea, a")) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = offset.x;
    const originY = offset.y;
    const rect = containerRef.current?.getBoundingClientRect();
    const minDx = rect ? -(rect.left - 12) : -400;
    const maxDx = rect ? window.innerWidth - rect.right - 12 : 400;
    const minDy = rect ? -(rect.top - 12) : -300;
    const maxDy = rect ? window.innerHeight - rect.top - 64 : 300;

    setDragging(true);

    const onMove = (moveEv: PointerEvent) => {
      const dx = Math.max(minDx, Math.min(maxDx, moveEv.clientX - startX));
      const dy = Math.max(minDy, Math.min(maxDy, moveEv.clientY - startY));
      setOffset({ x: originX + dx, y: originY + dy });
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return createPortal(
    <div
      className={cx("k-dialog-backdrop", floating && "k-dialog-backdrop--floating")}
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <div
        ref={containerRef}
        className={cx(
          "k-dialog",
          `k-dialog--${size}`,
          draggable && "k-dialog--draggable",
          floating && "k-dialog--floating",
          dragging && "is-dragging",
          className,
        )}
        style={
          draggable && (offset.x !== 0 || offset.y !== 0)
            ? { transform: `translate3d(${Math.round(offset.x)}px, ${Math.round(offset.y)}px, 0)` }
            : undefined
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header
          className="k-dialog__header"
          onPointerDown={handleHeaderPointerDown}
        >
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
