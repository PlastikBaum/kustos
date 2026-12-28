import type { ReactNode, RefObject } from "react";
import { Menu, MenuIcons, type MenuItem } from "../components/ui";
import CommandSearchBox from "../components/CommandSearchBox";
import type { PaletteCommand } from "../lib/commands";
import { windowControls } from "../lib/window";

export type ChromeTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  pinned?: boolean;
  busy?: boolean;
};

type Props = {
  uiMode?: "everyday" | "power";
  brandMark?: ReactNode;
  homeLabel?: string;
  onGoHome?: () => void;
  tabs?: ChromeTab[];
  activeTabId?: string;
  onSelectTab?: (tabId: string) => void;
  onCloseTab?: (tabId: string) => void;
  breadcrumb?: string;
  canGoBack?: boolean;
  onBack?: () => void;
  canGoForward?: boolean;
  onForward?: () => void;
  onRefresh?: () => void;
  refreshLabel?: string;
  activityBarHidden?: boolean;
  onToggleActivityBar?: () => void;
  sidebarToggleLabel?: string;
  consoleOpen?: boolean;
  consoleLabel?: string;
  commandPlaceholder?: string;
  commandInputRef?: RefObject<HTMLInputElement>;
  commands?: PaletteCommand[];
  onRunCommand?: (line: string) => void;
  onToggleConsole?: () => void;
  quarantineBadge?: string | null;
  quarantineTitle?: string;
  onOpenQuarantine?: () => void;
  onOpenSettings?: () => void;
  settingsLabel?: string;
  settingsActive?: boolean;
  hasUpdateBadge?: boolean;
  updatePillLabel?: string;
  updatePillTooltip?: string;
  onClickUpdatePill?: () => void;
  isDark?: boolean;
  themeLabel?: string;
  onToggleTheme?: () => void;
  onRequestClose?: () => void;
  options: MenuItem[];
};

function OptionsIcon() {
  return (
    <svg className="options-icon" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="3" r="1.2" />
      <circle cx="8" cy="8" r="1.2" />
      <circle cx="8" cy="13" r="1.2" />
    </svg>
  );
}

