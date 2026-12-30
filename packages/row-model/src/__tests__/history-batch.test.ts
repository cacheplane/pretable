import { expect, test } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type BatchBridge,
  type PretableHistoryController,
  type PretableHistoryProposal,
  type PretableRowsHistoryOptions,
} from "../index";

type Row = { id: number; amount: number; note?: string | null; rush?: boolean };
type Options = PretableRowsHistoryOptions<Row, number>;
type History = PretableHistoryController<Row, number>;
function bridge(history: History) {
  return history as History & BatchBridge<Row, number>;
}
const original: Row[] = [
  { id: 1, amount: 10 },
  { id: 2, amount: 20 },
];
const helper = createColumnHelper<Row>();
const columns = [helper.accessor("amount", { type: "number" })] as const;
const checks = { isCurrent: () => true, validate: () => true };
function store(overrides: Partial<Options> = {}) {
  const rows = new Map(original.map((row) => [row.id, { ...row }]));
  const targets: number[][] = [];
  const replacements: Row[][] = [];
  const options: Options = {
    owner: "orders",
    policy: "allow-all",
    getRow: (id) => rows.get(id),
    getRowId: (row) => row.id,
    compareAndSwap(batch) {
      if (
        !batch.rows.every(
          ({ rowId, previousRow }) => rows.get(rowId) === previousRow,
        )
      )
        return false;
      for (const { rowId, row } of batch.rows) rows.set(rowId, row);
      replacements.push(batch.rows.map(({ row }) => row));
      return true;
    },
    compareAndSwapRange(batch) {
      targets.push(batch.targets.map(({ rowId }) => rowId));
      return (
        batch.isCurrent() &&
        batch.targets.every(
          ({ rowId, version }) => rows.get(rowId) === version,
        ) &&
        options.compareAndSwap(batch)
      );
    },
    ...overrides,
  };
  const history = bridge(createRowsHistory(options));
  return { history, options, rows, targets, replacements };
}

test.each(["rows", "model"])(
  "saves three reviewed fields on two rows with a %s owner in one reversible command",
  async (kind) => {
    const calls: PretableHistoryProposal<number>[] = [];
    const policy = {
      generation: () => 0,
      authorize(proposal: PretableHistoryProposal<number>) {
        calls.push(proposal);
        return true;
      },
    };
    const { history: app, rows, targets, replacements } = store({ policy });
    const model = createLocalRowModel({ rows: original, columns });
    const history =
      kind === "rows"
        ? app
        : bridge(createModelHistory(model, { owner: "orders", policy }));
    const current = () =>
      kind === "rows"
        ? [...rows.values()]
        : [0, 1].map(
            (index) => model.getState().snapshot.dataRowAt(index)!.row,
          );
    expect(history.supportsBatchEdit).toBe(true);
    const access = history.ɵcaptureBatchAccess("orders")!;
    const [first, second] = current();
    const cells = [
      { token: access.capture(1, first, "amount", "cost")!, value: 0 },
      { token: access.capture(2, second, "rush", "rush")!, value: false },
      { token: access.capture(1, first, "note", "note")!, value: null },
    ];
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "committed",
      direction: "edit",
      batchCount: 3,
      changedFields: 3,
    });
    expect(history.getSnapshot().undoCount).toBe(1);
    expect(history.getSnapshot().nextUndo?.batchCount).toBe(3);
    const updated = [
      { id: 1, amount: 0, note: null },
      { id: 2, amount: 20, rush: false },
    ];
    expect(current()).toStrictEqual(updated);
    if (kind === "rows") {
      expect(targets).toEqual([[1, 2]]);
      expect(replacements).toStrictEqual([updated]);
    } else expect(model.getState().snapshot.revision).toBe(1);
    expect(await history.undo()).toMatchObject({
      status: "committed",
      batchCount: 3,
    });
    expect(current()).toStrictEqual(original);
    expect(await history.redo()).toMatchObject({
      status: "committed",
      batchCount: 3,
    });
    expect(current()).toStrictEqual(updated);
    expect(calls.map((p) => p.direction)).toEqual(["edit", "undo", "redo"]);
    for (const { fields } of calls)
      expect(fields.map((f) => [f.rowId, f.key, ...f.columnIds])).toEqual([
        [1, "amount", "cost"],
        [2, "rush", "rush"],
        [1, "note", "note"],
      ]);
  },
);

