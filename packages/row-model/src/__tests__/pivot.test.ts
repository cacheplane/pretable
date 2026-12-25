import { expect, test } from "vitest";

import {
  createLocalRowModel,
  createColumnHelper,
  type PretablePivotScopeSnapshot,
  type PretablePivotReport,
} from "../index";

interface Order {
  id: number;
  region: string;
  quarter: string;
  amount: number | null | undefined;
  status: string;
}

const h = createColumnHelper<Order>();
const columns = [
  h.accessor("region", { type: "text" }),
  h.accessor("quarter", { type: "text" }),
  h.accessor("amount", { type: "number" }),
  h.accessor("status", { type: "text" }),
] as const;
const orders: Order[] = [
  { id: 1, region: "West", quarter: "Q1", amount: 10, status: "Fulfilled" },
  { id: 2, region: "West", quarter: "Q2", amount: 20, status: "Fulfilled" },
  { id: 3, region: "West", quarter: "Q2", amount: 30, status: "Fulfilled" },
  { id: 4, region: "West", quarter: "Q2", amount: 40, status: "Fulfilled" },
  { id: 5, region: "East", quarter: "Q1", amount: 0, status: "Fulfilled" },
  { id: 6, region: "East", quarter: "Q2", amount: 900, status: "Cancelled" },
];
const config = {
  rows: "region",
  columns: "quarter",
  measure: { kind: "avg", field: "amount" },
} as const;
function scopeStore(overrides: Partial<PretablePivotScopeSnapshot> = {}) {
  let snapshot: PretablePivotScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "quarter", "amount"],
    detailFields: ["amount"],
    includeRowIds: true,
    ...overrides,
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    change(update: Partial<PretablePivotScopeSnapshot>, notify = true) {
      snapshot = {
        ...snapshot,
        generation: snapshot.generation + 1,
        ...update,
      };
      if (notify) for (const listener of listeners) listener();
    },
    listeners,
  };
}
function modelFor(rows: Order[] = orders) {
  const model = createLocalRowModel({
    rows,
    columns,
    query: {
      filters: [{ columnId: "status", operator: "equals", value: "Fulfilled" }],
      rowGroups: [{ columnId: "region" }],
      sort: [{ columnId: "amount", direction: "desc" }],
    },
  });
  model.collapseAll();
  return model;
}
test("reconciles each intersection and total independently in filtered source order despite collapse and sort", async () => {
  const model = modelFor();
  expect(model.createPivot).toBeTypeOf("function");
  const session = model.createPivot!(scopeStore());
  const report = ready(await session.build(config).finished);
  expect(report.lookup(null, null)).toMatchObject({
    matchCount: 5,
    contributorCount: 5,
    value: 20,
  });
  expect(report.lookup(report.rows[0]!.key, null)?.value).toBe(25);
  await reconcile(report, orders);
  session.dispose();
  model.dispose();
});
function ready<T extends { status: string }>(result: T) {
  expect(result.status).toBe("ready");
  return result as Extract<T, { status: "ready" }>;
}
async function reconcile(report: PretablePivotReport, source: Order[]) {
  const filtered = source.filter((o) => o.status === "Fulfilled");
  expect(report.rows.map((axis) => axis.value)).toEqual([
    ...new Set(filtered.map((o) => o.region)),
  ]);
  expect(report.columns.map((axis) => axis.value)).toEqual([
    ...new Set(filtered.map((o) => o.quarter)),
  ]);
  const addresses = new Set<string>();
  for (const row of [...report.rows, null])
    for (const col of [...report.columns, null]) {
      const matches = filtered.filter(
        (o) =>
          (!row || Object.is(o.region, row.value) || o.region === row.value) &&
          (!col || o.quarter === col.value),
      );
      const values = matches
        .map((o) => o.amount)
        .filter((v): v is number => typeof v === "number" && !Number.isNaN(v));
      const sum = values.reduce((a, b) => a + b, 0);
      const kind = report.config.measure.kind;
      const numeric = {
        avg: sum / values.length,
        sum,
        min: Math.min(...values),
        max: Math.max(...values),
      };
      const cell = report.lookup(row?.key ?? null, col?.key ?? null)!;
      expect(addresses.has(cell.address)).toBe(false);
      addresses.add(cell.address);
      expect(cell).toMatchObject({
        matchCount: matches.length,
        contributorCount: kind === "count" ? matches.length : values.length,
        value:
          kind === "count"
            ? matches.length || null
            : values.length
              ? numeric[kind]
              : null,
      });
      if (!matches.length) continue;
      const page = ready(
        await report.details(row?.key ?? null, col?.key ?? null).finished,
      );
      expect(page.records.map((record) => record.rowId)).toEqual(
        matches.map((o) => o.id),
      );
      expect(page.records.map((record) => record.values)).toEqual(
        matches.map((o) => ({ amount: o.amount })),
      );
      expect(page.records.map((record) => record.contributes)).toEqual(
        matches.map(
          (o) =>
            kind === "count" ||
            (typeof o.amount === "number" && !Number.isNaN(o.amount)),
        ),
      );
      page.close();
    }
}

