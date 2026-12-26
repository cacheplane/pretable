import type {
  PretableColumnType,
  PretableIndexedCellRange,
  PretableRowId,
  PretableRowModelSnapshot,
} from "@pretable/core";

import { isSyntheticColumnId, ROW_SELECT_COLUMN_ID } from "../constants";

interface Column<TRow> {
  readonly id: string;
  readonly type?: PretableColumnType;
  readonly accessor?: (row: TRow) => unknown;
  readonly value?: (row: TRow) => unknown;
}

export interface SelectionStatisticsInput<
  TRow extends object,
  TRowId extends PretableRowId,
> {
  readonly snapshot: Pick<
    PretableRowModelSnapshot<TRow, TRowId, unknown>,
    "visibleDataRowCount" | "dataIndexOf" | "dataRowAt"
  >;
  readonly ranges: readonly PretableIndexedCellRange<TRowId, string>[];
  /** Drawn order, with readers from the committed schema. */
  readonly columns: readonly Column<TRow>[];
  /** Validated by the owner against the full schema, including hidden fields. */
  readonly allowedColumns: ReadonlySet<string>;
}

export type SelectionStatisticsResult =
  | { readonly kind: "idle" }
  | { readonly kind: "single" }
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "counts";
      readonly cells: number;
      readonly numbers: number;
      readonly reason: "multiple-columns" | "no-numbers" | "overflow";
    }
  | {
      readonly kind: "values";
      readonly cells: number;
      readonly numbers: number;
      readonly columnId: string;
      readonly sum: number;
      readonly average: number;
      readonly min: number;
      readonly max: number;
    };

interface Rectangle {
  first: number;
  last: number;
  left: number;
  right: number;
}

// Sort once by data rank. Unlike Array.sort, a bottom-up merge can yield
// between any two comparisons, even for a very large controlled selection.
function* sortByRank(source: Rectangle[]) {
  let target: Rectangle[] = [];
  for (let width = 1; width < source.length; width *= 2) {
    for (let start = 0; start < source.length; start += 2 * width) {
      const mid = Math.min(start + width, source.length);
      const end = Math.min(mid + width, source.length);
      let a = start;
      let b = mid;
      for (let i = start; i < end; i++) {
        target[i] =
          b === end || (a < mid && source[a]!.first <= source[b]!.first)
            ? source[a++]!
            : source[b++]!;
        yield;
      }
    }
    [source, target] = [target, source];
  }
  return source;
}

const unavailable = { kind: "unavailable" } as const;

