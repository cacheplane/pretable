import { expect, test } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "../index";

interface Row {
  id: number;
  team: string;
  score: number;
  note?: string | undefined;
}

const helper = createColumnHelper<Row>();
const columns = [
  helper.accessor("team", { type: "text" }),
  helper.accessor("score", { type: "number", aggregate: "sum" }),
] as const;
const rows: Row[] = [
  { id: 1, team: "a", score: 1 },
  { id: 2, team: "b", score: 2 },
];
const options = { owner: "dataset", policy: "allow-all" } as const;
const cell = (rowId: number, changes: Partial<Row>) => ({
  rowId,
  columnId: "score",
  changes,
});

test("refuses the entire history batch for a missing final ID while public updates ignore it", async () => {
  const model = createLocalRowModel({ rows, columns });
  const before = model.getState().snapshot;
  const history = createModelHistory(model, options);
  const paste = history.begin("paste")!;
  expect(paste.capture(1)).toBe(true);
  expect(paste.capture(99)).toBe(false);
  const cells = [cell(1, { score: 4 }), cell(99, { score: 5 })];
  expect(await paste.submit(cells)).toMatchObject({
    status: "refused",
    reason: "missing",
  });
  expect(model.getState().snapshot.revision).toBe(before.revision);
  expect(model.getState().snapshot.firstDataRow()?.row).toBe(rows[0]);
  expect(history.getSnapshot().canUndo).toBe(false);

  expect(
    model.applyTransaction({
      update: cells.map(({ rowId, changes }) => ({ id: rowId, changes })),
    }),
  ).toMatchObject({ updated: 1, ignored: 1, revision: 1 });
});

test("commits one revision per gesture, including real key deletion, before notifying observers", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  const observed: number[][] = [];
  const inspect = () => {
    const state = history.getSnapshot();
    if (!state.pending)
      observed.push([
        model.getState().snapshot.revision,
        state.undoCount,
        state.redoCount,
      ]);
  };
  history.subscribe(inspect);
  model.subscribe(() => {
    throw new Error("observer failure");
  });
  model.subscribe(inspect);
  const paste = history.begin("paste")!;
  paste.capture(1);
  paste.capture(2);
  const result = await paste.submit([
    cell(1, { score: 10, note: undefined }),
    cell(2, { score: 20 }),
  ]);
  expect(result).toMatchObject({ status: "committed", changedFields: 3 });
  expect(model.getState().snapshot.dataRowAt(1)?.row.score).toBe(20);
  expect(
    Object.hasOwn(model.getState().snapshot.dataRowAt(0)!.row, "note"),
  ).toBe(true);
  expect(await history.undo()).toMatchObject({ status: "committed" });
  expect(model.getState().snapshot.dataRowAt(0)?.row).toStrictEqual(rows[0]);
  expect(await history.redo()).toMatchObject({ status: "committed" });
  expect(
    Object.hasOwn(model.getState().snapshot.dataRowAt(0)!.row, "note"),
  ).toBe(true);
  expect(model.changesSince(0)).toMatchObject({
    kind: "changes",
    changes: [{}, {}, {}],
  });
  expect(observed).toEqual([
    [1, 1, 0],
    [1, 1, 0],
    [2, 0, 1],
    [2, 0, 1],
    [3, 1, 0],
    [3, 1, 0],
  ]);
});

test("binds one controller, revokes outstanding work on owner replacement and detaches on disposal", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  expect(history.isForModel(model)).toBe(true);
  expect(history.isForModel(createLocalRowModel({ rows, columns }))).toBe(
    false,
  );
  expect(() => createModelHistory(model, options)).toThrow(/already/);
  const edit = history.begin("edit")!;
  edit.capture(1);
  const replacement = createModelHistory(model, { ...options, owner: "new" });
  expect(await edit.submit([cell(1, { score: 10 })])).toMatchObject({
    reason: "disposed",
  });
  expect(history.isForModel(model)).toBe(false);
  expect(history.begin("edit")).toBeUndefined();
  expect(replacement.isForModel(model)).toBe(true);
  replacement.dispose();
  expect(replacement.isForModel(model)).toBe(false);
  const fresh = createModelHistory(model, { ...options, owner: "new" });
  history.dispose();
  expect(fresh.isForModel(model)).toBe(true);
  model.dispose();
  expect(fresh.isForModel(model)).toBe(false);
  expect(await fresh.undo()).toMatchObject({ reason: "disposed" });
  expect(() => createModelHistory(model, options)).toThrow();
});

