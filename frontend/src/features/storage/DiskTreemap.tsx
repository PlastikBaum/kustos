import type { MouseEvent } from "react";
import type { DiskFolderUsage } from "../../lib/bridge";
import { formatBytes } from "../../lib/format";

type Props = {
  folders: DiskFolderUsage[];
  onDrillIn: (folder: DiskFolderUsage) => void;
  onContextMenu?: (event: MouseEvent, folder: DiskFolderUsage) => void;
};

type Rect = {
  x: number;
  y: number;
  w: number;
  h: number;
  folder: DiskFolderUsage;
  color: string;
};

const PALETTE = [
  "#274c77",
  "#3b6ea5",
  "#2563eb",
  "#0284c7",
  "#0d9488",
  "#4f46e5",
  "#64748b",
  "#d97706",
];

function computeTreemap(folders: DiskFolderUsage[], width: number, height: number): Rect[] {
  const valid = folders.filter((f) => f.bytes > 0).slice(0, 16);
  const total = valid.reduce((sum, f) => sum + f.bytes, 0);
  if (valid.length === 0 || total <= 0) {
    return [];
  }

  const rects: Rect[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let remainingTotal = total;

  for (let i = 0; i < valid.length; i++) {
    const folder = valid[i];
    const ratio = remainingTotal > 0 ? folder.bytes / remainingTotal : 0;
    const horizontal = w >= h;
    if (horizontal) {
      const sliceW = i === valid.length - 1 ? w : Math.max(2, w * ratio);
      rects.push({ x, y, w: sliceW, h, folder, color: PALETTE[i % PALETTE.length] });
      x += sliceW;
      w = Math.max(0, w - sliceW);
    } else {
      const sliceH = i === valid.length - 1 ? h : Math.max(2, h * ratio);
      rects.push({ x, y, w, h: sliceH, folder, color: PALETTE[i % PALETTE.length] });
      y += sliceH;
      h = Math.max(0, h - sliceH);
    }
    remainingTotal -= folder.bytes;
  }
  return rects;
}

export default function DiskTreemap({ folders, onDrillIn, onContextMenu }: Props) {
  const width = 600;
  const height = 270;
  const rects = computeTreemap(folders, width, height);

  if (rects.length === 0) {
    return null;
  }

  return (
    <div className="disk-treemap" role="region" aria-label="Disk folder treemap">
      <svg viewBox={`0 0 ${width} ${height}`} className="disk-treemap__svg">
        {rects.map((r) => {
          const pad = 2;
          const rw = Math.max(1, r.w - pad * 2);
          const rh = Math.max(1, r.h - pad * 2);
          const showLabel = rw > 62 && rh > 34;
          const showSize = rw > 54 && rh > 50;
          const shortName =
            r.folder.name.length > Math.floor(rw / 8)
              ? `${r.folder.name.slice(0, Math.max(4, Math.floor(rw / 8) - 1))}…`
              : r.folder.name;

          return (
            <g
              key={r.folder.path}
              className="disk-treemap__cell"
              onClick={() => onDrillIn(r.folder)}
              onContextMenu={(event) => onContextMenu?.(event, r.folder)}
            >
              <title>{`${r.folder.path} — ${formatBytes(r.folder.bytes)} (${r.folder.files.toLocaleString()} files)`}</title>
              <rect
                x={r.x + pad}
                y={r.y + pad}
                width={rw}
                height={rh}
                rx={6}
                fill={r.color}
                fillOpacity={0.86}
              />
              {showLabel ? (
                <text
                  x={r.x + pad + 10}
                  y={r.y + pad + 22}
                  className="disk-treemap__name"
                >
                  {shortName}
                </text>
              ) : null}
              {showSize ? (
                <text
                  x={r.x + pad + 10}
                  y={r.y + pad + 40}
                  className="disk-treemap__size"
                >
                  {formatBytes(r.folder.bytes)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
