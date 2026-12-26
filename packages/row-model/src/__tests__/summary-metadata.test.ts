import { expect, test } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  mergeColumnAggregateOverrides,
} from "../index";

test("committed snapshots expose frozen effective aggregate IDs without acquiring summaries", async () => {
  const helper = createColumnHelper<{
    id: string;
    team: string;
    hours: number;
  }>();
  const columns = [
    helper.accessor("team", { type: "text" }),
    helper.accessor("hours", { type: "number", aggregate: "sum" }),
  ] as const;
  const model = createLocalRowModel({
    columns,
    rows: [{ id: "a", team: "Design", hours: 2 }],
    transitionClock: () => 0,
  });
  const originalSchema = model.getColumns();
  const first = model.getState().snapshot;
  expect(first.aggregateColumnIds).toEqual(["hours"]);
  expect(Object.isFrozen(first.aggregateColumnIds)).toBe(true);
  expect(first.getSummary?.("all")).toBeUndefined();
  model.applyTransaction({ update: [{ id: "a", changes: { hours: 4 } }] });
  expect(model.getState().snapshot.aggregateColumnIds).toBe(
    first.aggregateColumnIds,
  );
  await model.setQuery({
    filters: [],
    sort: [],
    rowGroups: [{ columnId: "team" }],
  }).finished;
  const grouped = model.getState().snapshot;
  expect(grouped.aggregateColumnIds).toEqual(["hours"]);
  model.collapseAll();
  expect(model.getState().snapshot.aggregateColumnIds).toBe(
    grouped.aggregateColumnIds,
  );
  await model.setDerivations(
    mergeColumnAggregateOverrides(columns, { hours: null, team: "count" }),
  ).finished;
  expect(model.getState().snapshot.aggregateColumnIds).toEqual(["team"]);
  expect(first.aggregateColumnIds).toEqual(["hours"]);
  expect(grouped.aggregateColumnIds).toEqual(["hours"]);
  expect(model.getColumns()).toBe(originalSchema);
  model.dispose();
});

test("attests effective readers and aggregate kinds for the requested revision only", async () => {
  const h = createColumnHelper<{
    id: number;
    amount: number;
    secret: number;
  }>();
  const amount = h.accessor("amount", { type: "number", aggregate: "sum" });
  const model = createLocalRowModel({
    columns: [amount] as const,
    rows: [{ id: 1, amount: 2, secret: 3 }],
  });
  const revision = model.getState().snapshot.revision;
  const supplied = new Map([
    ["amount", h.accessor("amount", { type: "number" }).accessor],
  ]);
  expect(model.ɵcolumnSources?.(revision, supplied)?.get("amount")).toEqual({
    direct: true,
    aggregate: "sum",
  });
  const changed = {
    ...amount,
    accessor: (row: { secret: number }) => row.secret,
  };
  const other = new Map([["amount", changed.accessor]]);
  expect(model.ɵcolumnSources?.(revision, other)?.has("amount")).toBe(false);
  await model.setDerivations(
    mergeColumnAggregateOverrides([changed] as const, { amount: "count" }),
  ).finished;
  const current = model.getState().snapshot.revision;
  expect(model.ɵcolumnSources?.(revision, other)).toBeUndefined();
  expect(model.ɵcolumnSources?.(current, other)?.get("amount")).toEqual({
    direct: false,
    aggregate: "count",
  });
  model.dispose();
  expect(model.ɵcolumnSources?.(current, other)).toBeUndefined();
});

test("an unused reader change retires exports without publishing a table change", async () => {
  const helper = createColumnHelper<{ id: number; amount: number }>();
  const amount = helper.accessor("amount", { type: "number" });
  const model = createLocalRowModel({
    columns: [amount] as const,
    rows: [{ id: 1, amount: 42 }],
  });
  let retired = 0;
  let updates = 0;
  const before = model.getState();
  model.subscribe(() => updates++);
  const stop = model.ɵsubscribeColumnSources!(() => retired++);
  await model.setDerivations([helper.accessor("amount", { type: "number" })])
    .finished;
  expect(retired).toBe(0);
  const change = model.setDerivations([{ ...amount, accessor: () => 9 }]);
  expect(retired).toBe(1);
  await change.finished;
  expect(model.getState()).toBe(before);
  expect(updates).toBe(0);
  stop();
  await model.setDerivations([amount]).finished;
  expect(retired).toBe(1);
  model.dispose();
});