test.each(["count", "sum", "avg", "min", "max"] as const)(
  "reconciles %s including missing values, NaN and opposing infinities",
  async (kind) => {
    const source = [
      ...orders,
      ...[null, undefined, NaN, Infinity, -Infinity].map((amount, i) => ({
        ...orders[1]!,
        id: i + 7,
        region: i === 1 ? "North" : "West",
        amount,
      })),
    ];
    const model = modelFor(source);
    const session = model.createPivot!(scopeStore());
    const report = ready(
      await session.build({
        ...config,
        measure: kind === "count" ? { kind } : { kind, field: "amount" },
      }).finished,
    );
    await reconcile(report, source);
    const page = ready(await report.details(null, null).finished);
    expect(page.records.slice(5).map((r) => r.reason)).toEqual(
      kind === "count"
        ? [null, null, null, null, null]
        : ["missing", "missing", "nan", null, null],
    );
    model.dispose();
  },
);

test("no matching rows generate no synthetic grand total", async () => {
  const model = modelFor([orders[5]!]);
  const report = ready(
    await model.createPivot!(scopeStore()).build(config).finished,
  );
  expect(report.rows).toEqual([]);
  expect(report.lookup(null, null)).toBeUndefined();
  expect((await report.details(null, null).finished).status).toBe(
    "unavailable",
  );
  model.dispose();
});

test("typed axes distinguish blank, whitespace, delimiter, scalar and literal total keys", async () => {
  const source = [
    null,
    undefined,
    "",
    " ",
    "Total",
    "x:14:a",
    "x",
    "x ",
    NaN,
    "NaN",
    "1",
    BigInt(1),
    true,
    1,
    -0,
    0,
  ].map((region, i) => ({
    ...orders[1]!,
    id: i + 1,
    region: region as string,
  }));
  const model = createLocalRowModel({ rows: source, columns });
  const session = model.createPivot!(scopeStore());
  const report = ready(await session.build(config).finished);
  expect(report.rows).toHaveLength(source.length - 1);
  expect(new Set(report.rows.map((r) => r.key)).size).toBe(report.rows.length);
  await reconcile(report, source);
  expect(Object.isFrozen(report.rows)).toBe(true);
  expect(Object.isFrozen(report.lookup(null, null))).toBe(true);
  expect(Object.isFrozen(report.config.measure)).toBe(true);
  model.setRows([{ ...orders[0]!, region: {} as string }]);
  expect(await session.build(config).finished).toMatchObject({
    reason: "unsupported-value",
  });
  model.dispose();
});

function many(count: number, ncols = 1) {
  return Array.from({ length: count }, (_, i) => ({
    ...orders[0]!,
    id: i,
    region: String(Math.floor(i / ncols)),
    quarter: String(i % ncols),
  }));
}
test("a single continuation pages in both directions and expires on close", async () => {
  const model = createLocalRowModel({ rows: many(201), columns });
  const session = model.createPivot!(scopeStore());
  const report = ready(await session.build(config).finished);
  for (const size of [99, 100]) {
    const page = ready(await report.details(null, null, size).finished);
    expect(page.records).toHaveLength(size);
    expect(page.previous).toBeUndefined();
  }
  expect((await report.details(null, null, 101).finished).status).toBe("error");
  const first = ready(await report.details(null, null).finished);
  const next = first.next!;
  const second = ready(await next().finished);
  expect(first.records).toEqual([]);
  expect((await next().finished).status).toBe("stale");
  expect(second.records[0]!.rowId).toBe(100);
  const third = ready(await second.next!().finished);
  expect(third.records.map((o) => o.rowId)).toEqual([200]);
  expect(third.next).toBeUndefined();
  const back = ready(await third.previous!().finished);
  expect(back.start).toBe(100);
  expect(back.records[99]!.rowId).toBe(199);
  const pending = back.previous!();
  back.close();
  expect((await pending.finished).status).toBe("cancelled");
  expect(back.valid).toBe(false);
  model.dispose();
});

test("invalid or unauthorized inputs and manual authority cannot start a scan", async () => {
  for (const invalid of [
    { canInspect: false },
    { coverage: "partial" as const },
    { generation: -1 },
    { detailFields: [] },
    { detailFields: ["unknown"] },
    { sourceId: "" },
  ]) {
    const model = modelFor();
    expect(
      (await model.createPivot!(scopeStore(invalid)).build(config).finished)
        .status,
    ).toBe("unavailable");
    model.dispose();
  }
  for (const manual of [
    { ɵfilterAuthority: "external" as const },
    { ɵsortAuthority: "external" as const },
  ]) {
    const model = createLocalRowModel({ rows: orders, columns, ...manual });
    expect(
      (await model.createPivot!(scopeStore()).build(config).finished).status,
    ).toBe("unavailable");
    model.dispose();
  }
  const model = modelFor();
  const session = model.createPivot!(scopeStore({ includeRowIds: false }));
  for (const request of [
    { ...config, rows: "status" },
    { ...config, columns: "region" },
    { ...config, measure: { kind: "min" as const, field: "region" } },
  ]) {
    expect(await session.build(request).finished).toMatchObject({
      reason: "invalid-config",
    });
  }
  const report = ready(await session.build(config).finished);
  expect(
    ready(await report.details(null, null).finished).records[0],
  ).not.toHaveProperty("rowId");
  model.dispose();
});

