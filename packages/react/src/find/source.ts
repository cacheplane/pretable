import type {
  PretableRowId,
  PretableRowModel,
  PretableRowModelSnapshot,
} from "@pretable/core";
import { isSyntheticColumnId } from "../constants";
import type { PretableLocale } from "../locale";
import { formatCellValue, resolveCellValue } from "../rendering";
import type { PretableColumn } from "../types";
import {
  formatDataCellValue,
  type ValueFormatterRegistry,
} from "../value-formatting";
import { createFindMatcher, type FindSpan } from "./match";
import { createFindScan, type FindHit, type FindScan } from "./scan";

/** An explicit grant for one data column. Custom paint requires a safe provider. @public */
export type PretableFindColumn<
  Row extends object,
  RowId extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> = {
  readonly id: ColumnId;
} & (
  | { readonly source: "display"; readonly getText?: never }
  | {
      readonly source?: never;
      /** Return the authorized display text or null to skip. Must be synchronous, pure and bounded. */
      readonly getText: (input: {
        readonly row: Row;
        readonly rowId: RowId;
        readonly columnId: ColumnId;
      }) => string | null;
    }
);

/** Allow Find on the complete authorized local input. @public */
export interface PretableFind<
  Row extends object,
  RowId extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> {
  readonly coverage: "complete";
  readonly columns: readonly PretableFindColumn<Row, RowId, ColumnId>[];
  /** Advance with changes to access, masking or closed-over value semantics. */
  readonly generation: number;
}

type Column<Row extends object> = PretableColumn<Row> & {
  readonly accessor?: (row: Row) => unknown;
};

export interface FindRequest<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string = string,
> {
  model: Pick<
    PretableRowModel<Row, RowId, unknown>,
    "ɵcolumnSources" | "ɵsubscribeColumnSources"
  > & {
    getState(): { status: { kind: string }; snapshot: object };
  };
  snapshot: Pick<
    PretableRowModelSnapshot<Row, RowId, unknown>,
    "revision" | "visibleDataRowCount" | "dataRowAt" | "dataIndexOf"
  >;
  schema: readonly Column<Row>[];
  columns: readonly Column<Row>[];
  grant: PretableFind<Row, RowId, Id>;
  valueFormatters: ValueFormatterRegistry;
  /** Resolved once by the Find counter, including locale list fallback. */
  locale?: string;
  /** Preserve display options (e.g. calendar) omitted from the counter locale. */
  displayLocale?: PretableLocale;
  customBody?: boolean;
  phase: "ready" | "rebuilding" | "unavailable";
}

export interface FindAddress<RowId extends PretableRowId> {
  rowId: RowId;
  columnId: string;
  rank: number;
  ordinal: number;
}

type Paint<Row, RowId> = (
  row: Row,
  rowId: RowId,
  columnId: string,
  formatted: string,
) => FindSpan[] | null | false;

export interface FindSource<Row, RowId extends PretableRowId> {
  scan: FindScan;
  address(hit: FindHit): FindAddress<RowId>;
  beginPaint(): { paint: Paint<Row, RowId>; commit(): void };
}

// A stable formatter can depend on metadata supplied through its column
// argument. Geometry changes alone must not restart the scan.
const layoutKeys = new Set([
  "widthPx",
  "minWidthPx",
  "maxWidthPx",
  "flex",
  "pinned",
  "align",
  "wrap",
  "resizable",
  "reorderable",
]);

function sameFormatInputs(a: object, b: object) {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (
      !layoutKeys.has(key) &&
      !Object.is(Reflect.get(a, key), Reflect.get(b, key))
    )
      return false;
  }
  return true;
}

export function sameColumn<Row extends object>(a: Column<Row>, b: Column<Row>) {
  return (
    a === b ||
    (a.id === b.id &&
      a.type === b.type &&
      a.accessor === b.accessor &&
      a.value === b.value &&
      a.format === b.format &&
      a.numberFormat === b.numberFormat &&
      a.dateFormat === b.dateFormat &&
      a.render === b.render &&
      (!a.format || sameFormatInputs(a, b)))
  );
}

function sameColumns<Row extends object>(
  a: readonly Column<Row>[],
  b: readonly Column<Row>[],
) {
  return (
    a === b ||
    (a.length === b.length && a.every((column, i) => sameColumn(column, b[i]!)))
  );
}

// Ignore layout changes, including widths and pinned geometry with unchanged reading order.
export function sameView<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(a: FindRequest<Row, RowId, Id>, b: FindRequest<Row, RowId, Id>) {
  return (
    a.snapshot === b.snapshot &&
    a.phase === b.phase &&
    a.locale === b.locale &&
    a.displayLocale === b.displayLocale &&
    a.customBody === b.customBody &&
    sameColumns(a.schema, b.schema) &&
    sameColumns(a.columns, b.columns)
  );
}

