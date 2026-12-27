import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type DockAnchor = "left" | "right" | "top" | "bottom";

export type DockLayoutState = Record<DockAnchor, string[]>;

export type DockPanelDef = {
  id: string;
  title: string;
  content: ReactNode;
};

type Props = {
  panels: DockPanelDef[];
  defaultLayout: DockLayoutState;
  layoutJson?: string;
  onLayoutChange?: (nextJson: string) => void;
  onClosePanel?: (panelId: string) => void;
  closePanelLabel?: string;
  anchorLabels?: Partial<Record<DockAnchor, string>>;
  children: ReactNode;
};

type DragVisual = {
  id: string;
  title: string;
  x: number;
  y: number;
};

const ANCHORS: DockAnchor[] = ["left", "right", "top", "bottom"];
const DRAG_THRESHOLD_PX = 6;

function parseLayout(raw: string | undefined, validIds: Set<string>, fallback: DockLayoutState): DockLayoutState {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DockLayoutState>;
    const seen = new Set<string>();
    const next: DockLayoutState = { left: [], right: [], top: [], bottom: [] };
    for (const anchor of ANCHORS) {
      const list = Array.isArray(parsed[anchor]) ? parsed[anchor]! : [];
      for (const id of list) {
        if (typeof id === "string" && validIds.has(id) && !seen.has(id)) {
          next[anchor].push(id);
          seen.add(id);
        }
      }
    }
    for (const anchor of ANCHORS) {
      for (const id of fallback[anchor]) {
        if (validIds.has(id) && !seen.has(id)) {
          next[anchor].push(id);
          seen.add(id);
        }
      }
    }
    return next;
  } catch {
    return fallback;
  }
}

