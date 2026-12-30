import { getTransactionChangeDiagnosticsForTesting } from "../transaction-draft";
import { expect, test } from "vitest";
import { createInstrumentedLocalRowModel } from "../diagnostics";
import {
  createColumnHelper,
  createModelHistory,
  type BatchBridge,
} from "../index";

type Row = { id: number; team: string; region: string; score: number };
const helper = createColumnHelper<Row>();
const columns = [
  helper.accessor("team", { type: "text" }),
  helper.accessor("region", { type: "text" }),
  helper.accessor("score", { type: "number", aggregate: "sum" }),
] as const;

test("a 256-cell grouped paste and its replays copy group paths once per group and preserve row order", async () => {
  const rows = Array.from({ length: 512 }, (_, id) => ({
    id,
    team: String(id % 32),
    region: "west",
    score: 1,
  }));
  const { model, diagnostics } = createInstrumentedLocalRowModel({
    rows,
    columns,
    query: { rowGroups: [{ columnId: "team" }], sort: [], filters: [] },
    initialExpansion: { kind: "expanded" },
  });
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const original = model.getState().snapshot;
  const cells = rows
    .slice(0, 256)
    .map(({ id }) => ({ rowId: id, columnId: "score", changes: { score: 2 } }));
  const paste = history.begin("paste")!;
  expect(paste.preflight(256, 1)).toBe(true);
  for (const { rowId } of cells) expect(paste.capture(rowId)).toBe(true);
  for (const [run, score] of [
    [() => paste.submit(cells), 2],
    [history.undo, 1],
    [history.redo, 2],
  ] as const) {
    const revision = model.getState().snapshot.revision;
    diagnostics.resetWork();
    expect((await run()).status).toBe("committed");
    const snapshot = model.getState().snapshot;
    expect(snapshot.revision).toBe(revision + 1);
    expect(snapshot.rowAt(0)).toMatchObject({
      kind: "group",
      aggregates: { score: 8 + 8 * score },
    });
    expect(snapshot.dataRowAt(0)?.row.score).toBe(score);
    expect(original.dataRowAt(0)?.row.score).toBe(1);
    expect(
      snapshot
        .range(0, snapshot.visibleRowCount)
        .map((r) => (r.kind === "data" ? r.rowId : r.groupId)),
    ).toEqual(
      original
        .range(0, original.visibleRowCount)
        .map((r) => (r.kind === "data" ? r.rowId : r.groupId)),
    );
    const changes = model.changesSince(revision);
    if (changes.kind !== "changes")
      throw new Error("expected incremental changes");
    const operations = changes.changes[0]!.operations;
    expect(operations).toHaveLength(256 + 32);
    let lastIndex = -1;
    for (const op of operations) {
      if (op.kind !== "update") throw new Error("unexpected structural change");
      expect(op.index).toBeGreaterThan(lastIndex);
      expect(snapshot.indexOf(op.ref)).toBe(op.index);
      expect(op.fields).toEqual([
        op.ref.kind === "group" ? "aggregates" : "row",
      ]);
      lastIndex = op.index;
    }
    expect(getTransactionChangeDiagnosticsForTesting(operations)).toEqual({
      touchedRefs: 288,
      visibleRowReads: 0,
    });
    const work = diagnostics.read().work;
    expect(work.rowsEvaluated).toBe(256);
    // One logical replacement plus at most the AVL height per touched group.
    expect(work.groupNodesCopied).toBeLessThanOrEqual(32 * 9);
    expect(work.orderNodesCopied).toBe(0);
  }
  model.applyTransaction({ remove: [0] });
  expect(model.getState().snapshot.rowAt(0)).toMatchObject({
    aggregates: { score: 22 },
  });
  model.dispose();
});

