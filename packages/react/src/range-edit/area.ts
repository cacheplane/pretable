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
  /** Also allow copying the stored top value to the 1–15 destinations below it. */
  readonly fillDown?: boolean;
  /** Enable dragging a single cell down to review a fill. Requires fillDown. */
  readonly fillHandle?: boolean;
}

export function assertRangeEdit(
  grant: PretableRangeEdit,
  schema: readonly { readonly id: string }[],
  history:
    | {
        readonly supportsRangeEdit?: boolean;
        readonly supportsFillDown?: boolean;
        readonly ɵcaptureFillDownAccess?: () => (() => boolean) | undefined;
      }
    | undefined,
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
  if (grant.fillDown !== undefined && typeof grant.fillDown !== "boolean")
    throw new TypeError("rangeEdit.fillDown must be a boolean.");
  if (grant.fillHandle !== undefined && typeof grant.fillHandle !== "boolean")
    throw new TypeError("rangeEdit.fillHandle must be a boolean.");
  if (grant.fillHandle && grant.fillDown !== true)
    throw new TypeError("rangeEdit.fillHandle requires rangeEdit.fillDown.");
  if (grant.fillDown && history.supportsFillDown !== true)
    throw new TypeError(
      "Fill Down requires a history controller that guards the source.",
    );
  if (grant.fillHandle && typeof history.ɵcaptureFillDownAccess !== "function")
    throw new TypeError(
      "rangeEdit.fillHandle requires a history controller that can verify access during a drag.",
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

export type RangeEditOperation = "apply" | "fillDown";

export interface RangeEditArea<Row extends object> {
  readonly operation: RangeEditOperation;
  readonly column: PretableColumn<Row>;
  readonly key: string;
  readonly first: number;
  readonly firstId: PretableRowId;
  readonly lastId: PretableRowId;
  readonly count: number;
}

export interface RangeEditInput<Row extends object, Id extends PretableRowId> {
  readonly grant: PretableRangeEdit | undefined;
  readonly operation?: RangeEditOperation;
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

export function onlyDataColumn<Row extends object>(
  {
    displayed,
    folded,
  }: Pick<RangeEditInput<Row, PretableRowId>, "displayed" | "folded">,
  key: string,
) {
  return !displayed.some(
    ({ id }) => id !== key && !isSyntheticColumnId(id) && !folded?.has(id),
  );
}

/** Only two data-rank lookups. No values are read until review. */
export function resolveRangeEdit<Row extends object, Id extends PretableRowId>(
  input: RangeEditInput<Row, Id>,
): RangeEditArea<Row> | undefined {
  const bounds = resolveRangeBounds(input, "selection");
  if (!bounds) return;
  const { reversed, ...area } = bounds;
  const { start, end } = input.ranges[0]!;
  return {
    ...area,
    firstId: reversed ? end.rowId : start.rowId,
    lastId: reversed ? start.rowId : end.rowId,
  };
}

/** Probe a possible two-cell fill by rank without materializing the next row. */
export function resolveRangeBounds<
  Row extends object,
  Id extends PretableRowId,
>(input: RangeEditInput<Row, Id>, mode: "selection" | "fillSource") {
  const {
    grant,
    operation = "apply",
    model,
    snapshot,
    ranges,
    displayed,
    folded,
    completeLocalTable,
    ready,
  } = input;
  if (!grant || !completeLocalTable || !ready || ranges.length !== 1) return;
  const fillDown = operation === "fillDown";
  if (fillDown && grant.fillDown !== true) return;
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
    (fillDown && column.parseEditValue !== undefined) ||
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
  const b =
    mode === "fillSource"
      ? a + 1
      : snapshot.dataIndexOf({ kind: "data", rowId: end.rowId });
  const first = Math.min(a, b);
  const count = Math.abs(a - b) + 1;
  if (
    !Number.isSafeInteger(first) ||
    first < 0 ||
    !Number.isSafeInteger(count) ||
    count < 2 ||
    (fillDown && count > 16) ||
    first + count > snapshot.visibleDataRowCount ||
    (count === snapshot.visibleDataRowCount && onlyDataColumn(input, key))
  )
    return;
  return {
    operation,
    column,
    key,
    first,
    count,
    reversed: a > b,
  };
}