export function DockWorkbench({
  panels,
  defaultLayout,
  layoutJson,
  onLayoutChange,
  onClosePanel,
  closePanelLabel = "Hide panel",
  anchorLabels,
  children,
}: Props) {
  const validIds = useMemo(() => new Set(panels.map((p) => p.id)), [panels]);
  const panelMap = useMemo(() => {
    const map = new Map<string, DockPanelDef>();
    for (const p of panels) {
      map.set(p.id, p);
    }
    return map;
  }, [panels]);

  const [layout, setLayout] = useState<DockLayoutState>(() =>
    parseLayout(layoutJson, validIds, defaultLayout),
  );
  const [activeByAnchor, setActiveByAnchor] = useState<Record<DockAnchor, string | null>>({
    left: defaultLayout.left[0] ?? null,
    right: defaultLayout.right[0] ?? null,
    top: defaultLayout.top[0] ?? null,
    bottom: defaultLayout.bottom[0] ?? null,
  });
  const [sizes, setSizes] = useState<Record<DockAnchor, number>>({
    left: 260,
    right: 268,
    top: 132,
    bottom: 136,
  });
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<DockAnchor | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const anchorRefs = useRef<Partial<Record<DockAnchor, HTMLDivElement | null>>>({});
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    setLayout(parseLayout(layoutJson, validIds, defaultLayout));
  }, [layoutJson, validIds, defaultLayout]);

  const commitLayout = useCallback(
    (next: DockLayoutState) => {
      setLayout(next);
      onLayoutChange?.(JSON.stringify(next));
    },
    [onLayoutChange],
  );

  const movePanelToAnchor = useCallback(
    (panelId: string, target: DockAnchor) => {
      if (!validIds.has(panelId)) {
        return;
      }
      const current = layoutRef.current;
      const next: DockLayoutState = {
        left: current.left.filter((id) => id !== panelId),
        right: current.right.filter((id) => id !== panelId),
        top: current.top.filter((id) => id !== panelId),
        bottom: current.bottom.filter((id) => id !== panelId),
      };
      next[target] = [...next[target], panelId];
      setActiveByAnchor((prev) => ({ ...prev, [target]: panelId }));
      commitLayout(next);
    },
    [commitLayout, validIds],
  );

  const detectAnchorAt = useCallback((clientX: number, clientY: number): DockAnchor | null => {
    for (const anchor of ANCHORS) {
      const el = anchorRefs.current[anchor];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return anchor;
      }
    }
    const root = rootRef.current;
    if (!root) return null;
    const rect = root.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const edge = 76;
    if (clientX - rect.left < edge) return "left";
    if (rect.right - clientX < edge) return "right";
    if (clientY - rect.top < 54) return "top";
    if (rect.bottom - clientY < 54) return "bottom";
    return null;
  }, []);

  const beginPointerDrag = (pid: string, title: string, anchor: DockAnchor, startEvent: React.PointerEvent) => {
    if (startEvent.button !== 0) {
      return;
    }
    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    let dragging = false;
    let latestTarget: DockAnchor | null = null;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        dragging = true;
      }
      if (!dragging) {
        return;
      }
      ev.preventDefault();
      setDragVisual({ id: pid, title, x: ev.clientX, y: ev.clientY });
      latestTarget = detectAnchorAt(ev.clientX, ev.clientY);
      setHoverAnchor(latestTarget);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (dragging) {
        setDragVisual(null);
        setHoverAnchor(null);
        if (latestTarget) {
          movePanelToAnchor(pid, latestTarget);
        }
      } else {
        setActiveByAnchor((prev) => ({ ...prev, [anchor]: pid }));
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startResize = (anchor: DockAnchor, startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const isHorizontal = anchor === "left" || anchor === "right";
    const startPos = isHorizontal ? startEvent.clientX : startEvent.clientY;
    const startSize = sizes[anchor];
    const sign = anchor === "left" || anchor === "top" ? 1 : -1;

    const onMove = (ev: MouseEvent) => {
      const delta = ((isHorizontal ? ev.clientX : ev.clientY) - startPos) * sign;
      const min = isHorizontal ? 170 : 96;
      const max = isHorizontal ? 440 : 320;
      const clamped = Math.max(min, Math.min(max, startSize + delta));
      setSizes((prev) => ({ ...prev, [anchor]: clamped }));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const renderZone = (anchor: DockAnchor) => {
    const ids = layout[anchor].filter((id) => panelMap.has(id));
    if (ids.length === 0) {
      return null;
    }
    const activeId = ids.includes(activeByAnchor[anchor] ?? "") ? activeByAnchor[anchor]! : ids[0];
    const activePanel = panelMap.get(activeId);
    const isHorizontal = anchor === "left" || anchor === "right";
    const style = isHorizontal ? { width: `${sizes[anchor]}px` } : { height: `${sizes[anchor]}px` };

    return (
      <aside className={`dock-zone dock-zone--${anchor}`} style={style} aria-label={`${anchor} dock`}>
        <div
          className="dock-tabs"
          role="tablist"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.currentTarget.scrollLeft += e.deltaY;
            }
          }}
        >
          {ids.map((pid) => {
            const def = panelMap.get(pid)!;
            const isActive = pid === activeId;
            return (
              <div
                key={pid}
                role="tab"
                tabIndex={0}
                aria-selected={isActive}
                title={def.title}
                className={`dock-tab${isActive ? " is-active" : ""}${dragVisual?.id === pid ? " is-dragging" : ""}`}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest(".dock-tab__close")) {
                    return;
                  }
                  beginPointerDrag(pid, def.title, anchor, e);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActiveByAnchor((prev) => ({ ...prev, [anchor]: pid }));
                  }
                }}
              >
                <span className="dock-tab__label">{def.title}</span>
                {onClosePanel ? (
                  <button
                    type="button"
                    className="dock-tab__close"
                    aria-label={`${closePanelLabel}: ${def.title}`}
                    title={closePanelLabel}
                    onClick={(e) => {
                      e.stopPropagation();
                      onClosePanel(pid);
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="dock-body" role="tabpanel">
          {activePanel?.content ?? null}
        </div>
      </aside>
    );
  };

  const hasLeft = layout.left.some((id) => panelMap.has(id));
  const hasRight = layout.right.some((id) => panelMap.has(id));
  const hasTop = layout.top.some((id) => panelMap.has(id));
  const hasBottom = layout.bottom.some((id) => panelMap.has(id));

  return (
    <div ref={rootRef} className={`dock-workbench${dragVisual ? " is-dragging" : ""}`}>
      {renderZone("top")}
      {hasTop ? (
        <div
          className="dock-splitter dock-splitter--h"
          role="separator"
          aria-orientation="horizontal"
          onMouseDown={(e) => startResize("top", e)}
        />
      ) : null}

      <div className="dock-workbench__middle">
        {renderZone("left")}
        {hasLeft ? (
          <div
            className="dock-splitter dock-splitter--v"
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(e) => startResize("left", e)}
          />
        ) : null}

        <div className="dock-workbench__center">{children}</div>

        {hasRight ? (
          <div
            className="dock-splitter dock-splitter--v"
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(e) => startResize("right", e)}
          />
        ) : null}
        {renderZone("right")}
      </div>

      {hasBottom ? (
        <div
          className="dock-splitter dock-splitter--h"
          role="separator"
          aria-orientation="horizontal"
          onMouseDown={(e) => startResize("bottom", e)}
        />
      ) : null}
      {renderZone("bottom")}

      {dragVisual ? (
        <>
          <div className="dock-drop-overlay" aria-label="Dock drop anchors">
            {ANCHORS.map((anchor) => (
              <div
                key={anchor}
                ref={(el) => {
                  anchorRefs.current[anchor] = el;
                }}
                className={`dock-drop-anchor dock-drop-anchor--${anchor}${hoverAnchor === anchor ? " is-over" : ""}`}
              >
                {anchorLabels?.[anchor] ?? anchor.toUpperCase()}
              </div>
            ))}
          </div>
          <div
            className="dock-drag-ghost"
            style={{ left: `${dragVisual.x + 12}px`, top: `${dragVisual.y - 12}px` }}
            aria-hidden="true"
          >
            ⋮⋮ {dragVisual.title}
          </div>
        </>
      ) : null}
    </div>
  );
}
