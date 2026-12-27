import { expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  ɵsetLocalRowModelQuickFilter,
} from "../index";

type Order = { id: number; quarter: string; amount: number | null };
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("id", { type: "number", aggregate: "count" }),
  helper.accessor("quarter", { type: "text" }),
  helper.accessor("amount", { type: "number", aggregate: "sum" }),
] as const;
const rows = [100, 20, 20, 20, null].map((amount, index) => ({
  id: index + 1,
  quarter: index ? "Q2" : "Q1",
  amount,
}));
const quickFilter = {
  coverage: "complete",
  generation: 0,
  columns: [
    { id: "quarter", source: "display" },
    { id: "amount", source: "display" },
  ],
} as const;
const presentation = () => ({
  scope: {},
  locale: "en-US",
  columns: [
    {
      id: "quarter",
      accessor: columns[1].accessor,
      read: vi.fn((row: Order) => row.quarter),
    },
    {
      id: "amount",
      accessor: columns[2].accessor,
      read: vi.fn((row: Order) =>
        row.amount == null ? null : "$" + row.amount,
      ),
    },
  ],
});
const options = { rows, columns, quickFilter, transitionClock: () => 0 };
const empty = { filters: [], rowGroups: [], sort: [] } as const;
const query = { ...empty, quickFilterText: "Q2 $20" };

test("one membership drives data, collapsed groups and both summary scopes", async () => {
  const model = createLocalRowModel(options);
  model.ɵquickFilter?.bind({}, presentation());
  await model.setQuery(query).finished;
  const flat = model.getState().snapshot;
  expect(
    flat.range(0, 5).map((row) => row.kind === "data" && row.rowId),
  ).toEqual([2, 3, 4]);
  expect(flat.matchingRowCount).toBe(3);
  model.acquireSummaryScopes!(["filtered", "all"]);
  await model.setQuery({ ...query, rowGroups: [{ columnId: "quarter" }] })
    .finished;
  model.collapseAll();
  const grouped = model.getState().snapshot;
  expect(grouped.visibleDataRowCount).toBe(0);
  expect(grouped.matchingRowCount).toBe(3);
  expect(grouped.rowAt(0)).toMatchObject({
    kind: "group",
    value: "Q2",
    childCount: 3,
  });
  expect(grouped.getSummary!("filtered")?.values).toEqual({
    id: 3,
    amount: 60,
  });
  expect(grouped.getSummary!("all")?.values).toEqual({ id: 5, amount: 160 });
});

test("nested OR runs before text and never reads denied rows", async () => {
  const model = createLocalRowModel(options);
  const view = presentation();
  model.ɵquickFilter?.bind({}, view);
  await model.setQuery({
    ...query,
    filters: [
      {
        op: "or",
        children: [
          { columnId: "id", operator: "lte", value: 1 },
          {
            op: "and",
            children: [{ columnId: "id", operator: "gte", value: 4 }],
          },
        ],
      },
    ],
  }).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(1);
  expect(model.getState().snapshot.firstDataRow()?.rowId).toBe(4);
  expect(view.columns[0]!.read.mock.calls.map(([row]) => row.id)).toEqual([
    1, 4, 5,
  ]);
});

test("unbound requests are refused and enabled initial text is withheld until bind", () => {
  const plain = createLocalRowModel({ columns, rows });
  expect(plain.getState().snapshot.query).toEqual(empty);
  expect(plain.ɵquickFilter).toBeUndefined();
  expect(() => plain.setQuery(query)).toThrow();
  expect(() =>
    createLocalRowModel({ ...options, query, ɵsortAuthority: "external" }),
  ).toThrow();
  const model = createLocalRowModel({ ...options, query });
  expect(model.getState().snapshot.firstDataRow()).toBeUndefined();
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  expect(() => model.setQuery(query)).toThrow();
  const owner = {};
  const view = presentation();
  model.ɵquickFilter!.bind(owner, view);
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  expect(() => model.ɵquickFilter!.bind({}, presentation())).toThrow();
  model.ɵquickFilter!.bind(owner, {
    ...presentation(),
    columns: [view.columns[0]!],
  });
  expect(model.getState().snapshot.matchingRowCount).toBe(0);
  model.ɵquickFilter!.detach(owner);
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  model.ɵquickFilter!.bind({}, presentation());
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
});

