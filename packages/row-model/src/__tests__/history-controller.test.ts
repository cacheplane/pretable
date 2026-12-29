import { describe, expect, it } from "vitest";
import {
  createRowsHistory,
  createColumnHelper,
  createLocalRowModel,
  type PretableRowsHistoryOptions,
  type PretableHistoryProposal,
  type PretableHistoryRangeEdit,
} from "../index";

type Id = number | string;
type Row = {
  id: Id;
  price: number;
  currency?: string | null;
  __proto__?: string;
  note?: string;
  locked?: boolean;
  amount?: bigint;
};
const cell = (rowId: Id, price: number) => ({
  rowId,
  columnId: "price",
  changes: { price },
});

function store(overrides: Partial<PretableRowsHistoryOptions<Row, Id>> = {}) {
  const rows = new Map<Id, Row>([
    [1, { id: 1, price: 2 }],
    ["1", { id: "1", price: 8 }],
  ]);
  const writes: PretableHistoryProposal<Id>[] = [];
  const options: PretableRowsHistoryOptions<Row, Id> = {
    owner: "items",
    getRow: (id) => rows.get(id),
    getRowId: (row) => row.id,
    policy: "allow-all",
    compareAndSwap(batch) {
      if (
        !batch.rows.every(
          ({ rowId, previousRow }) => rows.get(rowId) === previousRow,
        )
      )
        return false;
      for (const { rowId, row } of batch.rows) rows.set(rowId, row);
      writes.push(batch.proposal);
      return true;
    },
    ...overrides,
  };
  const history = createRowsHistory(options);
  const edit = (price: number, id: Id = 1) => {
    const lease = history.begin("edit")!;
    lease.capture(id);
    return lease.submit([cell(id, price)]);
  };
  return { rows, history, writes, edit, options };
}

describe("confirmed row history", () => {
  it("coalesces ordered patches and replays only effective fields by typed source ID", async () => {
    const { history, rows, writes } = store();
    const initial = history.getSnapshot();
    expect(history.getSnapshot()).toBe(initial);
    const lease = history.begin("paste")!;
    expect(lease.capture(1)).toBe(true);
    expect(lease.capture("1")).toBe(true);
    expect(
      await lease.submit(
        [
          {
            rowId: 1,
            columnId: "total",
            changes: { price: 10, currency: "secret" },
          },
          cell("1", 20),
          cell(1, 30),
        ],
        { rejected: 1, clipped: 2 },
      ),
    ).toMatchObject({
      status: "committed",
      accepted: 3,
      rejected: 1,
      clipped: 2,
      changedFields: 3,
    });
    expect(rows.get(1)).toEqual({ id: 1, price: 30, currency: "secret" });
    expect(rows.get("1")?.price).toBe(20);
    expect(history.getSnapshot()).toMatchObject({
      canUndo: true,
      undoCount: 1,
      redoCount: 0,
      nextUndo: { gesture: "paste", accepted: 3 },
    });
    expect(JSON.stringify(history.getSnapshot())).not.toContain("secret");
    rows.set(1, { ...rows.get(1)!, note: "later" });
    expect((await history.undo()).status).toBe("committed");
    expect(rows.get(1)).toEqual({ id: 1, price: 2, note: "later" });
    expect(rows.get("1")?.price).toBe(8);
    expect((await history.redo()).status).toBe("committed");
    expect(rows.get(1)).toEqual({
      id: 1,
      price: 30,
      currency: "secret",
      note: "later",
    });
    expect(writes.map((w) => w.direction)).toEqual(["paste", "undo", "redo"]);
    expect(new Set(writes.map((w) => w.commandId)).size).toBe(1);
    expect(new Set(writes.map((w) => w.requestId)).size).toBe(3);
    expect(writes[0].fields[0].columnIds).toEqual(["total", "price"]);
    expect(Object.isFrozen(writes[0].fields[0].after)).toBe(true);
    expect(Object.isFrozen(writes[0].fields)).toBe(true);
    expect(Object.isFrozen(history.getSnapshot())).toBe(true);
  });
});

it("uses exact scalar equality, preserves null prototypes and safely deletes added fields", async () => {
  const { history, rows, edit, writes } = store();
  const source = Object.create(null);
  Object.assign(source, { id: 1, price: -0, currency: undefined, amount: 9n });
  rows.set(1, Object.freeze(source));
  const lease = history.begin("edit")!;
  lease.capture(1);
  expect(
    await lease.submit([
      {
        rowId: 1,
        columnId: "sum",
        changes: {
          price: +0,
          currency: null,
          note: undefined,
          amount: 50n,
          ["__proto__"]: "safe",
        },
      },
    ]),
  ).toMatchObject({ status: "committed", changedFields: 5 });
  expect(Object.getPrototypeOf(rows.get(1)!)).toBeNull();
  expect(rows.get(1)?.price).toBe(+0);
  expect(rows.get(1)?.amount).toBe(50n);
  expect(rows.get(1)).toHaveProperty("__proto__", "safe");
  expect(Object.hasOwn(rows.get(1)!, "note")).toBe(true);
  await history.undo();
  expect(rows.get(1)).toStrictEqual(source);
  expect(Object.hasOwn(rows.get(1)!, "note")).toBe(false);
  expect(Object.hasOwn(rows.get(1)!, "currency")).toBe(true);
  expect(await edit(-0)).toMatchObject({ status: "noop" });
  expect(history.getSnapshot().canRedo).toBe(true);
  expect(
    await history.begin("paste")!.submit([], { rejected: 2, clipped: 1 }),
  ).toMatchObject({ status: "noop", accepted: 0, rejected: 2 });
  expect(history.getSnapshot().canRedo).toBe(true);
  await edit(NaN);
  expect((await edit(NaN)).status).toBe("noop");
  expect(writes.length).toBe(3);
});

it("rejects unsupported fields and changed identities before invoking a getter or writing", async () => {
  const { history, rows, writes } = store();
  let reads = 0;
  const getter = {
    get price() {
      reads++;
      return 1;
    },
  };
  for (const changes of [
    getter,
    Object.defineProperty({}, "price", { value: 4 }),
    { [Symbol()]: 1 },
    { price: {} },
    { id: 8 },
    new Date(),
  ]) {
    const lease = history.begin("edit")!;
    lease.capture(1);
    expect(
      await lease.submit([
        { rowId: 1, columnId: "price", changes: changes as Partial<Row> },
      ]),
    ).toMatchObject({ status: "refused", reason: "unsupported" });
  }
  for (const source of [
    getter,
    Object.create({ price: 2 }),
    Object.defineProperty({}, "price", { value: 2 }),
    { price: {} },
  ]) {
    source.id = 1;
    rows.set(1, source);
    const lease = history.begin("edit")!;
    lease.capture(1);
    expect(await lease.submit([cell(1, 3)])).toMatchObject({
      status: "refused",
      reason: "unsupported",
    });
  }
  expect(reads).toBe(0);
  expect(writes).toHaveLength(0);
});

