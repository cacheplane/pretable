import { GridTable } from "../components/landing/GridTable";
import {
  ADAPTER_LABEL,
  type AugustRow,
  formatRange,
  loadAugustBench,
} from "./data";

const METRICS: readonly {
  heading: string;
  cell: (row: AugustRow) => string;
}[] = [
  {
    heading: "Slow frames while scrolling",
    cell: (r) => formatRange(r.frameMs),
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
      caption="Lower is better in every row but the last. 3,000 rows, 40 columns, three of them wrapped, one pinned. Chromium on one 10-core machine, 16 August 2026. Slow frames are the 95th percentile, lowest to highest over 14 runs. Sort and filter are the wait for the first changed frame over 7 runs. First render is a median of 7. MUI X ran without the pinned column, which its Community package does not offer."
      columns={[
        "Measured",
        ...rows.map(({ adapter }) => ADAPTER_LABEL[adapter]),
      ]}
      label="August 2026 results for four grids"
      numeric
      rows={METRICS.map(({ heading, cell }) => ({
        id: heading,
        heading,
        cells: rows.map(cell),
      }))}
    />
  );
}