test("literal terms are bounded, locale-sensitive, distinct and never span cells", async () => {
  const model = createLocalRowModel({
    ...options,
    rows: [{ id: 1, quarter: "I cafe\u0301", amount: 0 }],
  });
  const view = presentation();
  const owner = {};
  model.ɵquickFilter!.bind(owner, { ...view, locale: "tr" });
  for (const [quickFilterText, count] of [
    ["ı\u00a0CAFÉ ı", 1],
    ["i", 0],
    ["cafe", 0],
    ["é$0", 0],
    ["$0", 1],
    [".*", 0],
    ["a".repeat(512), 0],
  ] as const) {
    await model.setQuery({ ...query, quickFilterText }).finished;
    expect(model.getState().snapshot.matchingRowCount).toBe(count);
    if (quickFilterText.startsWith("ı"))
      expect(view.columns[1]!.read).not.toHaveBeenCalled();
  }
  expect(() =>
    model.setQuery({ ...query, quickFilterText: "x".repeat(513) }),
  ).toThrow();
  expect(() =>
    model.setQuery({
      ...query,
      quickFilterText: Array.from({ length: 33 }, (_, i) => i).join(" "),
    }),
  ).toThrow();
  await model.setQuery({ ...query, quickFilterText: " \n " }).finished;
  expect(model.getState().snapshot.query).toEqual(empty);
});

test("edits, rows and filtered distinct values track the applied scope", async () => {
  const model = createLocalRowModel(options);
  const owner = {};
  model.ɵquickFilter!.bind(owner, presentation());
  await model.setQuery(query).finished;
  const values = async () =>
    (await model.distinctValues("quarter", { population: "filtered" }).finished)
      .values;
  expect(await values()).toEqual([{ value: "Q2", count: 3 }]);
  model.applyTransaction({ update: [{ id: 2, changes: { amount: 0 } }] });
  expect(await values()).toEqual([{ value: "Q2", count: 2 }]);
  model.setRows(rows);
  expect(await values()).toEqual([{ value: "Q2", count: 3 }]);
  model.ɵquickFilter!.bind(owner, {
    ...presentation(),
    columns: [presentation().columns[0]!],
  });
  expect(await values()).toEqual([]);
  expect((await model.distinctValues("quarter").finished).totalDistinct).toBe(
    2,
  );
});

test("reader failures are sanitized and cannot publish partial membership", async () => {
  const model = createLocalRowModel(options);
  const owner = {};
  const view = presentation();
  view.columns[0]!.read.mockImplementationOnce(() => {
    throw new Error("private");
  });
  model.ɵquickFilter!.bind(owner, view);
  await expect(model.setQuery(query).finished).rejects.toMatchObject({
    code: "accessor-failed",
    cause: undefined,
  });
  expect(model.getState().snapshot.query).toEqual(empty);
  await model.setQuery(query).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
});

test("cooperative work including clear is supersedable and stops on detach", async () => {
  const queue: (() => void)[] = [];
  const model = createLocalRowModel({
    ...options,
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(run) {
        queue.push(run);
        return () => {};
      },
    },
  });
  const owner = {};
  const view = presentation();
  model.ɵquickFilter!.bind(owner, view);
  const drain = () => {
    while (queue.length) queue.shift()!();
  };
  const first = model.setQuery(query);
  expect(model.getState().status.kind).toBe("rebuilding");
  drain();
  await first.finished;
  const clear = model.setQuery(empty);
  expect(model.getState().status.kind).toBe("rebuilding");
  const replacement = model.setQuery({ ...query, quickFilterText: "Q1" });
  model.ɵquickFilter!.detach(owner);
  view.columns[0]!.read.mockClear();
  drain();
  expect(view.columns[0]!.read).not.toHaveBeenCalled();
  await expect(clear.finished).rejects.toThrow();
  await expect(replacement.finished).rejects.toThrow();
  expect(model.getState().snapshot.visibleDataRowCount).toBe(0);
});