test("validates authorization after derivation and rolls back the whole draft on errors", async () => {
  let generation = 0;
  let derive = () => {};
  const model = createLocalRowModel({
    rows,
    columns: [
      helper.accessor(
        "score",
        (row) => {
          if (row.id === 2) derive();
          return row.score;
        },
        { type: "number" },
      ),
    ],
    query: {
      sort: [{ columnId: "score", direction: "asc" }],
      filters: [],
      rowGroups: [],
    },
  });
  const history = createModelHistory(model, {
    owner: 1,
    policy: { generation: () => generation, authorize: () => true },
  });
  const before = model.getState();
  const paste = () => {
    const lease = history.begin("paste")!;
    lease.capture(1);
    lease.capture(2);
    return lease.submit([cell(1, { score: 10 }), cell(2, { score: 20 })]);
  };
  derive = () => {
    generation++;
  };
  expect(await paste()).toMatchObject({ reason: "stale" });
  expect(model.getState()).toBe(before);
  derive = () => {
    throw new Error("failed accessor");
  };
  expect(await paste()).toMatchObject({ reason: "error" });
  expect(model.getState()).toBe(before);
  derive = () => {
    model.applyTransaction({ remove: [1] });
  };
  expect(await paste()).toMatchObject({ reason: "error" });
  expect(model.getState()).toBe(before);
  derive = () => {};
  expect(await paste()).toMatchObject({ status: "committed" });
  expect(model.getState().snapshot.revision).toBe(1);
});

test("preserves unrelated external writes and invalidates redo before any observers see conflicting writes", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  const edit = history.begin("edit")!;
  edit.capture(1);
  await edit.submit([cell(1, { score: 3 })]);
  const external = (changes: Partial<Row>) =>
    model.applyTransaction({ update: [{ id: 1, changes }] });
  external({ note: "other" });
  expect(await history.undo()).toMatchObject({ status: "committed" });
  expect(model.getState().snapshot.firstDataRow()?.row).toStrictEqual({
    ...rows[0],
    note: "other",
  });
  external({ score: 1, note: "new" });
  expect(history.getSnapshot().canRedo).toBe(true);
  const observed: boolean[] = [];
  model.subscribe(() => observed.push(history.getSnapshot().canRedo));
  external({ score: 4 });
  expect(observed).toEqual([false]);
  expect(history.getSnapshot().redoCount).toBe(0);
});

test("clears undo and cancels pending replay on effective removal and setRows, including unchanged replacement", async () => {
  const model = createLocalRowModel({ rows, columns });
  let approve!: (value: boolean) => void;
  const history = createModelHistory(model, {
    owner: 1,
    policy: {
      generation: () => 1,
      authorize: ({ direction }) =>
        direction === "undo"
          ? new Promise<boolean>((resolve) => {
              approve = resolve;
            })
          : true,
    },
  });
  async function edit(score: number) {
    const lease = history.begin("edit")!;
    lease.capture(1);
    expect(await lease.submit([cell(1, { score })])).toMatchObject({
      status: "committed",
    });
  }
  await edit(4);
  model.applyTransaction({ remove: [99] });
  expect(history.getSnapshot().canUndo).toBe(true);
  const undo = history.undo();
  model.applyTransaction({ remove: [1] });
  model.applyTransaction({ add: [{ ...rows[0]!, score: 4 }] });
  approve(true);
  expect(await undo).toMatchObject({ reason: "cancelled" });
  expect(history.getSnapshot().undoCount).toBe(0);
  await edit(5);
  model.setRows(rows);
  expect(history.getSnapshot().undoCount).toBe(0);
  const lease = history.begin("edit")!;
  lease.capture(1);
  const revision = model.getState().snapshot.revision;
  expect(model.setRows(rows).revision).toBe(revision);
  expect(await lease.submit([cell(1, { score: 7 })])).toMatchObject({
    reason: "cancelled",
  });
});

