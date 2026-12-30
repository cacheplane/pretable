import { expect, test, vi } from "vitest";
import { getLocalRowModelSlotInternalsForTesting } from "../create-local-row-model";
import { createInstrumentedLocalRowModel } from "../diagnostics";
import * as groups from "../group-index";
import { createColumnHelper, ɵsetLocalRowModelQuickFilter } from "../index";

type Item = { id: number; team: string; rank: number; label: string };
const helper = createColumnHelper<Item>();
const columns = [
  helper.accessor("team", { type: "text" }),
  helper.accessor("rank", { type: "number", aggregate: "sum" }),
  helper.accessor("label", { type: "text" }),
] as const;
const trace = helper.accessor("trace", (item) => String(item.id), {
  type: "text",
  aggregate: {
    init: () => "",
    accumulate: (a: string, v: string) => a + v,
    merge: (a: string, b: string) => a + b,
    finalize: (a: string) => a,
  },
});
const query = {
  filters: [],
  rowGroups: [{ columnId: "team" }],
  sort: [{ columnId: "rank", direction: "desc" }],
} as const;
const filtered = { ...query, quickFilterText: "yes" };

function fixture(aggregateFilteredRows?: boolean, owner?: object) {
  const rows = [
    Object.preventExtensions({ id: 1, team: "A", rank: 1, label: "yes" }),
    { id: 2, team: "A", rank: 2, label: "no" },
    { id: 3, team: "A", rank: 3, label: "yes" },
    { id: 4, team: "B", rank: 4, label: "no" },
  ];
  const tasks: (() => void)[] = [];
  const { model, diagnostics } = createInstrumentedLocalRowModel({
    rows,
    ɵquickFilterOwner: owner,
    columns:
      aggregateFilteredRows === undefined
        ? columns
        : ([...columns, trace] as const),
    aggregateFilteredRows,
    initialExpansion: { kind: "expanded" },
    query,
    quickFilter: {
      coverage: "complete",
      generation: 0,
      columns: [{ id: "label", source: "display" }],
    },
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(run) {
        tasks.push(run);
        return () => {};
      },
    },
  });
  const read = vi.fn((item: Item) => item.label);
  model.ɵquickFilter!.bind(owner ?? {}, {
    scope: {},
    locale: "en-US",
    columns: [{ id: "label", accessor: columns[2].accessor, read }],
  });
  const drain = () => {
    while (tasks.length) tasks.shift()!();
  };
  const root = () => getLocalRowModelSlotInternalsForTesting(model).root;
  return { model, diagnostics, rows, read, root, drain, tasks };
}

test("grouped text and Clear carry the immutable stores without evaluating rows or rereading for summaries", async () => {
  const { model, diagnostics, root, read, drain } = fixture();
  model.acquireSummaryScopes!(["all", "filtered"]);
  drain();
  const before = root();
  const held = model.getState().snapshot;
  for (const next of [filtered, query]) {
    diagnostics.resetWork();
    const pending = model.setQuery(next);
    drain();
    await pending.finished;
    expect(diagnostics.read().work).toMatchObject({
      transitionRows: 4,
      rowsEvaluated: 0,
      evaluationCacheAdoptions: 1,
    });
    expect(root().rows).toBe(before.rows);
    expect(root().recordsBySlot).toBe(before.recordsBySlot);
    expect(groups.getGroupIndex(root().visible)!.rowParents).toBe(
      groups.getGroupIndex(before.visible)!.rowParents,
    );
    const result = model.getState().snapshot;
    expect(result.matchingRowCount).toBe(next === query ? 4 : 2);
    expect(result.getSummary!("filtered")?.values.rank).toBe(
      next === query ? 10 : 4,
    );
    expect(result.getSummary!("all")?.values.rank).toBe(10);
    expect(read).toHaveBeenCalledTimes(4);
    expect(held.visibleDataRowCount).toBe(4);
  }
  model.dispose();
});

test.each([false, true])(
  "custom groups preserve sort order and one display pass, full group %s",
  async (full) => {
    const { model, root, read, drain, diagnostics } = fixture(full);
    const before = root();
    const pending = model.setQuery(filtered);
    model.acquireSummaryScopes!(["all", "filtered"]);
    drain();
    await pending.finished;
    const result = model.getState().snapshot;
    expect(result.rowAt(0)).toMatchObject({
      childCount: 2,
      aggregates: { trace: full ? "321" : "31" },
    });
    expect(result.getSummary!("filtered")?.values.trace).toBe("31");
    expect(result.getSummary!("all")?.values.trace).toBe("4321");
    expect(read).toHaveBeenCalledTimes(4);
    expect(root().rows).toBe(before.rows);
    diagnostics.resetWork();
    const sort = model.setQuery({
      ...filtered,
      sort: [{ columnId: "rank", direction: "asc" }],
    });
    drain();
    await sort.finished;
    expect(diagnostics.read().work.rowsEvaluated).toBe(4);
    const sorted = model.getState().snapshot;
    expect(sorted.rowAt(0)).toMatchObject({
      aggregates: { trace: full ? "123" : "13" },
    });
    expect(sorted.getSummary!("all")?.values.trace).toBe("1234");
    expect(sorted.getSummary!("filtered")?.values.trace).toBe("13");
    model.dispose();
  },
);

