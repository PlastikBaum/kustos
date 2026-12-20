import { useEffect, useMemo, useRef, useState } from "react";
import { filterCommands, type PaletteCommand } from "../lib/commands";

type Props = {
  open: boolean;
  prefix: "/" | ":";
  commands: PaletteCommand[];
  history: string[];
  statusMessage?: { text: string; ok: boolean } | null;
  pendingChord?: string | null;
  onExecute: (rawLine: string) => void;
  onClose: () => void;
};

/**
 * Slim single-line Vim-style command bar anchored at the very bottom of the
 * window so typing commands or using chords never obscures the main content.
 */
export default function VimCommandBar({
  open,
  prefix,
  commands,
  history,
  statusMessage = null,
  pendingChord = null,
  onExecute,
  onClose,
}: Props) {
  const [value, setValue] = useState("");
  const [historyIndex, setHistoryIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValue("");
      setHistoryIndex(-1);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open, prefix]);

  const suggestion = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const matches = filterCommands(commands, trimmed);
    return matches[0] ?? null;
  }, [commands, value]);

  if (!open && !statusMessage && !pendingChord) {
    return null;
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      if (suggestion) {
        const base = suggestion.syntax.replace(/\s+<.*$/, "");
        setValue(base);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (history.length === 0) {
        return;
      }
      const nextIdx =
        historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setValue(history[nextIdx] ?? "");
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (historyIndex < 0) {
        return;
      }
      const nextIdx = historyIndex + 1;
      if (nextIdx >= history.length) {
        setHistoryIndex(-1);
        setValue("");
      } else {
        setHistoryIndex(nextIdx);
        setValue(history[nextIdx] ?? "");
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const line = value.trim();
      onClose();
      if (line) {
        onExecute(line);
      }
    }
  };

  return (
    <div
      className="vim-cmdbar"
      role={open ? "region" : "status"}
      aria-label={open ? "Vim command line" : "Command status"}
      aria-live={open ? undefined : "polite"}
    >
      {open ? (
        <>
          <span className="vim-cmdbar__mode" aria-hidden="true">
            COMMAND
          </span>
          <span className="vim-cmdbar__prefix" aria-hidden="true">
            {prefix}
          </span>
          <input
            ref={inputRef}
            type="text"
            className="vim-cmdbar__input"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setHistoryIndex(-1);
            }}
            onKeyDown={handleKeyDown}
            placeholder="scan start · filter risk safe · rules · theme dark · console · help"
            aria-label="Vim command input"
            autoComplete="off"
            spellCheck={false}
          />
          {suggestion ? (
            <span className="vim-cmdbar__hint">
              Tab → <code>{suggestion.syntax}</code>
            </span>
          ) : (
            <span className="vim-cmdbar__hint">
              Enter run · Tab complete · Esc cancel
            </span>
          )}
        </>
      ) : pendingChord ? (
        <>
          <span className="vim-cmdbar__mode">CHORD</span>
          <span className="vim-cmdbar__prefix">{pendingChord}…</span>
          <span className="vim-cmdbar__status">
            {pendingChord === "Ctrl+W"
              ? "h main pane · l console pane · w cycle pane"
              : "o overview · s scan · r rules · h history · v review · , settings · w switch pane · g top"}
          </span>
        </>
      ) : statusMessage ? (
        <>
          <span
            className={`vim-cmdbar__mode${statusMessage.ok ? "" : " is-error"}`}
          >
            {statusMessage.ok ? "NORMAL" : "ERROR"}
          </span>
          <span
            className={`vim-cmdbar__status${statusMessage.ok ? "" : " is-error"}`}
          >
            {statusMessage.text}
          </span>
        </>
      ) : null}
    </div>
  );
}