test("clears on changed schema accessors, including inactive columns, and preserves aggregate-only changes", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  const lease = history.begin("edit")!;
  lease.capture(1);
  await lease.submit([cell(1, { score: 10 })]);
  const score = { ...columns[1], aggregate: "max" as const };
  await model.setDerivations([columns[0], score]).finished;
  expect(history.getSnapshot().canUndo).toBe(true);
  const relabeled = helper.accessor("team", { type: "text", header: "Group" });
  await model.setDerivations([relabeled, score]).finished;
  expect(history.getSnapshot().canUndo).toBe(true);
  const team = {
    ...columns[0],
    accessor: (row: Row) => row.team.toUpperCase(),
  };
  await model.setDerivations([team, score]).finished;
  expect(history.getSnapshot().canUndo).toBe(false);
  const another = history.begin("edit")!;
  another.capture(1);
  await another.submit([cell(1, { score: 20 })]);
  await model.setDerivations([
    team,
    { ...score, accessor: (row: Row) => -row.score },
  ]).finished;
  expect(history.getSnapshot().canUndo).toBe(false);
});

test("replays a filtered and collapsed paste and updates grouped summaries, distinct values and sorting", async () => {
  const model = createLocalRowModel({
    rows,
    columns,
    transitionClock: () => 0,
  });
  model.acquireSummaryScopes!(["all", "filtered"]);
  const history = createModelHistory(model, options);
  const paste = history.begin("paste")!;
  paste.capture(1);
  paste.capture(2);
  await paste.submit([cell(1, { score: 20 }), cell(2, { score: 10 })]);
  await model.setQuery({
    filters: [{ columnId: "team", operator: "startsWith", value: "b" }],
    rowGroups: [{ columnId: "team" }],
    sort: [],
  }).finished;
  model.collapseAll();
  const snapshot = () => model.getState().snapshot;
  const before = snapshot().revision;
  await model.distinctValues("score", { population: "all" }).finished;
  expect(await history.undo()).toMatchObject({ status: "committed" });
  expect(snapshot().revision).toBe(before + 1);
  expect(snapshot().visibleDataRowCount).toBe(0);
  expect(snapshot().rowAt(0)).toMatchObject({
    kind: "group",
    aggregates: { score: 2 },
  });
  expect(snapshot().getSummary!("all")?.values.score).toBe(3);
  expect(snapshot().getSummary!("filtered")?.values.score).toBe(2);
  expect(
    (await model.distinctValues("score", { population: "all" }).finished)
      .values,
  ).toEqual([
    { value: 1, count: 1 },
    { value: 2, count: 1 },
  ]);
  await model.setQuery({
    filters: [],
    rowGroups: [],
    sort: [{ columnId: "score", direction: "asc" }],
  }).finished;
  expect(await history.redo()).toMatchObject({ status: "committed" });
  expect(snapshot().firstDataRow()?.rowId).toBe(2);
  expect(snapshot().getSummary!("all")?.values.score).toBe(30);
});

test("refuses a copied binding on a different model before replacing the real owner", () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  expect(() =>
    createModelHistory({ ...model }, { ...options, owner: "copy" }),
  ).toThrow();
  expect(history.isForModel(model)).toBe(true);
});

test("rejects a target change during approval, tolerates unrelated rows and refuses conflicting or unsafe batches", async () => {
  const model = createLocalRowModel({ rows, columns });
  let approve!: (decision: boolean) => void;
  const history = createModelHistory(model, {
    owner: "check",
    policy: {
      generation: () => 1,
      authorize: () =>
        new Promise<boolean>((resolve) => {
          approve = resolve;
        }),
    },
  });
  function edit() {
    const lease = history.begin("edit")!;
    lease.capture(1);
    return lease.submit([cell(1, { score: 7, team: "b" })]);
  }
  const first = edit();
  model.applyTransaction({ update: [{ id: 1, changes: { note: "locked" } }] });
  approve(true);
  expect(await first).toMatchObject({ reason: "stale" });
  const second = edit();
  model.applyTransaction({ update: [{ id: 2, changes: { note: "other" } }] });
  approve(true);
  expect(await second).toMatchObject({ status: "committed" });
  model.applyTransaction({ update: [{ id: 1, changes: { score: 5 } }] });
  const before = model.getState();
  expect(await history.undo()).toMatchObject({ reason: "conflict" });
  expect(history.getSnapshot().undoCount).toBe(1);
  const paste = history.begin("paste")!;
  paste.capture(1);
  paste.capture(2);
  const bad = paste.submit([cell(1, { score: 4 }), cell(2, { id: 9 })]);
  approve(true);
  expect(await bad).toMatchObject({ reason: "unsupported" });
  expect(model.getState()).toBe(before);
  model.applyTransaction({ update: [{ id: 1, changes: { score: 7 } }] });
  const retry = history.undo();
  approve(true);
  expect(await retry).toMatchObject({ status: "committed" });
  expect(model.getState().snapshot.firstDataRow()?.row).toStrictEqual({
    ...rows[0],
    note: "locked",
  });
});

