import type { ReactNode } from "react";
import { Menu, MenuIcons, type MenuItem } from "../components/ui";
import { windowControls } from "../lib/window";

export type ChromeTab = {
  id: string;
  label: string;
  icon?: ReactNode;
  pinned?: boolean;
  busy?: boolean;
};

type Props = {
  brandMark?: ReactNode;
  tabs?: ChromeTab[];
  activeTabId?: string;
  onSelectTab?: (tabId: string) => void;
  onCloseTab?: (tabId: string) => void;
  breadcrumb?: string;
  canGoBack?: boolean;
  onBack?: () => void;
  onRefresh?: () => void;
  refreshLabel?: string;
  consoleOpen?: boolean;
  consoleLabel?: string;
  onToggleConsole?: () => void;
  quarantineBadge?: string | null;
  quarantineTitle?: string;
  onOpenQuarantine?: () => void;
  isDark?: boolean;
  themeLabel?: string;
  onToggleTheme?: () => void;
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
  brandMark,
  tabs = [],
  activeTabId,
  onSelectTab,
  onCloseTab,
  canGoBack = false,
  onBack,
  onRefresh,
  refreshLabel = "Refresh",
  consoleOpen = false,
  consoleLabel = "Search or run command…",
  onToggleConsole,
  quarantineBadge,
  quarantineTitle,
  onOpenQuarantine,
  isDark = false,
  themeLabel = "Toggle theme",
  onToggleTheme,
  options,
}: Props) {
  const toggleMaximise = () => {
    void windowControls.toggleMaximise();
  };

  return (
    <header
      className="chrome-header chrome-header--unified"
      onDoubleClick={(event) => {
        if (
          (event.target as HTMLElement).closest(
            ".chrome-tab, .chrome-tab-new, .unified-tools, .window-controls",
          )
        ) {
          return;
        }
        toggleMaximise();
      }}
    >
      <nav className="chrome-tabs chrome-tabs--unified" aria-label="Main navigation">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              className={`chrome-tab chrome-tab--unified${active ? " is-active" : ""}${tab.pinned ? " is-pinned" : ""}`}
              onMouseDown={(event) => {
                if (event.button === 1 && !tab.pinned && onCloseTab) {
                  event.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
            >
              <button
                type="button"
                className="chrome-tab__btn"
                aria-current={active ? "page" : undefined}
                aria-label={tab.pinned ? tab.label : undefined}
                title={tab.label}
                onClick={() => onSelectTab?.(tab.id)}
              >
                {tab.pinned && brandMark ? (
                  <span className="chrome-tab__brand" aria-hidden="true">
                    {brandMark}
                  </span>
                ) : (
                  <>
                    {tab.busy ? (
                      <span className="scan-spinner chrome-tab__spinner" aria-hidden="true" />
                    ) : tab.icon ? (
                      <span className="chrome-tab__icon" aria-hidden="true">
                        {tab.icon}
                      </span>
                    ) : null}
                    <span className="chrome-tab__label">{tab.label}</span>
                  </>
                )}
              </button>
              {!tab.pinned && onCloseTab ? (
                <button
                  type="button"
                  className="chrome-tab__close"
                  aria-label={`Close ${tab.label}`}
                  title={`Close ${tab.label} (Ctrl+W)`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                >
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <path d="m3 3 6 6M9 3 3 9" />
                  </svg>
                </button>
              ) : null}
            </div>
          );
        })}
      </nav>

      <div className="unified-tools">
        {onBack ? (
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
        ) : null}
        {onToggleConsole ? (
          <button
            type="button"
            className={`unified-cmd-chip${consoleOpen ? " is-active" : ""}`}
            aria-label={consoleLabel}
            title={`${consoleLabel} (Ctrl+K)`}
            onClick={onToggleConsole}
          >
            <svg className="omnibox-pill__icon" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" />
              <path d="m10.5 10.5 3 3" />
            </svg>
            <span className="titlebar__search-kbd" aria-hidden="true">
              <kbd>Ctrl</kbd>
              <kbd>K</kbd>
            </span>
          </button>
        ) : null}
        {quarantineBadge && onOpenQuarantine ? (
          <button
            type="button"
            className="omnibox-quarantine-chip"
            title={quarantineTitle}
            onClick={onOpenQuarantine}
          >
            <span aria-hidden="true">{MenuIcons.shield}</span>
            <span>{quarantineBadge}</span>
          </button>
        ) : null}
        {onRefresh ? (
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={refreshLabel}
            title={`${refreshLabel} (r)`}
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
        <Menu ariaLabel="Options" label={<OptionsIcon />} items={options} />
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
            onClick={() => void windowControls.close()}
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