test("reentrant callbacks, invalid values, unknown IDs and stale readers cannot publish", async () => {
  expect(() =>
    createLocalRowModel({
      ...options,
      quickFilter: { ...quickFilter, generation: -1 },
    }),
  ).toThrow();
  expect(() =>
    createLocalRowModel({
      ...options,
      quickFilter: {
        ...quickFilter,
        columns: [quickFilter.columns[0], quickFilter.columns[0]],
      },
    }),
  ).toThrow();
  const model = createLocalRowModel(options);
  const view = presentation();
  const owner = {};
  expect(() =>
    model.ɵquickFilter!.bind(owner, {
      ...view,
      columns: [{ ...view.columns[0]!, accessor: () => "" }],
    }),
  ).toThrow();
  view.columns[0]!.read.mockImplementationOnce(() => {
    model.applyTransaction({});
    return "";
  });
  model.ɵquickFilter!.bind(owner, view);
  await expect(model.setQuery(query).finished).rejects.toMatchObject({
    code: "reentrant-mutation",
  });
  view.columns[0]!.read.mockReturnValueOnce(12 as never);
  await expect(model.setQuery(query).finished).rejects.toMatchObject({
    code: "accessor-failed",
  });
  await model.setQuery(empty).finished;
  expect(model.getState().status.kind).toBe("ready");
});

test("replacement while pending may withhold but never widen a report", async () => {
  const model = createLocalRowModel({
    ...options,
    transitionMaxUnitsPerSlice: 1,
  });
  const owner = {};
  model.ɵquickFilter!.bind(owner, presentation());
  const pending = model.setQuery(query);
  model.ɵquickFilter!.bind(owner, { ...presentation(), columns: [] });
  await expect(pending.finished).rejects.toThrow();
  expect(model.getState().snapshot.firstDataRow()).toBeUndefined();
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  await model.setQuery(empty).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(5);
});

test("a summary lease reuses matching membership without extra display reads", async () => {
  const model = createLocalRowModel(options);
  const view = presentation();
  model.ɵquickFilter!.bind({}, view);
  model.acquireSummaryScopes!(["filtered", "all"]);
  await model.setQuery(query).finished;
  expect(view.columns[0]!.read).toHaveBeenCalledTimes(5);
});

test("rows-mode grants expire on replacement and cannot replace explicit grants", async () => {
  const model = createLocalRowModel({
    columns,
    rows,
    transitionClock: () => 0,
  });
  const owner = {};
  ɵsetLocalRowModelQuickFilter(model, owner, quickFilter);
  const first = model.ɵquickFilter!;
  first.bind(owner, presentation());
  await model.setQuery(query).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  ɵsetLocalRowModelQuickFilter(model, owner, { ...quickFilter, generation: 1 });
  expect(model.getState().snapshot.query).toEqual(empty);
  expect(model.ɵquickFilter!.requestedQuery).toEqual(empty);
  expect(() => first.bind(owner, presentation())).toThrow();
  ɵsetLocalRowModelQuickFilter(model, owner, undefined);
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  expect(() =>
    ɵsetLocalRowModelQuickFilter(
      createLocalRowModel(options),
      owner,
      undefined,
    ),
  ).toThrow();
});

