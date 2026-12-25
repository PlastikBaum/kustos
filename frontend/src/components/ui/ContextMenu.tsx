import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { MenuItem } from "./Menu";

export type ContextMenuState = {
  x: number;
  y: number;
  items: MenuItem[];
};

type Props = {
  state: ContextMenuState | null;
  onClose: () => void;
};

export function ContextMenu({ state, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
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
      const next =
        event.key === "ArrowDown"
          ? (current + 1) % buttons.length
          : (current - 1 + buttons.length) % buttons.length;
      buttons[next].focus();
    };
    const handleScroll = () => onClose();

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [state, onClose]);

  useEffect(() => {
    if (state) {
      menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    }
  }, [state]);

  if (!state || state.items.length === 0) {
    return null;
  }

  const estHeight = state.items.length * 34 + 12;
  const left = Math.max(8, Math.min(state.x, window.innerWidth - 216));
  const top = Math.max(8, Math.min(state.y, window.innerHeight - estHeight));

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      className="k-menu__panel k-context-menu"
      style={{ left, top }}
    >
      {state.items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className="k-menu__item"
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.icon ? (
            <span className="k-menu__icon" aria-hidden="true">
              {item.icon}
            </span>
          ) : null}
          <span>{item.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
