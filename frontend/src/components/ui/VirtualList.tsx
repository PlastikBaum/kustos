import { useState } from "react";
import type { ReactNode } from "react";

type Props<T> = {
  items: T[];
  itemHeight: number;
  maxHeight: number;
  renderItem: (item: T, index: number) => ReactNode;
  getKey?: (item: T, index: number) => string;
  ariaLabel?: string;
  className?: string;
  overscan?: number;
};

/**
 * Small fixed-row-height virtual list. It renders only the visible window plus
 * overscan, while keeping the native scrollbar and keyboard-scroll behavior.
 */
export function VirtualList<T>({
  items,
  itemHeight,
  maxHeight,
  renderItem,
  getKey,
  ariaLabel,
  className,
  overscan = 4,
}: Props<T>) {
  const [scrollTop, setScrollTop] = useState(0);
  const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const end = Math.min(
    items.length,
    Math.ceil((scrollTop + maxHeight) / itemHeight) + overscan,
  );
  const visible = items.slice(start, end);

  return (
    <div
      className={className ? `virtual-list scroll-box ${className}` : "virtual-list scroll-box"}
      style={{ maxHeight: `${maxHeight}px` }}
      tabIndex={0}
      role={ariaLabel ? "region" : undefined}
      aria-label={ariaLabel}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      {items.length > 0 ? (
        <div style={{ height: `${items.length * itemHeight}px`, position: "relative" }}>
          <div
            style={{
              position: "absolute",
              insetInline: 0,
              top: 0,
              transform: `translateY(${start * itemHeight}px)`,
            }}
          >
            {visible.map((item, index) => {
              const itemIndex = start + index;
              return (
                <div
                  key={getKey ? getKey(item, itemIndex) : String(itemIndex)}
                  className="virtual-list__row"
                  style={{ height: `${itemHeight}px` }}
                >
                  {renderItem(item, itemIndex)}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
