import { useEffect, useRef } from "react";
import type { RefObject } from "react";

const focusableSelector = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function useModalFocus<T extends HTMLElement>(
  open: boolean,
  containerRef: RefObject<T>,
  onEscape: () => void,
  initialFocusRef?: RefObject<HTMLElement>,
) {
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () =>
      Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.getAttribute("aria-hidden") !== "true",
      );

    const items = focusable();
    const primaryFooterBtn = container.querySelector<HTMLElement>(
      ".k-dialog__footer .k-button--primary:not([disabled]), .k-drawer__footer .k-button--primary:not([disabled])",
    );
    const bodyTextInput = container.querySelector<HTMLElement>(
      ".k-dialog__body input:not([type='checkbox']):not([type='radio']):not([disabled]), .k-dialog__body textarea:not([disabled])",
    );
    const firstNonClose = items.find((element) => !element.classList.contains("k-dialog__close"));
    const initial =
      initialFocusRef?.current ??
      bodyTextInput ??
      primaryFooterBtn ??
      firstNonClose ??
      items[0] ??
      container;
    initial?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previous?.focus();
    };
  }, [open, containerRef, initialFocusRef]);
}