test("one slow provider cannot trigger a chunk of more reads in the same slice", () => {
  let now = 0;
  const model = createLocalRowModel({ ...options, transitionClock: () => now });
  const view = presentation();
  view.columns[0]!.read.mockImplementation(() => {
    now += 1;
    return "Q2";
  });
  model.ɵquickFilter!.bind({}, view);
  const pending = model.setQuery(query);
  expect(view.columns[0]!.read).toHaveBeenCalledTimes(1);
  pending.cancel();
  model.dispose();
});

test("a rejected replacement cannot leave the previous owner's readers live", async () => {
  const model = createLocalRowModel(options);
  const owner = {};
  const view = presentation();
  model.ɵquickFilter!.bind(owner, view);
  await model.setQuery(query).finished;
  expect(() =>
    model.ɵquickFilter!.bind(owner, {
      ...presentation(),
      columns: [{ ...view.columns[0]!, accessor: () => "stale" }],
    }),
  ).toThrow();
  view.columns[0]!.read.mockClear();
  expect(model.getState().snapshot.visibleRowCount).toBe(0);
  model.applyTransaction({ update: [{ id: 2, changes: { amount: 0 } }] });
  expect(view.columns[0]!.read).not.toHaveBeenCalled();
  model.ɵquickFilter!.bind(owner, presentation());
  expect(model.getState().snapshot.matchingRowCount).toBe(2);
});

test("acquiring summaries after commit never reopens display readers", async () => {
  const model = createLocalRowModel(options);
  const view = presentation();
  model.ɵquickFilter!.bind({}, view);
  await model.setQuery(query).finished;
  view.columns[0]!.read.mockClear();
  model.acquireSummaryScopes!(["all", "filtered"]);
  expect(view.columns[0]!.read).not.toHaveBeenCalled();
  expect(model.getState().snapshot.getSummary!("filtered")?.values.amount).toBe(
    60,
  );
});

test("a rejected rows-mode grant retires previous readers until a valid grant replaces it", async () => {
  const model = createLocalRowModel({
    columns,
    rows,
    transitionClock: () => 0,
  });
  const owner = {};
  const view = presentation();
  ɵsetLocalRowModelQuickFilter(model, owner, quickFilter);
  const old = model.ɵquickFilter!;
  old.bind(owner, view);
  model.acquireSummaryScopes!(["filtered"]);
  await model.setQuery(query).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  const invalid = {
    ...quickFilter,
    generation: 1,
    columns: [{ id: "unknown", source: "display" }],
  } as const;
  expect(() => ɵsetLocalRowModelQuickFilter(model, {}, invalid)).toThrow();
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  const listener = vi.fn();
  model.subscribe(listener);
  expect(() => ɵsetLocalRowModelQuickFilter(model, owner, invalid)).toThrow();
  expect.soft(listener).toHaveBeenCalledOnce();
  expect.soft(model.getState().snapshot.visibleRowCount).toBe(0);
  expect
    .soft(model.getState().snapshot.getSummary!("filtered"))
    .toBeUndefined();
  expect.soft(model.getState().snapshot.query.quickFilterText).toBeUndefined();
  view.columns[0]!.read.mockClear();
  model.applyTransaction({ update: [{ id: 2, changes: { amount: 0 } }] });
  expect.soft(view.columns[0]!.read).not.toHaveBeenCalled();
  expect.soft(model.getState().snapshot.visibleRowCount).toBe(0);
  expect(() => old.bind(owner, presentation())).toThrow();
  ɵsetLocalRowModelQuickFilter(model, owner, { ...quickFilter, generation: 1 });
  model.ɵquickFilter!.bind(owner, presentation());
  expect(model.getState().snapshot.query).toEqual(empty);
  expect(model.getState().snapshot.matchingRowCount).toBe(5);
});

