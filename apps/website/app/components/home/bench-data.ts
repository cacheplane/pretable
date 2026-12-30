import { readFileSync } from "node:fs";
import { join } from "node:path";

const MILESTONES = "status/milestones";
const SCROLL_FILE = `${MILESTONES}/2026-08-16-s2-comparative-pinned.json`;
const INTERACTION_FILE = `${MILESTONES}/2026-08-16-s2-mount-and-interaction.json`;

/** The committed scroll results, for readers who want the raw numbers. */
export const BENCH_SOURCE_URL = `https://github.com/cacheplane/pretable/blob/main/${SCROLL_FILE}`;

const GRIDS = [
  { id: "pretable", label: "pretable" },
  { id: "tanstack", label: "TanStack Table" },
  { id: "mui", label: "MUI X DataGrid" },
  { id: "ag-grid", label: "AG Grid" },
] as const;

type GridId = (typeof GRIDS)[number]["id"];
type PerGrid<T> = Record<GridId, T>;

interface ScrollFile {
  frameTickDistribution: PerGrid<Record<string, unknown>>;
  structural: {
    row_height_error_p95_px: PerGrid<number>;
    scroll_anchor_shift_forward_p95_px: PerGrid<number>;
    dom_nodes_peak: PerGrid<number>;
  };
}

interface InteractionFile {
  interactionLatency: {
    sort: PerGrid<{ rangeMs: [number, number] }>;
  };
}

export interface BenchRow {
  id: GridId;
  label: string;
  /** Lowest and highest p95 frame time seen across the repeats, in ms. */
  frameMs: [number, number];
  rowErrorPx: number;
  scrollShiftPx: number;
  domNodes: number;
  sortMs: [number, number];
}

// `next build` and `next dev` both run from apps/website.
const readRepoJson = <T>(file: string): T =>
  JSON.parse(readFileSync(join(process.cwd(), "..", "..", file), "utf8")) as T;

/** Repeats are filed under keys like "2 ticks (16.7ms)". */
function frameRange(ticks: Record<string, unknown>): [number, number] {
  const ms = Object.keys(ticks).flatMap((key) => {
    const match = /\(([\d.]+)ms\)/.exec(key);
    return match ? [Number(match[1])] : [];
  });
  if (ms.length === 0) throw new Error("No frame times in the milestone file");
  return [Math.min(...ms), Math.max(...ms)];
}

/**
 * The most recent run in which all four grids wrapped text and pinned a column.
 */
export function loadBenchRows(): BenchRow[] {
  const scroll = readRepoJson<ScrollFile>(SCROLL_FILE);
  const interaction = readRepoJson<InteractionFile>(INTERACTION_FILE);
  return GRIDS.map(({ id, label }) => ({
    id,
    label,
    frameMs: frameRange(scroll.frameTickDistribution[id]),
    rowErrorPx: scroll.structural.row_height_error_p95_px[id],
    scrollShiftPx: scroll.structural.scroll_anchor_shift_forward_p95_px[id],
    domNodes: scroll.structural.dom_nodes_peak[id],
    sortMs: interaction.interactionLatency.sort[id].rangeMs,
  }));
}