test("grouped replay adopts the latest slots and uses previous group membership for removals", async () => {
  const { model, root, read, drain } = fixture();
  model.acquireSummaryScopes!(["filtered", "all"]);
  drain();
  const pending = model.setQuery(filtered);
  const first = model.getState().snapshot.rowAt(0)!;
  if (first.kind !== "group") throw new Error("Missing team A");
  model.setGroupExpanded(first.groupId, false);
  model.applyTransaction({
    update: [{ id: 3, changes: { team: "B", rank: 8 } }],
  });
  model.applyTransaction({ update: [{ id: 3, changes: { label: "no" } }] });
  model.applyTransaction({ remove: [2] });
  model.applyTransaction({
    add: [{ id: 5, team: "A", rank: 5, label: "yes" }],
  });
  const latest = root();
  drain();
  await pending.finished;
  const result = model.getState().snapshot;
  expect(result.matchingRowCount).toBe(2);
  expect(result.visibleDataRowCount).toBe(0);
  expect(result.rowAt(0)).toMatchObject({
    value: "A",
    childCount: 2,
    aggregates: { rank: 6 },
  });
  expect(result.getSummary!("filtered")?.values.rank).toBe(6);
  expect(result.getSummary!("all")?.values.rank).toBe(18);
  expect(read).toHaveBeenCalledTimes(7);
  expect(root().rows).toBe(latest.rows);
  expect(root().recordsBySlot).toBe(latest.recordsBySlot);
  model.dispose();
});

test("same-reference replacements rebase the adopted cache for replay and the next filter", async () => {
  const { model, root, drain, rows } = fixture(false);
  model.acquireSummaryScopes!(["filtered", "all"]);
  drain();
  const pending = model.setQuery(filtered);
  rows[0].rank = 9;
  model.setRows(rows);
  const latest = root();
  drain();
  await pending.finished;
  expect(root().rows).toBe(latest.rows);
  for (const next of [filtered, query]) {
    const transition = model.setQuery(next);
    drain();
    await transition.finished;
    const result = model.getState().snapshot;
    expect(result.firstDataRow()?.rowId).toBe(1);
    expect(result.getSummary!("all")?.values.trace).toBe("1432");
    expect(result.getSummary!("filtered")?.values.trace).toBe(
      next === query ? "1432" : "13",
    );
  }
  model.dispose();
});

test.each([false, true])(
  "a retired record needs no keys from a replacement cache, already summarized %s",
  async (summarized) => {
    const { model, rows, drain, tasks, diagnostics } = fixture(false);
    model.acquireSummaryScopes!(["filtered", "all"]);
    drain();
    diagnostics.resetWork();
    const pending = model.setQuery(filtered);
    if (summarized) {
      while (tasks.length && diagnostics.read().work.summaryRowsVisited < 6)
        tasks.shift()!();
      expect(model.getState().status.kind).toBe("rebuilding");
    }
    model.applyTransaction({ remove: [3] });
    rows[0].rank = 9;
    model.setRows([rows[0], rows[1], rows[3]]);
    drain();
    await pending.finished;
    const result = model.getState().snapshot;
    expect(result.getSummary!("filtered")?.values).toEqual({
      trace: "1",
      rank: 9,
    });
    expect(result.getSummary!("all")?.values).toEqual({
      trace: "142",
      rank: 15,
    });
    model.dispose();
  },
);