test.each([true, false])(
  "rebinding resumes an in-flight Clear, eligible columns %s",
  async (eligible) => {
    const queue: (() => void)[] = [];
    const model = createLocalRowModel({
      ...options,
      transitionMaxUnitsPerSlice: 1,
      transitionScheduler: {
        schedule(run) {
          queue.push(run);
          return () => {};
        },
      },
    });
    const owner = {};
    model.ɵquickFilter!.bind(owner, presentation());
    const first = model.setQuery({ ...query, quickFilterText: "Q2" });
    const drain = () => {
      while (queue.length) queue.shift()!();
    };
    drain();
    await first.finished;
    expect(model.getState().snapshot.matchingRowCount).toBe(4);
    model.setQuery(empty);
    expect(model.getState().status.kind).toBe("rebuilding");
    const view = presentation();
    model.ɵquickFilter!.bind(owner, eligible ? view : { ...view, columns: [] });
    drain();
    expect(model.getState().status.kind).toBe("ready");
    expect(model.ɵquickFilter!.requestedQuery).toEqual(empty);
    expect(model.getState().snapshot.query).toEqual(empty);
    expect(model.getState().snapshot.matchingRowCount).toBe(5);
    expect(view.columns[0]!.read).not.toHaveBeenCalled();
  },
);

test.each([true, false])(
  "sort with text supplies excluded rows' keys for all-input summaries, lease before %s",
  async (before) => {
    const model = createLocalRowModel(options);
    const view = presentation();
    model.ɵquickFilter!.bind({}, view);
    const acquire = () => model.acquireSummaryScopes!(["all", "filtered"]);
    if (before) acquire();
    await model.setQuery({
      ...query,
      sort: [{ columnId: "quarter", direction: "desc" }],
    }).finished;
    if (!before) acquire();
    expect(model.getState().snapshot.getSummary!("all")?.values).toEqual({
      id: 5,
      amount: 160,
    });
    expect(model.getState().snapshot.getSummary!("filtered")?.values).toEqual({
      id: 3,
      amount: 60,
    });
    expect(view.columns[0]!.read).toHaveBeenCalledTimes(5);
  },
);

test.each(["replace", "remove", "reject"])(
  "retired capabilities cannot read a later grant's pending or applied query after %s",
  async (change) => {
    const queue: (() => void)[] = [];
    const model = createLocalRowModel({
      rows,
      columns,
      transitionMaxUnitsPerSlice: 1,
      transitionScheduler: {
        schedule(run) {
          queue.push(run);
          return () => {};
        },
      },
    });
    const owner = {};
    ɵsetLocalRowModelQuickFilter(model, owner, quickFilter);
    const first = model.ɵquickFilter!;
    first.bind(owner, presentation());
    if (change === "remove")
      ɵsetLocalRowModelQuickFilter(model, owner, undefined);
    if (change === "reject")
      expect(() =>
        ɵsetLocalRowModelQuickFilter(model, owner, {
          ...quickFilter,
          generation: -1,
        }),
      ).toThrow();
    ɵsetLocalRowModelQuickFilter(model, owner, {
      ...quickFilter,
      generation: 1,
    });
    const current = model.ɵquickFilter!;
    current.bind(owner, presentation());
    const transition = model.setQuery({ ...query, quickFilterText: "secret" });
    expect(current.requestedQuery.quickFilterText).toBe("secret");
    expect.soft(first.requestedQuery.quickFilterText).toBeUndefined();
    while (queue.length) queue.shift()!();
    await transition.finished;
    expect(current.requestedQuery.quickFilterText).toBe("secret");
    expect.soft(first.requestedQuery.quickFilterText).toBeUndefined();
    model.dispose();
  },
);