function* calculate<TRow extends object, TRowId extends PretableRowId>(
  {
    snapshot,
    ranges,
    columns,
    allowedColumns,
  }: SelectionStatisticsInput<TRow, TRowId>,
  extent: { single: boolean },
): Generator<void, SelectionStatisticsResult> {
  if (!ranges.length) return { kind: "idle" };

  // Use paint's leading sentinel, even if no checkboxes are drawn.
  const positions = new Map<string, number>([[ROW_SELECT_COLUMN_ID, 0]]);
  const changes = [0];
  for (const { id } of columns) {
    yield;
    if (id === ROW_SELECT_COLUMN_ID) continue;
    if (positions.has(id)) return unavailable;
    positions.set(id, positions.size);
    changes.push(0);
  }
  changes.push(0);

  const count = snapshot.visibleDataRowCount;
  if (!Number.isSafeInteger(count) || count <= 0) return unavailable;
  const rectangles: Rectangle[] = [];
  for (const { start, end } of ranges) {
    yield;
    const a = positions.get(start.columnId);
    const b = positions.get(end.columnId);
    const x = snapshot.dataIndexOf({ kind: "data", rowId: start.rowId });
    const y = snapshot.dataIndexOf({ kind: "data", rowId: end.rowId });
    if (
      a === undefined ||
      b === undefined ||
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      x < 0 ||
      x >= count ||
      y < 0 ||
      y >= count
    )
      return unavailable;
    const left = Math.min(a, b);
    const right = Math.max(a, b);
    rectangles.push({
      first: Math.min(x, y),
      last: Math.max(x, y),
      left,
      right,
    });
    changes[left] += 1;
    changes[right + 1] -= 1;
  }

  // Sweep the union of column spans before touching any data row.
  const selected: {
    id: string;
    position: number;
    read?: (row: TRow) => unknown;
  }[] = [];
  let denied = false;
  let depth = changes[0]!;
  for (const column of columns) {
    yield;
    if (column.id === ROW_SELECT_COLUMN_ID) continue;
    const position = positions.get(column.id)!;
    depth += changes[position]!;
    if (!depth || isSyntheticColumnId(column.id)) continue;
    if (!allowedColumns.has(column.id)) {
      denied = true;
      selected.push({ id: column.id, position });
    } else if (column.type === "number") {
      const read = column.accessor ?? column.value;
      if (typeof read !== "function") return unavailable;
      selected.push({ id: column.id, position, read });
    } else {
      selected.push({ id: column.id, position });
    }
  }
  if (!selected.length) return { kind: "idle" };

  if (denied && selected.length > 1) return unavailable;
  const sorted = yield* sortByRank(rectangles);
  const mixed = selected.length > 1;
  let cells = 0;
  let numbers = 0;
  let sum = 0;
  let correction = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const { position, read } of selected) {
    const intervals: { first: number; last: number }[] = [];
    for (const { left, right, first, last } of sorted) {
      yield;
      if (position < left || position > right) continue;
      const previous = intervals.at(-1);
      if (previous && previous.last + 1 >= first) {
        cells += Math.max(0, last - previous.last);
        previous.last = Math.max(last, previous.last);
      } else {
        cells += last - first + 1;
        intervals.push({ first, last });
      }
    }
    // A denied single cell is silent, even when described by several
    // rectangles or bounded by a synthetic column. Never publish its counts.
    if (denied) {
      extent.single = cells === 1;
      return unavailable;
    }
    if (!mixed && cells === 1) return { kind: "single" };
    if (!read) continue;
    for (const { first, last } of intervals) {
      for (let rank = first; rank <= last; rank++) {
        yield;
        const data = snapshot.dataRowAt(rank);
        if (!data) return unavailable;
        const value = read(data.row);
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        numbers++;
        if (mixed) continue;
        min = Math.min(min, value);
        max = Math.max(max, value);
        // Neumaier compensation also handles a later term larger than the sum.
        const next = sum + value;
        correction +=
          Math.abs(sum) >= Math.abs(value)
            ? sum - next + value
            : value - next + sum;
        sum = next;
      }
    }
  }
  if (mixed)
    return { kind: "counts", cells, numbers, reason: "multiple-columns" };
  if (!numbers) return { kind: "counts", cells, numbers, reason: "no-numbers" };
  sum += correction;
  const average = sum / numbers;
  if (!Number.isFinite(sum) || !Number.isFinite(average)) {
    return { kind: "counts", cells, numbers, reason: "overflow" };
  }
  return {
    kind: "values",
    cells,
    numbers,
    columnId: selected[0]!.id,
    sum: sum || 0,
    average: average || 0,
    min: min || 0,
    max: max || 0,
  };
}

/** The caller owns scheduling and discards a cancelled job. */
export function createSelectionStatisticsCalculation<
  TRow extends object,
  TRowId extends PretableRowId,
>(input: SelectionStatisticsInput<TRow, TRowId>) {
  const extent = { single: false };
  let work: Generator<void, SelectionStatisticsResult> | undefined = calculate(
    input,
    extent,
  );
  let result: SelectionStatisticsResult | undefined;
  return {
    get silentDenial() {
      return extent.single;
    },
    step(budget: number): SelectionStatisticsResult | undefined {
      try {
        for (let i = 0; work && i < budget; i++) {
          const next = work.next();
          if (next.done) {
            result = next.value;
            work = undefined;
          }
        }
      } catch {
        work = undefined;
        result = unavailable;
      }
      return result;
    },
    cancel() {
      work = undefined;
      result = undefined;
    },
  };
}
