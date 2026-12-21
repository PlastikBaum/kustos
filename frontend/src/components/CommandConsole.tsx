import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import {
  filterCommands,
  type CommandCategory,
  type ConsoleLogEntry,
  type PaletteCommand,
} from "../lib/commands";

type Props = {
  open: boolean;
  active?: boolean;
  commands: PaletteCommand[];
  logs: ConsoleLogEntry[];
  history: string[];
  onActivate?: () => void;
  onExecute: (rawLine: string) => void;
  onClearLogs: () => void;
  onClose: () => void;
};

const CATEGORY_ORDER: CommandCategory[] = [
  "Navigation",
  "Scan & Triage",
  "Appearance",
  "Workspace",
  "Help",
];

/**
 * Chrome DevTools-style docked Command Console panel that sits beside the main
 * workspace without covering content, offering both a scrollable console log
 * and a browsable command catalogue for power users.
 */
export default function CommandConsole({
  open,
  active = false,
  commands,
  logs,
  history,
  onActivate,
  onExecute,
  onClearLogs,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [tab, setTab] = useState<"console" | "commands">("console");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    if (open && tab === "console" && typeof logEndRef.current?.scrollIntoView === "function") {
      logEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [logs.length, open, tab]);

  const matchingCommands = useMemo(
    () => filterCommands(commands, input),
    [commands, input],
  );

  const groupedCommands = useMemo(() => {
    const groups = new Map<CommandCategory, PaletteCommand[]>();
    for (const cat of CATEGORY_ORDER) {
      groups.set(cat, []);
    }
    for (const cmd of matchingCommands) {
      const bucket = groups.get(cmd.category);
      if (bucket) {
        bucket.push(cmd);
      }
    }
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: groups.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [matchingCommands]);

  if (!open) {
    return null;
  }

  const submit = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }
    setInput("");
    setHistoryIndex(-1);
    setTab("console");
    onExecute(trimmed);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      inputRef.current?.blur();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const top = matchingCommands[0];
      if (top) {
        setInput(top.syntax.replace(/\s+<.*$/, ""));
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
      setInput(history[nextIdx] ?? "");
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
        setInput("");
      } else {
        setHistoryIndex(nextIdx);
        setInput(history[nextIdx] ?? "");
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit(input);
    }
  };

  return (
    <aside
      className={`cmd-console${active ? " is-pane-active" : ""}`}
      aria-label="Command console"
      onMouseDown={() => onActivate?.()}
    >
      <header className="cmd-console__head">
        <div className="cmd-console__tabs" role="tablist" aria-label="Console views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "console"}
            className={`cmd-console__tab${tab === "console" ? " is-active" : ""}`}
            onClick={() => setTab("console")}
          >
            {t("console.tab.console")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "commands"}
            className={`cmd-console__tab${tab === "commands" ? " is-active" : ""}`}
            onClick={() => setTab("commands")}
          >
            {t("console.tab.commands")} ({matchingCommands.length})
          </button>
        </div>
        <div className="cmd-console__actions">
          {tab === "console" && logs.length > 0 ? (
            <button
              type="button"
              className="cmd-console__icon-btn"
              title={t("action.clear")}
              onClick={onClearLogs}
            >
              {t("action.clear")}
            </button>
          ) : null}
          <button
            type="button"
            className="cmd-console__icon-btn"
            aria-label="Close command console"
            title="Close console (Ctrl+K)"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>

      <div className="cmd-console__body">
        {tab === "console" ? (
          <div className="cmd-console__log" role="log" aria-live="polite">
            {logs.length === 0 ? (
              <div className="cmd-console__welcome">
                <p className="cmd-console__welcome-title">{t("console.title")}</p>
                <p className="muted">
                  Type a command below to control Kustos without leaving the keyboard, or switch to{" "}
                  <strong>Commands</strong> to browse every action.
                </p>
                <div className="cmd-console__examples">
                  <button type="button" onClick={() => submit("status")}>
                    <code>status</code>
                  </button>
                  <button type="button" onClick={() => submit("scan start")}>
                    <code>scan start</code>
                  </button>
                  <button type="button" onClick={() => submit("rules")}>
                    <code>rules</code>
                  </button>
                  <button type="button" onClick={() => submit("help")}>
                    <code>help</code>
                  </button>
                </div>
              </div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`cmd-console__entry${entry.ok ? "" : " is-error"}`}
                >
                  <div className="cmd-console__entry-cmd">
                    <span className="cmd-console__prompt-mark">&gt;</span>
                    <code>{entry.command}</code>
                    <span className="cmd-console__time">{entry.timestamp}</span>
                  </div>
                  {entry.message ? (
                    <pre className="cmd-console__entry-out">{entry.message}</pre>
                  ) : null}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        ) : (
          <div className="cmd-console__catalog">
            {groupedCommands.length === 0 ? (
              <p className="muted cmd-console__empty">
                No commands match ‘{input.trim()}’.
              </p>
            ) : (
              groupedCommands.map((group) => (
                <section key={group.category} className="cmd-console__group">
                  <h4 className="cmd-console__group-title">{group.category}</h4>
                  <div className="cmd-console__group-list">
                    {group.items.map((cmd) => (
                      <button
                        key={cmd.id}
                        type="button"
                        className="cmd-console__cmd-btn"
                        onClick={() => {
                          if (cmd.syntax.includes("<")) {
                            const base = cmd.syntax.replace(/\s+<.*$/, "") + " ";
                            setInput(base);
                            inputRef.current?.focus();
                          } else {
                            submit(cmd.syntax);
                          }
                        }}
                      >
                        <div className="cmd-console__cmd-head">
                          <code className="cmd-console__cmd-syntax">{cmd.syntax}</code>
                          {cmd.shortcut && cmd.shortcut.length > 0 ? (
                            <span className="kbd-seq">
                              {cmd.shortcut.map((tok, idx) => (
                                <kbd key={`${cmd.id}-${idx}`} className="kbd-key">
                                  {tok}
                                </kbd>
                              ))}
                            </span>
                          ) : null}
                        </div>
                        <span className="cmd-console__cmd-title">{cmd.title}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        )}
      </div>

      {input.trim() && tab === "console" && matchingCommands.length > 0 ? (
        <div className="cmd-console__suggestions" aria-label="Matching commands">
          {matchingCommands.slice(0, 4).map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              className="cmd-console__suggestion"
              onClick={() => {
                if (cmd.syntax.includes("<")) {
                  setInput(cmd.syntax.replace(/\s+<.*$/, "") + " ");
                  inputRef.current?.focus();
                } else {
                  submit(cmd.syntax);
                }
              }}
            >
              <code>{cmd.syntax}</code>
              <span className="muted">{cmd.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="cmd-console__prompt">
        <span className="cmd-console__prompt-mark" aria-hidden="true">
          &gt;
        </span>
        <input
          ref={inputRef}
          type="text"
          className="cmd-console__input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setHistoryIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type command (Tab to complete, help for list)…"
          aria-label="Command console input"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
    </aside>
  );
}
