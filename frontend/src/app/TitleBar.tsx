import { windowControls } from "../lib/window";

type Props = {
  onHome: () => void;
};

export default function TitleBar({ onHome }: Props) {
  const toggleMaximise = () => {
    void windowControls.toggleMaximise();
  };

  return (
    <header
      className="titlebar"
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest(".window-controls, .titlebar__brand")) {
          return;
        }
        toggleMaximise();
      }}
    >
      <button
        type="button"
        className="titlebar__brand"
        aria-label="Kustos home"
        onClick={onHome}
      >
        <span className="titlebar__mark" aria-hidden="true">K</span>
        <span className="titlebar__name">Kustos</span>
        <span className="titlebar__sub">Regelwerk</span>
      </button>

      <div className="titlebar__status">
        <span className="status-dot" aria-hidden="true" />
        <span>Local only</span>
      </div>

      <div className="window-controls" aria-label="Window controls">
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
    </header>
  );
}