it("authorizes normalized values and inverse deletions without renormalizing replay", async () => {
  const approvals: PretableHistoryProposal<Id>[] = [];
  let normalizations = 0;
  let allow = true;
  const { rows, history, writes } = store({
    normalize: async (p) => {
      expect(Object.isFrozen(p)).toBe(true);
      normalizations++;
      return p.fields.map((f) =>
        f.key === "price"
          ? { ...f, after: { present: true as const, value: 5 } }
          : f,
      );
    },
    policy: {
      generation: () => 1,
      authorize: async (p) => {
        approvals.push(p);
        return allow;
      },
    },
  });
  const lease = history.begin("edit")!;
  lease.capture(1);
  expect(
    await lease.submit([
      { rowId: 1, columnId: "total", changes: { price: 2, note: "A" } },
    ]),
  ).toMatchObject({ status: "committed", changedFields: 2 });
  expect(rows.get(1)?.price).toBe(5);
  expect(approvals[0]).toBe(writes[0]);
  allow = false;
  expect(await history.undo()).toMatchObject({ reason: "refused" });
  expect(rows.get(1)?.price).toBe(5);
  expect(approvals[1].fields[1].after).toEqual({ present: false });
  allow = true;
  await history.undo();
  await history.redo();
  expect(rows.get(1)?.price).toBe(5);
  expect(normalizations).toBe(1);
  expect(approvals.map((a) => a.direction)).toEqual([
    "edit",
    "undo",
    "undo",
    "redo",
  ]);
});

it("rejects incomplete, extended, malformed and mismatched normalized proposals", async () => {
  for (const normalize of [
    () => [],
    (p: PretableHistoryProposal<Id>) => [...p.fields, ...p.fields],
    (p: PretableHistoryProposal<Id>) => [{ ...p.fields[0], rowId: "1" }],
    (p: PretableHistoryProposal<Id>) => [{ ...p.fields[0], key: "cost" }],
    (p: PretableHistoryProposal<Id>) => [
      { ...p.fields[0], before: { present: false as const } },
    ],
    (p: PretableHistoryProposal<Id>) => [
      {
        ...p.fields[0],
        after: { present: true as const, value: {} as number },
      },
    ],
    () => false as const,
  ]) {
    const { writes, edit } = store({ normalize });
    expect(await edit(8)).toMatchObject({ status: "refused" });
    expect(writes).toHaveLength(0);
  }
});

it("rejects uncaptured, missing, conflicted and stale sources, permits a retry", async () => {
  const { rows, history, writes, edit } = store();
  expect(await history.begin("edit")!.submit([cell(1, 8)])).toMatchObject({
    reason: "stale",
  });
  const stale = history.begin("edit")!;
  stale.capture(1, rows.get(1));
  rows.set(1, { ...rows.get(1)!, locked: true });
  expect(await stale.submit([cell(1, 8)])).toMatchObject({ reason: "stale" });
  await edit(9);
  rows.set(1, { ...rows.get(1)!, price: 10 });
  expect(await history.undo()).toMatchObject({ reason: "conflict" });
  expect(history.getSnapshot()).toMatchObject({
    undoCount: 1,
    lastRefusal: "conflict",
  });
  rows.delete(1);
  expect(await history.undo()).toMatchObject({ reason: "missing" });
  expect(writes).toHaveLength(1);
  rows.set(1, { id: 1, price: 9 });
  expect((await history.undo()).status).toBe("committed");
});

it("checks row and policy versions after asynchronous permission and before CAS", async () => {
  let epoch = 0;
  let version = 0;
  let release!: () => void;
  const { history, writes, edit, rows } = store({
    policy: {
      generation: () => epoch,
      authorize: () =>
        new Promise((resolve) => {
          release = () => resolve(true);
        }),
    },
    getVersion: () => version,
  });
  for (const change of [
    () => version++,
    () => epoch++,
    () => {
      rows.get(1)!.price++;
    },
  ]) {
    const pending = edit(10);
    expect(history.begin("edit")).toBeUndefined();
    expect(await history.undo()).toMatchObject({ reason: "busy" });
    change();
    release();
    expect(await pending).toMatchObject({ status: "refused" });
    expect(history.getSnapshot().pending).toBeUndefined();
  }
  expect(writes).toHaveLength(0);
});

it("rejects a locked target replaced during authorization but allows unrelated writes", async () => {
  let release!: () => void;
  const { rows, edit } = store({
    policy: {
      generation: () => 0,
      authorize: () =>
        new Promise((resolve) => {
          release = () => resolve(true);
        }),
    },
  });
  const pending = edit(8);
  rows.set(1, { ...rows.get(1)!, locked: true });
  release();
  expect(await pending).toMatchObject({ reason: "stale" });
  const next = edit(9);
  rows.set("1", { id: "1", price: 20 });
  release();
  expect((await next).status).toBe("committed");
});

it("requires one live synchronous confirmation, and cannot undo success by throwing later", async () => {
  let confirm!: () => boolean;
  let mode = "return";
  const { history, writes, edit } = store({
    write(_batch, commit) {
      confirm = commit;
      if (mode === "return") return;
      if (mode === "throw") throw Error("failed");
      expect(commit()).toBe(true);
      expect(commit()).toBe(false);
      throw Error("late");
    },
  });
  expect(await edit(4)).toMatchObject({ reason: "refused" });
  expect(confirm()).toBe(false);
  mode = "throw";
  expect(await edit(5)).toMatchObject({ reason: "error" });
  expect(confirm()).toBe(false);
  mode = "confirm";
  expect(await edit(6)).toMatchObject({ status: "committed" });
  expect(writes).toHaveLength(1);
  expect(history.getSnapshot().undoCount).toBe(1);
});