test("revocation invalidates handles, pages and in-flight scans, even without a notification", async () => {
  const model = modelFor();
  const scope = scopeStore();
  const session = model.createPivot!(scope);
  expect(scope.listeners.size).toBe(1);
  const report = ready(await session.build(config).finished);
  const page = ready(await report.details(null, null, 1).finished);
  const next = page.next!;
  scope.change({ detailFields: [] }, false);
  expect(page.records).toEqual([]);
  expect(report.rows).toEqual([]);
  expect(report.lookup(null, null)).toBeUndefined();
  expect((await next().finished).status).toBe("stale");
  scope.change({ detailFields: ["region"] });
  const restored = ready(await session.build(config).finished);
  const pending = restored.details(null, null);
  const build = session.build(config);
  scope.change({ coverage: "partial" });
  expect((await pending.finished).status).toBe("stale");
  expect((await build.finished).status).toBe("stale");
  expect(restored.valid).toBe(false);
  scope.change({ generation: 1, coverage: "complete" });
  expect((await session.build(config).finished).status).toBe("unavailable");
  session.dispose();
  expect(scope.listeners.size).toBe(0);
  model.dispose();
});

test("cancel, replacement, model mutation and disposal invalidate only the affected handles", async () => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore());
  const first = session.build(config);
  const second = session.build(config);
  expect((await first.finished).status).toBe("cancelled");
  const original = ready(await second.finished);
  const abandoned = session.build(config);
  abandoned.cancel();
  expect((await abandoned.finished).status).toBe("cancelled");
  expect(original.valid).toBe(true);
  const replacement = ready(
    await session.build({ ...config, measure: { kind: "count" } }).finished,
  );
  expect(original.valid).toBe(false);
  const pending = replacement.details(null, null);
  const build = session.build(config);
  model.setRows(orders.slice(1));
  expect((await build.finished).status).toBe("stale");
  expect((await pending.finished).status).toBe("stale");
  expect(replacement.valid).toBe(false);
  const updated = ready(await session.build(config).finished);
  expect(updated.lookup(null, null)?.matchCount).toBe(4);
  const disposed = updated.details(null, null);
  model.dispose();
  expect((await disposed.finished).status).toBe("stale");
  expect(updated.valid).toBe(false);
});

test("checks generated column limit atomically", async () => {
  const model = createLocalRowModel({ rows: many(101, 101), columns });
  const session = model.createPivot!(scopeStore());
  const report = ready(
    await session.build({ ...config, rows: "quarter", columns: "region" })
      .finished,
  );
  expect(await session.build(config).finished).toMatchObject({
    reason: "columns",
  });
  expect(report.valid).toBe(true);
  for (const n of [99, 100]) {
    model.setRows(many(n, n));
    expect(ready(await session.build(config).finished).columns.length).toBe(n);
  }
  model.dispose();
});
test("counts only populated pairs even when no amount contributes", async () => {
  for (const n of [49999, 50000, 50001]) {
    const model = createLocalRowModel({
      rows: many(n, 100).map((o) => ({ ...o, amount: null })),
      columns,
    });
    const result =
      await model.createPivot!(scopeStore()).build(config).finished;
    if (n <= 50000)
      expect(ready(result).lookup(null, null)).toMatchObject({
        matchCount: n,
        contributorCount: 0,
      });
    else expect(result).toMatchObject({ reason: "pairs" });
    model.dispose();
  }
}, 30000);

test("accessor reentry cannot publish a result or expose raw exceptions", async () => {
  let onRead = () => {};
  const cols = [
    {
      ...columns[0],
      accessor: (row: Order) => {
        onRead();
        return row.region;
      },
    },
    columns[1],
    columns[2],
    columns[3],
  ] as const;
  const model = createLocalRowModel({ rows: orders, columns: cols });
  const scope = scopeStore();
  const session = model.createPivot!(scope);
  onRead = () => {
    throw new Error("private value");
  };
  expect(await session.build(config).finished).toEqual({
    status: "error",
    reason: "accessor",
  });
  onRead = () => scope.change({ canInspect: false });
  expect((await session.build(config).finished).status).toBe("stale");
  model.dispose();
});

test("shares the 32 MiB budget across current, candidate and detail storage", async () => {
  const { PivotBudget } = await import("../pivot-projection");
  const pool = new PivotBudget();
  const active = new PivotBudget(pool);
  const candidate = new PivotBudget(pool);
  active.reserve(32 * 1024 * 1024 - 1);
  candidate.reserve(1);
  expect(() => candidate.reserve(1)).toThrow("memory");
  active.close();
  candidate.reserve(32 * 1024 * 1024 - 1);
  candidate.close();

  const region = "x".repeat(4 * 1024 * 1024);
  const model = createLocalRowModel({
    rows: [
      { ...orders[0]!, region },
      { ...orders[1]!, region },
    ],
    columns,
  });
  const session = model.createPivot!(scopeStore({ detailFields: ["region"] }));
  const first = ready(await session.build(config).finished);
  expect(await session.build(config).finished).toMatchObject({
    reason: "memory",
  });
  expect(await first.details(null, null).finished).toMatchObject({
    reason: "memory",
  });
  expect(first.valid).toBe(true);
  model.setRows([{ ...orders[0]!, region: region + region }]);
  expect(await session.build(config).finished).toMatchObject({
    reason: "memory",
  });
  model.dispose();
});

