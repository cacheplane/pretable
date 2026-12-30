import { GridTable } from "../components/landing/GridTable";
import {
  ADAPTER_LABEL,
  type AugustRow,
  formatRange,
  loadAugustBench,
} from "./data";

/** One label, one format and one order for these results wherever they show. */
export const AUGUST_METRICS: readonly {
  heading: string;
  cell: (row: AugustRow) => string;
}[] = [
  {
    heading: "Frame time while scrolling, 95th percentile",
    cell: (r) => formatRange(r.frameMs, 1),
  },
  {
    heading: "Content jump while scrolling",
    cell: (r) => `${r.anchorShiftPx} px`,
  },
  { heading: "Row height error", cell: (r) => `${r.rowHeightErrorPx} px` },
  { heading: "Blank frames", cell: (r) => String(r.blankFrames) },
  { heading: "Cells drawn at once", cell: (r) => String(r.cellsDrawn) },
  { heading: "Sort", cell: (r) => formatRange(r.interactionMs.sort) },
  {
    heading: "Filter by value",
    cell: (r) => formatRange(r.interactionMs["filter-metadata"]),
  },
  {
    heading: "Filter by text",
    cell: (r) => formatRange(r.interactionMs["filter-text"]),
  },
  { heading: "First render", cell: (r) => `${r.mountMs} ms` },
  { heading: "Version tested", cell: (r) => r.version },
];

/** The August 2026 results, on /bench and /compare. Lower is better. */
export function AugustTable() {
  const rows = loadAugustBench();
  return (
    <GridTable
      caption="Lower is better in every row but the last. 3,000 rows, 40 columns, three of them wrapped, one pinned. MUI X Community shows at most 100 rows to a page, so its scroll figures cover 100 rows. It also ran without the pinned column, which that package does not offer. Chromium on one 10-core machine, 16 August 2026. Frame time is the lowest to the highest over 14 runs. Sort and filter are the wait for the first changed frame over 7 runs. First render is a median of 7."
      columns={[
        "Measured",
        ...rows.map(({ adapter }) => ADAPTER_LABEL[adapter]),
      ]}
      label="August 2026 results for four grids"
      numeric
      rows={AUGUST_METRICS.map(({ heading, cell }) => ({
        id: heading,
        heading,
        cells: rows.map(cell),
      }))}
    />
  );
}
