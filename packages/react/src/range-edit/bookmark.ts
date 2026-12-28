import type {
  PretableIndexedCellRange,
  PretableRowId as Id,
  PretableRowModelSnapshot,
} from "@pretable/core";
import { ɵqueriesSemanticallyEqual } from "@pretable-internal/row-model/query-equality";
import type { RangeEditReview } from "./session";

type Snapshot = PretableRowModelSnapshot<object, Id, unknown>;
export type Address = { readonly rowId: Id; readonly columnId: string };
export interface Cells {
  readonly ranges: readonly PretableIndexedCellRange<Id, string>[];
  readonly anchor: Address | null;
}
export const empty: Cells = { ranges: [], anchor: null };
export function sameAddress(a: Address | null, b: Address | null) {
  return a?.rowId === b?.rowId && a?.columnId === b?.columnId;
}
export function sameCells(a: Cells, b: Cells) {
  return (
    sameAddress(a.anchor, b.anchor) &&
    a.ranges.length === b.ranges.length &&
    a.ranges.every(({ start, end, datasetRowSpan }, i) => {
      const other = b.ranges[i]!;
      return (
        !datasetRowSpan &&
        !other.datasetRowSpan &&
        sameAddress(start, other.start) &&
        sameAddress(end, other.end)
      );
    })
  );
}

// A reordering may put a different target at either extreme. Do not let
// the old endpoints select a new rectangle if the owner declines restoration.
export function sameTargets(a: Cells, b: Cells) {
  const left = a.ranges[0],
    right = b.ranges[0];
  return (
    a.ranges.length === 1 &&
    b.ranges.length === 1 &&
    left &&
    right &&
    ((sameAddress(left.start, right.start) &&
      sameAddress(left.end, right.end)) ||
      (sameAddress(left.start, right.end) &&
        sameAddress(left.end, right.start)))
  );
}

// Keep IDs and the original view only. Do not retain rows, values or snapshots.
export interface Bookmark extends Pick<
  RangeEditReview<Id>,
  "ids" | "previousId" | "nextId"
> {
  key: string;
  current: Address | null;
  query: Snapshot["query"];
  expansion: Snapshot["expansion"];
  commandId: number;
  evictions: number;
}
export function sameView(mark: Bookmark, snapshot: Snapshot) {
  return (
    ɵqueriesSemanticallyEqual(mark.query, snapshot.query) &&
    mark.expansion === snapshot.expansion
  );
}
export function restore(
  mark: Bookmark,
  snapshot: Snapshot,
  displayed: boolean,
) {
  if (!displayed) return { selection: empty, focus: null };
  const { ids, key, current } = mark;
  const at = (rowId: Id | undefined) =>
    rowId === undefined ? -1 : snapshot.dataIndexOf({ kind: "data", rowId });
  const address = (rowId: Id): Address => ({ rowId, columnId: key });
  let first = Infinity,
    last = -1,
    visible = 0;
  let nearest: Id | undefined;
  const origin = current ? Math.max(0, ids.indexOf(current.rowId)) : 0;
  let distance = Infinity;
  ids.forEach((id, index) => {
    const rank = at(id);
    if (rank < 0) return;
    first = Math.min(first, rank);
    last = Math.max(last, rank);
    visible++;
    if (Math.abs(index - origin) <= distance) {
      nearest = id;
      distance = Math.abs(index - origin);
    }
  });
  // IDs are unique. Equal span and cardinality prove exact membership,
  // even when sorting has changed the order inside the block.
  let selection = empty;
  if (
    visible === ids.length &&
    last - first + 1 === visible &&
    sameView(mark, snapshot)
  ) {
    const start = address(snapshot.dataRowAt(first)!.rowId);
    selection = {
      ranges: [{ start, end: address(snapshot.dataRowAt(last)!.rowId) }],
      anchor: start,
    };
  }
  const id =
    nearest ??
    [mark.nextId, mark.previousId].find((id) => at(id) >= 0) ??
    snapshot.firstDataRow()?.rowId;
  const focus =
    current && at(current.rowId) >= 0
      ? current
      : id === undefined
        ? null
        : address(id);
  return { selection, focus };
}
