import type { PretableRowId as Id } from "@pretable/core";
import {
  onlyDataColumn,
  resolveRangeBounds,
  type RangeEditInput,
} from "./area";
import { sameAddress, type Address, type Cells } from "./bookmark";

export interface FillSource extends Address {
  readonly rank: number;
  readonly excludeLast?: boolean;
}

type SourceInput<Row extends object> = Omit<
  RangeEditInput<Row, Id>,
  "ranges"
> & {
  readonly selected: Cells;
  readonly current: Address | null;
};

export function resolveFillSource<Row extends object>(
  input: SourceInput<Row>,
): FillSource | undefined {
  const { grant, selected, current } = input;
  const range = selected.ranges[0];
  if (
    grant?.fillHandle !== true ||
    !input.ready ||
    !input.completeLocalTable ||
    !current ||
    !range ||
    selected.ranges.length !== 1 ||
    range.datasetRowSpan ||
    !sameAddress(current, selected.anchor) ||
    !sameAddress(current, range.start) ||
    !sameAddress(current, range.end)
  )
    return;
  const area = resolveRangeBounds(
    {
      ...input,
      operation: "fillDown",
      ranges: selected.ranges,
    },
    "fillSource",
  );
  if (area)
    return {
      ...current,
      rank: area.first,
      // The whole-table exclusion matters only from the very first row.
      // Resolve the visible column roster here, once outside pointer tracking.
      ...(area.first === 0 && onlyDataColumn(input, area.key)
        ? { excludeLast: true }
        : {}),
    };
}

export function fillEndpoint(
  source: FillSource,
  snapshot: Pick<
    RangeEditInput<object, Id>["snapshot"],
    "dataIndexOf" | "visibleDataRowCount"
  >,
  rowId: Id,
): { count: number; selection: Cells } | "limit" | "wholeTable" | undefined {
  const rank = snapshot.dataIndexOf({ kind: "data", rowId });
  if (
    !Number.isSafeInteger(rank) ||
    rank <= source.rank ||
    rank >= snapshot.visibleDataRowCount
  )
    return;
  const count = rank - source.rank;
  if (count > 15) return "limit";
  if (source.excludeLast && rank === snapshot.visibleDataRowCount - 1)
    return "wholeTable";
  const start = { rowId: source.rowId, columnId: source.columnId };
  const end = { rowId, columnId: source.columnId };
  return { count, selection: { anchor: start, ranges: [{ start, end }] } };
}

export interface FillRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function fillHitBox(
  cell: FillRect,
  body: FillRect,
  rtl: boolean,
): FillRect | undefined {
  const size = 24;
  if (
    cell.left < body.left ||
    cell.right > body.right ||
    cell.top < body.top ||
    cell.bottom > body.bottom ||
    cell.right - cell.left < size ||
    cell.bottom - cell.top < size
  )
    return;
  const left = rtl ? cell.left : cell.right - size;
  return {
    left,
    right: left + size,
    top: cell.bottom - size,
    bottom: cell.bottom,
  };
}

export function insideBody(body: FillRect, x: number, y: number) {
  return x >= body.left && x < body.right && y >= body.top && y < body.bottom;
}

export function draggedDown(startY: number, y: number) {
  return y - startY >= 4;
}

// The caller gates movement by gesture threshold and current data bounds.
export function fillScrollStep(body: FillRect, y: number, elapsedMs: number) {
  if (y < body.top || y >= body.bottom || elapsedMs <= 0) return 0;
  const half = (body.bottom - body.top) / 2;
  const band = Math.min(24, half);
  const top = y - body.top;
  const bottom = body.bottom - y;
  const distance = Math.min(top, bottom);
  if (distance >= band) return 0;
  const pixels = ((1 - distance / band) * 480 * elapsedMs) / 1000;
  return (top < bottom ? -1 : 1) * Math.min(16, half, pixels);
}