it("rechecks versions on delayed confirmation and never retries a failed swap", async () => {
  let calls = 0;
  let version = 1;
  let ok: boolean | undefined;
  const { history, edit } = store({
    getVersion: () => version,
    policy: { generation: () => 1, authorize: async () => true },
    write(_batch, commit) {
      ok = commit();
      commit();
    },
    compareAndSwap: () => {
      calls++;
      return false;
    },
  });
  const pending = edit(8);
  version++;
  expect(await pending).toMatchObject({ reason: "stale" });
  expect(ok).toBeUndefined();
  expect(calls).toBe(0);
  expect(await edit(8)).toMatchObject({ reason: "refused" });
  expect(calls).toBe(1);
  expect(ok).toBe(false);
  expect(history.getSnapshot().undoCount).toBe(0);
});

it("revokes pending redo when an external write intersects a lower entry only", async () => {
  let approve!: () => void;
  const { history, writes, edit } = store({
    policy: {
      generation: () => 1,
      authorize(batch) {
        if (batch.direction !== "redo") return true;
        return new Promise((resolve) => {
          approve = () => resolve(true);
        });
      },
    },
  });
  await edit(4);
  await edit(9, "1");
  await history.undo();
  await history.undo();
  history.externalChange([{ rowId: 1, key: "note" }]);
  expect(history.getSnapshot().redoCount).toBe(2);
  const pending = history.redo();
  history.externalChange([{ rowId: "1", key: "price" }]);
  approve();
  expect(await pending).toMatchObject({ reason: "stale" });
  expect(history.getSnapshot()).toMatchObject({
    redoCount: 0,
    undoCount: 0,
    pending: undefined,
  });
  expect(writes).toHaveLength(4);
});

it("releases cancelled requests even when callbacks never settle and invalidates leases across barriers", async () => {
  let delayed = true;
  const { history, writes, edit } = store({
    policy: {
      generation: () => 1,
      authorize: () => (delayed ? new Promise(() => {}) : true),
    },
  });
  const pending = edit(9);
  expect(history.cancelPending()).toBe(true);
  expect(await pending).toMatchObject({ reason: "cancelled" });
  delayed = false;
  await edit(8);
  const lease = history.begin("edit")!;
  lease.capture(1);
  history.barrier();
  expect(history.getSnapshot().undoCount).toBe(0);
  const fresh = history.begin("paste")!;
  expect((await lease.submit([cell(1, 9)])).status).toBe("refused");
  lease.cancel();
  expect(history.getSnapshot().pending).toBe("paste");
  fresh.cancel();
  expect(history.getSnapshot().pending).toBeUndefined();
  delayed = true;
  const last = edit(10);
  history.dispose();
  expect(await last).toMatchObject({ reason: "disposed" });
  expect(history.begin("edit")).toBeUndefined();
  expect(await history.undo()).toMatchObject({ reason: "disposed" });
  expect(writes).toHaveLength(1);
});

it("publishes immutable results exactly once and isolates throwing or reentrant listeners", async () => {
  const { history, edit } = store();
  const other = store({ owner: "other" });
  const results: number[] = [];
  const reentrant: unknown[] = [];
  history.subscribe(() => {
    throw Error("listener");
  });
  const off = history.subscribe(() => {
    const { pending, lastResult } = history.getSnapshot();
    reentrant.push(history.begin("edit"));
    if (!pending && lastResult) results.push(lastResult.requestId);
  });
  await edit(9);
  await history.undo();
  expect(history.getSnapshot().lastResult).toMatchObject({
    gesture: "edit",
    direction: "undo",
    status: "committed",
  });
  expect(results).toEqual([1, 2]);
  expect(reentrant).toEqual([undefined, undefined, undefined, undefined]);
  off();
  await history.redo();
  history.clear();
  expect(results).toEqual([1, 2]);
  expect(history.getSnapshot().undoCount).toBe(0);
  expect(other.history.getSnapshot().undoCount).toBe(0);
});

it("refuses retained confirmations as soon as a synchronous writer returns", async () => {
  let wrote = false;
  const { edit } = store({
    write(_batch, commit) {
      queueMicrotask(() => {
        wrote = commit();
      });
    },
  });
  expect(await edit(8)).toMatchObject({ reason: "refused" });
  expect(wrote).toBe(false);
});

it("bounds preflight, rejects unaddressable diagnostics, and releases exact reservations", async () => {
  const { history, writes } = store();
  const lease = history.begin("paste")!;
  expect(lease.preflight(100, 100)).toBe(true);
  expect(lease.remainingBytes).toBeLessThan(1048576);
  expect(lease.reserve(lease.remainingBytes)).toBe(true);
  expect(lease.reserve(1)).toBe(false);
  expect(history.getSnapshot()).toMatchObject({
    pending: undefined,
    lastRefusal: "limit",
  });
  for (const [height, width] of [
    [1, 10001],
    [Number.MAX_SAFE_INTEGER, 2],
    [-1, 2],
    [2, NaN],
    [1.2, 8],
  ]) {
    expect(history.begin("paste")!.preflight(height, width)).toBe(false);
  }
  const rejected = history.begin("paste")!;
  expect(rejected.preflight(1, 10000)).toBe(true);
  expect(rejected.reserve(rejected.remainingBytes)).toBe(true);
  expect(
    await rejected.submit([], { rejected: 10000, clipped: 0 }),
  ).toMatchObject({ reason: "limit" });
  expect(
    await history.begin("paste")!.submit([], { rejected: 10001, clipped: 0 }),
  ).toMatchObject({ reason: "limit" });
  expect(writes).toHaveLength(0);
});

it("charges variable keys, columns, bigint magnitudes and normalized values before CAS", async () => {
  const huge = "x".repeat(524288);
  const { history, writes } = store();
  for (const patch of [
    { note: huge },
    { [huge]: 1 },
    { amount: 1n << 8388608n },
  ]) {
    const lease = history.begin("edit")!;
    lease.capture(1);
    expect(
      await lease.submit([{ rowId: 1, columnId: "c", changes: patch }]),
    ).toMatchObject({ reason: "limit" });
  }
  const lease = history.begin("edit")!;
  lease.capture(1);
  expect(await lease.submit([{ ...cell(1, 8), columnId: huge }])).toMatchObject(
    { reason: "limit" },
  );
  expect(writes).toHaveLength(0);
  const second = store({
    normalize: (p) =>
      p.fields.map((f) => ({
        ...f,
        after: { present: true as const, value: "x".repeat(300000) },
      })),
  });
  const next = second.history.begin("paste")!;
  next.capture(1);
  expect(
    await next.submit([
      { rowId: 1, columnId: "note", changes: { note: "z".repeat(300000) } },
    ]),
  ).toMatchObject({ reason: "limit" });
  expect(second.writes).toHaveLength(0);
});