test("cancellation releases every scheduled continuation even if the scheduler ignores it", async () => {
  const queue: (() => void)[] = [];
  let reads = 0;
  const model = createLocalRowModel({
    rows: orders,
    columns,
    derivations: [
      {
        ...columns[0],
        accessor: (o: Order) => {
          reads++;
          return o.region;
        },
      },
      columns[1],
      columns[2],
      columns[3],
    ],
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(task) {
        queue.push(task);
        return () => {
          throw new Error("advisory");
        };
      },
    },
  });
  const session = model.createPivot!(scopeStore());
  reads = 0;
  for (let step = 0; step < 20; step++) {
    const request = session.build(config);
    expect(reads).toBe(step);
    queue.shift()!();
    expect(reads).toBe(step + 1);
    request.cancel();
    queue.shift()!();
    expect((await request.finished).status).toBe("cancelled");
  }
  model.dispose();
});

test("unreadable scope fails closed and handles cannot switch to a new owner", async () => {
  const model = modelFor();
  const scope = scopeStore();
  let throwing = false;
  const first = model.createPivot!({
    ...scope,
    getSnapshot() {
      if (throwing) throw new Error("private scope");
      return scope.getSnapshot();
    },
  });
  const report = ready(await first.build(config).finished);
  const page = ready(await report.details(null, null).finished);
  throwing = true;
  expect(report.config.rows).toBe("");
  expect(page.records).toEqual([]);
  expect(report.valid).toBe(false);
  expect((await first.build(config).finished).status).toBe("unavailable");
  const second = model.createPivot!(scopeStore());
  expect(scope.listeners.size).toBe(0);
  expect((await first.build(config).finished).status).toBe("unavailable");
  const fresh = ready(await second.build(config).finished);
  expect(fresh.valid).toBe(true);
  model.dispose();
});

test("a changed scope snapshot cannot publish permission after synchronous callback reentry", async () => {
  const model = modelFor();
  const scope = scopeStore();
  const session = model.createPivot!(scope);
  const report = ready(await session.build(config).finished);
  const page = ready(await report.details(null, null).finished);
  scope.change({ detailFields: ["region"] });
  expect(page.records).toEqual([]);
  expect((await report.details(null, null).finished).status).toBe("stale");
  const changed = ready(await session.build(config).finished);
  expect(
    ready(await changed.details(null, null).finished).records[0]!.values,
  ).toEqual({ region: "West" });
  model.dispose();
});

// Run with vitest run pivot --pool=forks --execArgv=--expose-gc.
test.runIf(!!global.gc)(
  "disposal breaks model, scope and session retention in both directions",
  async () => {
    async function retained(keep: "model" | "session" | "handles") {
      const model = modelFor();
      const scope = scopeStore();
      const session = model.createPivot!(scope);
      const request = session.build(config);
      const report = ready(await request.finished);
      const page = ready(await report.details(null, null).finished);
      session.dispose();
      return {
        keep:
          keep === "model"
            ? model
            : keep === "session"
              ? session
              : [request, report, page],
        weak: new WeakRef<object>(keep === "model" ? scope : model),
      };
    }
    const refs = await Promise.all([
      retained("model"),
      retained("session"),
      retained("handles"),
    ]);
    for (let i = 0; i < 6; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      global.gc!();
    }
    expect(refs.map((item) => !!item.weak.deref())).toEqual([
      false,
      false,
      false,
    ]);
  },
);

test("a fresh helper reader under an active filter preserves the report until the accessor is overridden", async () => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore());
  const report = ready(await session.build(config).finished);
  const page = ready(await report.details(null, null).finished);
  const renamed = createColumnHelper<Order>().accessor("status", {
    type: "text",
    header: "Order state",
  });
  await model.setDerivations([columns[0], columns[1], columns[2], renamed])
    .finished;
  expect(report.valid).toBe(true);
  expect(page.valid).toBe(true);
  const overridden = { ...renamed, accessor: () => "Cancelled" };
  await model.setDerivations([columns[0], columns[1], columns[2], overridden])
    .finished;
  expect(report.valid).toBe(false);
  expect(page.records).toEqual([]);
  expect(ready(await session.build(config).finished).rows).toEqual([]);
  model.dispose();
});

test("accessor-only derivation changes invalidate pivots even when the table reuses its query plan", async () => {
  const model = createLocalRowModel({ rows: orders, columns });
  const session = model.createPivot!(scopeStore());
  const first = ready(await session.build(config).finished);
  const page = ready(await first.details(null, null).finished);
  await model.setDerivations(
    columns.map((c) => ({ ...c })) as unknown as typeof columns,
  ).finished;
  expect(first.valid).toBe(true);
  expect(page.valid).toBe(true);
  const field = { ...columns[2], accessor: (row: Order) => row.amount! + 1 };
  await model.setDerivations([columns[0], columns[1], field, columns[3]])
    .finished;
  expect(first.valid).toBe(false);
  expect(page.records).toEqual([]);
  const second = ready(await session.build(config).finished);
  expect(second.lookup(second.rows[0]!.key, null)?.value).toBe(26);
  expect(
    ready(await second.details(null, null).finished).records[0]!.values,
  ).toEqual({ amount: 11 });
  model.dispose();
});

test("a synchronously rebuilt, newly authorized report survives the same generation's notification", async () => {
  const model = modelFor();
  const scope = scopeStore();
  let rebuilt: ReturnType<typeof session.build> | undefined;
  scope.subscribe(() => {
    rebuilt = session.build(config);
  });
  const session = model.createPivot!(scope);
  const first = ready(await session.build(config).finished);
  scope.change({ sourceId: "new" });
  expect(first.valid).toBe(false);
  expect(ready(await rebuilt!.finished).valid).toBe(true);
  model.dispose();
});

