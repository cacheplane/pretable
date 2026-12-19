import type { PretableHistoryLease, PretableRowId } from "@pretable/core";
import { derivePatch } from "../row-change";

export interface HistoryCell<Row extends object, Id extends PretableRowId> {
  readonly rowId: Id;
  readonly columnId: string;
  readonly changes: Partial<Row>;
  readonly previousRow: Row;
  readonly value: unknown;
}

export function stageCell<Row extends object, Id extends PretableRowId>(
  lease: PretableHistoryLease<Row, Id>,
  rowId: Id,
  row: Row,
  column: { id: string },
  value: unknown,
): HistoryCell<Row, Id> | undefined {
  // Charge the proposal slot before calling user code. Copy only checked
  // properties so a setter cannot mutate a retained patch during a veto.
  if (!lease.reserve(96, rowId, column.id, value)) return;
  const patch = derivePatch<Row, unknown>({ row, column, value });
  const proto = Object.getPrototypeOf(patch);
  if (proto !== Object.prototype && proto !== null) {
    lease.cancel("unsupported");
    return;
  }
  const changes = Object.create(null) as Partial<Row>;
  for (const key of Reflect.ownKeys(patch)) {
    const d = Object.getOwnPropertyDescriptor(patch, key);
    const before = Object.getOwnPropertyDescriptor(row, key);
    if (
      typeof key !== "string" ||
      !d?.enumerable ||
      !("value" in d) ||
      (before && (!before.enumerable || !("value" in before)))
    ) {
      lease.cancel("unsupported");
      return;
    }
    if (!lease.reserve(48, key, d.value)) return;
    Object.defineProperty(changes, key, { value: d.value, enumerable: true });
  }
  return Object.freeze({
    rowId,
    columnId: column.id,
    previousRow: row,
    changes: Object.freeze(changes),
    value,
  });
}

// The forward veto sees the same per-cell proposal as legacy editing. Read
// through the source instead of copying every field of a wide row per cell.
export function vetoChange<Row extends object, Id extends PretableRowId>(
  cell: HistoryCell<Row, Id>,
) {
  const { changes, previousRow } = cell;
  const source = (key: PropertyKey) =>
    Object.hasOwn(changes, key) ? changes : previousRow;
  const row = new Proxy<Row>(
    Object.create(Object.getPrototypeOf(previousRow)),
    {
      get: (_, key) => Reflect.get(source(key), key),
      has: (_, key) => Reflect.has(source(key), key),
      ownKeys: () => [
        ...new Set([
          ...Reflect.ownKeys(previousRow),
          ...Reflect.ownKeys(changes),
        ]),
      ],
      getOwnPropertyDescriptor: (_, key) => {
        const descriptor = Object.getOwnPropertyDescriptor(source(key), key);
        return descriptor && { ...descriptor, configurable: true };
      },
      set: () => false,
      defineProperty: () => false,
      deleteProperty: () => false,
      preventExtensions: () => false,
      setPrototypeOf: () => false,
    },
  );
  return { ...cell, row };
}
