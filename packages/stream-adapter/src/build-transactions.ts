/** One buffered call, kept whole and in the order it was made. */
export type BatchCall<TRow extends object, TRowId extends string | number> =
  | { readonly kind: "add"; readonly rows: readonly TRow[] }
  | {
      readonly kind: "update";
      readonly patches: readonly {
        readonly id: TRowId;
        readonly changes: Partial<TRow>;
      }[];
    }
  | { readonly kind: "remove"; readonly ids: readonly TRowId[] };

export interface BatchTransaction<
  TRow extends object,
  TRowId extends string | number,
> {
  add?: TRow[];
  update?: { id: TRowId; changes: Partial<TRow> }[];
  remove?: TRowId[];
}

/** The transaction being assembled. No row ID is in two of its categories. */
interface Draft<TRow extends object, TRowId extends string | number> {
  readonly adds: TRow[];
  /** Where each added row is in `adds`. */
  readonly addIndex: Map<TRowId, number>;
  readonly updates: Map<TRowId, Partial<TRow>>;
  readonly removes: Set<TRowId>;
  /**
   * Set once an added row cannot be matched by ID: either its ID is unreadable,
   * or one call added the same ID twice, which the model must see and reject.
   * Updates and removes then go in the next transaction.
   */
  addsOnly: boolean;
}

const createDraft = <
  TRow extends object,
  TRowId extends string | number,
>(): Draft<TRow, TRowId> => ({
  adds: [],
  addIndex: new Map(),
  updates: new Map(),
  removes: new Set(),
  addsOnly: false,
});

/**
 * Turns one frame of calls into few transactions that end in the same state as
 * making the calls one at a time.
 *
 * The row model accepts an ID in only one category of a transaction. So:
 * - an update is folded into a pending add or update of the same row;
 * - a remove replaces a pending update;
 * - any other call that names a pending row again starts a new transaction.
 *
 * The last case includes add then remove. The added row may already be in the
 * model, which only the model knows, so cancelling the pair could leave a row
 * the caller asked to remove. It also includes remove then add, a replace: an
 * update would keep the old row's position and any field the new row lacks.
 *
 * Without `getRowId` an added row cannot be matched to a later call, so calls
 * stay in order and only neighbours of the same kind share a transaction.
 *
 * A flush is not atomic when it needs several transactions: if the model
 * rejects one, those before it stay applied.
 */
export function buildTransactions<
  TRow extends object,
  TRowId extends string | number,
>(
  calls: readonly BatchCall<TRow, TRowId>[],
  getRowId: ((row: TRow) => TRowId) | undefined,
): BatchTransaction<TRow, TRowId>[] {
  return getRowId === undefined
    ? joinNeighbours(calls)
    : mergeById(calls, getRowId);
}

function joinNeighbours<TRow extends object, TRowId extends string | number>(
  calls: readonly BatchCall<TRow, TRowId>[],
): BatchTransaction<TRow, TRowId>[] {
  const transactions: BatchTransaction<TRow, TRowId>[] = [];
  let kind: BatchCall<TRow, TRowId>["kind"] | undefined;
  let current: BatchTransaction<TRow, TRowId> = {};
  for (const call of calls) {
    if (call.kind !== kind) {
      kind = call.kind;
      current = {};
      transactions.push(current);
    }
    if (call.kind === "add") {
      const adds = (current.add ??= []);
      for (const row of call.rows) adds.push({ ...row });
    } else if (call.kind === "update") {
      const updates = (current.update ??= []);
      for (const { id, changes } of call.patches)
        updates.push({ id, changes: { ...changes } });
    } else {
      const removes = (current.remove ??= []);
      for (const id of call.ids) removes.push(id);
    }
  }
  return transactions;
}

function mergeById<TRow extends object, TRowId extends string | number>(
  calls: readonly BatchCall<TRow, TRowId>[],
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

  // A call is checked whole before any of it is placed, so it is never split
  // between two transactions.
  const add = (sources: readonly TRow[]) => {
    const rows = sources.map((source) => {
      const row = { ...source };
      return { row, id: readId(row) };
    });
    if (
      rows.some(({ id }) =>
        id === undefined
          ? draft.updates.size > 0 || draft.removes.size > 0
          : draft.addIndex.has(id) ||
            draft.updates.has(id) ||
            draft.removes.has(id),
      )
    )
      startDraft();
    for (const { row, id } of rows) {
      if (id === undefined || draft.addIndex.has(id)) draft.addsOnly = true;
      else draft.addIndex.set(id, draft.adds.length);
      draft.adds.push(row);
    }
  };

  /** False if a patch cannot be folded into the row this draft is adding. */
  const foldIntoAdds = (
    patches: readonly { id: TRowId; changes: Partial<TRow> }[],
  ): boolean => {
    const folded = new Map<number, TRow>();
    for (const { id, changes } of patches) {
      const index = draft.addIndex.get(id);
      if (index === undefined) continue;
      const row = { ...(folded.get(index) ?? draft.adds[index]!), ...changes };
      // The patch changes the row's ID. Folding it would add a different row;
      // on its own, the model rejects it.
      const nextId = readId(row);
      if (nextId === undefined || draft.addIndex.get(nextId) !== index)
        return false;
      folded.set(index, row);
    }
    for (const [index, row] of folded) draft.adds[index] = row;
    return true;
  };

  const update = (
    patches: readonly { id: TRowId; changes: Partial<TRow> }[],
  ) => {
    if (
      draft.addsOnly ||
      patches.some(({ id }) => draft.removes.has(id)) ||
      !foldIntoAdds(patches)
    )
      startDraft();
    for (const { id, changes } of patches) {
      if (draft.addIndex.has(id)) continue;
      draft.updates.set(id, {
        ...draft.updates.get(id),
        ...changes,
      } as Partial<TRow>);
    }
  };

  const remove = (ids: readonly TRowId[]) => {
    if (draft.addsOnly || ids.some((id) => draft.addIndex.has(id)))
      startDraft();
    for (const id of ids) {
      draft.updates.delete(id);
      draft.removes.add(id);
    }
  };

  for (const call of calls) {
    if (call.kind === "add") add(call.rows);
    else if (call.kind === "update") update(call.patches);
    else remove(call.ids);
  }

  return drafts.flatMap(({ adds, updates, removes }) => {
    const transaction: BatchTransaction<TRow, TRowId> = {};
    if (adds.length > 0) transaction.add = adds;
    if (updates.size > 0)
      transaction.update = Array.from(updates, ([id, changes]) => ({
        id,
        changes,
      }));
    if (removes.size > 0) transaction.remove = [...removes];
    return Object.keys(transaction).length > 0 ? [transaction] : [];
  });
}