test("an edit across axes removes the last match and a refilter expires detail continuations before observers", async () => {
  const model = createLocalRowModel({ rows: orders, columns });
  const session = model.createPivot!(scopeStore());
  const report = ready(await session.build(config).finished);
  const west = report.rows[0]!.key;
  const q1 = report.columns[0]!.key;
  const original = report.lookup(west, q1)!;
  const page = ready(await report.details(west, q1).finished);
  const observations: boolean[] = [];
  const unsubscribe = model.subscribe(() =>
    observations.push(report.valid || page.valid),
  );
  model.applyTransaction({
    update: [{ id: 1, changes: { region: "East", quarter: "Q2" } }],
  });
  unsubscribe();
  expect(observations).toEqual([false]);
  const moved = ready(await session.build(config).finished);
  expect(moved.lookup(west, q1)).toMatchObject({
    address: original.address,
    matchCount: 0,
    value: null,
  });
  expect((await moved.details(west, q1).finished).status).toBe("unavailable");
  const details = ready(await moved.details(null, null, 1).finished);
  const more = details.next!;
  const pending = more();
  await model.setQuery({
    filters: [{ columnId: "status", operator: "equals", value: "Cancelled" }],
    rowGroups: [],
    sort: [],
  }).finished;
  expect((await pending.finished).status).toBe("stale");
  expect((await more().finished).status).toBe("stale");
  const filtered = ready(await session.build(config).finished);
  expect(filtered.lookup(null, null)).toMatchObject({
    matchCount: 1,
    value: 900,
  });
  model.dispose();
});

test("numeric measures preserve cancellation-sensitive sums and ignore non-numeric values", async () => {
  const rows = [2 ** 54, 1, -(2 ** 54), "x" as unknown as number].map(
    (amount, i) => ({ ...orders[0]!, id: i, amount }),
  );
  const model = createLocalRowModel({ rows, columns });
  const session = model.createPivot!(scopeStore());
  for (const kind of ["sum", "avg"] as const) {
    const report = ready(
      await session.build({ ...config, measure: { kind, field: "amount" } })
        .finished,
    );
    expect(report.lookup(null, null)).toMatchObject({
      value: kind === "sum" ? 1 : 1 / 3,
      contributorCount: 3,
      matchCount: 4,
    });
    const page = ready(await report.details(null, null).finished);
    expect(page.records[3]?.reason).toBe("non-numeric");
  }
  model.dispose();
});

test("a synchronous scheduler cannot move scans into a caller's render or navigation stack", async () => {
  let reads = 0;
  const model = createLocalRowModel({
    rows: orders,
    columns,
    derivations: [
      {
        ...columns[0],
        accessor: (row: Order) => {
          reads++;
          return row.region;
        },
      },
      columns[1],
      columns[2],
      columns[3],
    ],
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(task) {
        task();
        return () => {};
      },
    },
  });
  const session = model.createPivot!(scopeStore());
  reads = 0;
  const request = session.build(config);
  expect(reads).toBe(0);
  const report = ready(await request.finished);
  const previous = reads;
  const detail = report.details(report.rows[0]!.key, null);
  expect(reads).toBe(previous);
  expect(ready(await detail.finished).records).toHaveLength(4);
  model.dispose();
});

test("detail cleanup can cancel a replacement without retiring the valid report", async () => {
  const queue: (() => void)[] = [];
  let onCancel = () => {};
  const model = createLocalRowModel({
    rows: orders,
    columns,
    transitionClock: () => 0,
    transitionScheduler: {
      schedule(task) {
        queue.push(task);
        return () => onCancel();
      },
    },
  });
  const session = model.createPivot!(scopeStore());
  const initial = session.build(config);
  queue.shift()!();
  const first = ready(await initial.finished);
  const total = first.lookup(null, null);
  const details = first.details(null, null);
  const replacement = session.build({ ...config, measure: { kind: "count" } });
  onCancel = () => replacement.cancel();
  queue.pop()!();
  expect((await replacement.finished).status).toBe("cancelled");
  expect((await details.finished).status).toBe("stale");
  expect(first.valid).toBe(true);
  expect(first.lookup(null, null)).toEqual(total);
  queue.shift()!();
  const retry = session.build(config);
  queue.shift()!();
  expect(ready(await retry.finished).valid).toBe(true);
  expect(first.valid).toBe(false);
  model.dispose();
});

test.each([1, -1])(
  "bounds bigint conversion on axes and detail fields before formatting (sign %i)",
  async (sign) => {
    const limit = BigInt(10) ** BigInt(4096);
    const boundary = BigInt(sign) * (limit - BigInt(1));
    const oversized = BigInt(sign) * limit;
    const row = (region: bigint) => ({
      ...orders[0]!,
      region: region as unknown as string,
    });
    const model = createLocalRowModel({ rows: [row(boundary)], columns });
    const session = model.createPivot!(
      scopeStore({ detailFields: ["region"] }),
    );
    const report = ready(await session.build(config).finished);
    expect(report.rows[0]!.value).toBe(boundary);
    expect(
      ready(await report.details(report.rows[0]!.key, null).finished).records[0]
        ?.values.region,
    ).toBe(boundary);
    model.setRows([row(oversized)]);
    expect(await session.build(config).finished).toMatchObject({
      reason: "memory",
    });
    const detailOnly = ready(
      await session.build({
        ...config,
        rows: "amount",
        measure: { kind: "count" },
      }).finished,
    );
    expect(await detailOnly.details(null, null).finished).toMatchObject({
      reason: "memory",
    });
    model.dispose();
  },
);

