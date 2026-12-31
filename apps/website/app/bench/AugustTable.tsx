import type { ReactNode } from "react";

import { Best, bestOf, GridTable } from "../components/landing/GridTable";
import {
  ADAPTER_LABEL,
  type AugustRow,
  augustVersions,
  formatRange,
  loadAugustBench,
} from "./data";

/** A range is ranked by its slowest run, then by its fastest. */
const worstFirst = ([low, high]: readonly [number, number]) => [high, low];

/** One label, one format and one order for these results wherever they show. */
export const AUGUST_METRICS: readonly {
  heading: string;
  cell: (row: AugustRow) => string;
  /** What the row is ranked by, lowest best. Absent when nothing is ranked. */
  score?: (row: AugustRow) => number | readonly number[];
}[] = [
  {
    heading: "Frame time while scrolling, 95th percentile",
    cell: (r) => formatRange(r.frameMs, 1),
    score: (r) => worstFirst(r.frameMs),
  },
  {
    heading: "Content jump while scrolling",
    cell: (r) => `${r.anchorShiftPx} px`,
    score: (r) => r.anchorShiftPx,
  },
  {
    heading: "Row height error",
    cell: (r) => `${r.rowHeightErrorPx} px`,
    score: (r) => r.rowHeightErrorPx,
  },
  {
    heading: "Blank frames",
    cell: (r) => String(r.blankFrames),
    score: (r) => r.blankFrames,
  },
  {
    heading: "Cells drawn at once",
    cell: (r) => String(r.cellsDrawn),
    score: (r) => r.cellsDrawn,
  },
  {
    heading: "Sort",
    cell: (r) => formatRange(r.interactionMs.sort),
    score: (r) => worstFirst(r.interactionMs.sort),
  },
  {
    heading: "Filter by value",
    cell: (r) => formatRange(r.interactionMs["filter-metadata"]),
    score: (r) => worstFirst(r.interactionMs["filter-metadata"]),
  },
  {
    heading: "Filter by text",
    cell: (r) => formatRange(r.interactionMs["filter-text"]),
    score: (r) => worstFirst(r.interactionMs["filter-text"]),
  },
  {
    heading: "First render",
    cell: (r) => `${r.mountMs} ms`,
    score: (r) => r.mountMs,
  },
  { heading: "Version tested", cell: (r) => r.version },
];

/** One row of cells for `grids`, with the best of them marked. */
export function augustCells(
  metric: (typeof AUGUST_METRICS)[number],
  grids: readonly AugustRow[],
): ReactNode[] {
  const { cell, score } = metric;
  const best = score ? bestOf(grids.map(score)) : [];
  return grids.map((grid, index) =>
    best[index] ? <Best key={grid.adapter}>{cell(grid)}</Best> : cell(grid),
  );
}

/** The August 2026 results, on /bench and /compare. Lower is better. */
export function AugustTable() {
  const rows = loadAugustBench();
  return (
    <GridTable
      caption={`3,000 rows and 40 columns in Chromium, 16 August 2026, with ${augustVersions(rows)}. MUI X Community scrolled 100 rows, the most it shows on a page.`}
      columns={[
        "Lower is better",
        ...rows.map(({ adapter }) => ADAPTER_LABEL[adapter]),
      ]}
      label="August 2026 results for four grids"
      numeric
      rows={AUGUST_METRICS.map((metric) => ({
        id: metric.heading,
        heading: metric.heading,
        cells: augustCells(metric, rows),
      }))}
    />
  );
}
