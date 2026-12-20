import type {
  PretableRemoteModelSnapshot,
  PretableRemoteViewBudget,
} from "@pretable/core";

export type LeafId = number | string;
export type Cell = { readonly row: number; readonly column: number };
export type Rectangle = {
  readonly startRow: number;
  readonly endRow: number;
  readonly startColumn: number;
  readonly endColumn: number;
};

// Map uses SameValueZero, whereas the remote wire distinguishes -0 and 0.
const negativeZero = Symbol("-0");
export function selectionKey(id: LeafId): LeafId | typeof negativeZero {
  return Object.is(id, -0) ? negativeZero : id;
}
export type Selected = ReadonlyMap<ReturnType<typeof selectionKey>, LeafId>;

export function* loadedLeaves<Row extends object>(
  snapshot: PretableRemoteModelSnapshot<Row>,
) {
  if (snapshot.status.state !== "ready") return;
  for (const { node } of snapshot.loadedEntries()) {
    if (node.kind === "leaf") yield node.id;
  }
}

export function loadedCounts<Row extends object>(
  snapshot: PretableRemoteModelSnapshot<Row>,
  ids: Selected,
) {
  let loadedCount = 0;
  let selectedLoadedCount = 0;
  for (const id of loadedLeaves(snapshot)) {
    loadedCount++;
    if (ids.has(selectionKey(id))) selectedLoadedCount++;
  }
  return {
    loadedCount,
    selectedLoadedCount,
    allLoaded: loadedCount > 0 && selectedLoadedCount === loadedCount,
    someLoaded: selectedLoadedCount > 0 && selectedLoadedCount < loadedCount,
  };
}

export function loadedRectangle<Row extends object>(
  snapshot: PretableRemoteModelSnapshot<Row>,
  anchor: Cell,
  target: Cell,
  columnCount = Number.MAX_SAFE_INTEGER,
): Rectangle | undefined {
  for (const { row, column } of [anchor, target]) {
    if (
      !Number.isSafeInteger(row) ||
      row < 0 ||
      row >= snapshot.displayCount ||
      !Number.isSafeInteger(column) ||
      column < 0 ||
      column >= columnCount
    )
      return;
  }
  const startRow = Math.min(anchor.row, target.row);
  const endRow = Math.max(anchor.row, target.row);
  // A sparse display can span billions of ranks. Never walk that extent.
  if (endRow - startRow >= snapshot.residentCount) return;
  for (let row = startRow; row <= endRow; row++) {
    if (snapshot.readSlot(row)?.kind !== "loaded") return;
  }
  return {
    startRow,
    endRow,
    startColumn: Math.min(anchor.column, target.column),
    endColumn: Math.max(anchor.column, target.column),
  };
}

export function chargeSelection(
  budget: PretableRemoteViewBudget,
  ids: Selected,
  range: Rectangle | undefined,
) {
  // Map entry, selectedIds array slot and retained UTF-16 payload.
  let bytes = ids.size * 96 + (range ? 96 : 0);
  for (const id of ids.values()) {
    if (typeof id === "string") bytes += 2 * id.length;
  }
  return budget.setSelection(ids.size, range ? 1 : 0, bytes);
}