test.each(["notification", "read", "reentry"] as const)(
  "retains the highest scope generation observed by %s before a fresh build",
  async (mode) => {
    const model = modelFor();
    const scope = scopeStore({ generation: 2 });
    let reenter = false;
    const session = model.createPivot!({
      ...scope,
      getSnapshot() {
        const snapshot = scope.getSnapshot();
        if (reenter) {
          reenter = false;
          scope.change({ generation: 5, canInspect: false });
        }
        return snapshot;
      },
    });
    const first = ready(await session.build(config).finished);
    if (mode === "reentry") reenter = true;
    else
      scope.change(
        { generation: 5, canInspect: false },
        mode === "notification",
      );
    expect(first.valid).toBe(false);
    await Promise.resolve();
    for (const generation of [4, 5]) {
      scope.change({ generation, canInspect: true });
      expect((await session.build(config).finished).status).toBe("unavailable");
    }
    scope.change({ generation: 6, canInspect: true });
    const recovered = ready(await session.build(config).finished);
    expect(recovered.valid).toBe(true);
    scope.change({ generation: 6, canInspect: true });
    expect(recovered.valid).toBe(false);
    expect((await session.build(config).finished).status).toBe("unavailable");
    model.dispose();
  },
);

test.each([
  { name: "sparse", ids: new Array<string>(1) },
  { name: "duplicated", ids: ["amount", "amount"] },
  { name: "non-string", ids: [null as unknown as string] },
])("rejects a $name detail allowlist before scheduling", async ({ ids }) => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore({ detailFields: ids }));
  expect((await session.build(config).finished).status).toBe("unavailable");
  model.dispose();
});

test("a wide detail record yields between field accessors", async () => {
  const queue: (() => void)[] = [];
  let reads = 0;
  const extra = Array.from({ length: 200 }, (_, i) => ({
    ...columns[0],
    id: "extra" + i,
    accessor: (order: Order) => {
      reads++;
      return order.region;
    },
  }));
  const model = createLocalRowModel({
    rows: [orders[0]!],
    columns: [...columns, ...extra] as const,
    transitionScheduler: {
      schedule(task) {
        queue.push(task);
        return () => {};
      },
    },
    transitionMaxUnitsPerSlice: 1,
  });
  const session = model.createPivot!(
    scopeStore({ detailFields: extra.map((field) => field.id) }),
  );
  const build = session.build(config);
  while (queue.length) queue.shift()!();
  const report = ready(await build.finished);
  reads = 0;
  const details = report.details(null, null);
  queue.shift()!();
  expect(reads).toBeLessThan(extra.length);
  while (queue.length) queue.shift()!();
  const page = ready(await details.finished);
  expect(Object.keys(page.records[0]!.values)).toEqual(
    extra.map((field) => field.id),
  );
  expect(reads).toBe(extra.length);
  model.dispose();
});

test("reports local authority without starting a pivot session", () => {
  const model = modelFor();
  expect(model.canPivot?.()).toBe(true);
  model.dispose();
  expect(model.canPivot?.()).toBe(false);
  const manual = createLocalRowModel({
    rows: orders,
    columns,
    ɵsortAuthority: "external",
  });
  expect(manual.canPivot?.()).toBe(false);
  manual.dispose();
});

const count = { kind: "count" } as const;
const sum = { kind: "sum", field: "amount" } as const;
const comparison = {
  rows: config.rows,
  columns: config.columns,
  measures: [count, config.measure],
} as const;

test("compares weighted margins with count and preserves single-measure addresses across reorder", async () => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore());
  const single = ready(await session.build(config).finished);
  const west = single.rows[0]!.key;
  const average = single.lookup(west, null);
  expect(average).toMatchObject({
    address:
      "R6:regionC7:quarterM3:avgF6:amountK" + west.length + ":" + west + "T",
    value: 25,
  });
  const report = ready(await session.buildMulti(comparison).finished);
  const [ordersKey, averageKey] = report.measures.map((m) => m.key);
  expect(report.lookup(west, null, averageKey)).toEqual(average);
  expect(report.lookup(west, null, ordersKey)?.value).toBe(4);
  expect(report.lookup(west, null, "unknown")).toBeUndefined();
  expect(await report.details(null, null, "unknown").finished).toMatchObject({
    status: "unavailable",
  });
  const reordered = ready(
    await session.buildMulti({
      ...comparison,
      measures: [config.measure, count, sum],
    }).finished,
  );
  expect(reordered.measures.map((m) => m.key)).toEqual([
    averageKey,
    ordersKey,
    expect.any(String),
  ]);
  expect(reordered.lookup(west, null, averageKey)).toEqual(average);
  expect(report.valid).toBe(false);
  expect(report.measures).toEqual([]);
  model.dispose();
});

