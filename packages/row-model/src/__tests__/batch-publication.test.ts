import { expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "../index";

type Row = { id: number; team: string; score: number };
const helper = createColumnHelper<Row>();
const columns = [
  helper.accessor("team", { type: "text" }),
  helper.accessor("score", { type: "number", aggregate: "sum" }),
] as const;

function setup(grouped = false, length = 128) {
  const rows = Array.from({ length }, (_, id) => ({
    id,
    team: "A",
    score: 1,
  }));
  const getRowId = vi.fn((row: Row) => row.id);
  const model = createLocalRowModel({
    rows,
    columns,
    getRowId,
    transitionClock: () => 0,
    query: grouped
      ? {
          rowGroups: [{ columnId: "team" }],
          filters: [{ columnId: "score", operator: "gte", value: 1 }],
          sort: [],
        }
      : undefined,
  });
  const internal = model as typeof model & {
    ɵpublishBatchRows?(next: readonly Row[]): void;
  };
  getRowId.mockClear();
  return {
    rows,
    model,
    getRowId,
    publish(next: readonly Row[]) {
      if (internal.ɵpublishBatchRows) internal.ɵpublishBatchRows(next);
      else model.setRows(next);
    },
    snapshot: () => model.getState().snapshot,
  };
}

test("publishes and replays 16 new references in one revision without reading every ID", () => {
  const { rows, model, publish, snapshot, getRowId } = setup();
  const saved = rows.map((row, i) =>
    i % 8 === 7 ? { ...row, score: 2 } : row,
  );
  const notified = vi.fn();
  model.subscribe(notified);
  for (const next of [saved, rows, saved]) {
    const before = snapshot();
    getRowId.mockClear();
    notified.mockClear();
    publish(next);
    expect(getRowId).toHaveBeenCalledTimes(16);
    expect(snapshot().revision).toBe(before.revision + 1);
    expect(notified).toHaveBeenCalledOnce();
    expect(model.changesSince(before.revision).kind).toBe("changes");
    expect(snapshot().dataRowAt(127)?.row).toBe(next[127]);
    expect(before.dataRowAt(127)?.row).not.toBe(next[127]);
  }
  publish([...saved]);
  expect(notified).toHaveBeenCalledOnce();
});

test.each([
  [1, [0]],
  [3, [1, 2]],
  [8, [2]],
  [16, [0, 1, 2, 3, 4, 15]],
  [17, [3, 4, 9, 15, 16]],
  [18, [4, 10, 17]],
  [19, [16, 17, 18]],
] as const)(
  "checks every position in a %i-row publication, including adjacent and trailing edits",
  (length, indices) => {
    const { rows, publish, getRowId, snapshot } = setup(false, length);
    const next = rows.slice();
    for (const index of indices) next[index] = { ...rows[index], score: 2 };
    publish(next);
    expect(getRowId.mock.calls.map(([row]) => row.id)).toEqual(indices);
    for (let i = 0; i < length; i++)
      expect(snapshot().dataRowAt(i)?.row).toBe(next[i]);
    getRowId.mockClear();
    publish(next.slice());
    expect(getRowId).not.toHaveBeenCalled();
    expect(snapshot().revision).toBe(1);
  },
);

test("updates closed groups, filtered membership, summaries and a retained distinct dictionary", async () => {
  const { rows, model, publish, snapshot } = setup(true);
  model.acquireSummaryScopes!(["all", "filtered"]);
  await model.distinctValues("score").finished;
  const next = [...rows];
  next[0] = { ...rows[0], score: -1 };
  next[1] = { ...rows[1], score: 3 };
  const before = snapshot();
  publish(next);
  expect(model.changesSince(before.revision).kind).toBe("changes");
  expect(snapshot().rowAt(0)).toMatchObject({
    kind: "group",
    aggregates: { score: 129 },
  });
  expect(snapshot().getSummary!("filtered")?.values.score).toBe(129);
  expect(snapshot().getSummary!("all")?.values.score).toBe(128);
  expect((await model.distinctValues("score").finished).values).toMatchObject([
    { value: -1, count: 1 },
    { value: 1, count: 126 },
    { value: 3, count: 1 },
  ]);
  model.expandAll();
  expect(snapshot().dataRowAt(0)?.row).toBe(next[1]);
});

test("an independent transaction invalidates the array even during a publication notification", () => {
  const { rows, model, publish, snapshot } = setup();
  const unsubscribe = model.subscribe(() => {
    unsubscribe();
    model.applyTransaction({ update: [{ id: 3, changes: { score: 8 } }] });
  });
  const next = [...rows];
  next[0] = { ...rows[0], score: 5 };
  publish(next);
  expect(snapshot().dataRowAt(3)?.row.score).toBe(8);
  const revision = snapshot().revision;
  publish([...next]);
  expect(model.changesSince(revision).kind).toBe("reset");
  expect(snapshot().dataRowAt(3)?.row).toBe(rows[3]);
});

test("public setRows checks all IDs, then seeds publication after reordering and a rejected replacement", () => {
  const { rows, model, publish, snapshot, getRowId } = setup();
  const reordered = [...rows].reverse();
  model.setRows(reordered);
  expect(getRowId).toHaveBeenCalledTimes(rows.length);
  const revision = snapshot().revision;
  const next = [...reordered];
  next[0] = { ...reordered[0], score: 5 };
  const invalid = [...next];
  invalid[1] = invalid[0];
  expect(() => publish(invalid)).toThrow(/duplicate row id/i);
  expect(snapshot().revision).toBe(revision);
  getRowId.mockClear();
  publish(next);
  expect(getRowId).toHaveBeenCalledOnce();
  expect(snapshot().dataRowAt(0)?.row).toBe(next[0]);
  expect(snapshot().dataRowAt(1)?.row).toBe(next[1]);
});

test.each(["length", "order", "identity", "wide", "history", "iterator"])(
  "falls back to full setRows semantics for %s changes",
  (kind) => {
    const { rows, model, publish, snapshot, getRowId } = setup();
    const next = [...rows];
    next[0] = { ...rows[0], score: 2 };
    if (kind === "length") next.pop();
    if (kind === "order") [next[1], next[2]] = [next[2], next[1]];
    if (kind === "identity") next[0] = { ...next[0], id: 200 };
    if (kind === "wide") for (let i = 1; i <= 16; i++) next[i] = { ...rows[i] };
    if (kind === "history")
      createModelHistory(model, { owner: 1, policy: "allow-all" });
    if (kind === "iterator")
      Object.defineProperty(next, Symbol.iterator, {
        value: () => rows.slice().reverse().values(),
      });
    publish(next);
    expect(getRowId).toHaveBeenCalledTimes(next.length);
    expect(model.changesSince(0).kind).toBe("reset");
    expect(snapshot().dataRowAt(0)?.row).toBe([...next][0]);
    expect(snapshot().sourceRowCount).toBe(next.length);
  },
);

test("a failed identity check rejects publication without retrying the accessor", () => {
  const { rows, publish, getRowId, snapshot } = setup();
  const next = [...rows];
  next[0] = { ...rows[0], score: 10 };
  getRowId.mockImplementationOnce(() => {
    throw new Error("unavailable");
  });
  const before = snapshot();
  expect(() => publish(next)).toThrow(/row ID accessor failed/);
  expect(snapshot()).toBe(before);
  expect(getRowId).toHaveBeenCalledOnce();
});

test.runIf(!!global.gc)(
  "allows collection of the latest application array and falls back after collection",
  async () => {
    function makeModel() {
      const { rows, model, publish, getRowId } = setup();
      const next = [...rows];
      next[0] = { ...rows[0], score: 10 };
      publish(next);
      getRowId.mockClear();
      return {
        model,
        getRowId,
        publish,
        initial: new WeakRef(rows),
        latest: new WeakRef(next),
        echo: [...next],
      };
    }
    const { model, getRowId, publish, initial, latest, echo } = makeModel();
    for (let i = 0; i < 6; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      global.gc!();
    }
    expect(initial.deref()).toBeUndefined();
    expect(latest.deref()).toBeUndefined();
    publish(echo);
    expect(getRowId).toHaveBeenCalledTimes(echo.length);
    expect(model.getState().snapshot.dataRowAt(0)?.row).toBe(echo[0]);
  },
);
