import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Section } from './model';

/**
 * Category panels in as many columns as the width allows, each panel going into the
 * shortest column so far. CSS multi-column layout looks similar but keeps its columns as
 * short as it can: one tall panel then sets the column height and the rest fit beside it,
 * so a wide window still showed two columns.
 */
export interface MasonryItem {
  key: string;
  /** Rough height, in rows; only compared with the other items' weights. */
  weight: number;
  node: ReactNode;
}

/** Spreads items over `count` columns, in order, each into the shortest column so far. */
export function packColumns<T extends { weight: number }>(items: T[], count: number): T[][] {
  const n = Math.max(1, Math.floor(count));
  const cols: T[][] = Array.from({ length: n }, () => []);
  const heights = new Array<number>(n).fill(0);
  for (const item of items) {
    let best = 0;
    for (let i = 1; i < n; i++) if (heights[i]! < heights[best]!) best = i;
    cols[best]!.push(item);
    heights[best]! += item.weight;
  }
  return cols;
}

/** Estimated rows of a category panel: header, its bookmarks and each sub-category's. */
export function sectionWeight(section: Section, collapsed = false): number {
  if (collapsed) return 1;
  const own = 1.5 + Math.max(1, section.bookmarks.length);
  return own + section.children.reduce((n, c) => n + 0.6 + c.bookmarks.length, 0);
}

/** Columns that fit `width` px at `minColumnRem` each with `gapRem` between them. */
export function columnCount(width: number, minColumnRem: number, gapRem: number, remPx = 16) {
  const min = minColumnRem * remPx;
  const gap = gapRem * remPx;
  return Math.max(1, Math.floor((width + gap) / (min + gap)));
}

export function Masonry({
  items,
  minColumnRem,
  gapRem = 0.5,
}: {
  items: MasonryItem[];
  minColumnRem: number;
  gapRem?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setCount(columnCount(el.clientWidth, minColumnRem, gapRem, remPx));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [minColumnRem, gapRem]);

  const columns = packColumns(items, count);
  return (
    <div ref={ref} className="flex items-start" style={{ gap: `${gapRem}rem` }}>
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col">
          {col.map((item) => (
            <div key={item.key}>{item.node}</div>
          ))}
        </div>
      ))}
    </div>
  );
}