test.each(["committed", "initial", "pending", "replacement"])(
  "disposed models stop exposing %s Quick Filter text",
  async (phase) => {
    const queue: (() => void)[] = [];
    const model = createLocalRowModel({
      ...options,
      query: phase === "initial" ? query : undefined,
      transitionMaxUnitsPerSlice: 1,
      transitionScheduler: {
        schedule(run) {
          queue.push(run);
          return () => {};
        },
      },
    });
    const capability = model.ɵquickFilter!;
    if (phase !== "initial") {
      capability.bind({}, presentation());
      const first = model.setQuery(query);
      if (phase !== "pending") {
        while (queue.length) queue.shift()!();
        await first.finished;
      }
      if (phase === "replacement")
        model.setQuery({ ...query, quickFilterText: "pending" });
    }
    expect(capability.requestedQuery.quickFilterText).toBeDefined();
    model.dispose();
    while (queue.length) queue.shift()!();
    expect
      .soft(model.getState().snapshot.query.quickFilterText)
      .toBeUndefined();
    expect.soft(capability.requestedQuery.quickFilterText).toBeUndefined();
    expect
      .soft(model.ɵquickFilter?.requestedQuery.quickFilterText)
      .toBeUndefined();
  },
);

// Run in a fork with --execArgv=--expose-gc.
test.runIf(!!global.gc)(
  "adopted caches release a revoked presentation after editing",
  async () => {
    async function editAndRevoke() {
      const model = createLocalRowModel({
        rows,
        columns,
        transitionClock: () => 0,
      });
      const owner = {};
      const view = presentation();
      ɵsetLocalRowModelQuickFilter(model, owner, quickFilter);
      model.ɵquickFilter!.bind(owner, view);
      await model.setQuery(query).finished;
      model.applyTransaction({ update: [{ id: 2, changes: { amount: 0 } }] });
      ɵsetLocalRowModelQuickFilter(model, owner, undefined);
      return { model, scope: new WeakRef(view.scope) };
    }
    const { model, scope } = await editAndRevoke();
    for (let i = 0; i < 6; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      global.gc!();
    }
    expect(scope.deref()).toBeUndefined();
    expect(model.getState().snapshot.visibleRowCount).toBe(5);
  },
);

test.each(["same", "changed", "clear"])(
  "rejecting source replacement masks the report until %s correction",
  async (phase) => {
    const queue: (() => void)[] = [];
    const drain = () => {
      while (queue.length) queue.shift()!();
    };
    const model = createLocalRowModel({
      ...options,
      transitionMaxUnitsPerSlice: 1,
      transitionScheduler: {
        schedule(run) {
          queue.push(run);
          return () => {};
        },
      },
    });
    const view = presentation();
    view.columns[0]!.read.mockImplementation((row) => {
      if (row.quarter === "broken") throw new Error("private");
      return row.quarter;
    });
    model.ɵquickFilter!.bind({}, view);
    const first = model.setQuery({ ...query, quickFilterText: "Q1" });
    drain();
    await first.finished;
    model.acquireSummaryScopes!(["filtered", "all"]);
    drain();
    expect(model.getState().snapshot.matchingRowCount).toBe(1);
    const next = model.setQuery({ ...query, quickFilterText: "Q2" });
    expect(() =>
      model.setRows([{ id: 1, quarter: "broken", amount: 100 }]),
    ).toThrow();
    drain();
    expect.soft(model.getState().status.kind).toBe("error");
    expect.soft(model.getState().snapshot.visibleDataRowCount).toBe(0);
    expect
      .soft(model.getState().snapshot.getSummary!("filtered"))
      .toBeUndefined();
    expect.soft(model.getState().snapshot.matchingRowCount).toBeUndefined();
    await expect(next.finished).rejects.toThrow();
    if (phase === "clear") {
      const clear = model.setQuery(empty);
      drain();
      await clear.finished;
      expect(model.getState().snapshot.visibleDataRowCount).toBe(0);
    }
    model.setRows(phase === "changed" ? rows.slice(0, 3) : rows);
    drain();
    const current = model.getState();
    expect(current.status.kind).toBe("ready");
    expect(current.snapshot.query.quickFilterText).toBe(
      phase === "clear" ? undefined : "Q2",
    );
    expect(current.snapshot.matchingRowCount).toBe(
      phase === "changed" ? 2 : phase === "clear" ? 5 : 4,
    );
    expect(current.snapshot.getSummary!("filtered")?.values.amount).toBe(
      phase === "changed" ? 40 : phase === "clear" ? 160 : 60,
    );
  },
);