it("evicts the oldest by retained bytes, charges both stacks once, and preserves redo on refusal", async () => {
  const { history, rows } = store();
  const submit = async (id: number, n: number) => {
    rows.set(id, { id, price: 2 });
    const lease = history.begin("edit")!;
    lease.capture(id);
    return lease.submit([
      { rowId: id, columnId: "note", changes: { note: "x".repeat(n) } },
    ]);
  };
  await submit(1, 0);
  const overhead = history.getSnapshot().retainedBytes;
  history.clear();
  const size = (524288 - overhead) / 2;
  for (let id = 1; id <= 16; id++)
    expect((await submit(id, size)).status).toBe("committed");
  expect(history.getSnapshot().retainedBytes).toBe(8388608);
  await history.undo();
  expect(history.getSnapshot().retainedBytes).toBe(8388608);
  expect(await submit(20, 600000)).toMatchObject({ reason: "limit" });
  expect(history.getSnapshot().redoCount).toBe(1);
  await history.redo();
  await submit(17, 1);
  expect(history.getSnapshot()).toMatchObject({
    undoCount: 16,
    redoCount: 0,
    evictions: 1,
  });
  expect(history.getSnapshot().retainedBytes).toBeLessThan(8388608);
  history.clear();
  expect(history.getSnapshot().retainedBytes).toBe(0);
});

it("keeps a combined 100 commands after 10,000 operations", async () => {
  const { history, edit, rows } = store();
  for (let n = 0; n < 10000; n++) await edit(n + 3);
  expect(history.getSnapshot()).toMatchObject({
    undoCount: 100,
    evictions: 9900,
  });
  for (let n = 0; n < 100; n++) await history.undo();
  expect(history.getSnapshot()).toMatchObject({ undoCount: 0, redoCount: 100 });
  expect(rows.get(1)?.price).toBe(9902);
  expect(await history.undo()).toMatchObject({ reason: "empty" });
});

it("refuses source identity mismatches and accessors without invoking identity getters", async () => {
  const { rows, edit, writes } = store();
  let reads = 0;
  rows.set(1, {
    get id() {
      reads++;
      return 1;
    },
    price: 9,
  });
  expect(await edit(10)).toMatchObject({ reason: "unsupported" });
  expect(reads).toBe(0);
  rows.set(1, { id: 2, price: 9 });
  expect(await edit(10)).toMatchObject({ reason: "unsupported" });
  expect(writes).toHaveLength(0);
});

it("retains skipped-cell counts on a failed paste and only counts a lease once", async () => {
  const { history } = store({
    compareAndSwap() {
      throw Error("failure");
    },
  });
  const lease = history.begin("paste")!;
  lease.capture(1);
  expect(
    await lease.submit([cell(1, 4)], { rejected: 2, clipped: 8 }),
  ).toMatchObject({ reason: "error", accepted: 1, rejected: 2, clipped: 8 });
  expect(history.getSnapshot().lastResult).toMatchObject({
    reason: "error",
    accepted: 1,
    rejected: 2,
    clipped: 8,
  });
  const next = store().history.begin("edit")!;
  next.capture(1);
  expect((await next.submit([cell(1, 8)])).status).toBe("committed");
  expect((await next.submit([cell(1, 10)])).status).toBe("refused");
});

it("charges scalar version tokens before retaining captured rows", () => {
  const { history } = store({ getVersion: () => "x".repeat(524288) });
  expect(history.begin("edit")!.capture(1)).toBe(false);
  expect(history.getSnapshot().lastRefusal).toBe("limit");
});

// Run with --execArgv=--expose-gc to exercise collection in the Vitest worker.
it.skipIf(!global.gc).each(["normalize", "authorize", "write"] as const)(
  "releases cancelled or refused fields while %s remains unresolved",
  async (stage) => {
    const unresolved = new Promise<never>(() => {});
    let fields!: WeakRef<object>;
    function suspend(proposal: PretableHistoryProposal<Id>) {
      fields = new WeakRef(proposal.fields);
      return unresolved;
    }
    const { history, edit } = store(
      stage === "authorize"
        ? { policy: { generation: () => 1, authorize: suspend } }
        : { [stage]: suspend },
    );
    const result = edit(3);
    expect(history.cancelPending()).toBe(stage !== "write");
    expect(await result).toMatchObject({
      reason: stage === "write" ? "refused" : "cancelled",
    });
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      global.gc!();
    }
    expect(fields.deref()).toBeUndefined();
    // Keep the outside wait rooted through the last collection.
    expect(unresolved).toBeInstanceOf(Promise);
  },
);

it("never exposes mutable source or draft records to the ID reader", async () => {
  for (const mutate of [
    (row: Row) => {
      row.price = 90;
    },
    (row: Row) => {
      row.note = "added";
    },
    (row: Row) => {
      Reflect.deleteProperty(row, "price");
    },
    (row: Row) => {
      Object.defineProperty(row, "price", { value: 90 });
    },
    (row: Row) => {
      Object.setPrototypeOf(row, null);
    },
    (row: Row) => {
      Object.freeze(row);
    },
  ]) {
    const { rows, writes, edit } = store({
      getRowId(row) {
        if (row.price === 3) mutate(row);
        return row.id;
      },
    });
    expect(await edit(3)).toMatchObject({ status: "refused" });
    expect(writes).toHaveLength(0);
    expect(rows.get(1)).toEqual({ id: 1, price: 2 });
  }
});

it("revokes draft views after ID lookup and preserves mutable replacements", async () => {
  let view!: Row;
  const { rows, edit } = store({
    getRowId(row) {
      view = row;
      return row.id;
    },
  });
  expect((await edit(3)).status).toBe("committed");
  expect(() => {
    view.price = 9;
  }).toThrow();
  expect(rows.get(1)?.price).toBe(3);
  expect(Object.isFrozen(rows.get(1)!)).toBe(false);
});

it("publishes a barrier when a subscriber sees the last redo entry disappear", async () => {
  const { history, edit } = store();
  await edit(3);
  await history.undo();
  history.begin("edit")!.cancel("refused");
  const prior = history.getSnapshot().identityGeneration;
  let notifications = 0;
  history.subscribe(() => {
    notifications++;
    history.barrier();
  });
  history.externalChange([{ rowId: 1, key: "price" }]);
  expect(history.getSnapshot().identityGeneration).toBe(prior + 1);
  expect(notifications).toBe(2);
});

