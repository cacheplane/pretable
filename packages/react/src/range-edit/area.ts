import type {
  PretableIndexedCellRange,
  PretableRowId,
  PretableRowModel,
  PretableRowModelSnapshot,
} from "@pretable/core";
import { isSyntheticColumnId } from "../constants";
import type { PretableColumn } from "../types";

/** Explicit permission to read and edit a selection on complete local data. @public */
export interface PretableRangeEdit {
  readonly coverage: "complete";
  readonly columnIds: readonly string[];
  /** Advance when permissions or value semantics change. */
  readonly generation: number;
}

export function assertRangeEdit(
  grant: PretableRangeEdit,
  schema: readonly { readonly id: string }[],
  history: { readonly supportsRangeEdit?: boolean } | undefined,
): void {
  if (history?.supportsRangeEdit !== true)
    throw new TypeError(
      "rangeEdit requires a history controller with atomic range support.",
    );
  if (
    grant?.coverage !== "complete" ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.columnIds)
  )
    throw new TypeError(
      "rangeEdit requires complete coverage, column IDs and a nonnegative access generation.",
    );
  const known = new Set(schema.map((c) => c.id));
  for (const id of grant.columnIds)
    if (typeof id !== "string" || isSyntheticColumnId(id) || !known.delete(id))
      throw new TypeError("rangeEdit requires known, unique data column IDs.");
}

type Column<Row extends object> = PretableColumn<Row> & {
  readonly accessor?: (row: Row) => unknown;
  readonly accessorKey?: string;
  readonly setValue?: unknown;
};

export interface RangeEditArea<Row extends object> {
  readonly column: PretableColumn<Row>;
  readonly key: string;
  readonly first: number;
  readonly firstId: PretableRowId;
  readonly lastId: PretableRowId;
  readonly count: number;
}

export interface RangeEditInput<Row extends object, Id extends PretableRowId> {
  readonly grant: PretableRangeEdit | undefined;
  readonly model: Pick<PretableRowModel<Row, Id, unknown>, "ɵcolumnSources">;
  readonly snapshot: Pick<
    PretableRowModelSnapshot<Row, Id, unknown>,
    "revision" | "dataIndexOf" | "visibleDataRowCount"
  >;
  readonly ranges: readonly PretableIndexedCellRange<Id, string>[];
  readonly displayed: readonly Column<Row>[];
  readonly folded?: ReadonlySet<string>;
  readonly completeLocalTable: boolean;
  readonly ready: boolean;
}

/** Only two data-rank lookups. No values are read until review. */
export function resolveRangeEdit<Row extends object, Id extends PretableRowId>({
  grant,
  model,
  snapshot,
  ranges,
  displayed,
  folded,
  completeLocalTable,
  ready,
}: RangeEditInput<Row, Id>): RangeEditArea<Row> | undefined {
  if (!grant || !completeLocalTable || !ready || ranges.length !== 1) return;
  const { start, end, datasetRowSpan } = ranges[0]!;
  const key = start.columnId;
  if (
    datasetRowSpan ||
    key !== end.columnId ||
    key === "id" ||
    isSyntheticColumnId(key) ||
    !grant.columnIds.includes(key) ||
    folded?.has(key)
  )
    return;
  const column = displayed.find((c) => c.id === key);
  if (
    !column ||
    !column.editable ||
    column.accessorKey !== key ||
    column.setValue !== undefined ||
    column.renderEditor !== undefined ||
    column.formatEditValue !== undefined ||
    !column.accessor ||
    column.value !== column.accessor ||
    !["text", "number", "date", "enum", "boolean"].includes(
      column.type ?? "text",
    ) ||
    (column.type === "enum" && !column.options?.length) ||
    !model
      .ɵcolumnSources?.(snapshot.revision, new Map([[key, column.accessor]]))
      ?.get(key)?.direct
  )
    return;
  const a = snapshot.dataIndexOf({ kind: "data", rowId: start.rowId });
  const b = snapshot.dataIndexOf({ kind: "data", rowId: end.rowId });
  const first = Math.min(a, b);
  const count = Math.abs(a - b) + 1;
  if (
    !Number.isSafeInteger(first) ||
    first < 0 ||
    !Number.isSafeInteger(count) ||
    count < 2 ||
    first + count > snapshot.visibleDataRowCount ||
    (count === snapshot.visibleDataRowCount &&
      !displayed.some(
        ({ id }) => id !== key && !isSyntheticColumnId(id) && !folded?.has(id),
      ))
  )
    return;
  return {
    column,
    key,
    first,
    count,
    firstId: a < b ? start.rowId : end.rowId,
    lastId: a < b ? end.rowId : start.rowId,
  };
}
