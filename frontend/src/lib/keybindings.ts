/**
 * Helpers for Vim-style Normal vs Insert mode detection so single-key
 * shortcuts never hijack typing inside inputs, selects, or editable areas.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.closest('[contenteditable="true"], [role="textbox"]') !== null;
}

/**
 * Returns true if any modal dialogue or drawer is currently open in the DOM.
 */
export function hasBlockingDialogOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/**
 * Attempts to focus the primary search/filter input on the currently visible page.
 * Pages opt in by adding `data-kustos-search="true"` to their search input.
 */
export function focusPageSearchInput(): boolean {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '[data-kustos-search="true"]:not([disabled])',
  );
  if (!input) {
    return false;
  }
  input.focus();
  input.select();
  return true;
}

/**
 * Focuses a named form control tagged with `data-cmd-field="<name>"`.
 */
export function focusCommandField(name: string): boolean {
  const el = document.querySelector<HTMLElement>(
    `[data-cmd-field="${name}"]:not([disabled])`,
  );
  if (!el) {
    return false;
  }
  if (typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "center" });
  }
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.select();
  }
  return true;
}

export type ActivePane = "main" | "console";

export type ScrollMode = "down" | "up" | "half-down" | "half-up" | "top" | "bottom";

/**
 * Finds the topmost open modal dialogue or drawer's scrollable body, if any.
 */
export function findTopmostOverlayScroller(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
  );
  if (dialogs.length === 0) {
    return null;
  }
  const top = dialogs[dialogs.length - 1];
  const preferred = top.querySelector<HTMLElement>(
    ".settings-pane, .k-dialog__body, .k-drawer__body, .shortcuts-grid, .scroll-box",
  );
  if (preferred) {
    return preferred;
  }
  return top;
}

function applyScroll(container: HTMLElement, mode: ScrollMode): void {
  const half = Math.max(200, Math.round(container.clientHeight * 0.5));
  if (typeof container.scrollBy !== "function" || typeof container.scrollTo !== "function") {
    return;
  }
  switch (mode) {
    case "down":
      container.scrollBy({ top: 96, behavior: "smooth" });
      break;
    case "up":
      container.scrollBy({ top: -96, behavior: "smooth" });
      break;
    case "half-down":
      container.scrollBy({ top: half, behavior: "smooth" });
      break;
    case "half-up":
      container.scrollBy({ top: -half, behavior: "smooth" });
      break;
    case "top":
      container.scrollTo({ top: 0, behavior: "smooth" });
      break;
    case "bottom":
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
      break;
  }
}

/**
 * Scrolls the topmost open overlay if present; otherwise scrolls a focused
 * inner scroll-box (e.g. Scan warnings), or falls back to the active pane
 * (either the docked Command Console body or the main content area).
 */
export function scrollActiveTarget(pane: ActivePane, mode: ScrollMode): void {
  const overlay = findTopmostOverlayScroller();
  if (overlay) {
    applyScroll(overlay, mode);
    return;
  }
  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement) {
    const focusedScrollBox = activeEl.closest<HTMLElement>(".scroll-box");
    if (
      focusedScrollBox &&
      focusedScrollBox.scrollHeight > focusedScrollBox.clientHeight
    ) {
      applyScroll(focusedScrollBox, mode);
      return;
    }
  }
  if (pane === "console") {
    const consoleBody = document.querySelector<HTMLElement>(".cmd-console__body");
    if (consoleBody) {
      applyScroll(consoleBody, mode);
      return;
    }
  }
  const main =
    document.querySelector<HTMLElement>(".window-shell .main") ??
    document.documentElement;
  applyScroll(main, mode);
}