export default function TitleBar({
  uiMode = "power",
  brandMark,
  homeLabel = "Overview",
  onGoHome,
  tabs = [],
  activeTabId,
  onSelectTab,
  onCloseTab,
  canGoBack = false,
  onBack,
  canGoForward = false,
  onForward,
  onRefresh,
  refreshLabel = "Refresh",
  activityBarHidden = false,
  onToggleActivityBar,
  sidebarToggleLabel = "Show or hide sidebar",
  consoleLabel = "Search or run command…",
  commandPlaceholder,
  commandInputRef,
  commands = [],
  onRunCommand,
  onToggleConsole,
  quarantineBadge,
  quarantineTitle,
  onOpenQuarantine,
  onOpenSettings,
  settingsLabel = "Settings",
  settingsActive = false,
  hasUpdateBadge = false,
  updatePillLabel,
  updatePillTooltip,
  onClickUpdatePill,
  isDark = false,
  themeLabel = "Toggle theme",
  onToggleTheme,
  onRequestClose,
  options,
}: Props) {
  const isEveryday = uiMode === "everyday";

  const toggleMaximise = () => {
    void windowControls.toggleMaximise();
  };

  return (
    <header
      className={`chrome-header chrome-header--workbench${isEveryday ? " is-everyday" : ""}`}
      onDoubleClick={(event) => {
        if (
          (event.target as HTMLElement).closest(
            "button, input, .k-menu, .titlebar-cmd-field, .window-controls",
          )
        ) {
          return;
        }
        toggleMaximise();
      }}
    >
      <div className="titlebar-left-fixed">
        <button
          type="button"
          className={`chrome-logo-btn${activeTabId === "home" ? " is-active" : ""}`}
          aria-label={homeLabel}
          title={homeLabel}
          onClick={() => (onGoHome ? onGoHome() : onSelectTab?.("home"))}
        >
          {brandMark ?? <span className="mono">K</span>}
        </button>

        {isEveryday ? (
          <>
            <span className="titlebar-everyday-brand">Kustos</span>
            {activeTabId !== "home" && (onBack || onGoHome) ? (
              <button
                type="button"
                className="simple-back-btn"
                aria-label={homeLabel}
                onClick={() => (onGoHome ? onGoHome() : onBack?.())}
              >
                ← {homeLabel}
              </button>
            ) : null}
          </>
        ) : onBack ? (
          <div className="titlebar-nav-arrows">
            <button
              type="button"
              className="titlebar-icon-btn"
              aria-label="Back"
              title={canGoBack ? "Back (Alt+Left)" : "No previous page"}
              disabled={!canGoBack}
              onClick={onBack}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10 3.5 5.5 8 10 12.5" />
              </svg>
            </button>
            {onForward ? (
              <button
                type="button"
                className="titlebar-icon-btn"
                aria-label="Forward"
                title={canGoForward ? "Forward (Alt+Right)" : "No next page"}
                disabled={!canGoForward}
                onClick={onForward}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" />
                </svg>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!isEveryday ? (
        <div className="titlebar-center-fixed">
          {onRunCommand || onToggleConsole ? (
            <CommandSearchBox
              commands={commands}
              ariaLabel={consoleLabel}
              placeholder={commandPlaceholder ?? consoleLabel}
              inputRef={commandInputRef}
              onExecute={(line) => {
                if (onRunCommand) {
                  onRunCommand(line);
                } else if (onToggleConsole) {
                  onToggleConsole();
                }
              }}
            />
          ) : null}
        </div>
      ) : null}

      <div className="unified-tools">
        {updatePillLabel && onClickUpdatePill ? (
          <button
            type="button"
            className="titlebar-update-pill"
            title={updatePillTooltip ?? updatePillLabel}
            onClick={onClickUpdatePill}
          >
            {updatePillLabel}
          </button>
        ) : null}

        {!isEveryday && onToggleActivityBar ? (
          <button
            type="button"
            className={`titlebar-icon-btn${!activityBarHidden ? " is-active" : ""}`}
            aria-label={sidebarToggleLabel}
            aria-pressed={!activityBarHidden}
            title={`${sidebarToggleLabel} (Ctrl+B)`}
            onClick={onToggleActivityBar}
          >
            {MenuIcons.sidebar}
          </button>
        ) : null}

        {onRefresh ? (
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={refreshLabel}
            title={`${refreshLabel} (Ctrl+R)`}
            onClick={onRefresh}
          >
            {MenuIcons.refresh}
          </button>
        ) : null}

        {onToggleTheme ? (
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={onToggleTheme}
          >
            {isDark ? (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="3" />
                <path d="M8 2v1.4M8 12.6V14M2 8h1.4M12.6 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M12.4 9.8A4.8 4.8 0 0 1 6.2 3.6a5 5 0 1 0 6.2 6.2Z" />
              </svg>
            )}
          </button>
        ) : null}

        {onOpenSettings ? (
          <button
            type="button"
            className={`titlebar-icon-btn titlebar-settings-btn${settingsActive ? " is-active" : ""}`}
            aria-label={settingsLabel}
            title={`${settingsLabel} (Ctrl+,)`}
            onClick={onOpenSettings}
          >
            {MenuIcons.settings}
            {hasUpdateBadge && !updatePillLabel ? (
              <span className="titlebar-badge-dot" aria-hidden="true" />
            ) : null}
          </button>
        ) : null}

        {!isEveryday ? (
          <Menu ariaLabel="Options" label={<OptionsIcon />} items={options} />
        ) : null}

        <span className="titlebar__divider" aria-hidden="true" />
        <div className="window-controls">
          <button
            type="button"
            className="window-control"
            aria-label="Minimize"
            title="Minimize"
            onClick={() => void windowControls.minimise()}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8.5h10" />
            </svg>
          </button>
          <button
            type="button"
            className="window-control"
            aria-label="Maximize or restore"
            title="Maximize or restore"
            onClick={toggleMaximise}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="3.5" y="3.5" width="9" height="9" rx="1" />
            </svg>
          </button>
          <button
            type="button"
            className="window-control window-control--close"
            aria-label="Close"
            title="Close"
            onClick={() => {
              if (onRequestClose) {
                onRequestClose();
              } else {
                void windowControls.close();
              }
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 4 8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