function setup(overrides: Partial<Options> = {}) {
  const state = store(overrides);
  const access = state.history.ɵcaptureBatchAccess("orders")!;
  const cells = [1, 2].map((id) => ({
    token: access.capture(id, state.rows.get(id)!, "amount", "cost")!,
    value: id,
  }));
  return { ...state, access, cells };
}

test("refuses owners without an atomic writer and invalidates captures at a barrier", () => {
  const simple = store({ compareAndSwapRange: undefined }).history;
  expect(simple.supportsBatchEdit).toBe(false);
  expect(simple.ɵcaptureBatchAccess("orders")).toBeUndefined();
  const { history, access, cells } = setup();
  expect(history.ɵcaptureBatchAccess("another")).toBeUndefined();
  expect(cells[0].token.isCurrent()).toBe(true);
  history.barrier();
  expect(access.isCurrent()).toBe(false);
  expect(cells[0].token.isCurrent()).toBe(false);
  expect(access.save({ ...checks, cells })).toBeUndefined();
});

test("checks the original row identity, live token and policy generation throughout admission", async () => {
  let version = 0;
  let epoch = 0;
  const { access, cells, rows } = setup({
    getVersion: () => version,
    policy: { generation: () => epoch, authorize: () => true },
  });
  const first = rows.get(1)!;
  expect(access.capture(1, { ...first }, "amount", "cost")).toBeUndefined();
  version++;
  expect(cells[0].token.isCurrent()).toBe(false);
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    reason: "stale",
  });
  const fresh = access.capture(1, first, "amount", "cost")!;
  rows.set(1, { ...first });
  expect(fresh.isCurrent()).toBe(false);
  epoch++;
  expect(access.isCurrent()).toBe(false);
});

test("rejects identity dependencies, duplicate storage keys, unchanged, unsupported and foreign proposals", async () => {
  const { access, cells, rows, replacements } = setup();
  const dependent = setup({
    getRowId: (row) => ("rush" in row ? row.id : row.id),
  });
  expect(
    dependent.access.capture(1, dependent.rows.get(1)!, "rush", "rush"),
  ).toBeUndefined();
  expect(access.capture(1, rows.get(1)!, "id", "other")).toBeUndefined();
  const alias = access.capture(1, rows.get(1)!, "amount", "other")!;
  for (const invalid of [
    [...cells, { token: alias, value: 5 }],
    setup().cells,
    ...[10, undefined, NaN, Infinity, 2n, {}, new Date()].map((value) => [
      { token: cells[0].token, value },
    ]),
  ]) {
    expect(
      await access.save({ ...checks, cells: invalid })!.result,
    ).toMatchObject({ status: "refused" });
  }
  expect(replacements).toEqual([]);
});

test.each(["value", "column", "order", "partial"])(
  "refuses changed normalization of %s before validating",
  async (change) => {
    let validated = false;
    const { access, cells, replacements } = setup({
      normalize: ({ fields }) => {
        if (change === "order") return [...fields].reverse();
        if (change === "partial") return fields.slice(0, 1);
        return fields.map((f) =>
          change === "column"
            ? { ...f, columnIds: ["other"] }
            : { ...f, after: { present: true, value: 18 } },
        );
      },
    });
    expect(
      await access.save({
        ...checks,
        cells,
        validate: () => (validated = true),
      })!.result,
    ).toMatchObject({ reason: "refused" });
    expect(validated).toBe(false);
    expect(replacements).toEqual([]);
  },
);