test("seeded normalized commands round-trip every field state, source order and total against an eager oracle", async () => {
  let seed = 0xa4c736b;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const initial: Row[] = Array.from({ length: 13 }, (_, id) => ({
    id,
    team: String(id % 3),
    score: id,
    ...(id % 2 ? { note: undefined } : {}),
  }));
  const model = createLocalRowModel({
    columns,
    rows: initial,
    transitionClock: () => 0,
  });
  model.acquireSummaryScopes!(["all"]);
  let normalized = 0;
  const history = createModelHistory(model, {
    ...options,
    normalize({ fields }) {
      normalized++;
      return fields.map((field) =>
        field.key === "score" && field.after.present
          ? {
              ...field,
              after: {
                present: true as const,
                value: Math.round(Number(field.after.value)),
              },
            }
          : field,
      );
    },
  });
  const oracle = [initial.map((row) => ({ ...row }))];
  function check(expected: Row[]) {
    const snapshot = model.getState().snapshot;
    expect(expected.map((_, i) => snapshot.dataRowAt(i)?.row)).toStrictEqual(
      expected,
    );
    expect(snapshot.getSummary!("all")?.values.score).toBe(
      expected.reduce((sum, r) => sum + r.score, 0),
    );
  }
  for (let step = 0; step < 80; step++) {
    const expected = oracle.at(-1)!.map((row) => ({ ...row }));
    const count = random(8) + 1;
    const lease = history.begin(count === 1 ? "edit" : "paste")!;
    const cells = Array.from({ length: count }, () => {
      const id = random(expected.length);
      const score = random(100) + 0.75;
      const changes = {
        score,
        ...(random(3)
          ? { note: random(2) ? String(random(5)) : undefined }
          : {}),
      };
      expected[id] = {
        ...expected[id]!,
        ...changes,
        score: Math.floor(score) + 1,
      };
      lease.capture(id);
      return cell(id, changes);
    });
    const result = await lease.submit(cells);
    expect(result.status).not.toBe("refused");
    check(expected);
    if (result.status === "committed") oracle.push(expected);
  }
  expect(history.getSnapshot().undoCount).toBe(oracle.length - 1);
  for (let i = oracle.length - 2; i >= 0; i--) {
    expect((await history.undo()).status).toBe("committed");
    check(oracle[i]!);
  }
  for (const expected of oracle.slice(1)) {
    expect((await history.redo()).status).toBe("committed");
    check(expected);
  }
  expect(normalized).toBe(80);
});

test("refuses reentrant replay from model observers until the writer returns", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  let nested: ReturnType<typeof history.undo> | undefined;
  const unsubscribe = model.subscribe(() => {
    unsubscribe();
    nested = history.undo();
  });
  const edit = history.begin("edit")!;
  edit.capture(1);
  expect(await edit.submit([cell(1, { score: 8 })])).toMatchObject({
    status: "committed",
  });
  expect(await nested).toMatchObject({ reason: "busy" });
  expect(model.getState().snapshot.revision).toBe(1);
  expect(history.getSnapshot().canUndo).toBe(true);
});

test.each([
  "getRow",
  "getRowId",
  "getVersion",
  "compareAndSwap",
  "compareAndSwapRange",
  "write",
])(
  "rejects application option %s before replacing a model owner",
  async (key) => {
    const model = createLocalRowModel({ rows, columns });
    const history = createModelHistory(model, options);
    const edit = history.begin("edit")!;
    edit.capture(1);
    const mixed = { ...options, owner: "replacement", [key]: () => false };
    expect(() => createModelHistory(model, mixed)).toThrow(/application/i);
    expect(history.isForModel(model)).toBe(true);
    expect(model.getState().snapshot.revision).toBe(0);
    expect((await edit.submit([cell(1, { score: 4 })])).status).toBe(
      "committed",
    );
  },
);

