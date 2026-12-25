import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";
import { cx } from "./utils";

export type MenuItem = {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  shortcut?: string;
  dividerBefore?: boolean;
  onSelect: () => void;
  disabled?: boolean;
};

type Props = {
  label: ReactNode;
  ariaLabel?: string;
  items: MenuItem[];
  align?: "left" | "right";
  className?: string;
};

export function Menu({ label, ariaLabel, items, align = "right", className }: Props) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const trigger = rootRef.current;
    const panel = menuRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const panelWidth = panel?.offsetWidth || 196;
    const panelHeight = panel?.offsetHeight || Math.max(44, items.length * 36 + 8);
    const pad = 8;

    let left = align === "right" ? rect.right - panelWidth : rect.left;
    if (left + panelWidth > window.innerWidth - pad) {
      left = window.innerWidth - panelWidth - pad;
    }
    if (left < pad) {
      left = pad;
    }

    let top = rect.bottom + 4;
    if (top + panelHeight > window.innerHeight - pad && rect.top - panelHeight - 4 >= pad) {
      top = rect.top - panelHeight - 4;
    } else if (top + panelHeight > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - panelHeight - pad);
    }

    setCoords({ top, left });
  }, [align, items.length]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        rootRef.current?.querySelector<HTMLButtonElement>(".k-menu__trigger")?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
      );
      if (buttons.length === 0) {
        return;
      }
      event.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "ArrowDown"
        ? (current + 1) % buttons.length
        : (current - 1 + buttons.length) % buttons.length;
      buttons[next].focus();
    };
    const handleViewportChange = () => {
      setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    }
  }, [open]);

  const select = (item: MenuItem) => {
    setOpen(false);
    item.onSelect();
  };

  const panel = open ? (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      className="k-menu__panel k-menu__panel--portal"
      style={
        coords
          ? { top: `${coords.top}px`, left: `${coords.left}px` }
          : { top: "-9999px", left: "-9999px" }
      }
    >
      {items.map((item) => (
        <div key={item.id}>
          {item.dividerBefore ? <div className="k-menu__divider" role="separator" /> : null}
          <button
            type="button"
            role="menuitem"
            className="k-menu__item"
            disabled={item.disabled}
            onClick={() => select(item)}
          >
            {item.icon ? (
              <span className="k-menu__icon" aria-hidden="true">
                {item.icon}
              </span>
            ) : null}
            <span className="k-menu__label">{item.label}</span>
            {item.shortcut ? (
              <span className="k-menu__shortcut" aria-hidden="true">
                {item.shortcut}
              </span>
            ) : null}
          </button>
        </div>
      ))}
    </div>
  ) : null;

  return (
    <div className={cx("k-menu", className)} ref={rootRef}>
      <Button
        className="k-menu__trigger"
        variant="ghost"
        size="sm"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((previous) => !previous)}
      >
        {label}
      </Button>
      {panel ? createPortal(panel, document.body) : null}
    </div>
  );
}
