import { expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  prepareLocalRowModel,
} from "../index";

const rows = Array.from({ length: 80 }, (_, id) => ({
  id,
  desk: id % 23,
  quantity: id % 13,
}));
const c = createColumnHelper<(typeof rows)[number]>();
const columns = [
  c.accessor("desk", { type: "number" }),
  c.accessor("quantity", { type: "number", aggregate: "sum" }),
] as const;
const query = {
  filters: [{ columnId: "quantity", operator: "gte", value: 5 }],
  sort: [{ columnId: "quantity", direction: "desc" }],
  rowGroups: [{ columnId: "desk" }],
} as const;
const phases = ["validating", "evaluating", "indexing", "finalizing"];
function queue() {
  const tasks: (() => void)[] = [];
  const cancel = vi.fn();
  const options = {
    transitionMaxUnitsPerSlice: 1,
    transitionClock: () => 0,
    transitionScheduler: {
      schedule(task: () => void) {
        tasks.push(task);
        return cancel;
      },
    },
  };
  const drain = () => {
    let turns = 0;
    while (tasks.length) {
      if (++turns > 2000) throw new Error("Unbounded preparation");
      expect(tasks).toHaveLength(1);
      tasks.shift()!();
    }
    return turns;
  };
  return { tasks, options, drain, cancel };
}

test.each([false, true])(
  "yields before work and publishes one usable revision zero (grouped %s)",
  async (grouped) => {
    const { options, drain, tasks } = queue();
    const ids = vi.fn((row: (typeof rows)[number]) => row.id);
    const observed: string[] = [];
    const input = {
      rows,
      columns,
      query: grouped ? query : { ...query, rowGroups: [] },
      aggregateFilteredRows: true,
      initialExpansion: { kind: "collapsed" },
    } as const;
    const promise = prepareLocalRowModel(
      { ...input, ...options, getRowId: ids },
      { onPhaseChange: (phase) => observed.push(phase) },
    );
    expect(observed).toEqual([]);
    expect(ids).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
    const turns = drain();
    expect(turns).toBeGreaterThanOrEqual(rows.length * 5 + (grouped ? 23 : 0));
    const model = await promise;
    expect(observed).toEqual(phases);
    expect(ids).toHaveBeenCalledTimes(rows.length);
    const reference = createLocalRowModel(input);
    const check = () => {
      const a = model.getState().snapshot;
      const b = reference.getState().snapshot;
      expect(a.revision).toBe(b.revision);
      expect(a.sourceRowCount).toBe(b.sourceRowCount);
      expect(a.range(0, a.visibleRowCount)).toEqual(
        b.range(0, b.visibleRowCount),
      );
      expect([...a.ɵgroupSelection!.matchingSlots()]).toEqual([
        ...b.ɵgroupSelection!.matchingSlots(),
      ]);
    };
    check();
    for (const x of [model, reference]) {
      if (grouped) x.expandAll();
      x.applyTransaction({
        remove: [1],
        update: [{ id: 2, changes: { quantity: 10 } }],
        add: [{ id: 81, desk: 11, quantity: 10 }],
      });
    }
    check();
    for (const x of [model, reference]) x.setRows(rows.slice(4));
    check();
    model.dispose();
    reference.dispose();
  },
);

test.each(phases)(
  "abort during %s discards pending work and ignores late callbacks",
  async (at) => {
    const { options, tasks, drain, cancel } = queue();
    const controller = new AbortController();
    const observed: string[] = [];
    const ids = vi.fn((row: (typeof rows)[number]) => row.id);
    const promise = prepareLocalRowModel(
      { rows, columns, query, ...options, getRowId: ids },
      {
        signal: controller.signal,
        onPhaseChange: (phase) => observed.push(phase),
      },
    );
    while (!observed.includes(at)) tasks.shift()!();
    tasks.shift()!();
    const count = ids.mock.calls.length;
    const reason = new Error("replaced");
    controller.abort(reason);
    expect(cancel).toHaveBeenCalledTimes(1);
    drain();
    await expect(promise).rejects.toBe(reason);
    expect(ids).toHaveBeenCalledTimes(count);
    expect(observed.at(-1)).toBe(at);
  },
);