test.each([false, true])(
  "a mixed batch and its replays change only the departing row's leaf order (all=%s)",
  async (aggregateFilteredRows) => {
    const rows = Array.from({ length: 128 }, (_, id) => ({
      id,
      region: "west",
      team: id === 0 ? "a" : id % 2 ? "b" : "c",
      status: "Pending",
      score: 20,
    }));
    type Order = (typeof rows)[number];
    const col = createColumnHelper<Order>();
    const options = {
      columns: [
        col.accessor("region", { type: "text" }),
        col.accessor("team", { type: "text" }),
        col.accessor("status", { type: "text" }),
        col.accessor("score", { type: "number", aggregate: "sum" }),
      ],
      aggregateFilteredRows,
      transitionClock: () => 0,
      initialExpansion: { kind: "expanded" },
      query: {
        rowGroups: [{ columnId: "region" }, { columnId: "team" }],
        sort: [],
        filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
      },
    } as const;
    const { model, diagnostics } = createInstrumentedLocalRowModel({
      rows,
      ...options,
    });
    model.acquireSummaryScopes!(["all", "filtered"]);
    const history = createModelHistory(model, {
      owner: 1,
      policy: "allow-all",
    });
    const access = (
      history as typeof history & BatchBridge<Order, number>
    ).ɵcaptureBatchAccess(1)!;
    const cells = rows.slice(0, 16).map((row) => {
      const key = row.id === 0 ? "status" : "score";
      return {
        token: access.capture(row.id, row, key, key)!,
        value: row.id === 0 ? "Ready" : 55,
      };
    });
    const save = () =>
      access.save({ cells, isCurrent: () => true, validate: () => true })!
        .result;
    const saved = rows.map((row) =>
      row.id === 0
        ? { ...row, status: "Ready" }
        : row.id < 16
          ? { ...row, score: 55 }
          : row,
    );
    for (const [run, expectedRows] of [
      [save, saved],
      [history.undo, rows],
      [history.redo, saved],
    ] as const) {
      const before = model.getState().snapshot;
      const replay = [...before.range(0, before.visibleRowCount)];
      diagnostics.resetWork();
      expect((await run()).status).toBe("committed");
      const work = diagnostics.read().work;
      const next = model.getState().snapshot;
      const rebuilt = createInstrumentedLocalRowModel({
        rows: expectedRows,
        ...options,
      }).model;
      rebuilt.acquireSummaryScopes!(["all", "filtered"]);
      const expected = rebuilt.getState().snapshot;
      const visible = expected.range(0, expected.visibleRowCount);
      expect(next.range(0, next.visibleRowCount)).toEqual(visible);
      expect(next.visibleDataRowCount).toBe(expected.visibleDataRowCount);
      for (const scope of ["all", "filtered"] as const)
        expect(next.getSummary!(scope)!.values).toEqual(
          expected.getSummary!(scope)!.values,
        );
      const changes = model.changesSince(before.revision);
      if (changes.kind !== "changes")
        throw new Error("expected incremental changes");
      expect(changes.changes).toHaveLength(1);
      for (const op of changes.changes[0]!.operations) {
        if (op.kind === "remove") {
          expect(before.indexOf(op.ref)).toBe(op.previousIndex);
          replay.splice(op.previousIndex, 1);
        } else if (op.kind === "insert" || op.kind === "update") {
          expect(next.indexOf(op.ref)).toBe(op.index);
          if (op.kind === "insert")
            replay.splice(op.index, 0, next.rowAt(op.index)!);
          else replay[op.index] = next.rowAt(op.index)!;
        } else throw new Error("unexpected move");
      }
      expect(replay).toEqual(visible);
      rebuilt.dispose();
      expect(work.rowsEvaluated).toBe(16);
      // Only team a's sole leaf changes membership. Teams b and c retain order.
      expect(work.orderNodesCopied).toBeLessThanOrEqual(1);
      expect(work.groupNodesCopied).toBeLessThanOrEqual(4 * 5);
    }
    model.dispose();
  },
);

test.each([false, true])(
  "a stable parent total retains updated descendants including filtered-out rows (all=%s)",
  (aggregateFilteredRows) => {
    const rows = ["a", "b", "c", "d"].map((team, id) => ({
      id,
      team,
      region: "west",
      score: 10,
    }));
    const { model, diagnostics } = createInstrumentedLocalRowModel({
      transitionClock: () => 0,
      rows,
      columns,
      aggregateFilteredRows,
      initialExpansion: { kind: "expanded" },
      query: {
        rowGroups: [{ columnId: "region" }, { columnId: "team" }],
        sort: [],
        filters: [{ columnId: "team", operator: "notEquals", value: "d" }],
      },
    });
    model.acquireSummaryScopes!(["all", "filtered"]);
    const first = model.getState().snapshot;
    const group = first.rowAt(1)!;
    if (group.kind !== "group") throw new Error("expected group");
    model.setGroupExpanded(group.groupId, false);
    const previous = model.getState().snapshot;
    diagnostics.resetWork();
    model.applyTransaction({
      update: [
        { id: 0, changes: { score: 12 } },
        { id: 1, changes: { score: 8 } },
      ],
    });
    const next = model.getState().snapshot;
    expect(next.rowAt(0)).toBe(previous.rowAt(0));
    expect(next.rowAt(1)).toMatchObject({
      expanded: false,
      aggregates: { score: 12 },
    });
    expect(next.rowAt(2)).toMatchObject({ aggregates: { score: 8 } });
    expect(next.dataRowAt(0)?.row.score).toBe(8);
    // The parent sum cancels and the first child is collapsed. Only the
    // second child has a visible row update, at its final rank.
    const changes = model.changesSince(previous.revision);
    if (changes.kind !== "changes")
      throw new Error("expected incremental changes");
    expect(
      changes.changes[0]!.operations.map((op) =>
        op.kind === "update" ? [op.index, op.fields] : op.kind,
      ),
    ).toEqual([
      [1, ["aggregates"]],
      [2, ["aggregates"]],
      [3, ["row"]],
    ]);
    expect(diagnostics.read().work.orderNodesCopied).toBe(0);
    model.applyTransaction({ update: [{ id: 3, changes: { score: 15 } }] });
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({
      aggregates: { score: aggregateFilteredRows ? 45 : 30 },
    });
    const hidden = model.getState().snapshot;
    expect(hidden.getSummary!("all")?.values.score).toBe(45);
    expect(hidden.getSummary!("filtered")?.values.score).toBe(30);
    const filteredChanges = model.changesSince(next.revision);
    if (filteredChanges.kind !== "changes")
      throw new Error("expected incremental changes");
    expect(filteredChanges.changes[0]!.operations).toHaveLength(
      aggregateFilteredRows ? 1 : 0,
    );
    model.applyTransaction({ update: [{ id: 3, changes: { team: "b" } }] });
    expect(model.getState().snapshot.rowAt(2)).toMatchObject({
      aggregates: { score: 23 },
    });
    model.dispose();
  },
);