test("one scan reconciles every typed intersection and margin with independent reductions and single reports", async () => {
  const rows = [
    ...orders,
    ...[
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      "x" as unknown as number,
    ].map((amount, i) => ({
      ...orders[1]!,
      id: i + 7,
      amount,
      region: [1, "1", "Total", "Total", "Total", null][i] as string,
    })),
  ];
  const id = h.accessor("id", { type: "number" });
  let rowReads = 0,
    columnReads = 0,
    amountReads = 0;
  const model = createLocalRowModel({
    rows,
    columns: [...columns, id] as const,
    derivations: [
      {
        ...columns[0],
        accessor: (order: Order) => {
          rowReads++;
          return order.region;
        },
      },
      {
        ...columns[1],
        accessor: (order: Order) => {
          columnReads++;
          return order.quarter;
        },
      },
      {
        ...columns[2],
        accessor: (order: Order) => {
          amountReads++;
          return order.amount;
        },
      },
      columns[3],
      id,
    ],
    query: {
      filters: [{ columnId: "status", operator: "equals", value: "Fulfilled" }],
      rowGroups: [],
      sort: [],
    },
  });
  const session = model.createPivot!(
    scopeStore({
      pivotFields: ["region", "quarter", "amount", "id"],
      includeRowIds: false,
      detailFields: ["quarter"],
    }),
  );
  const other = { kind: "max", field: "id" } as const;
  const input = {
    ...comparison,
    measures: [count, sum, config.measure, other],
  } as const;
  const filtered = rows.filter((o) => o.status === "Fulfilled");
  rowReads = columnReads = amountReads = 0;
  const report = ready(await session.buildMulti(input).finished);
  expect([rowReads, columnReads, amountReads]).toEqual(
    Array(3).fill(filtered.length),
  );
  expect(report.rows).toHaveLength(new Set(filtered.map((o) => o.region)).size);
  expect(report.config).toEqual(input);
  expect(Object.isFrozen(report.config.measures)).toBe(true);
  expect(Object.isFrozen(report.measures)).toBe(true);
  const addresses = new Set<string>();
  const comparisons = report.measures.map((measure) => {
    expect(Object.isFrozen(measure)).toBe(true);
    const cells = [];
    for (const r of [...report.rows, null]) {
      for (const c of [...report.columns, null]) {
        const matches = filtered.filter(
          (o) => (!r || r.value === o.region) && (!c || c.value === o.quarter),
        );
        const numbers = matches
          .map((o) => o.amount)
          .filter(
            (v): v is number => typeof v === "number" && !Number.isNaN(v),
          );
        const total = numbers.reduce((sum, n) => sum + n, 0);
        const row = r?.key ?? null,
          col = c?.key ?? null;
        const cell = report.lookup(row, col, measure.key)!;
        expect(addresses.has(cell.address)).toBe(false);
        addresses.add(cell.address);
        const contributors =
          measure.kind === "sum" || measure.kind === "avg"
            ? numbers.length
            : matches.length;
        expect(cell).toMatchObject({
          matchCount: matches.length,
          contributorCount: contributors,
          value: !contributors
            ? null
            : measure.kind === "max"
              ? Math.max(...matches.map((o) => o.id))
              : measure.kind === "count"
                ? contributors
                : measure.kind === "sum"
                  ? total
                  : total / contributors,
        });
        cells.push({ row, col, cell });
      }
    }
    return { measure, cells };
  });
  const details = ready(
    await report.details(null, null, report.measures[3]!.key).finished,
  );
  expect(details.records[0]).toEqual({
    values: { quarter: "Q1" },
    contributes: true,
    reason: null,
  });
  for (const { measure, cells } of comparisons) {
    const single = ready(await session.build({ ...config, measure }).finished);
    for (const { row, col, cell } of cells)
      expect(single.lookup(row, col)).toEqual(cell);
  }
  model.setRows([orders[5]!]);
  const empty = ready(await session.buildMulti(input).finished);
  for (const { key } of empty.measures)
    expect(empty.lookup(null, null, key)).toBeUndefined();
  model.dispose();
});

test("detail pages follow the selected measure and expire on replacement or permission loss", async () => {
  const rows = many(201).map((o, i) => ({
    ...o,
    amount: i === 0 ? null : i === 100 ? NaN : 0,
  }));
  const model = createLocalRowModel({ rows, columns });
  const scope = scopeStore();
  const session = model.createPivot!(scope);
  const report = ready(await session.buildMulti(comparison).finished);
  const [all, avg] = report.measures;
  const first = ready(await report.details(null, null, avg!.key, 100).finished);
  expect(first.records).toHaveLength(100);
  expect(first.records[0]?.reason).toBe("missing");
  const next = ready(await first.next!().finished);
  expect(next.records[0]?.reason).toBe("nan");
  const previous = ready(await next.previous!().finished);
  expect(previous.records[0]?.reason).toBe("missing");
  expect(
    await report.details(null, null, all!.key, 101).finished,
  ).toMatchObject({ reason: "invalid-config" });
  const page = ready(await report.details(null, null, all!.key).finished);
  expect(previous.valid).toBe(false);
  expect(page.records[0]?.contributes).toBe(true);
  const more = page.next!;
  const candidate = session.buildMulti(comparison);
  scope.change({ pivotFields: ["region", "quarter"] });
  expect(report.valid).toBe(false);
  expect(report.measures).toEqual([]);
  expect(report.config.rows).toBe("");
  expect(page.records).toEqual([]);
  expect((await more().finished).status).toBe("stale");
  expect((await candidate.finished).status).toBe("stale");
  expect(await session.buildMulti(comparison).finished).toMatchObject({
    reason: "invalid-config",
  });
  model.dispose();
});

