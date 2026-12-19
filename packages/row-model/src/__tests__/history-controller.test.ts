import { describe, expect, it } from "vitest";
import {
  createRowsHistory,
  type PretableRowsHistoryOptions,
  type PretableHistoryProposal,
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
  const history = createRowsHistory<Row, Id>({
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
  });
  const edit = (price: number, id: Id = 1) => {
    const lease = history.begin("edit")!;
    lease.capture(id);
    return lease.submit([cell(id, price)]);
  };
  return { rows, history, writes, edit };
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