test("rejected writes leave reports with no text constraint unchanged", () => {
  for (const model of [
    createLocalRowModel(options),
    createLocalRowModel({ columns, rows }),
  ]) {
    const previous = model.getState();
    expect(() => model.setRows([rows[0]!, rows[0]!])).toThrow();
    expect(model.getState()).toBe(previous);
  }
});

test("rows-mode construction holds initial text and keeps its original grant owner", () => {
  const owner = {};
  const model = createLocalRowModel({
    ...options,
    query,
    ɵquickFilterOwner: owner,
  });
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  expect(() => model.ɵquickFilter!.bind({}, presentation())).toThrow();
  model.ɵquickFilter!.bind(owner, presentation());
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  model.ɵquickFilter!.detach(owner);
  expect(() => ɵsetLocalRowModelQuickFilter(model, {}, undefined)).toThrow();
  ɵsetLocalRowModelQuickFilter(model, owner, undefined);
  expect(model.ɵquickFilter).toBeUndefined();
});

test("owned reader replacement withholds the previous presentation until rebind", async () => {
  const owner = {};
  const model = createLocalRowModel({
    ...options,
    query,
    ɵquickFilterOwner: owner,
  });
  const previous = presentation();
  model.ɵquickFilter!.bind(owner, previous);
  const accessor = () => 0;
  previous.columns[1]!.read.mockClear();
  await model.setDerivations([
    columns[0],
    columns[1],
    { ...columns[2], accessor },
  ]).finished;
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  expect(previous.columns[1]!.read).not.toHaveBeenCalled();
  const next = presentation();
  model.ɵquickFilter!.bind(owner, {
    ...next,
    columns: [next.columns[0]!, { id: "amount", accessor, read: () => "$0" }],
  });
  expect(model.getState().snapshot.matchingRowCount).toBe(0);
});

test.each(["remove", "replace", "keep"])(
  "a cooperative Clear survives fresh columns when we %s the grant",
  async (mode) => {
    const queue: (() => void)[] = [];
    const owner = {};
    const model = createLocalRowModel({
      ...options,
      ɵquickFilterOwner: owner,
      transitionMaxUnitsPerSlice: 1,
      transitionScheduler: {
        schedule(run) {
          queue.push(run);
          return () => {};
        },
      },
    });
    const drain = () => {
      while (queue.length) queue.shift()!();
    };
    const view = presentation();
    model.ɵquickFilter!.bind(owner, view);
    const applied = model.setQuery(query);
    drain();
    await applied.finished;
    expect(model.getState().snapshot.visibleDataRowCount).toBe(3);
    view.columns[0]!.read.mockClear();
    const clear = model.setQuery({
      ...empty,
      filters: [{ columnId: "id", operator: "gte", value: 2 }],
    });
    if (mode !== "keep")
      ɵsetLocalRowModelQuickFilter(
        model,
        owner,
        mode === "replace" ? { ...quickFilter, generation: 1 } : undefined,
      );
    expect(model.getState().status.kind).toBe("rebuilding");
    const derived = model.setDerivations([...columns]);
    drain();
    await derived.finished;
    await expect(clear.finished).rejects.toThrow();
    expect(model.getState().snapshot.visibleDataRowCount).toBe(4);
    expect(model.getState().snapshot.query.quickFilterText).toBeUndefined();
    expect(view.columns[0]!.read).not.toHaveBeenCalled();
  },
);