test("both build methods share supersession, cancellation and atomic invalid-config failures", async () => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore());
  const one = session.build(config);
  const two = session.buildMulti(comparison);
  const three = session.build(config);
  expect((await one.finished).status).toBe("cancelled");
  expect((await two.finished).status).toBe("cancelled");
  const single = ready(await three.finished);
  const initial = ready(await single.details(null, null, 2).finished);
  const cancelled = session.buildMulti(comparison);
  cancelled.cancel();
  expect((await cancelled.finished).status).toBe("cancelled");
  expect(initial.valid).toBe(true);
  const report = ready(await session.buildMulti(comparison).finished);
  expect(initial.valid).toBe(false);
  const page = ready(
    await report.details(null, null, report.measures[0]!.key).finished,
  );
  for (const measures of [
    [],
    [count],
    [count, count],
    [sum, sum],
    [
      count,
      sum,
      config.measure,
      { kind: "max", field: "amount" },
      { kind: "min", field: "amount" },
    ],
    [count, { kind: "sum", field: "region" }],
    [count, { kind: "median", field: "amount" }],
    [count, { kind: "sum", field: "unknown" }],
    new Array(2),
  ]) {
    expect(
      await session.buildMulti({
        ...comparison,
        measures,
      } as unknown as typeof comparison).finished,
    ).toMatchObject({ reason: "invalid-config" });
  }
  expect(report.valid).toBe(true);
  expect(page.valid).toBe(true);
  model.setRows(orders.slice(1));
  expect(page.valid).toBe(false);
  expect(report.valid).toBe(false);
  model.dispose();
});

test("generated data leaves and populated measure intersections exclude margins", async () => {
  const input = {
    ...comparison,
    measures: [count, sum, config.measure, { kind: "min", field: "amount" }],
  } as const;
  const model = createLocalRowModel({ rows: many(25, 25), columns });
  const session = model.createPivot!(scopeStore());
  const atLimit = ready(await session.buildMulti(input).finished);
  expect(atLimit.columns).toHaveLength(25);
  for (const { key } of atLimit.measures)
    expect(atLimit.lookup(null, null, key)?.matchCount).toBe(25);
  model.setRows(many(26, 26));
  const retained = ready(await session.buildMulti(comparison).finished);
  expect(await session.buildMulti(input).finished).toMatchObject({
    reason: "columns",
  });
  expect(retained.valid).toBe(true);
  for (const n of [12500, 12501]) {
    model.setRows(many(n, 25).map((o) => ({ ...o, amount: null })));
    const result = await session.buildMulti(input).finished;
    if (n === 12500) {
      const report = ready(result);
      expect(report.lookup(null, null, report.measures[1]!.key)).toMatchObject({
        matchCount: n,
        contributorCount: 0,
        value: null,
      });
    } else expect(result).toMatchObject({ reason: "pairs" });
  }
  model.dispose();
}, 30000);

test("multi-measure accumulators share the 32 MiB pool with current results", async () => {
  const rows = many(25000, 50);
  const model = createLocalRowModel({ rows, columns });
  const session = model.createPivot!(scopeStore());
  const input = { ...comparison, measures: [sum, config.measure] } as const;
  const current = ready(await session.buildMulti(input).finished);
  expect(await session.buildMulti(input).finished).toMatchObject({
    reason: "memory",
  });
  expect(current.valid).toBe(true);
  model.dispose();
}, 30000);

test("measure validation cannot shrink the comparison during normalization", async () => {
  const model = modelFor();
  const session = model.createPivot!(scopeStore());
  const measures: [typeof count, typeof sum] = [count, sum];
  Object.defineProperty(measures, 0, {
    get() {
      measures.pop();
      return count;
    },
  });
  expect(
    await session.buildMulti({ ...comparison, measures }).finished,
  ).toMatchObject({ reason: "invalid-config" });
  model.dispose();
});

test.each([1, 2])(
  "rejects excess columns before reading numeric accessors (measure count %i)",
  async (width) => {
    const max = 100 / width;
    let reads = 0;
    const model = createLocalRowModel({
      rows: many(max + 1, max + 1),
      columns,
      derivations: [
        columns[0],
        columns[1],
        {
          ...columns[2],
          accessor: (order: Order) => {
            reads++;
            if (order.id === max)
              throw new Error("should not read this record");
            return order.amount;
          },
        },
        columns[3],
      ],
    });
    const session = model.createPivot!(scopeStore());
    reads = 0;
    const request =
      width === 1 ? session.build(config) : session.buildMulti(comparison);
    expect(await request.finished).toMatchObject({ reason: "columns" });
    expect(reads).toBe(max);
    model.dispose();
  },
);

test("reuses a numeric axis for measures without admitting blank or NaN axis values", async () => {
  let reads = 0;
  const rows = [0, null, NaN, 1, 1].map((amount, id) => ({
    ...orders[0]!,
    id,
    amount,
  }));
  const model = createLocalRowModel({
    rows,
    columns,
    derivations: [
      columns[0],
      columns[1],
      {
        ...columns[2],
        accessor: (order: Order) => {
          reads++;
          return order.amount;
        },
      },
      columns[3],
    ],
  });
  const session = model.createPivot!(scopeStore());
  reads = 0;
  const report = ready(
    await session.buildMulti({
      ...comparison,
      rows: "amount",
      measures: [sum, config.measure],
    }).finished,
  );
  expect(reads).toBe(rows.length);
  expect(report.lookup(null, null, report.measures[0]!.key)).toMatchObject({
    matchCount: 5,
    contributorCount: 3,
    value: 2,
  });
  expect(report.lookup(null, null, report.measures[1]!.key)?.value).toBe(2 / 3);
  model.dispose();
});
