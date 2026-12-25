import type { PretableGroupKey, PretableRowId } from "./column-types";

/** Immutable authorization for a pre-authorized local population. @public */
export interface PretablePivotScopeSnapshot {
  readonly sourceId: string;
  /** Increase synchronously for every source, schema, coverage or policy change. */
  readonly generation: number;
  readonly coverage: "complete" | "partial";
  readonly canInspect: boolean;
  readonly pivotFields: readonly string[];
  readonly detailFields: readonly string[];
  /** Explicit authorization to return source identifiers alongside detail values. */
  readonly includeRowIds?: boolean;
}

/** Return the same snapshot object until publishing a new generation. @public */
export interface PretablePivotScope {
  getSnapshot(): PretablePivotScopeSnapshot;
  subscribe(listener: () => void): () => void;
}

/** @public */
export type PretablePivotMeasure =
  | { readonly kind: "count" }
  | { readonly kind: "sum" | "avg" | "min" | "max"; readonly field: string };

/** @public */
export interface PretablePivotConfig {
  readonly rows: string;
  readonly columns: string;
  readonly measure: PretablePivotMeasure;
}

/** Ordered, distinct measures for one pair of dimensions. @public */
export interface PretableMultiPivotConfig {
  readonly rows: string;
  readonly columns: string;
  readonly measures:
    | readonly [PretablePivotMeasure, PretablePivotMeasure]
    | readonly [
        PretablePivotMeasure,
        PretablePivotMeasure,
        PretablePivotMeasure,
      ]
    | readonly [
        PretablePivotMeasure,
        PretablePivotMeasure,
        PretablePivotMeasure,
        PretablePivotMeasure,
      ];
}

/** The key depends only on aggregate kind and field ID. @public */
export type PretablePivotMeasureDescriptor = PretablePivotMeasure & {
  readonly key: string;
};

/** @public */
export interface PretablePivotAxis {
  readonly key: string;
  readonly value: PretableGroupKey;
  readonly index: number;
}

/** @public */
export interface PretablePivotCell {
  readonly address: string;
  readonly matchCount: number;
  readonly contributorCount: number;
  /** Null when no values contributed. Opposing infinities may yield NaN. */
  readonly value: number | null;
}

/** @public */
export interface PretablePivotRecord {
  readonly rowId?: PretableRowId;
  readonly values: Readonly<Record<string, PretableGroupKey>>;
  readonly contributes: boolean;
  readonly reason: "missing" | "nan" | "non-numeric" | null;
}

/** @public */
export interface PretablePivotFailure {
  readonly status: "cancelled" | "stale" | "unavailable" | "error";
  readonly reason:
    | "cancelled"
    | "stale"
    | "unavailable"
    | "invalid-config"
    | "columns"
    | "pairs"
    | "memory"
    | "unsupported-value"
    | "accessor";
}

/** @public */
export interface PretablePivotRequest<TResult> {
  readonly finished: Promise<TResult>;
  cancel(): void;
}

/** Page navigation retires the current page. Close releases a pending continuation. @public */
export interface PretablePivotDetailPage {
  readonly status: "ready";
  readonly valid: boolean;
  readonly start: number;
  readonly records: readonly PretablePivotRecord[];
  next?(): PretablePivotRequest<PretablePivotDetailResult>;
  previous?(): PretablePivotRequest<PretablePivotDetailResult>;
  close(): void;
}

/** @public */
export type PretablePivotDetailResult =
  PretablePivotDetailPage | PretablePivotFailure;

/** Read-only handle. Release any host copies of data when the handle expires. @public */
export interface PretablePivotReport {
  readonly status: "ready";
  readonly valid: boolean;
  readonly revision: number;
  readonly config: PretablePivotConfig;
  readonly rows: readonly PretablePivotAxis[];
  readonly columns: readonly PretablePivotAxis[];
  /** Null selects the total for that dimension. Unknown or expired addresses return undefined. */
  lookup(
    row: string | null,
    column: string | null,
  ): PretablePivotCell | undefined;
  /** Opens a single detail view, retiring prior pages. Page size defaults to its maximum of 100. */
  details(
    row: string | null,
    column: string | null,
    pageSize?: number,
  ): PretablePivotRequest<PretablePivotDetailResult>;
}

/** @public */
export type PretablePivotResult = PretablePivotReport | PretablePivotFailure;

/** Read-only comparison. As with a single report, release host copies on expiry. @public */
export interface PretableMultiPivotReport {
  readonly status: "ready";
  readonly valid: boolean;
  readonly revision: number;
  readonly config: PretableMultiPivotConfig;
  readonly rows: readonly PretablePivotAxis[];
  readonly columns: readonly PretablePivotAxis[];
  readonly measures: readonly PretablePivotMeasureDescriptor[];
  /** Null selects an axis total. Unknown or expired addresses return undefined. */
  lookup(
    row: string | null,
    column: string | null,
    measureKey: string,
  ): PretablePivotCell | undefined;
  /** Opens the selected measure's details, retiring prior pages. Defaults to 100 records. */
  details(
    row: string | null,
    column: string | null,
    measureKey: string,
    pageSize?: number,
  ): PretablePivotRequest<PretablePivotDetailResult>;
}

/** @public */
export type PretableMultiPivotResult =
  PretableMultiPivotReport | PretablePivotFailure;

/** @public */
export interface PretablePivotSession {
  /** Supersedes any pending configuration. A failed replacement keeps a valid prior report. */
  build(config: PretablePivotConfig): PretablePivotRequest<PretablePivotResult>;
  /** Shares the pending build and current report with build(). */
  buildMulti(
    config: PretableMultiPivotConfig,
  ): PretablePivotRequest<PretableMultiPivotResult>;
  dispose(): void;
}