test("reserves all drafts, candidates, preparation and extra review bytes and limits unique cells", async () => {
  const { access, rows, history } = setup();
  const cells = Array.from({ length: 17 }, (_, index) => ({
    token: access.capture(1, rows.get(1)!, "note" + index, "note" + index)!,
    value: "x",
  }));
  const full = cells.slice(0, 16);
  expect(access.fits(full)).toBe(true);
  expect(access.fits(cells)).toBe(false);
  const big = [{ ...cells[0], value: "x".repeat(200000) }];
  expect(access.fits(big)).toBe(false);
  for (const invalid of [cells, big])
    expect(
      await access.save({ ...checks, cells: invalid })!.result,
    ).toMatchObject({ reason: "limit" });
  expect(
    await access.save({ ...checks, cells: full, extraBytes: 1024 * 1024 })!
      .result,
  ).toMatchObject({ reason: "limit" });
  expect(await access.save({ ...checks, cells: full })!.result).toMatchObject({
    status: "committed",
    batchCount: 16,
  });
  expect(history.getSnapshot().lastResult!.pendingBytes).toBeLessThanOrEqual(
    1024 * 1024,
  );
});

test("cancels hung validation, serializes writes and ignores late answers", async () => {
  const { history, access, cells, replacements } = setup();
  let finish!: (result: boolean) => void;
  const lease = access.save({
    ...checks,
    cells,
    validate: () =>
      new Promise((done) => {
        finish = done;
      }),
  })!;
  expect(lease.isCurrent()).toBe(true);
  expect(history.begin("edit")).toBeUndefined();
  expect(access.save({ ...checks, cells })).toBeUndefined();
  lease.cancel();
  expect(await lease.result).toMatchObject({ reason: "cancelled" });
  finish(true);
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "committed",
  });
  expect(replacements).toHaveLength(1);
});

test.each(["validate", "policy", "writer", "skip", "refuse"])(
  "handles revocation or refusal during %s without making a partial command",
  async (step) => {
    let current = true;
    const { access, cells, history, replacements } = setup({
      policy: {
        generation: () => 0,
        authorize: async () => {
          if (step === "policy") current = false;
          return true;
        },
      },
      compareAndSwapRange(this: Options, batch) {
        if (step === "skip") return true;
        if (step === "writer") current = false;
        return (
          batch.isCurrent() && step !== "refuse" && this.compareAndSwap(batch)
        );
      },
    });
    expect(
      await access.save({
        cells,
        isCurrent: () => current,
        validate: async () => {
          if (step === "validate") current = false;
          return true;
        },
      })!.result,
    ).toMatchObject({ status: "refused" });
    expect(replacements).toEqual([]);
    expect(history.getSnapshot().undoCount).toBe(0);
  },
);

test("blocked fields and later conflicts veto every field during save and replay", async () => {
  let locked = true;
  const { access, cells, history, rows } = setup({
    policy: {
      generation: () => 1,
      authorize: ({ fields }) => !locked || fields.every((f) => f.rowId !== 2),
    },
  });
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    reason: "refused",
  });
  expect([...rows.values()]).toStrictEqual(original);
  locked = false;
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "committed",
  });
  locked = true;
  expect(await history.undo()).toMatchObject({ reason: "refused" });
  locked = false;
  rows.set(2, { id: 2, amount: 9 });
  expect(await history.undo()).toMatchObject({ reason: "conflict" });
  expect(rows.get(1)?.amount).toBe(1);
});

test("matches a newer authoritative publication, including a subsequent removal", async () => {
  const { access, cells, rows } = setup();
  const model = createLocalRowModel({ rows: [...rows.values()], columns });
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "committed",
  });
  rows.set(1, { id: 1, amount: 17 });
  rows.delete(2);
  for (const id of [1, 2])
    expect(access.matchesPublication(id, model.getState().snapshot)).toBe(
      false,
    );
  model.setRows([...rows.values()]);
  for (const id of [1, 2])
    expect(access.matchesPublication(id, model.getState().snapshot)).toBe(true);
});

test("refuses a policy callback replaced in place and a changed model normalizer", () => {
  const policy = { generation: () => 1, authorize: () => false };
  const { access } = setup({ policy });
  policy.authorize = () => true;
  expect(access.isCurrent()).toBe(false);
  const model = createLocalRowModel({ rows: original, columns });
  const options = {
    owner: "orders",
    policy,
    normalize: (p: PretableHistoryProposal<number>) => p.fields,
  };
  const other = bridge(createModelHistory(model, options)).ɵcaptureBatchAccess(
    "orders",
  )!;
  options.normalize = (p) => p.fields.slice();
  expect(other.isCurrent()).toBe(false);
});

