import type { CSSProperties, ReactNode } from "react";

type Props = {
  children: ReactNode;
  maxHeight?: number | string;
  className?: string;
  ariaLabel?: string;
};

/**
 * Owned fixed-height scroll container. It keeps long lists bounded without
 * hiding the native overflow semantics; tab focus allows keyboard scrolling.
 */
export function ScrollBox({ children, maxHeight = 240, className, ariaLabel }: Props) {
  const style: CSSProperties = {
    maxHeight: typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight,
  };
  return (
    <div
      className={className ? `scroll-box ${className}` : "scroll-box"}
      style={style}
      tabIndex={0}
      role={ariaLabel ? "region" : undefined}
      aria-label={ariaLabel}
    >
      {children}
    </div>
  );
}