test("abort inside an accessor stops before another row even in a large slice", async () => {
  const controller = new AbortController();
  const getRowId = vi.fn((row: (typeof rows)[number]) => {
    controller.abort();
    return row.id;
  });
  await expect(
    prepareLocalRowModel(
      { rows, columns, getRowId },
      { signal: controller.signal },
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(getRowId).toHaveBeenCalledTimes(1);
});
test("pre-abort schedules nothing and abort after publication has no effect", async () => {
  const { tasks, options, drain } = queue();
  const controller = new AbortController();
  const request = () =>
    prepareLocalRowModel(
      { rows: [], columns, ...options },
      { signal: controller.signal },
    );
  const promise = request();
  drain();
  const model = await promise;
  controller.abort();
  expect(model.getState().snapshot.sourceRowCount).toBe(0);
  await expect(request()).rejects.toBe(controller.signal.reason);
  expect(tasks).toHaveLength(0);
  model.dispose();
});
test("reports initialization and observer failures through the promise", async () => {
  await expect(
    prepareLocalRowModel({ rows: [rows[0], rows[0]], columns }),
  ).rejects.toMatchObject({ code: "duplicate-row-id" });
  const reason = new Error("failed");
  await expect(
    prepareLocalRowModel(
      { rows, columns, query },
      {
        onPhaseChange(phase) {
          if (phase === "finalizing") throw reason;
        },
      },
    ),
  ).rejects.toBe(reason);
  await expect(
    prepareLocalRowModel({
      rows,
      columns,
      transitionScheduler: {
        schedule() {
          throw reason;
        },
      },
    }),
  ).rejects.toBe(reason);
});

test("a slow unit ends the turn and duplicate callbacks cannot consume later turns", async () => {
  const { tasks, options, drain } = queue();
  let now = 0;
  const ids = vi.fn((row: (typeof rows)[number]) => {
    now += 2;
    return row.id;
  });
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const promise = prepareLocalRowModel(
    {
      ...options,
      columns,
      rows,
      getRowId: ids,
      transitionMaxUnitsPerSlice: 1000,
      transitionClock: () => now,
      transitionBudgetMs: 1,
    },
    { signal: controller.signal },
  );
  const first = tasks.shift()!;
  first();
  expect(ids).toHaveBeenCalledTimes(1);
  first();
  expect(ids).toHaveBeenCalledTimes(1);
  tasks.shift()!();
  expect(ids).toHaveBeenCalledTimes(2);
  drain();
  const model = await promise;
  expect(remove).toHaveBeenCalledTimes(1);
  model.dispose();
});

test("cancelling a suspended capture closes the input iterator", async () => {
  const { tasks, options, drain } = queue();
  const controller = new AbortController();
  const closed = vi.fn();
  const input = rows.slice();
  Object.defineProperty(input, Symbol.iterator, {
    value: function* () {
      try {
        yield* rows;
      } finally {
        closed();
      }
    },
  });
  const promise = prepareLocalRowModel(
    { rows: input, columns, ...options },
    { signal: controller.signal },
  );
  tasks.shift()!();
  tasks.shift()!();
  controller.abort();
  await expect(promise).rejects.toBe(controller.signal.reason);
  drain();
  expect(closed).toHaveBeenCalledTimes(1);
});

test("reentrant abort at the slice boundary or during scheduling leaves no task", async () => {
  const { tasks, options } = queue();
  const controller = new AbortController();
  let reads = 0;
  const work = prepareLocalRowModel(
    {
      ...options,
      rows,
      columns,
      transitionMaxUnitsPerSlice: 100,
      transitionClock() {
        if (++reads === 2) controller.abort();
        return reads;
      },
    },
    { signal: controller.signal },
  );
  tasks.shift()!();
  await expect(work).rejects.toBe(controller.signal.reason);
  expect(tasks).toHaveLength(0);
  const other = new AbortController();
  const cancel = vi.fn();
  await expect(
    prepareLocalRowModel(
      {
        rows,
        columns,
        transitionScheduler: {
          schedule() {
            other.abort();
            return cancel;
          },
        },
      },
      { signal: other.signal },
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(cancel).toHaveBeenCalledTimes(1);
});

test("only preparation spreads row evaluations across small WeakMaps", async () => {
  // Strided IDs all share the same low byte. Counting real insertions avoids
  // a wall-clock assertion about the cost of a WeakMap resize.
  const input = Array.from({ length: 4096 }, (_, i) => ({
    id: i * 256,
    desk: i,
    quantity: i,
  }));
  const keys = new Set<object>(input);
  const writes = new Map<object, number>();
  class ObservedWeakMap extends WeakMap<object, unknown> {
    override set(key: object, value: unknown) {
      if (keys.has(key)) writes.set(this, (writes.get(this) ?? 0) + 1);
      return super.set(key, value);
    }
  }
  vi.stubGlobal("WeakMap", ObservedWeakMap);
  try {
    createLocalRowModel({ rows: input, columns }).dispose();
    expect([...writes.values()]).toEqual([input.length]);
    writes.clear();
    const { options, drain } = queue();
    const preparation = prepareLocalRowModel({
      rows: input,
      columns,
      ...options,
      transitionMaxUnitsPerSlice: 512,
    });
    drain();
    const model = await preparation;
    expect(writes.size).toBe(256);
    expect(Math.max(...writes.values())).toBeLessThan(64);
    model.setRows([...input].reverse());
    expect([...writes.values()].reduce((a, b) => a + b, 0)).toBe(input.length);
    model.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("prepared sort keys survive reordering, filter adoption and replay during a sort", async () => {
  const { options, drain } = queue();
  const initial = { ...query, rowGroups: [] } as const;
  const preparation = prepareLocalRowModel({
    ...options,
    rows,
    columns,
    query: initial,
    ɵfilterFastPathRowLimit: 0,
    ɵsortFastPathRowLimit: 0,
  });
  drain();
  const model = await preparation;
  const reversed = [...rows].reverse();
  model.setRows(reversed);
  const ids = () =>
    model
      .getState()
      .snapshot.range(0, rows.length)
      .flatMap((row) => (row.kind === "data" ? [row.rowId] : []));
  const filtered = {
    ...initial,
    filters: [{ columnId: "quantity", operator: "lte", value: 4 }],
  } as const;
  const filter = model.setQuery(filtered);
  drain();
  await filter.finished;
  expect(ids()).toEqual(
    reversed
      .filter((r) => r.quantity <= 4)
      .sort((a, b) => b.quantity - a.quantity)
      .map((r) => r.id),
  );
  const sort = model.setQuery({
    ...filtered,
    sort: [{ columnId: "quantity", direction: "asc" }],
  });
  expect(model.getState().status.kind).toBe("rebuilding");
  model.applyTransaction({ update: [{ id: 7, changes: { quantity: 1 } }] });
  drain();
  await sort.finished;
  expect(ids()).toEqual(
    reversed
      .map((r) => (r.id === 7 ? { ...r, quantity: 1 } : r))
      .filter((r) => r.quantity <= 4)
      .sort((a, b) => a.quantity - b.quantity)
      .map((r) => r.id),
  );
  model.dispose();
});