test("pins the reviewed cells before reentrant generation callbacks and the pending notification", async () => {
  let mutate = () => {};
  const { history, access, cells, rows } = setup({
    policy: {
      generation: () => {
        mutate();
        return 1;
      },
      authorize: () => true,
    },
  });
  mutate = () => {
    cells[0].value = 100;
  };
  history.subscribe(() => {
    if (history.getSnapshot().pending) cells.pop();
  });
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "committed",
    batchCount: 2,
  });
  expect(rows.get(1)?.amount).toBe(1);
  expect(rows.get(2)?.amount).toBe(2);
});

test("checks the reviewed replacements inside the writer guard", async () => {
  const { access, cells, replacements } = setup({
    compareAndSwapRange(this: Options, batch) {
      batch.rows[0].row.amount = 999;
      return batch.isCurrent() && this.compareAndSwap(batch);
    },
  });
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "refused",
  });
  expect(replacements).toEqual([]);
});

test("rejects an identifier based on enumerating the stored keys", () => {
  const { history, rows } = store({
    getRowId: (row) =>
      Reflect.ownKeys(row).includes("note") ? row.id + 5 : row.id,
  });
  const access = history.ɵcaptureBatchAccess("orders")!;
  expect(access.capture(1, rows.get(1)!, "note", "note")).toBeUndefined();
});

test("preflight reserves the final own-key list at the byte boundary", async () => {
  const { access, cells } = setup({ normalize: (p) => p.fields });
  let min = 0;
  let max = 1024 * 1024;
  while (min < max) {
    const mid = Math.ceil((min + max) / 2);
    if (access.fits(cells, mid)) min = mid;
    else max = mid - 1;
  }
  expect(
    await access.save({ ...checks, cells, extraBytes: min })!.result,
  ).toMatchObject({ status: "committed" });
});

test("rejects a truncated review without invoking cell accessors", async () => {
  const { access, cells, replacements } = setup();
  let read = false;
  Object.defineProperty(cells[0], "value", {
    get() {
      read = true;
      cells.pop();
      return 1;
    },
  });
  expect(await access.save({ ...checks, cells })!.result).toMatchObject({
    status: "refused",
  });
  expect(read).toBe(false);
  expect(replacements).toHaveLength(0);
});

test.each(["id", "note"])(
  "refuses an unreviewed replacement change to %s in the writer",
  async (key) => {
    const { access, cells, replacements } = setup({
      compareAndSwapRange(this: Options, batch) {
        const row = batch.rows[0].row;
        if (key === "id") row.id = 2;
        else row.note = "unreviewed";
        return batch.isCurrent() && this.compareAndSwap(batch);
      },
    });
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "refused",
    });
    expect(replacements).toEqual([]);
  },
);

test("checks the originating surface after the final owner callback", async () => {
  let armed = false;
  let current = true;
  let calls = 0;
  const { access, cells, replacements } = setup({
    policy: {
      generation: () => {
        if (armed && ++calls === 3) current = false;
        return 1;
      },
      authorize: () => true,
    },
    compareAndSwapRange(this: Options, batch) {
      armed = true;
      return batch.isCurrent() && this.compareAndSwap(batch);
    },
  });
  expect(
    await access.save({ ...checks, cells, isCurrent: () => current })!.result,
  ).toMatchObject({ status: "refused" });
  expect(replacements).toEqual([]);
});

test.each(["undo", "redo"] as const)(
  "refuses %s when the authorizer changes during a wait",
  async (direction) => {
    let release!: (allow: boolean) => void;
    const policy = {
      generation: () => 1,
      authorize: (
        proposal: PretableHistoryProposal<number>,
      ): boolean | Promise<boolean> =>
        proposal.direction === direction
          ? new Promise<boolean>((done) => {
              release = done;
            })
          : true,
    };
    const { history, access, cells, replacements } = setup({ policy });
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "committed",
    });
    if (direction === "redo")
      expect(await history.undo()).toMatchObject({ status: "committed" });
    const pending = history[direction]();
    policy.authorize = () => false;
    release(true);
    expect(await pending).toMatchObject({ reason: "stale" });
    expect(replacements).toHaveLength(direction === "redo" ? 2 : 1);
  },
);