for (const method of ["applyTransaction", "setRows"] as const) {
  test.each([false, true])(
    method + " batches sorted filter exits across nested groups (all=%s)",
    (aggregateFilteredRows) => {
      const rows = Array.from({ length: 320 }, (_, id) => ({
        id,
        region: id < 128 ? "east" : "west",
        team: String(Math.floor(id / 64)),
        score: 1 + (id % 13),
      }));
      const options = {
        transitionClock: () => 0,
        transitionMaxUnitsPerSlice: 10_000,
        columns,
        aggregateFilteredRows,
        initialExpansion: { kind: "expanded" },
        query: {
          rowGroups: [{ columnId: "region" }, { columnId: "team" }],
          sort: [{ columnId: "score", direction: "desc" }],
          filters: [{ columnId: "score", operator: "gt", value: 0 }],
        },
      } as const;
      const { model, diagnostics } = createInstrumentedLocalRowModel({
        rows,
        ...options,
      });
      const collapsed = model
        .getState()
        .snapshot.range(0, 400)
        .find((entry) => entry.kind === "group" && entry.value === "2");
      if (collapsed?.kind !== "group") throw new Error("expected group");
      model.setGroupExpanded(collapsed.groupId, false);
      model.acquireSummaryScopes!(["all", "filtered"]);
      const before = model.getState().snapshot;
      const priorRows = before.range(0, before.visibleRowCount);
      // Drain the east subtree, partially drain both a collapsed and an
      // expanded leaf, and leave the last sibling untouched.
      const nextRows = rows.map((row) =>
        row.id < 128 || (row.id < 256 && row.id % 2)
          ? { ...row, score: -row.score }
          : row,
      );
      const update = nextRows
        .filter((row) => row !== rows[row.id])
        .map(({ id, score }) => ({ id, changes: { score } }))
        .reverse();
      diagnostics.resetWork();
      if (method === "applyTransaction") model.applyTransaction({ update });
      else model.setRows(nextRows);
      const work = diagnostics.read().work;
      const next = model.getState().snapshot;
      const rebuilt = createInstrumentedLocalRowModel({
        rows: nextRows,
        ...options,
      }).model;
      rebuilt.setGroupExpanded(collapsed.groupId, false);
      rebuilt.acquireSummaryScopes!(["all", "filtered"]);
      const expected = rebuilt.getState().snapshot;
      const expectedRows = expected.range(0, expected.visibleRowCount);
      expect(next.range(0, next.visibleRowCount)).toEqual(expectedRows);
      expect(next.visibleDataRowCount).toBe(expected.visibleDataRowCount);
      for (let i = 0; i < expected.visibleDataRowCount; i++) {
        const data = expected.dataRowAt(i)!;
        expect(next.dataRowAt(i)).toEqual(data);
        expect(next.dataIndexOf({ kind: "data", rowId: data.rowId })).toBe(i);
      }
      for (const scope of ["all", "filtered"] as const) {
        const summary = expected.getSummary!(scope);
        expect(summary).toBeDefined();
        expect(next.getSummary!(scope)?.values).toEqual(summary!.values);
      }
      expect(before.range(0, before.visibleRowCount)).toEqual(priorRows);
      if (method === "applyTransaction") {
        const changes = model.changesSince(before.revision);
        if (changes.kind !== "changes")
          throw new Error("expected incremental changes");
        const replay = [...priorRows];
        for (const op of changes.changes[0]!.operations) {
          if (op.kind === "remove") {
            expect(before.indexOf(op.ref)).toBe(op.previousIndex);
            replay.splice(op.previousIndex, 1);
          } else if (op.kind === "update") {
            expect(next.indexOf(op.ref)).toBe(op.index);
            replay[op.index] = next.rowAt(op.index)!;
          } else throw new Error("unexpected structural change");
        }
        expect(replay).toEqual(expectedRows);
      }
      // Six touched groups, including measured tree paths. No per-row
      // replacement of the group nodes or their ancestors.
      expect(work.groupNodesCopied).toBeLessThanOrEqual(6 * 10);
      // A shared transient per leaf copies each resident node at most once.
      expect(work.orderNodesCopied).toBeLessThanOrEqual(4 * 64);
      expect(work.rowsEvaluated).toBe(update.length);
      // Retained group state must also work after the drained groups return.
      model.setRows(rows);
      const restored = model.getState().snapshot;
      expect(restored.range(0, restored.visibleRowCount)).toEqual(priorRows);
      expect(next.range(0, next.visibleRowCount)).toEqual(expectedRows);
      model.dispose();
      rebuilt.dispose();
    },
  );
}

