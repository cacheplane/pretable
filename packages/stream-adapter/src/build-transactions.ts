/** One buffered call, kept in the order it was made. */
export type BatchOperation<
  TRow extends object,
  TRowId extends string | number,
> =
  | { readonly kind: "add"; readonly row: TRow }
  | {
      readonly kind: "update";
      readonly id: TRowId;
      readonly changes: Partial<TRow>;
    }
  | { readonly kind: "remove"; readonly id: TRowId };

export interface BatchTransaction<
  TRow extends object,
  TRowId extends string | number,
> {
  add?: TRow[];
  update?: { id: TRowId; changes: Partial<TRow> }[];
  remove?: TRowId[];
}

/** A row waiting to be added. A later remove clears `row`. */
interface PendingAdd<TRow> {
  row: TRow | undefined;
}

/** The transaction being assembled. No row ID is in two of its categories. */
interface Draft<TRow extends object, TRowId extends string | number> {
  readonly adds: PendingAdd<TRow>[];
  readonly addById: Map<TRowId, PendingAdd<TRow>>;
  readonly updates: Map<TRowId, Partial<TRow>>;
  readonly removes: Set<TRowId>;
  /**
   * Set once an added row cannot be matched by ID: either its ID is unknown, or
   * the same ID was added twice, which the model must see and reject. Updates
   * and removes then go in the next transaction.
   */
  addsOnly: boolean;
}

const createDraft = <
  TRow extends object,
  TRowId extends string | number,
>(): Draft<TRow, TRowId> => ({
  adds: [],
  addById: new Map(),
  updates: new Map(),
  removes: new Set(),
  addsOnly: false,
});

/**
 * Turns one frame of calls into the fewest transactions that end in the same
 * state as making the calls one at a time.
 *
 * The row model accepts an ID in only one category of a transaction. So:
 * - an update is folded into a pending add or update of the same row;
 * - a remove cancels a pending add, and replaces a pending update;
 * - anything else that names a row twice starts a new transaction.
 *
 * The last case includes remove then add, a replace. The model rejects both in
 * one transaction, and an update is no substitute: it would keep the old row's
 * position and any field the new row lacks. If the model rejects one of several
 * transactions, those before it stay applied, as they would one at a time.
 */
export function buildTransactions<
  TRow extends object,
  TRowId extends string | number,
>(
  operations: readonly BatchOperation<TRow, TRowId>[],
  getRowId: (row: TRow) => TRowId,
): BatchTransaction<TRow, TRowId>[] {
  /** Undefined when unreadable. The model reports that; it is not hidden here. */
  const readId = (row: TRow): TRowId | undefined => {
    try {
      const id: unknown = getRowId(row);
      return typeof id === "string" || typeof id === "number"
        ? (id as TRowId)
        : undefined;
    } catch {
      return undefined;
    }
  };

  let draft = createDraft<TRow, TRowId>();
  const drafts = [draft];
  const startDraft = () => {
    draft = createDraft();
    drafts.push(draft);
  };

  const add = (source: TRow) => {
    const row = { ...source };
    const id = readId(row);
    if (
      id === undefined
        ? draft.updates.size > 0 || draft.removes.size > 0
        : draft.updates.has(id) || draft.removes.has(id)
    ) {
      startDraft();
    }
    const pending: PendingAdd<TRow> = { row };
    draft.adds.push(pending);
    if (id === undefined || draft.addById.has(id)) draft.addsOnly = true;
    else draft.addById.set(id, pending);
  };

  const update = (id: TRowId, changes: Partial<TRow>) => {
    if (draft.addsOnly || draft.removes.has(id)) startDraft();
    const pending = draft.addById.get(id);
    if (pending?.row !== undefined) {
      const row = { ...pending.row, ...changes };
      const nextId = readId(row);
      // Map lookup treats NaN as equal to itself, as the row model does.
      if (nextId !== undefined && draft.addById.get(nextId) === pending) {
        pending.row = row;
        return;
      }
      // The patch changes the row's ID. Folding it would add a different row;
      // on its own, the model rejects it.
      startDraft();
    }
    draft.updates.set(id, {
      ...draft.updates.get(id),
      ...changes,
    } as Partial<TRow>);
  };

  const remove = (id: TRowId) => {
    if (draft.addsOnly) startDraft();
    const pending = draft.addById.get(id);
    if (pending !== undefined) {
      pending.row = undefined;
      draft.addById.delete(id);
      return;
    }
    draft.updates.delete(id);
    draft.removes.add(id);
  };

  for (const operation of operations) {
    if (operation.kind === "add") add(operation.row);
    else if (operation.kind === "update")
      update(operation.id, operation.changes);
    else remove(operation.id);
  }

  return drafts.flatMap(({ adds, updates, removes }) => {
    const rows = adds.flatMap(({ row }) => (row === undefined ? [] : [row]));
    const transaction: BatchTransaction<TRow, TRowId> = {};
    if (rows.length > 0) transaction.add = rows;
    if (updates.size > 0)
      transaction.update = Array.from(updates, ([id, changes]) => ({
        id,
        changes,
      }));
    if (removes.size > 0) transaction.remove = [...removes];
    return Object.keys(transaction).length > 0 ? [transaction] : [];
  });
}