it("republishes nested cancellation to earlier subscribers and ignores no-op clears", () => {
  const { history } = store();
  const seen: unknown[] = [];
  history.subscribe(() => {
    const { pending, lastRefusal } = history.getSnapshot();
    seen.push(pending ?? lastRefusal ?? "idle");
  });
  history.subscribe(() => {
    if (history.getSnapshot().pending) history.cancelPending();
  });
  history.begin("edit");
  expect(seen).toEqual(["edit", "cancelled"]);
  history.subscribe(() => history.clear());
  history.clear();
  history.clear();
  expect(seen).toEqual(["edit", "cancelled", "idle"]);
});

it("bounds temporary source keys and reuses the largest reservation across rows", async () => {
  const { rows, writes, history, edit } = store();
  function wide(id: Id, count: number): Row {
    const row = { id, price: 2 };
    for (let index = 0; index < count; index++)
      Reflect.set(row, "key" + index, index);
    return row;
  }
  rows.set(1, wide(1, 100000));
  expect(await edit(3)).toMatchObject({ reason: "limit" });
  expect(writes).toHaveLength(0);
  rows.set(1, wide(1, 34000));
  rows.set("1", wide("1", 34000));
  const lease = history.begin("paste")!;
  lease.capture(1);
  lease.capture("1");
  expect(await lease.submit([cell(1, 4), cell("1", 5)])).toMatchObject({
    status: "committed",
  });
  expect(history.getSnapshot().lastResult?.pendingBytes).toBeGreaterThan(
    524288,
  );
  expect((await history.undo()).status).toBe("committed");
  expect(rows.get("1")).toHaveProperty("key33999", 33999);
});

it.each(["resolve", "reject"])(
  "refuses a queued confirmation when an untyped async writer will %s",
  async (outcome) => {
    let late: boolean | undefined;
    const { history, edit, writes } = store({
      // @ts-expect-error Untyped callers can still supply an asynchronous callback.
      async write(_proposal, confirm) {
        queueMicrotask(() => {
          late = confirm();
        });
        if (outcome === "reject") throw Error("failed");
      },
    });
    const result = edit(3);
    const pendingAtReturn = history.getSnapshot().pending;
    expect(await result).toMatchObject({ reason: "refused" });
    expect(pendingAtReturn).toBeUndefined();
    expect(late).toBe(false);
    expect(writes).toHaveLength(0);
  },
);

it("keeps a synchronous commit despite a rejected untyped writer promise", async () => {
  const { edit, writes } = store({
    // @ts-expect-error Untyped callers can still supply an asynchronous callback.
    async write(_proposal, confirm) {
      confirm();
      throw Error("late");
    },
  });
  expect(await edit(3)).toMatchObject({ status: "committed" });
  expect(writes).toHaveLength(1);
});

it("retains validated paste counts on veto and capacity refusal without retaining callback data", () => {
  const { history } = store();
  for (const reason of ["refused", "limit"] as const) {
    const lease = history.begin("paste")!;
    lease.preflight(1, 2);
    expect(lease.setPasteCounts(1, 1, 7)).toBe(true);
    if (reason === "refused") lease.cancel(reason);
    else expect(lease.reserve(lease.remainingBytes + 1)).toBe(false);
    expect(history.getSnapshot().lastResult).toMatchObject({
      status: "refused",
      reason,
      accepted: 1,
      rejected: 1,
      clipped: 7,
    });
  }
});
it("checks paste counts against the rectangle and the actual submission", async () => {
  const { history, writes } = store();
  const excess = history.begin("paste")!;
  excess.preflight(1, 2);
  expect(excess.setPasteCounts(2, 1, 7)).toBe(false);
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  const mismatch = history.begin("paste")!;
  mismatch.capture(1);
  expect(mismatch.setPasteCounts(2, 1, 7)).toBe(true);
  expect(await mismatch.submit([cell(1, 12)])).toMatchObject({
    status: "refused",
  });
  expect(writes).toHaveLength(0);
  const valid = history.begin("paste")!;
  valid.capture(1);
  expect(valid.setPasteCounts(1, 1, 7)).toBe(true);
  expect(await valid.submit([cell(1, 12)])).toMatchObject({
    status: "committed",
    accepted: 1,
    rejected: 1,
    clipped: 7,
  });
});