test.each([false, true])(
  "setRows batches repeated 16-cell fills once per touched group (all=%s)",
  (aggregateFilteredRows) => {
    const rows = Array.from({ length: 64 }, (_, id) => ({
      id,
      team: String(id % 2),
      region: "west",
      score: id === 0 ? -1 : 1,
    }));
    const { model, diagnostics } = createInstrumentedLocalRowModel({
      rows,
      columns,
      aggregateFilteredRows,
      initialExpansion: { kind: "expanded" },
      query: {
        rowGroups: [{ columnId: "region" }, { columnId: "team" }],
        sort: [{ columnId: "team", direction: "asc" }],
        filters: [{ columnId: "score", operator: "gt", value: 0 }],
      },
    });
    const original = model.getState().snapshot;
    for (const score of [2, 1, 3]) {
      const filled = rows.map((row) =>
        row.id < 16 ? { ...row, score: row.id === 0 ? -score : score } : row,
      );
      diagnostics.resetWork();
      model.setRows(filled);
      const work = diagnostics.read().work;
      expect(work.rowsEvaluated).toBe(16);
      // Only the parent and two children, including their measured tree paths.
      expect(work.groupNodesCopied).toBeLessThanOrEqual(3 * 4);
      expect(work.orderNodesCopied).toBe(0);
      const next = model.getState().snapshot;
      const hidden = aggregateFilteredRows ? -score : 0;
      expect(next.rowAt(0)).toMatchObject({
        aggregates: { score: 48 + 15 * score + hidden },
      });
      expect(next.rowAt(1)).toMatchObject({
        aggregates: { score: 24 + 7 * score + hidden },
      });
      expect(next.dataRowAt(0)?.row).toBe(filled[2]);
      expect(original.dataRowAt(0)?.row).toBe(rows[2]);
    }
    // A later removal must subtract the last replacement's contribution.
    model.applyTransaction({ remove: [2] });
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({
      aggregates: { score: 48 + 14 * 3 - (aggregateFilteredRows ? 3 : 0) },
    });
    model.dispose();
  },
);

test.each([
  "sort",
  "source order",
  "filter entry",
  "group move",
  "ID replacement",
  "blank group",
  "ordered aggregate",
])("setRows preserves grouped replacement semantics for %s", (change) => {
  const rows = [1, 1, 2].map((score, id) => ({
    id,
    score: change === "filter entry" && id === 0 ? -1 : score,
    region: "west",
    team: "a",
  }));
  const options = {
    columns: [
      helper.accessor(
        "team",
        (row) => (change === "blank group" ? null : row.team),
        { type: "text" },
      ),
      helper.accessor("score", {
        type: "number",
        aggregate: change === "ordered aggregate" ? "min" : "sum",
      }),
    ],
    initialExpansion: { kind: "expanded" },
    query: {
      rowGroups: [{ columnId: "team" }],
      sort:
        change === "sort"
          ? [{ columnId: "score", direction: "asc" } as const]
          : [],
      filters: [{ columnId: "score", operator: "gt", value: 0 }],
    },
  } as const;
  const { model, diagnostics } = createInstrumentedLocalRowModel({
    rows,
    ...options,
  });
  const nextRows = [
    {
      ...rows[0]!,
      score: 3,
      team: change === "group move" ? "b" : "a",
      id: change === "ID replacement" ? 5 : 0,
    },
    ...rows.slice(1),
  ];
  if (change === "source order") nextRows.reverse();
  diagnostics.resetWork();
  model.setRows(nextRows);
  expect(diagnostics.read().work.orderNodesCopied).toBeGreaterThan(0);
  const rebuilt = createInstrumentedLocalRowModel({
    rows: nextRows,
    ...options,
  }).model;
  expect(model.getState().snapshot.range(0, 10)).toEqual(
    rebuilt.getState().snapshot.range(0, 10),
  );
  rebuilt.dispose();
  model.dispose();
});