test("a grant change cannot use a rejected rows replacement to read prior data", async () => {
  const owner = {};
  const model = createLocalRowModel({ ...options, ɵquickFilterOwner: owner });
  model.ɵquickFilter!.bind(owner, presentation());
  ɵsetLocalRowModelQuickFilter(model, owner, { ...quickFilter, generation: 1 });
  expect(() => model.setRows([rows[0]!, rows[0]!])).toThrow();
  const next = presentation();
  model.ɵquickFilter!.bind(owner, next);
  expect(() => model.setQuery(query)).toThrow();
  expect(next.columns[0]!.read).not.toHaveBeenCalled();
  model.setRows(rows.slice(0, 2));
  await model.setQuery(query).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(1);
});

test("an interim empty presentation cannot supersede a pending replacement schema", async () => {
  const queue: (() => void)[] = [];
  const owner = {};
  const model = createLocalRowModel({
    ...options,
    ɵquickFilterOwner: owner,
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(run) {
        queue.push(run);
        return () => {};
      },
    },
  });
  const drain = () => {
    while (queue.length) queue.shift()!();
  };
  const view = presentation();
  model.ɵquickFilter!.bind(owner, view);
  const applied = model.setQuery(query);
  drain();
  await applied.finished;
  view.columns[1]!.read.mockClear();
  const accessor = () => 0;
  const schema = model.setDerivations([
    columns[0],
    columns[1],
    { ...columns[2], accessor },
  ]);
  expect(model.getState().status.kind).toBe("rebuilding");
  model.ɵquickFilter!.bind(owner, { ...presentation(), columns: [] });
  drain();
  await schema.finished;
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  expect(view.columns[1]!.read).not.toHaveBeenCalled();
  const next = presentation();
  model.ɵquickFilter!.bind(owner, {
    ...next,
    columns: [next.columns[0]!, { id: "amount", accessor, read: () => "$0" }],
  });
  drain();
  expect(model.getState().snapshot.matchingRowCount).toBe(0);
});

test("source membership for hidden checks follows each immutable flat and grouped snapshot", async () => {
  const model = createLocalRowModel(options);
  model.ɵquickFilter!.bind({}, presentation());
  await model.setQuery(query).finished;
  const flat = model.getState().snapshot;
  await model.setQuery({ ...query, rowGroups: [{ columnId: "quarter" }] })
    .finished;
  model.collapseAll();
  const grouped = model.getState().snapshot;
  model.applyTransaction({ remove: [1] });
  for (const snapshot of [flat, grouped]) {
    expect(snapshot.ɵhasSourceRow?.(1)).toBe(true);
    expect(snapshot.ɵhasSourceRow?.(9)).toBe(false);
  }
  expect(model.getState().snapshot.ɵhasSourceRow?.(1)).toBe(false);
  expect(
    createLocalRowModel({ rows, columns }).getState().snapshot.ɵhasSourceRow,
  ).toBeUndefined();
});

test("rows-mode grants follow the live schema but cannot use a new reader until its schema commits", async () => {
  const owner = {};
  const schema = [columns[1]];
  const grant = { ...quickFilter, columns: [quickFilter.columns[0]] };
  const model = createLocalRowModel({
    columns: schema,
    rows,
    ɵquickFilterOwner: owner,
    transitionClock: () => 0,
  });
  await model.setDerivations([]).finished;
  expect(() => ɵsetLocalRowModelQuickFilter(model, owner, grant)).toThrow();
  ɵsetLocalRowModelQuickFilter(model, owner, grant, schema);
  const reader = presentation().columns[0]!;
  const view = { scope: {}, locale: "en", columns: [reader] };
  expect(() => model.ɵquickFilter!.bind(owner, view)).toThrow();
  expect(reader.read).not.toHaveBeenCalled();
  await model.setDerivations(schema).finished;
  model.ɵquickFilter!.bind(owner, view);
  await model.setQuery({ ...empty, quickFilterText: "Q2" }).finished;
  expect(model.getState().snapshot.matchingRowCount).toBe(4);
});