export function sameGrant<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(a: PretableFind<Row, RowId, Id>, b: PretableFind<Row, RowId, Id>) {
  if (a === b) return true;
  if (
    a?.coverage !== b?.coverage ||
    a?.generation !== b?.generation ||
    !Array.isArray(a?.columns) ||
    !Array.isArray(b?.columns) ||
    a.columns.length !== b.columns.length
  )
    return false;
  for (let i = 0; i < a.columns.length; i++) {
    const before = a.columns[i];
    const after = b.columns[i];
    if (before === after) continue;
    if (
      !before ||
      !after ||
      typeof before !== "object" ||
      typeof after !== "object" ||
      before.id !== after.id ||
      before.source !== after.source ||
      before.getText !== after.getText ||
      "source" in before !== "source" in after ||
      "getText" in before !== "getText" in after
    )
      return false;
  }
  return true;
}

// Nothing may touch a row until every grant, including hidden leaves, is verified.
export function* prepareFind<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(
  {
    grant,
    schema,
    columns,
    model,
    snapshot,
    valueFormatters,
    locale,
    customBody,
  }: FindRequest<Row, RowId, Id>,
  query: string,
  preferred: FindAddress<RowId> | null,
): Generator<void, FindSource<Row, RowId> | null | undefined> {
  if (
    grant?.coverage !== "complete" ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.columns)
  )
    return;
  const definitions = new Map<string, Column<Row>>();
  const readers = new Map<string, unknown>();
  for (const column of schema) {
    yield;
    if (definitions.has(column.id)) return;
    definitions.set(column.id, column);
    readers.set(column.id, column.accessor ?? column.value);
  }
  const evidence = model.ɵcolumnSources?.(snapshot.revision, readers);
  if (!evidence) return;
  const rules = new Map<string, PretableFindColumn<Row, RowId, Id>>();
  for (const rule of grant.columns) {
    yield;
    const { id } = rule;
    const column = definitions.get(id);
    const source = evidence.get(id);
    if (
      typeof id !== "string" ||
      isSyntheticColumnId(id) ||
      rules.has(id) ||
      !column ||
      !source ||
      typeof readers.get(id) !== "function"
    )
      return;
    // Paint uses value, or the property itself if value is absent.
    if (
      column.value === undefined
        ? !source.direct
        : column.value !== readers.get(id)
    )
      return;
    if (rule.source === "display") {
      if ("getText" in rule || column.render || customBody) return;
    } else if ("source" in rule || typeof rule.getText !== "function") return;
    rules.set(id, rule);
  }
  const ordered: Column<Row>[] = [];
  const indexes = new Map<string, number>();
  for (const column of columns) {
    yield;
    // Boolean cells paint a checkbox control, never a display string.
    if (!rules.has(column.id) || column.type === "boolean") continue;
    if (
      indexes.has(column.id) ||
      !sameColumn(column, definitions.get(column.id)!)
    )
      return;
    indexes.set(column.id, ordered.length);
    ordered.push(column);
  }
  if (!ordered.length) return null;
  const matcher = createFindMatcher(query, locale);
  const preferredColumn = preferred && indexes.get(preferred.columnId);
  const scan = createFindScan({
    rows: snapshot.visibleDataRowCount,
    width: ordered.length,
    matcher,
    preferred:
      preferred && preferredColumn != null
        ? {
            column: preferredColumn,
            rank: snapshot.dataIndexOf({
              kind: "data",
              rowId: preferred.rowId,
            }),
          }
        : null,
    read(rank, index) {
      const { row, rowId } = snapshot.dataRowAt(rank)!;
      const column = ordered[index]!;
      const rule = rules.get(column.id)!;
      if (rule.getText) return rule.getText({ row, rowId, columnId: rule.id });
      return formatDataCellValue({
        value: resolveCellValue(row, column),
        row,
        column,
        valueFormatters,
        fallback: formatCellValue,
      });
    },
  });
  function address({ rank, column, ordinal }: FindHit): FindAddress<RowId> {
    const { rowId } = snapshot.dataRowAt(rank)!;
    return { rowId, columnId: ordered[column]!.id, rank, ordinal };
  }

  // Keep only custom match flags from the previous mounted window. Native
  // cells can use the string already produced by paint without another read.
  let previous = new Map<RowId, Map<string, boolean>>();
  function beginPaint() {
    const mounted = new Map<RowId, Map<string, boolean>>();
    const paint: Paint<Row, RowId> = (row, rowId, columnId, formatted) => {
      if (!indexes.has(columnId)) return false;
      const rule = rules.get(columnId)!;
      if (!rule.getText) {
        const spans = matcher.spans(formatted);
        return spans.length ? spans : false;
      }
      let matches = previous.get(rowId)?.get(columnId);
      if (matches === undefined) {
        const text = rule.getText({ row, rowId, columnId: rule.id });
        if (text !== null && typeof text !== "string") throw new Error();
        matches = text !== null && matcher.matches(text);
      }
      let flags = mounted.get(rowId);
      if (!flags) {
        flags = new Map();
        mounted.set(rowId, flags);
      }
      flags.set(columnId, matches);
      return matches ? null : false;
    };
    return {
      paint,
      commit() {
        previous = mounted;
      },
    };
  }
  return { scan, address, beginPaint };
}
