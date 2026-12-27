import type {
  PretableEngineSummary,
  PretableRowModel,
  PretableGroupId,
  PretablePivotMeasure,
  PretablePivotScopeSnapshot,
  PretableSummaryScope,
} from "@pretable/core";
import type { PretableLocale } from "../locale";
import type { PretablePivotMessages } from "../pivot/messages";
import type { PivotReport } from "../pivot/runtime";
import type { PretableSummaries } from "../summary";

/** The active surface determines which view the command captures. @public */
export type ExcelView = "table" | "pivot";

/** A fixed Excel presentation. Fractional digits must be integers from 0 through 6. @public */
export type ExcelFormat =
  | { readonly kind: "date" | "integer" | "text" }
  | { readonly kind: "decimal" | "percent"; readonly digits: number }
  | {
      readonly kind: "currency";
      readonly currency: string;
      readonly digits: number;
    };

/**
 * Approval for the entire matching population of one immutable local source.
 * Bind sourceId to the surface and advance generation synchronously on any
 * change, including changes to closed-over values or accessor semantics.
 * @public
 */
export interface ExcelScopeSnapshot {
  readonly sourceId: string;
  readonly generation: number;
  readonly coverage: "complete" | "partial";
  readonly views: readonly ExcelView[];
  /** All approved raw values including masked, query and dependency fields. */
  readonly fields: readonly string[];
  /** Exhaustive inputs for each computed column and custom Quick Filter provider.
   * Declare their union, even for a direct column. Use [] for no additional inputs.
   * The model cannot discover what host callbacks actually read. */
  readonly computed?: Readonly<Record<string, readonly string[]>>;
  /** Exact pivot aggregations, including an explicit structural count. */
  readonly measures?: readonly PretablePivotMeasure[];
  readonly summaries?: readonly PretableSummaryScope[];
  /** Required for grouped explicit models. Attest the actual aggregation policy of this revision. */
  readonly groups?: {
    readonly revision: number;
    readonly aggregateFilteredRows: boolean;
  };
  readonly formats?: Readonly<Record<string, ExcelFormat>>;
}

/** Subscribe before capture. Return the same immutable object until synchronous notification. @public */
export interface ExcelScope {
  getSnapshot(): ExcelScopeSnapshot;
  subscribe(listener: () => void): () => void;
}

/** Localizable worksheet content. @public */
export interface ExcelLabels {
  readonly tableSheet: string;
  readonly pivotSheet: string;
  readonly scope: string;
  readonly record: string;
  readonly report: string;
  readonly column: (ordinal: number) => string;
  readonly filtered: string;
  readonly all: string;
}

/** Stable, non-sensitive export and delivery failures. @public */
export type ExcelReason =
  | "denied"
  | "unavailable"
  | "busy"
  | "collapsed"
  | "group-scope"
  | "too-large"
  | "value"
  | "unsafe-number"
  | "filename"
  | "sheet-name"
  | "stale"
  | "worker"
  | "delivery";

export class ExcelError extends Error {
  constructor(readonly reason: ExcelReason) {
    super(reason);
  }
}

export interface ExcelColumn<TRow extends object> {
  readonly id: string;
  readonly accessorKey?: string;
  readonly accessor?: (row: TRow) => unknown;
  readonly value?: (row: TRow) => unknown;
  readonly type?: string;
  readonly header?: unknown;
  readonly numberFormat?: Intl.NumberFormatOptions;
  readonly aggregate?: unknown;
  readonly format?: unknown;
  readonly formatAggregate?: unknown;
  readonly formatSummary?: unknown;
}

export interface ExcelGroup {
  readonly kind: "group";
  readonly columnId: string;
  readonly groupId: PretableGroupId;
  readonly expanded: boolean;
  readonly value: unknown;
  readonly aggregates: Readonly<Record<string, unknown>>;
}

export interface ExcelSnapshot<TRow extends object> {
  readonly revision: number;
  readonly visibleRowCount: number;
  readonly visibleDataRowCount: number;
  readonly aggregateColumnIds?: readonly string[];
  readonly ɵquickFilterScope?: object;
  readonly query: {
    readonly quickFilterText?: string;
    readonly filters: readonly unknown[];
    readonly rowGroups: readonly { readonly columnId: string }[];
    readonly sort: readonly { readonly columnId: string }[];
  };
  getSummary?(scope: PretableSummaryScope): PretableEngineSummary | undefined;
  rowAt(
    index: number,
  ): { readonly kind: "data"; readonly row: TRow } | ExcelGroup | undefined;
  parentGroupOf(ref: {
    kind: "group";
    groupId: PretableGroupId;
  }): ExcelGroup | undefined;
}

export interface ExcelSource<TRow extends object = object> {
  readonly sourceId: string;
  readonly quickFilter?: {
    readonly scope: object;
    readonly columns: readonly {
      readonly id: string;
      readonly custom: boolean;
    }[];
  };
  readonly model: {
    canPivot?(): boolean;
    ɵcolumnSources?: PretableRowModel<TRow, string, unknown>["ɵcolumnSources"];
    getState(): {
      readonly status: { readonly kind: string };
      readonly snapshot: ExcelSnapshot<TRow>;
    };
  };
  readonly columns: readonly ExcelColumn<TRow>[];
  readonly layout: readonly {
    readonly id: string;
    readonly pinned?: "left" | "right";
    readonly hidden?: boolean;
  }[];
  readonly paths?: ReadonlyMap<string, readonly { readonly header: string }[]>;
  readonly hideGroupedColumns?: boolean;
  readonly summaries?: PretableSummaries;
  readonly mode: "rows" | "model";
  readonly aggregateFilteredRows?: boolean;
  readonly complete: boolean;
  readonly busy: boolean;
  readonly locale?: PretableLocale;
  readonly view: ExcelView;
  readonly report?: PivotReport;
  readonly authority?: PretablePivotScopeSnapshot;
  readonly pivotMessages?: Partial<PretablePivotMessages>;
}

export type ExcelCell = (
  | { kind: "blank" }
  | { kind: "text"; value: string }
  | { kind: "number"; value: number; format?: ExcelFormat }
  | { kind: "boolean"; value: boolean }
) & { margin?: boolean };

export interface ExcelLayout {
  readonly name: string;
  readonly view: ExcelView;
  readonly rows: number;
  readonly columns: number;
  readonly headerRows: number;
  readonly totalRows: number;
  readonly totalColumns: number;
}

/** Conversion counts, one per affected worksheet position. @public */
export interface ExcelNotices {
  rounded: number;
  longInteger: number;
  earlyDate: number;
  magnitude: number;
  nonFinite: number;
  format: number;
}

export interface ExcelSheet {
  readonly layout: ExcelLayout;
  readonly records: number;
  readonly measures: readonly string[];
  readonly allInput: boolean;
  /** Finish the cooperative group walk before displaying any sample or preparing a file. */
  validate(): Generator<void>;
  /** Zero-based. Only the writer supplies the persistent conversion counters. */
  cell(row: number, column: number, notices?: ExcelNotices): ExcelCell;
}

export interface ExcelPreview {
  readonly rows: readonly number[];
  readonly columns: readonly number[];
  readonly omittedRows: number;
  readonly omittedColumns: number;
  readonly cells: readonly (readonly ExcelCell[])[];
  readonly notices: ExcelNotices;
}