test.each(["undo", "redo"] as const)(
  "rechecks the batch %s policy after model derivation",
  async (direction) => {
    let derive = () => {};
    const policy = { generation: () => 1, authorize: () => true };
    const model = createLocalRowModel({
      rows: original,
      columns: [
        ...columns,
        helper.accessor(
          "sortAmount",
          (row) => {
            derive();
            return row.amount;
          },
          { type: "number" },
        ),
      ] as const,
      query: {
        sort: [{ columnId: "sortAmount", direction: "asc" }],
        filters: [],
        rowGroups: [],
      },
    });
    const history = bridge(
      createModelHistory(model, { owner: "orders", policy }),
    );
    const access = history.ɵcaptureBatchAccess("orders")!;
    const cells = [
      { token: access.capture(1, original[0], "amount", "amount")!, value: 32 },
    ];
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "committed",
    });
    if (direction === "redo")
      expect(await history.undo()).toMatchObject({ status: "committed" });
    const before = model.getState().snapshot;
    derive = () => {
      policy.authorize = () => false;
    };
    expect(await history[direction]()).toMatchObject({ status: "refused" });
    expect(model.getState().snapshot).toBe(before);
  },
);

test.each(["mutate", "replace"] as const)(
  "guards replay against a writer that attempts to %s a batch",
  async (variant) => {
    const { options, access, cells, history, rows } = setup({
      compareAndSwapRange(this: Options, batch) {
        if (batch.proposal.direction === "undo" && variant === "mutate")
          batch.rows[0].row.note = "unreviewed";
        return batch.isCurrent() && this.compareAndSwap(batch);
      },
    });
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "committed",
    });
    if (variant === "replace")
      Object.assign(options, { compareAndSwapRange: undefined });
    expect(await history.undo()).toMatchObject({ status: "refused" });
    expect(rows.get(1)?.amount).toBe(1);
  },
);

test.each(["undo", "redo"] as const)(
  "releases the controller when batch %s authorization revokes access and hangs",
  async (direction) => {
    let generation = 0;
    const { history, access, cells, replacements } = setup({
      policy: {
        generation: () => generation,
        authorize(proposal) {
          if (proposal.direction !== direction) return true;
          generation++;
          return new Promise<boolean>(() => {});
        },
      },
    });
    expect(await access.save({ ...checks, cells })!.result).toMatchObject({
      status: "committed",
    });
    if (direction === "redo")
      expect(await history.undo()).toMatchObject({ status: "committed" });
    const pending = history[direction]();
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(await pending).toMatchObject({ status: "refused", reason: "stale" });
    expect(replacements).toHaveLength(direction === "redo" ? 2 : 1);
    const edit = history.begin("edit");
    expect(edit).toBeDefined();
    edit!.cancel();
  },
);

test.each(["undo", "redo"] as const)(
  "refuses batch %s when a changed field becomes an identity dependency",
  async (direction) => {
    const { history, access, cells, rows } = setup({
      getRowId: (row) => (row.rush ? Math.floor(row.amount / 10) : row.id),
    });
    const reviewed = [{ token: cells[0].token, value: 12 }];
    expect(
      await access.save({ ...checks, cells: reviewed })!.result,
    ).toMatchObject({ status: "committed" });
    if (direction === "redo")
      expect(await history.undo()).toMatchObject({ status: "committed" });
    const updated = { ...rows.get(1)!, rush: true };
    rows.set(1, updated);
    history.externalChange([{ rowId: 1, key: "rush" }]);
    expect(access.capture(1, updated, "amount", "cost")).toBeUndefined();
    expect(await history[direction]()).toMatchObject({ reason: "unsupported" });
    expect(rows.get(1)).toBe(updated);
  },
);
