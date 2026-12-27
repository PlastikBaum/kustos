export type DotRailNode = {
  id: string;
  label: string;
  meta?: string;
  tone?: "default" | "safe" | "caution" | "danger";
};

type Props = {
  nodes: DotRailNode[];
  activeId?: string | null;
  onSelect: (id: string) => void;
  onScrollTop?: () => void;
  onScrollBottom?: () => void;
  topLabel?: string;
  bottomLabel?: string;
  ariaLabel?: string;
  floating?: boolean;
};

/**
 * LLM-style right-edge vertical node dot rail for scrollbar-free long lists,
 * with integrated Jump-to-Top (↑) and Jump-to-Bottom (↓) micro-controls.
 */
export function NodeDotRail({
  nodes,
  activeId = null,
  onSelect,
  onScrollTop,
  onScrollBottom,
  topLabel = "Jump to top",
  bottomLabel = "Jump to bottom",
  ariaLabel = "Quick jump anchors",
  floating = true,
}: Props) {
  if (nodes.length < 2 && !onScrollTop && !onScrollBottom) {
    return null;
  }
  return (
    <nav className={`node-dot-rail${floating ? " node-dot-rail--floating" : ""}`} aria-label={ariaLabel}>
      {onScrollTop ? (
        <button
          type="button"
          className="node-dot-rail__jump"
          aria-label={topLabel}
          title={topLabel}
          onClick={onScrollTop}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 9.5V2.5M3 5.5 6 2.5l3 3" />
          </svg>
        </button>
      ) : null}

      {nodes.length >= 2
        ? nodes.map((node) => {
            const active = node.id === activeId;
            const tooltip = node.meta ? `${node.label} · ${node.meta}` : node.label;
            return (
              <button
                key={node.id}
                type="button"
                className={`node-dot-rail__btn${active ? " is-active" : ""}${node.tone && node.tone !== "default" ? ` is-${node.tone}` : ""}`}
                aria-label={tooltip}
                aria-current={active ? "location" : undefined}
                title={tooltip}
                onClick={() => onSelect(node.id)}
              >
                <span className="node-dot-rail__dot" aria-hidden="true" />
                <span className="node-dot-rail__tip" aria-hidden="true">
                  <strong>{node.label}</strong>
                  {node.meta ? <span className="mono">{node.meta}</span> : null}
                </span>
              </button>
            );
          })
        : null}

      {onScrollBottom ? (
        <button
          type="button"
          className="node-dot-rail__jump"
          aria-label={bottomLabel}
          title={bottomLabel}
          onClick={onScrollBottom}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 2.5v7M3 6.5 6 9.5l3-3" />
          </svg>
        </button>
      ) : null}
    </nav>
  );
}
