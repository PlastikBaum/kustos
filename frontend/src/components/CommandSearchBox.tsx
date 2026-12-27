import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { filterCommands, type PaletteCommand } from "../lib/commands";
import { MenuIcons } from "./ui";

type Props = {
  commands: PaletteCommand[];
  placeholder: string;
  ariaLabel: string;
  inputRef?: RefObject<HTMLInputElement>;
  emptyText?: string;
  hintText?: string;
  onExecute: (line: string) => void;
};

/**
 * Encapsulated VS Code-style anchored command search box.
 * Opens a portal dropdown directly beneath the input field when focused or
 * when typing (including 'help' or '?'), supports Up/Down navigation, Tab
 * parameter completion, Enter execution, and instant Esc/outside-click close.
 */
export default function CommandSearchBox({
  commands,
  placeholder,
  ariaLabel,
  inputRef,
  emptyText = "No matching commands",
  hintText = "↑↓ select · Tab complete · Enter run · Esc close",
  onExecute,
}: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);
  const resolvedInputRef = inputRef ?? internalInputRef;

  const trimmed = query.trim();
  const showAll = trimmed === "" || trimmed.toLowerCase() === "help" || trimmed === "?";

  const matches = useMemo(() => {
    if (showAll) {
      return commands;
    }
    return filterCommands(commands, trimmed);
  }, [commands, showAll, trimmed]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (open && activeItemRef.current && typeof activeItemRef.current.scrollIntoView === "function") {
      activeItemRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  const updatePosition = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dropWidth = Math.min(Math.max(rect.width, 480), Math.max(300, window.innerWidth - 24));
    const centeredLeft = rect.left + (rect.width - dropWidth) / 2;
    const clampedLeft = Math.max(12, Math.min(centeredLeft, window.innerWidth - dropWidth - 12));
    setCoords({
      top: Math.round(rect.bottom + 6),
      left: Math.round(clampedLeft),
      width: Math.round(dropWidth),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (wrapRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const runCommandItem = useCallback(
    (cmd: PaletteCommand) => {
      // If command expects an argument (e.g. "analyse <drive>"), prefill so the user can type it.
      if (cmd.syntax.includes("<")) {
        const prefix = cmd.syntax.replace(/\s+<.*$/, "").trim() + " ";
        setQuery(prefix);
        setOpen(true);
        resolvedInputRef.current?.focus();
        return;
      }
      setQuery("");
      setOpen(false);
      resolvedInputRef.current?.blur();
      onExecute(cmd.syntax);
    },
    [onExecute, resolvedInputRef],
  );

  const handleSubmit = () => {
    if (trimmed.toLowerCase() === "help" || trimmed === "?") {
      setOpen(true);
      return;
    }
    if (!trimmed) {
      const picked = matches[activeIndex];
      if (picked) {
        runCommandItem(picked);
      }
      return;
    }
    // Exact syntax match or user typed arguments (contains space) -> run directly.
    const exact = commands.find((c) => c.syntax.toLowerCase() === trimmed.toLowerCase());
    if (exact) {
      runCommandItem(exact);
      return;
    }
    if (trimmed.includes(" ") || matches.length === 0) {
      setQuery("");
      setOpen(false);
      resolvedInputRef.current?.blur();
      onExecute(trimmed);
      return;
    }
    const picked = matches[activeIndex] ?? matches[0];
    if (picked) {
      runCommandItem(picked);
    }
  };

  return (
    <div ref={wrapRef} className="titlebar-cmd-field">
      <span className="titlebar-cmd-field__icon" aria-hidden="true">
        {MenuIcons.search}
      </span>
      <input
        ref={resolvedInputRef}
        type="text"
        className="titlebar-cmd-input"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={placeholder}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          if (!open) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            if (!open) {
              setOpen(true);
            } else if (matches.length > 0) {
              setActiveIndex((i) => (i + 1) % matches.length);
            }
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            if (matches.length > 0) {
              setActiveIndex((i) => (i - 1 + matches.length) % matches.length);
            }
          } else if (event.key === "Tab") {
            const picked = matches[activeIndex] ?? matches[0];
            if (picked) {
              event.preventDefault();
              const prefix = picked.syntax.replace(/\s+<.*$/, "").trim();
              setQuery(picked.syntax.includes("<") ? `${prefix} ` : prefix);
              setOpen(true);
            }
          } else if (event.key === "Enter") {
            event.preventDefault();
            handleSubmit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            setQuery("");
            event.currentTarget.blur();
          }
        }}
      />

      {open && coords
        ? createPortal(
            <div
              ref={listRef}
              className="cmd-dropdown"
              role="listbox"
              aria-label={ariaLabel}
              style={{ top: coords.top, left: coords.left, width: coords.width }}
            >
              <div className="cmd-dropdown__list">
                {matches.length === 0 ? (
                  <div className="cmd-dropdown__empty muted">{emptyText}</div>
                ) : (
                  matches.map((cmd, idx) => {
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={cmd.id}
                        ref={active ? activeItemRef : undefined}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`cmd-dropdown__item${active ? " is-active" : ""}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          runCommandItem(cmd);
                        }}
                      >
                        <span className="cmd-dropdown__main">
                          <span className="cmd-dropdown__syntax mono">{cmd.syntax}</span>
                          <span className="cmd-dropdown__desc">{cmd.title}</span>
                        </span>
                        {cmd.shortcut && cmd.shortcut.length > 0 ? (
                          <span className="kbd-seq">
                            {cmd.shortcut.map((k, kIdx) => (
                              <kbd key={`${cmd.id}-k-${kIdx}`} className="kbd-key">
                                {k}
                              </kbd>
                            ))}
                          </span>
                        ) : (
                          <span className="cmd-dropdown__cat">{cmd.category}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="cmd-dropdown__foot">
                <span className="muted">{hintText}</span>
                <span className="mono muted">{matches.length}</span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
