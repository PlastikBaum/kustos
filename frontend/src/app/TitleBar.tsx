import { Menu, type MenuItem } from "../components/ui";
import { windowControls } from "../lib/window";

type Props = {
  canGoBack: boolean;
  onBack: () => void;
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

export default function TitleBar({ canGoBack, onBack, options }: Props) {
  const toggleMaximise = () => {
    void windowControls.toggleMaximise();
  };

  return (
    <header
      className="titlebar"
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest(".titlebar__actions, .titlebar__back")) {
          return;
        }
        toggleMaximise();
      }}
    >
      <div className="titlebar__left">
        <button
          type="button"
          className="titlebar__back"
          aria-label="Back"
          title="Back"
          disabled={!canGoBack}
          onClick={onBack}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3 5 8l5 5" />
          </svg>
        </button>
        <div className="titlebar__brand">
          <span className="titlebar__mark" aria-hidden="true">K</span>
          <span className="titlebar__name">Kustos</span>
          <span className="titlebar__sub">Regelwerk</span>
        </div>
      </div>

      <div className="titlebar__actions">
        <Menu ariaLabel="Options" label={<OptionsIcon />} items={options} />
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