test("grouped ingest uses a single draft without custom aggregates, with or without Quick Filter", () => {
  const draft = vi.spyOn(groups, "createGroupIndexBuildDraft");
  try {
    const rows = [
      { id: 1, team: "A", rank: 1, label: "no" },
      { id: 2, team: "A", rank: 2, label: "yes" },
      { id: 3, team: "A", rank: 3, label: "yes" },
    ];
    fixture(false).model.dispose();
    expect(draft).not.toHaveBeenCalled();
    for (const rank of [
      helper.accessor("rank", { type: "number" }),
      columns[1],
    ]) {
      const { model } = createInstrumentedLocalRowModel({
        rows,
        columns: [columns[0], rank],
        query,
      });
      expect(draft).toHaveBeenCalledTimes(1);
      draft.mockClear();
      model.dispose();
    }
    for (const aggregateFilteredRows of [true, false]) {
      const { model } = createInstrumentedLocalRowModel({
        rows,
        columns,
        initialExpansion: { kind: "expanded" },
        aggregateFilteredRows,
        query: {
          ...query,
          filters: [{ columnId: "rank", operator: "gte", value: 2 }],
        },
        quickFilter: {
          coverage: "complete",
          generation: 0,
          columns: [{ id: "label", source: "display" }],
        },
      });
      expect(draft).toHaveBeenCalledTimes(1);
      const held = model.getState().snapshot;
      expect(held.matchingRowCount).toBe(2);
      expect(held.firstDataRow()?.rowId).toBe(3);
      model.applyTransaction({ update: [{ id: 3, changes: { rank: 0 } }] });
      expect(model.getState().snapshot.matchingRowCount).toBe(1);
      expect(held.rowAt(0)).toMatchObject({
        childCount: 2,
        aggregates: { rank: aggregateFilteredRows ? 6 : 5 },
      });
      expect(draft).toHaveBeenCalledTimes(1);
      draft.mockClear();
      model.dispose();
    }
  } finally {
    draft.mockRestore();
  }
});

test("setRows rebuilds groups persistently after a same-reference rank change", () => {
  const draft = vi.spyOn(groups, "createGroupIndexBuildDraft");
  const persistent = vi.spyOn(groups, "createGroupIndex");
  try {
    const mutable = Object.preventExtensions({
      id: 1,
      team: "A",
      rank: 1,
      label: "yes",
    });
    const other = { id: 2, team: "A", rank: 2, label: "no" };
    const { model } = createInstrumentedLocalRowModel({
      rows: [mutable, other],
      columns,
      query,
      initialExpansion: { kind: "expanded" },
    });
    expect(model.getState().snapshot.firstDataRow()?.rowId).toBe(2);
    expect(draft).toHaveBeenCalledTimes(1);
    mutable.rank = 3;
    model.setRows([mutable, other]);
    const snapshot = model.getState().snapshot;
    expect(snapshot.firstDataRow()?.rowId).toBe(1);
    expect(snapshot.rowAt(0)).toMatchObject({ aggregates: { rank: 5 } });
    expect(persistent).toHaveBeenCalledTimes(1);
    expect(draft).toHaveBeenCalledTimes(1);
    model.dispose();
  } finally {
    persistent.mockRestore();
    draft.mockRestore();
  }
});

test("unfiltered scalar leases share one pass and keep old snapshots through replay", () => {
  const { model, root, read, drain, diagnostics } = fixture();
  diagnostics.resetWork();
  const release = model.acquireSummaryScopes!(["all", "filtered"]);
  drain();
  const held = model.getState().snapshot;
  expect(diagnostics.read().work.summaryRowsVisited).toBe(4);
  expect(root().summaries!.roots.all).toBe(root().summaries!.roots.filtered);
  release();
  model.acquireSummaryScopes!(["filtered"]);
  model.applyTransaction({ update: [{ id: 2, changes: { rank: 9 } }] });
  drain();
  expect(model.getState().snapshot.getSummary!("filtered")?.values.rank).toBe(
    17,
  );
  expect(held.getSummary!("filtered")?.values.rank).toBe(10);
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});

test("adding and revoking a grant changes the next unfiltered summary acquisition", () => {
  const { model, diagnostics } = createInstrumentedLocalRowModel({
    rows: [{ id: 1, team: "A", rank: 1, label: "yes" }],
    columns,
    transitionClock: () => 0,
  });
  const owner = {};
  for (const enabled of [false, true, false]) {
    ɵsetLocalRowModelQuickFilter(
      model,
      owner,
      enabled
        ? {
            coverage: "complete",
            generation: 1,
            columns: [{ id: "label", source: "display" }],
          }
        : undefined,
    );
    diagnostics.resetWork();
    const release = model.acquireSummaryScopes!(["all", "filtered"]);
    expect(diagnostics.read().work.summaryRowsVisited).toBe(enabled ? 1 : 2);
    release();
  }
  model.dispose();
});

test("replacing a grant cancels pending text but preserves the committed unfiltered acquisition", async () => {
  const owner = {};
  const { model, drain, read } = fixture(undefined, owner);
  model.acquireSummaryScopes!(["all", "filtered"]);
  const pending = model.setQuery(filtered);
  ɵsetLocalRowModelQuickFilter(model, owner, {
    coverage: "complete",
    generation: 1,
    columns: [{ id: "label", source: "display" }],
  });
  read.mockClear();
  drain();
  await expect(pending.finished).rejects.toThrow();
  const snapshot = model.getState().snapshot;
  expect(snapshot.matchingRowCount).toBe(4);
  expect(snapshot.getSummary!("all")?.values.rank).toBe(10);
  expect(snapshot.getSummary!("filtered")?.values.rank).toBe(10);
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});