test("rechecks a range after model derivations and before publishing any revision", async () => {
  let invalidate = false;
  let current = true;
  const model = createLocalRowModel({
    rows,
    columns: [
      helper.accessor(
        "score",
        (row) => {
          if (invalidate) current = false;
          return row.score;
        },
        { type: "number" },
      ),
    ],
    query: {
      sort: [{ columnId: "score", direction: "asc" }],
      filters: [],
      rowGroups: [],
    },
  });
  const history = createModelHistory(model, options);
  const before = model.getState();
  const apply = () => {
    const lease = history.begin("edit", {
      columnId: "score",
      key: "score",
      isCurrent: () => current,
      validate: ({ fields }) => fields.length === 2,
    })!;
    lease.capture(1);
    lease.capture(2);
    return lease.submit([cell(1, { score: 2 }), cell(2, { score: 2 })]);
  };
  invalidate = true;
  expect(await apply()).toMatchObject({ reason: "stale" });
  expect(model.getState()).toBe(before);
  expect(history.getSnapshot().undoCount).toBe(0);
  invalidate = false;
  current = true;
  expect(await apply()).toMatchObject({
    status: "committed",
    changedFields: 1,
  });
  expect(model.getState().snapshot.revision).toBe(1);
});

test("publishes one model fill and replays the saved value after the source changes", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, options);
  const lease = history.begin("edit", {
    mode: "fillDown",
    columnId: "score",
    key: "score",
    isCurrent: () => true,
    validate: ({ fields }) => fields.length === 1 && fields[0].rowId === 2,
  })!;
  lease.preflight(2, 1);
  lease.capture(1);
  lease.capture(2);
  expect(await lease.submit([cell(2, { score: 1 })])).toMatchObject({
    status: "committed",
    changedFields: 1,
  });
  expect(history.supportsFillDown).toBe(true);
  expect(model.getState().snapshot.revision).toBe(1);
  expect(model.getState().snapshot.dataRowAt(0)?.row).toBe(rows[0]);
  expect(await history.undo()).toMatchObject({ status: "committed" });
  model.applyTransaction({ update: [{ id: 1, changes: { score: 99 } }] });
  expect(await history.redo()).toMatchObject({ status: "committed" });
  expect(model.getState().snapshot.dataRowAt(0)?.row.score).toBe(99);
  expect(model.getState().snapshot.dataRowAt(1)?.row.score).toBe(1);
});

test.each(["dispose", "unchanged", "fill source"])(
  "guards %s during range model publication",
  async (mode) => {
    const source = rows.map((row) => ({ ...row }));
    // Keep this source mutable also in development, where the model normally
    // freezes rows and falls back to fingerprinting if freezing is unsupported.
    source[1] = new Proxy(source[1]!, { preventExtensions: () => false });
    let derive = () => {};
    const model = createLocalRowModel({
      rows: source,
      columns: [
        helper.accessor(
          "score",
          (row) => {
            derive();
            return row.score;
          },
          { type: "number" },
        ),
      ],
      query: {
        sort: [{ columnId: "score", direction: "asc" }],
        filters: [],
        rowGroups: [],
      },
    });
    const history = createModelHistory(model, options);
    const fill = mode === "fill source";
    const lease = history.begin("edit", {
      mode: fill ? "fillDown" : undefined,
      columnId: "score",
      key: "score",
      isCurrent: () => true,
      validate: () => true,
    })!;
    lease.preflight(2, 1);
    lease.capture(fill ? 2 : 1);
    lease.capture(fill ? 1 : 2);
    derive = () => {
      if (mode === "dispose") history.dispose();
      else source[1]!.score = 4;
    };
    expect(
      await lease.submit(
        fill
          ? [cell(1, { score: 2 })]
          : [cell(1, { score: 2 }), cell(2, { score: 2 })],
      ),
    ).toMatchObject({ reason: mode === "dispose" ? "disposed" : "conflict" });
    expect(model.getState().snapshot.revision).toBe(0);
    expect(model.getState().snapshot.dataRowAt(0)?.row.score).toBe(1);
  },
);