it.each(["edit", "paste"] as const)(
  "refuses a stale source at first %s capture with live version tokens",
  (gesture) => {
    let version = 0;
    const { history, rows } = store({ getVersion: () => version });
    const displayed = rows.get(1)!;
    history.subscribe(() => {
      if (history.getSnapshot().pending === gesture) {
        rows.set(1, { ...displayed, locked: true });
        version++;
      }
    });
    const lease = history.begin(gesture)!;
    expect(lease.capture(1, displayed)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("stale");
  },
);

describe("guarded range edits", () => {
  const range = {
    key: "note",
    columnId: "status",
    isCurrent: () => true,
    validate: () => true,
  };
  const cells = [1, "1"].map((rowId) => ({
    rowId,
    columnId: "status",
    changes: { note: "Ready" },
  }));
  function setup(overrides: Partial<PretableRowsHistoryOptions<Row, Id>> = {}) {
    const { history, rows, edit, writes, options } = store({
      compareAndSwapRange(batch) {
        if (
          !batch.isCurrent() ||
          !batch.targets.every(
            ({ rowId, version }) => rows.get(rowId) === version,
          )
        )
          return false;
        for (const { rowId, row } of batch.rows) rows.set(rowId, row);
        writes.push(batch.proposal);
        return true;
      },
      ...overrides,
    });
    rows.get(1)!.note = "Pending";
    rows.get("1")!.note = "Ready";
    function begin(options: Partial<PretableHistoryRangeEdit<Id>> = {}) {
      const lease = history.begin("edit", { ...range, ...options })!;
      lease.preflight(2, 1);
      for (const { rowId } of cells) lease.capture(rowId, rows.get(rowId));
      return lease;
    }
    function fill(
      ids: Id[],
      validate: PretableHistoryRangeEdit<Id>["validate"] = range.validate,
    ) {
      const lease = history.begin("edit", {
        ...range,
        mode: "fillDown",
        validate,
      })!;
      expect(lease.preflight(ids.length, 1)).toBe(true);
      for (const id of ids) expect(lease.capture(id)).toBe(true);
      return lease;
    }
    return { begin, fill, history, rows, writes, edit, options };
  }

  const fillCell = (rowId: Id, note = "Pending") => ({
    rowId,
    columnId: "status",
    changes: { note },
  });

  it("allows fresh review after a data change only under the same access", () => {
    let epoch = 1;
    const { history, fill, rows } = setup({
      policy: {
        generation: () => epoch,
        authorize: () => true,
      },
    });
    const capture = (
      history as typeof history & {
        ɵcaptureFillDownAccess(): (() => boolean) | undefined;
      }
    ).ɵcaptureFillDownAccess;
    const sameAccess = capture()!;
    const lease = fill([1, "1"]);
    rows.set(1, { ...rows.get(1)!, note: "Changed" });
    expect(lease.isCurrent?.()).toBe(false);
    expect(sameAccess()).toBe(true);
    epoch++;
    expect(sameAccess()).toBe(false);
    const beforeBarrier = capture()!;
    history.barrier();
    expect(beforeBarrier()).toBe(false);
    const beforeDisposal = capture()!;
    history.dispose();
    expect(beforeDisposal()).toBe(false);
    expect(capture()).toBeUndefined();
  });

  it("guards the source and one destination for a two-cell fill", async () => {
    let targets: Id[] = [];
    const { history, fill, rows, writes } = setup({
      compareAndSwapRange(this: PretableRowsHistoryOptions<Row, Id>, batch) {
        targets = batch.targets.map((target) => target.rowId);
        return (
          batch.isCurrent() &&
          batch.targets.every(
            ({ rowId, version }) => rows.get(rowId) === version,
          ) &&
          this.compareAndSwap(batch)
        );
      },
    });
    const source = rows.get(1)!;
    source.locked = true;
    expect(await fill([1, "1"]).submit([fillCell("1")])).toMatchObject({
      status: "committed",
      accepted: 1,
      changedFields: 1,
    });
    expect(history.supportsFillDown).toBe(true);
    expect(targets).toEqual([1, "1"]);
    expect(rows.get(1)).toBe(source);
    expect(rows.get("1")?.note).toBe("Pending");
    expect(writes[0].fields.map((field) => field.rowId)).toEqual(["1"]);
  });

  it("checks matching destinations before pruning and never replays the source or matches", async () => {
    const calls: Id[][] = [];
    const check = ({ fields }: PretableHistoryProposal<Id>) => {
      calls.push(fields.map((field) => field.rowId));
      return true;
    };
    const { history, fill, rows, writes } = setup({
      normalize(proposal) {
        check(proposal);
        return proposal.fields;
      },
      policy: { generation: () => 1, authorize: check },
    });
    rows.set(2, { id: 2, price: 2, note: "Pending" });
    rows.set(3, { id: 3, price: 3 });
    const match = rows.get(2);
    const ids = ["1", 2, 3];
    expect(
      await fill([1, ...ids], check).submit(ids.map((id) => fillCell(id))),
    ).toMatchObject({
      status: "committed",
      accepted: 3,
      changedFields: 2,
    });
    expect(calls).toEqual([ids, ids, ids]);
    expect(rows.get(2)).toBe(match);
    expect(await history.undo()).toMatchObject({ status: "committed" });
    expect(rows.get("1")?.note).toBe("Ready");
    expect(rows.get(3)).not.toHaveProperty("note");
    for (const id of [1, 2]) rows.set(id, { ...rows.get(id)!, note: "Later" });
    history.externalChange([1, 2].map((rowId) => ({ rowId, key: "note" })));
    expect(await history.redo()).toMatchObject({ status: "committed" });
    expect(rows.get(3)?.note).toBe("Pending");
    expect(rows.get(2)?.note).toBe("Later");
    expect(calls.slice(3)).toEqual([
      ["1", 3],
      ["1", 3],
    ]);
    for (const write of writes)
      expect(write.fields.map((field) => field.rowId)).toEqual(["1", 3]);
    rows.set(3, { ...rows.get(3)!, note: "Changed" });
    expect(await history.undo()).toMatchObject({ reason: "conflict" });
    expect(rows.get("1")?.note).toBe("Pending");
  });

  it("refuses an equal-value source replacement inside the range writer", async () => {
    const { fill, history, rows } = setup({
      compareAndSwapRange(batch) {
        rows.set(1, { ...rows.get(1)! });
        return batch.isCurrent();
      },
    });
    expect(await fill([1, "1"]).submit([fillCell("1")])).toMatchObject({
      reason: "stale",
    });
    expect(rows.get("1")?.note).toBe("Ready");
    expect(history.getSnapshot().undoCount).toBe(0);
  });

  it("refuses a locked match without clearing redo", async () => {
    let denied = false;
    const { fill, edit, history, rows } = setup({
      policy: {
        generation: () => 1,
        authorize({ fields }) {
          denied = fields.some(({ rowId }) => rowId === 2);
          return !denied;
        },
      },
    });
    rows.set(2, { id: 2, price: 2, note: "Pending" });
    await edit(5);
    await history.undo();
    expect(
      await fill([1, "1", 2]).submit([fillCell("1"), fillCell(2)]),
    ).toMatchObject({ reason: "refused" });
    expect(denied).toBe(true);
    expect(history.getSnapshot().canRedo).toBe(true);
    expect(rows.get("1")?.note).toBe("Ready");
  });

  it("requires the entire ordered tail and exact source scalar before and after normalization", async () => {
    let normalized = 0;
    let validated = false;
    const { fill, rows, writes } = setup({
      normalize({ fields }) {
        normalized++;
        return fields.map((field) => ({
          ...field,
          after: { present: true as const, value: "Other" },
        }));
      },
    });
    rows.set(2, { id: 2, price: 2 });
    const first = fillCell("1");
    const last = fillCell(2);
    for (const invalid of [
      [last, first],
      [first],
      [first, first],
      [fillCell(1), last],
      [fillCell(1), first, last],
      [first, last, last],
      [fillCell("1", "Other"), fillCell(2, "Other")],
      [first, fillCell(2, "Pending ")],
    ]) {
      expect(await fill([1, "1", 2]).submit(invalid)).toMatchObject({
        status: "refused",
      });
    }
    expect(normalized).toBe(0);
    const lease = fill([1, "1", 2], () => (validated = true));
    expect(await lease.submit([first, last])).toMatchObject({
      reason: "refused",
    });
    expect(normalized).toBe(1);
    expect(validated).toBe(false);
    expect(writes).toHaveLength(0);
  });

  it("preflights the full fill selection, including the source and its cost", async () => {
    const { history, rows, fill } = setup();
    const begin = () => history.begin("edit", { ...range, mode: "fillDown" })!;
    expect(begin().capture(1)).toBe(false);
    expect(begin().preflight(1, 1)).toBe(false);
    expect(begin().preflight(17, 1)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("limit");
    const short = begin();
    short.preflight(3, 1);
    short.capture(1);
    short.capture("1");
    expect(await short.submit([fillCell("1")])).toMatchObject({
      status: "refused",
    });
    const ids = Array.from({ length: 15 }, (_, i) => i + 2);
    for (const id of ids) rows.set(id, { id, price: 2 });
    expect(
      await fill([1, ...ids]).submit(ids.map((id) => fillCell(id))),
    ).toMatchObject({ changedFields: 15 });
    rows.get(1)!.note = "x".repeat(524288);
    const oversized = begin();
    oversized.preflight(2, 1);
    expect(oversized.capture(1)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("limit");
  });

  it("preserves the store receiver when a range writer delegates the swap", async () => {
    const { begin, rows, writes } = setup({
      compareAndSwapRange(this: PretableRowsHistoryOptions<Row, Id>, batch) {
        if (
          !batch.isCurrent() ||
          batch.targets.some(
            ({ rowId, version }) => rows.get(rowId) !== version,
          )
        )
          return false;
        return this.compareAndSwap(batch);
      },
    });
    expect(await begin().submit(cells)).toMatchObject({ status: "committed" });
    expect(rows.get(1)?.note).toBe("Ready");
    expect(writes).toHaveLength(1);
  });

  it("passes both targets to normalization, validation and policy, then writes and replays only changes", async () => {
    const calls: [string, number][] = [];
    const { history, begin, writes, rows } = setup({
      normalize({ fields }) {
        calls.push(["normalize", fields.length]);
        return fields.map((field) => ({
          ...field,
          after: { present: true as const, value: "Ready" },
        }));
      },
      policy: {
        generation: () => 1,
        authorize({ fields }) {
          calls.push(["policy", fields.length]);
          return true;
        },
      },
    });
    const unchanged = rows.get("1");
    expect(history.supportsRangeEdit).toBe(true);
    const result = await begin({
      validate({ fields }) {
        calls.push(["validate", fields.length]);
        return fields.every(
          ({ after }) => after.present && after.value === "Ready",
        );
      },
    }).submit(cells.map((c) => ({ ...c, changes: { note: "ready" } })));
    expect(calls).toEqual([
      ["normalize", 2],
      ["validate", 2],
      ["policy", 2],
    ]);
    expect(result).toMatchObject({
      status: "committed",
      changedFields: 1,
      accepted: 2,
      commandId: 1,
    });
    expect(rows.get(1)?.note).toBe("Ready");
    expect(rows.get("1")).toBe(unchanged);
    expect(writes[0].fields).toHaveLength(1);
    expect(await history.undo()).toMatchObject({
      commandId: 1,
      changedFields: 1,
    });
    expect(rows.get(1)?.note).toBe("Pending");
    expect(await history.redo()).toMatchObject({
      commandId: 1,
      changedFields: 1,
    });
    expect(history.getSnapshot().lastResult).toMatchObject({
      commandId: 1,
      requestId: 3,
    });
    expect(calls.slice(3)).toEqual([
      ["policy", 1],
      ["policy", 1],
    ]);
  });

  it("withholds range leases for legacy stores and paste", () => {
    const { history } = store();
    expect(history.supportsRangeEdit).toBe(false);
    expect(history.supportsFillDown).toBe(false);
    expect(history.begin("edit", range)).toBeUndefined();
    expect(setup().history.begin("paste", range)).toBeUndefined();
  });

  it("limits atomic edits with and without preflight, leaving paste unchanged", () => {
    const { history, rows } = setup();
    expect(history.begin("edit", range)!.preflight(17, 1)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("limit");
    const lease = history.begin("edit", range)!;
    for (let id = 1; id <= 17; id++) {
      rows.set(id, { id, price: 2 });
      expect(lease.capture(id)).toBe(id <= 16);
    }
    expect(history.getSnapshot().lastRefusal).toBe("limit");
    expect(history.begin("paste")!.preflight(10000, 1)).toBe(true);
  });

  it("refuses truncated preflight geometry and enforces working limits before validation", async () => {
    const { history, rows } = setup();
    const oversized = history.begin("edit", range)!;
    expect(oversized.preflight(10001, 1)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("limit");
    const truncated = history.begin("edit", range)!;
    truncated.preflight(3, 1);
    truncated.capture(1);
    truncated.capture("1");
    expect(await truncated.submit(cells)).toMatchObject({ status: "refused" });
    rows.get(1)!.note = "x".repeat(524288);
    expect(history.begin("edit", range)!.capture(1)).toBe(false);
    expect(history.getSnapshot().lastRefusal).toBe("limit");
  });

  it("refuses a partial, reordered, repeated or misdirected assignment before normalization", async () => {
    let calls = 0;
    const { begin, writes } = setup({
      normalize({ fields }) {
        calls++;
        return fields;
      },
    });
    for (const invalid of [
      cells.slice(1),
      [...cells].reverse(),
      [cells[0], cells[0]],
      cells.map((c) => ({ ...c, changes: { note: "Ready", price: 4 } })),
      cells.map((c) => ({ ...c, changes: { price: 4 } })),
      cells.map((c) => ({ ...c, columnId: "other" })),
    ]) {
      expect(await begin().submit(invalid)).toMatchObject({
        status: "refused",
      });
    }
    expect(calls).toBe(0);
    expect(writes).toHaveLength(0);
  });

  it.each(["different", "empty", "absent", "null", "column"])(
    "refuses %s normalized values without losing redo",
    async (mode) => {
      const { begin, rows, edit, history } = setup({
        normalize({ fields }) {
          if (fields.length === 1) return fields;
          return fields.map((f, index) => ({
            ...f,
            columnIds: mode === "column" ? ["other"] : f.columnIds,
            after:
              mode === "absent"
                ? { present: false as const }
                : {
                    present: true as const,
                    value:
                      mode === "different"
                        ? index
                        : mode === "null"
                          ? null
                          : mode === "empty"
                            ? "  "
                            : "Ready",
                  },
          }));
        },
      });
      await edit(5);
      await history.undo();
      expect(await begin().submit(cells)).toMatchObject({ status: "refused" });
      expect(rows.get(1)?.note).toBe("Pending");
      expect(history.getSnapshot().canRedo).toBe(true);
    },
  );

  it("guards captured field state and unchanged row versions before policy", async () => {
    let calls = 0;
    const { begin, rows } = setup({
      policy: {
        generation: () => 0,
        authorize() {
          calls++;
          return true;
        },
      },
    });
    const lease = begin();
    rows.get("1")!.note = "Changed";
    expect(await lease.submit(cells)).toMatchObject({ status: "refused" });
    rows.get("1")!.note = "Ready";
    expect(
      await begin({
        validate() {
          rows.set("1", { ...rows.get("1")!, locked: true });
          return true;
        },
      }).submit(cells),
    ).toMatchObject({ reason: "stale" });
    expect(calls).toBe(0);
    expect(rows.get(1)?.note).toBe("Pending");
  });

  it.each(["write", "normalize"])(
    "rejects a replaced %s callback during validation",
    async (key) => {
      const { begin, options, rows } = setup();
      const result = await begin({
        validate() {
          Object.assign(options, {
            [key]: (_: unknown, confirm: () => boolean) => confirm(),
          });
          return true;
        },
      }).submit(cells);
      expect(result).toMatchObject({ reason: "stale" });
      expect(rows.get(1)?.note).toBe("Pending");
    },
  );

  it.each(["policy", "version"])(
    "releases hung validation on synchronous %s change",
    async (stage) => {
      let generation = 0;
      const { begin, history, rows } = setup({
        policy: { generation: () => generation, authorize: () => true },
      });
      const result = begin({
        validate() {
          if (stage === "policy") generation++;
          else rows.set("1", { ...rows.get("1")! });
          return new Promise(() => {});
        },
      }).submit(cells);
      expect(history.getSnapshot().pending).toBeUndefined();
      expect(await result).toMatchObject({ reason: "stale" });
    },
  );

  it("detects a replacement from the final policy generation callback", async () => {
    let inside = false;
    const { begin, rows } = setup({
      policy: {
        generation() {
          if (inside) rows.set("1", { ...rows.get("1")!, locked: true });
          return 0;
        },
        authorize: () => true,
      },
      compareAndSwapRange({ isCurrent }) {
        inside = true;
        return isCurrent();
      },
    });
    expect(await begin().submit(cells)).toMatchObject({ reason: "stale" });
    expect(rows.get("1")?.locked).toBe(true);
  });

  it("detects policy revocation by the final authoritative lookup", async () => {
    let inside = false;
    let generation = 0;
    const { begin, rows } = setup({
      policy: { generation: () => generation, authorize: () => true },
      getRow(id) {
        if (inside && id === "1") generation++;
        return rows.get(id);
      },
      compareAndSwapRange({ isCurrent, targets }) {
        inside = true;
        return (
          isCurrent() &&
          targets.every(({ rowId, version }) => rows.get(rowId) === version)
        );
      },
    });
    expect(await begin().submit(cells)).toMatchObject({ reason: "stale" });
    expect(generation).toBeGreaterThan(0);
  });

  it("checks invalidation after normalization and again inside the writer, including unchanged versions", async () => {
    for (const stage of ["normalize", "write", "swap", "version"]) {
      let current = true;
      let validated = false;
      let swapped = false;
      let checked: Id[] = [];
      const { begin, rows } = setup({
        normalize({ fields }) {
          if (stage === "normalize") current = false;
          return fields;
        },
        write(_, confirm) {
          if (stage === "write") current = false;
          confirm();
        },
        compareAndSwapRange({ targets, isCurrent }) {
          if (stage === "swap") current = false;
          if (stage === "version")
            rows.set("1", { ...rows.get("1")!, locked: true });
          checked = targets.map((t) => t.rowId);
          if (
            !isCurrent() ||
            targets.some((t) => rows.get(t.rowId) !== t.version)
          )
            return false;
          swapped = true;
          return true;
        },
      });
      expect(
        await begin({
          isCurrent: () => current,
          validate: () => (validated = true),
        }).submit(cells),
      ).toMatchObject({ status: "refused" });
      expect(validated).toBe(stage !== "normalize");
      expect(checked).toEqual(
        stage === "swap" || stage === "version" ? [1, "1"] : [],
      );
      expect(swapped).toBe(false);
      expect(rows.get(1)?.note).toBe("Pending");
    }
  });

  it("preserves redo on a veto, cancellation of hung work and a checked no-op", async () => {
    const { begin, history, edit, rows } = setup();
    await edit(4);
    await history.undo();
    expect(await begin({ validate: () => false }).submit(cells)).toMatchObject({
      reason: "refused",
    });
    const lease = begin({ validate: () => new Promise(() => {}) });
    const pending = lease.submit(cells);
    expect(history.begin("edit", range)).toBeUndefined();
    lease.cancel();
    expect(await pending).toMatchObject({ reason: "cancelled" });
    rows.get(1)!.note = "Ready";
    let called = false;
    expect(
      await begin({ validate: () => (called = true) }).submit(cells),
    ).toMatchObject({ status: "noop" });
    expect(called).toBe(true);
    expect(history.getSnapshot().canRedo).toBe(true);
  });
});

it("checks publication by ID even when the target has left the report", async () => {
  const { history, rows, edit } = store();
  const column = createColumnHelper<Row>();
  const model = createLocalRowModel({
    rows: [...rows.values()],
    columns: [column.accessor("price", { type: "number" })] as const,
  });
  const bridge = history as typeof history & {
    ɵmatchesPublication(id: Id, snapshot: object): boolean;
  };
  const before = model.getState().snapshot;
  await edit(8);
  expect(bridge.ɵmatchesPublication(1, before)).toBe(false);
  model.setRows([...rows.values()]);
  await model.setQuery({
    filters: [{ columnId: "price", operator: "lt", value: 5 }],
    sort: [],
    rowGroups: [],
  }).finished;
  const filtered = model.getState().snapshot;
  expect(filtered.visibleDataRowCount).toBe(0);
  expect(bridge.ɵmatchesPublication(1, filtered)).toBe(true);
  expect(bridge.ɵmatchesPublication(9, filtered)).toBe(false);
  await history.undo();
  expect(bridge.ɵmatchesPublication(1, filtered)).toBe(false);
  model.setRows([...rows.values()]);
  const restored = model.getState().snapshot;
  expect(bridge.ɵmatchesPublication(1, restored)).toBe(true);
  history.dispose();
  expect(bridge.ɵmatchesPublication(1, restored)).toBe(false);
});
