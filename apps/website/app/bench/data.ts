import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads a committed bench result. `path` is relative to the repository root, and
 * `next build` and `next dev` both run from apps/website. Only static pages may
 * call this: the comment keeps the bundler from packing the whole repository
 * beside them, so the files are there at build time and not after it.
 */
export function readRepoJson<T>(path: string): T {
  const file = join(/* turbopackIgnore: true */ process.cwd(), "../..", path);
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

export const REPO_URL = "https://github.com/cacheplane/pretable";
export const repoFile = (path: string) => `${REPO_URL}/blob/main/${path}`;

export const ADAPTER_ORDER = [
  "pretable",
  "ag-grid",
  "mui",
  "tanstack",
] as const;
export type AdapterId = (typeof ADAPTER_ORDER)[number];

export const ADAPTER_LABEL: Record<AdapterId, string> = {
  pretable: "pretable",
  "ag-grid": "AG Grid Community",
  tanstack: "TanStack Table",
  mui: "MUI X Data Grid",
};

/** For a sentence, where a version follows the name. */
const SHORT_LABEL: Record<AdapterId, string> = {
  pretable: "pretable",
  "ag-grid": "AG Grid",
  mui: "MUI X",
  tanstack: "TanStack Table",
};

type PerAdapter<T> = Record<AdapterId, T>;

export const AUGUST_SCROLL_FILE =
  "status/milestones/2026-08-16-s2-comparative-pinned.json";
export const AUGUST_INTERACTION_FILE =
  "status/milestones/2026-08-16-s2-mount-and-interaction.json";

interface AugustScrollFile {
  adapterVersions: { adapters: PerAdapter<Record<string, string>> };
  /** "2 ticks (16.7ms)": how many of the 14 runs landed there. */
  frameTickDistribution: PerAdapter<Record<string, number | string>>;
  structural: {
    rendered_cells_peak: PerAdapter<number>;
    row_height_error_p95_px: PerAdapter<number>;
    scroll_anchor_shift_forward_p95_px: PerAdapter<number>;
    blank_gap_frames: PerAdapter<number>;
    dom_nodes_peak: PerAdapter<number>;
  };
}

type InteractionScript = "sort" | "filter-metadata" | "filter-text";

interface AugustInteractionFile {
  interactionLatency: Record<
    InteractionScript,
    PerAdapter<{ rangeMs: [number, number] }>
  >;
  /** "82.5 (sd 2.46, 77.1-85.0)" */
  mount: PerAdapter<string>;
}

export interface AugustRow {
  adapter: AdapterId;
  version: string;
  /** Lowest and highest 95th-percentile frame time over 14 runs. */
  frameMs: readonly [number, number];
  cellsDrawn: number;
  anchorShiftPx: number;
  rowHeightErrorPx: number;
  blankFrames: number;
  /** The most elements on the page at once. */
  domNodes: number;
  /** Lowest and highest over 7 runs. */
  interactionMs: Record<InteractionScript, readonly [number, number]>;
  /** Median over 7 runs. */
  mountMs: number;
}

const PACKAGE: PerAdapter<string> = {
  pretable: "@pretable/react",
  "ag-grid": "ag-grid-community",
  mui: "@mui/x-data-grid",
  tanstack: "@tanstack/react-table",
};

/**
 * The most recent run with all four grids: S2 (3,000 rows, 40 columns, three
 * wrapped), Chromium, 16 August 2026. Frame times come as the range the runs
 * covered, because three of the four grids move between two values and a median
 * would only report which one won the draw.
 */
export function loadAugustBench(): AugustRow[] {
  const scroll = readRepoJson<AugustScrollFile>(AUGUST_SCROLL_FILE);
  const interaction = readRepoJson<AugustInteractionFile>(
    AUGUST_INTERACTION_FILE,
  );
  const { structural } = scroll;

  return ADAPTER_ORDER.map((adapter) => {
    const frames = Object.keys(scroll.frameTickDistribution[adapter])
      .map((key) => /\(([\d.]+)ms\)/.exec(key)?.[1])
      .filter((ms) => ms !== undefined)
      .map(Number);
    const range = (script: InteractionScript) =>
      interaction.interactionLatency[script][adapter].rangeMs;
    return {
      adapter,
      version: scroll.adapterVersions.adapters[adapter][PACKAGE[adapter]]!,
      frameMs: [Math.min(...frames), Math.max(...frames)],
      cellsDrawn: structural.rendered_cells_peak[adapter],
      anchorShiftPx: structural.scroll_anchor_shift_forward_p95_px[adapter],
      rowHeightErrorPx: structural.row_height_error_p95_px[adapter],
      blankFrames: structural.blank_gap_frames[adapter],
      domNodes: structural.dom_nodes_peak[adapter],
      interactionMs: {
        sort: range("sort"),
        "filter-metadata": range("filter-metadata"),
        "filter-text": range("filter-text"),
      },
      mountMs: Number.parseFloat(interaction.mount[adapter]),
    };
  });
}

/** "pretable 0.10.0, AG Grid 36.1.0, …": what the August run installed. */
export const augustVersions = (rows: readonly AugustRow[]): string =>
  new Intl.ListFormat("en").format(
    rows.map(({ adapter, version }) => `${SHORT_LABEL[adapter]} ${version}`),
  );

/** `digits` keeps one precision along a row: 16.7 beside 25.0. */
export function formatRange(
  [low, high]: readonly [number, number],
  digits?: number,
): string {
  const text = (ms: number) =>
    digits === undefined ? String(ms) : ms.toFixed(digits);
  return low === high ? `${text(low)} ms` : `${text(low)} to ${text(high)} ms`;
}
