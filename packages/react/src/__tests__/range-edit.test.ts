import {
  GROUP_COLUMN_ID,
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type PretableModelHistoryOptions,
} from "@pretable/core";
import { expect, test, vi } from "vitest";
import { ROW_SELECT_COLUMN_ID } from "../constants";
import {
  assertRangeEdit,
  beginRangeEdit,
  resolveRangeEdit,
} from "../range-edit";
import type { PretableColumn } from "../types";

type Order = {
  id: number;
  team: string;
  status: string;
  active: boolean;
  amount: number;
  day: string;
};
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("id", { type: "number" }),
  helper.accessor("team", { type: "text" }),
  {
    ...helper.accessor("status", { type: "enum" }),
    options: [{ value: "Pending" }, { value: "Ready" }],
  },
  helper.accessor("active", { type: "boolean" }),
  helper.accessor("amount", { type: "number" }),
  helper.accessor("day", { type: "date" }),
] as const;
const grant = {
  coverage: "complete",
  generation: 0,
  columnIds: ["status", "active", "day", "amount", "team"],
} as const;
const range = (a = 2, b = 4, columnId = "status", end = columnId) => ({
  start: { rowId: a, columnId },
  end: { rowId: b, columnId: end },
});

function setup({
  length = 5,
  grouped = false,
  columnId = "status",
  edit = {},
  prepareRows,
  options = {},
}: {
  length?: number;
  grouped?: boolean;
  columnId?: string;
  edit?: Partial<PretableColumn<Order>>;
  prepareRows?: (rows: Order[]) => void;
  options?: Partial<PretableModelHistoryOptions<number>>;
} = {}) {
  const rows: Order[] = Array.from({ length }, (_, i) => ({
    id: i + 1,
    team: String(i % 3),
    status: i === 2 ? "Ready" : "Pending",
    active: false,
    amount: 20,
    day: "2024-01-01",
  }));
  prepareRows?.(rows);
  const model = createLocalRowModel({
    rows,
    columns,
    initialExpansion: { kind: "expanded" },
    query: {
      filters: [],
      sort: [],
      rowGroups: grouped ? [{ columnId: "team" }] : [],
    },
  });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: "allow-all",
    ...options,
  });
  const displayed = columns.map((c) => ({
    ...c,
    editable: true,
    pinned: "left" as const,
    ...(c.id === columnId ? edit : {}),
  })) as unknown as PretableColumn<Order>[];
  const input = {
    model,
    grant,
    displayed,
    snapshot: model.getState().snapshot,
    ranges: [range(2, 4, columnId)],
    completeLocalTable: true,
    ready: true,
  };
  const area = resolveRangeEdit(input)!;
  const start = {
    area,
    snapshot: input.snapshot,
    history,
    isCurrent: () => true,
  };
  return { rows, history, input, start, model };
}

test("validates the read/write grant against the full schema and a guarded writer", () => {
  const { history } = setup();
  expect(() => assertRangeEdit(grant, columns, history)).not.toThrow();
  for (const bad of [
    { columnIds: ["typo"] },
    { columnIds: ["status", "status"] },
    { generation: -1 },
    { generation: 1.5 },
    { coverage: "partial" },
  ]) {
    expect(() =>
      assertRangeEdit({ ...grant, ...bad } as typeof grant, columns, history),
    ).toThrow(TypeError);
  }
  expect(() => assertRangeEdit(grant, columns, undefined)).toThrow(TypeError);
  expect(() =>
    assertRangeEdit(grant, columns, { supportsRangeEdit: false }),
  ).toThrow(TypeError);
});

test("counts accepted data ranks without scanning and declines ambiguous or unsupported selections", () => {
  const { input } = setup();
  const read = vi.fn(input.snapshot.dataRowAt);
  const args = { ...input, snapshot: { ...input.snapshot, dataRowAt: read } };
  expect(resolveRangeEdit(args)).toMatchObject({
    count: 3,
    first: 1,
    key: "status",
  });
  const status = input.displayed[2]!;
  for (const ranges of [
    [],
    [range(), range()],
    [range(1, 1)],
    [range(1, 3, "status", "amount")],
    [range(1, 99)],
    [range(1, 4, ROW_SELECT_COLUMN_ID, "status")],
    [range(1, 4, GROUP_COLUMN_ID)],
  ]) {
    expect(resolveRangeEdit({ ...args, ranges })).toBeUndefined();
  }
  for (const change of [
    { grant: undefined },
    { ready: false },
    { completeLocalTable: false },
    { folded: new Set(["status"]) },
    { displayed: [] },
    {
      displayed: [{ id: ROW_SELECT_COLUMN_ID }, status],
      ranges: [range(1, 5)],
    },
    { ranges: [range(1, 2, "id")], grant: { ...grant, columnIds: ["id"] } },
    { grant: { ...grant, columnIds: ["team"] } },
  ]) {
    expect(resolveRangeEdit({ ...args, ...change })).toBeUndefined();
  }
  for (const change of [
    { editable: false },
    { renderEditor: () => null },
    { formatEditValue: () => "•••" },
    { setValue: () => ({}) },
    { options: [] },
    { accessorKey: "team" },
    { accessor: () => "" },
    { value: () => "" },
  ]) {
    expect(
      resolveRangeEdit({ ...args, displayed: [{ ...status, ...change }] }),
    ).toBeUndefined();
  }
  expect(read).not.toHaveBeenCalled();
});

test("reviews reverse and forward offscreen ranges in leaf order across collapsed groups", async () => {
  const { input, model, start } = setup({ grouped: true, length: 27 });
  const group = input.snapshot.parentGroupOf({ kind: "data", rowId: 2 })!;
  model.setGroupExpanded(group.groupId, false);
  const snapshot = model.getState().snapshot;
  const ids = snapshot
    .range(0, snapshot.visibleRowCount)
    .flatMap((row) => (row.kind === "data" ? [row.rowId] : []));
  for (const first of [2, group.groupId as unknown as number]) {
    expect(
      resolveRangeEdit({ ...input, snapshot, ranges: [range(first, ids[1])] }),
    ).toBeUndefined();
  }
  for (const ranges of [
    [range(ids[1], ids.at(-2))],
    [range(ids.at(-2), ids[1])],
  ]) {
    const area = resolveRangeEdit({ ...input, snapshot, ranges })!;
    const session = beginRangeEdit({ ...start, snapshot, area })!;
    expect(await session.ready).toMatchObject({
      ids: ids.slice(1, -1),
      previousId: ids[0],
      nextId: ids.at(-1),
    });
    session.cancel();
  }
});

test("one normalized veto and policy see every target, including an unchanged one", async () => {
  const validate = vi.fn((_value: unknown) => true as const);
  const parseEditValue = vi.fn((raw: string) => raw.toLowerCase());
  const authorize = vi.fn(() => true);
  const { start, model, history } = setup({
    columnId: "team",
    edit: { validate, parseEditValue },
    options: {
      normalize: ({ fields }) =>
        fields.map((f) => ({ ...f, after: { present: true, value: "2" } })),
      policy: { generation: () => 0, authorize },
    },
  });
  const before = vi.fn();
  const session = beginRangeEdit({ ...start, beforeRowChange: before })!;
  expect(await session.ready).toMatchObject({
    mixed: true,
    value: undefined,
    ids: [2, 3, 4],
  });
  expect(await session.submit("ABC")).toMatchObject({
    status: "committed",
    changedFields: 2,
  });
  expect(parseEditValue).toHaveBeenCalledTimes(3);
  expect(validate.mock.calls.map((args) => args[0])).toEqual([
    "abc",
    "abc",
    "abc",
    "2",
    "2",
    "2",
  ]);
  expect(before).toHaveBeenCalledExactlyOnceWith(
    [2, 3, 4].map((rowId) =>
      expect.objectContaining({
        rowId,
        changes: { team: "2" },
        value: "2",
        row: expect.objectContaining({ team: "2" }),
      }),
    ),
  );
  expect(authorize).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      accepted: 3,
      fields: expect.arrayContaining([expect.objectContaining({ rowId: 3 })]),
    }),
  );
  expect(model.getState().snapshot.revision).toBe(1);
  expect(await history.undo()).toMatchObject({
    status: "committed",
    changedFields: 2,
  });
});

test("an unchanged locked target stops checks and refuses the whole gesture", async () => {
  const editable = vi.fn(({ row }: { row: Order }) => row.id !== 3);
  const { start, history } = setup({ edit: { editable } });
  const session = beginRangeEdit(start)!;
  await session.ready;
  expect(await session.submit("Ready")).toEqual({ status: "locked", rowId: 3 });
  expect(editable).toHaveBeenCalledTimes(2);
  expect(history.getSnapshot()).toMatchObject({ undoCount: 0 });
  expect(history.getSnapshot().pending).toBeUndefined();
});

test.each([
  ["active", false, "false", true],
  ["day", "2024-01-01", "2025-02-29", "2024-02-29"],
  ["amount", 20, "Infinity", "0"],
  ["status", undefined, "Unlisted", "Ready"],
] as const)(
  "checks %s drafts and keeps the review after invalid input",
  async (columnId, value, invalid, valid) => {
    const { start, model } = setup({ columnId });
    const session = beginRangeEdit(start)!;
    expect(await session.ready).toMatchObject({
      value,
      mixed: columnId === "status",
    });
    expect(await session.submit("")).toEqual({ status: "invalid" });
    expect(await session.submit(invalid)).toEqual({ status: "invalid" });
    expect(session.isActive()).toBe(true);
    expect(await session.submit(valid)).toMatchObject({ status: "committed" });
    expect(model.getState().snapshot.dataRowAt(1)?.row[columnId]).toEqual(
      columnId === "amount" ? 0 : valid,
    );
  },
);

test("false is an explicit value and validation can be corrected", async () => {
  let reject = true;
  const { start } = setup({
    columnId: "active",
    edit: { validate: () => (reject ? "private" : true) },
  });
  const session = beginRangeEdit(start)!;
  await session.ready;
  expect(await session.submit(true)).toEqual({ status: "invalid" });
  reject = false;
  expect(await session.submit(false)).toMatchObject({ status: "noop" });
});

test("checks every captured version again including unchanged targets in a rows store", async () => {
  const { start, rows } = setup();
  let version = 0;
  const swap = vi.fn(() => false);
  const history = createRowsHistory<Order, number>({
    owner: "orders",
    getRowId: (row) => row.id,
    getRow: (id) => rows[id - 1],
    getVersion: (row) => (row.id === 3 ? version : 0),
    compareAndSwap: swap,
    compareAndSwapRange: swap,
    policy: "allow-all",
  });
  const session = beginRangeEdit({ ...start, history })!;
  await session.ready;
  version++;
  expect(await session.submit("Ready")).toMatchObject({
    status: "refused",
    reason: "stale",
  });
  expect(swap).not.toHaveBeenCalled();
});

test("reentrant invalidation stops subsequent callbacks and cancels only this review", async () => {
  let current = true;
  const validate = vi.fn(() => {
    current = false;
    return true as const;
  });
  const { start, history } = setup({ edit: { validate } });
  const session = beginRangeEdit({ ...start, isCurrent: () => current })!;
  await session.ready;
  expect(await session.submit("Ready")).toMatchObject({
    status: "refused",
    reason: "stale",
  });
  expect(validate).toHaveBeenCalledTimes(1);
  const other = history.begin("paste")!;
  expect(beginRangeEdit(start)).toBeUndefined();
  session.cancel();
  expect(history.getSnapshot().pending).toBe("paste");
  other.cancel();
});

test("cancels a hung validator and releases the controller immediately", async () => {
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const { start, history } = setup({
    edit: {
      validate: () => {
        entered();
        return new Promise(() => {});
      },
    },
  });
  const session = beginRangeEdit(start)!;
  await session.ready;
  const pending = session.submit("Ready");
  await waiting;
  expect(await session.submit("Pending")).toMatchObject({
    status: "refused",
    reason: "busy",
  });
  session.cancel();
  expect(await pending).toMatchObject({
    status: "refused",
    reason: "cancelled",
  });
  expect(history.getSnapshot().pending).toBeUndefined();
});

test("refuses a range exceeding the history work budget before validation", async () => {
  const validate = vi.fn(() => true as const);
  const { input, start, history } = setup({
    length: 10000,
    edit: { validate },
  });
  const area = resolveRangeEdit({ ...input, ranges: [range(1, 10000)] })!;
  const session = beginRangeEdit({ ...start, area })!;
  expect(await session.ready).toBeUndefined();
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  expect(validate).not.toHaveBeenCalled();
});

test("retrying a late input error does not consume another range worth of space", async () => {
  let accept = false;
  const { start } = setup({
    columnId: "team",
    edit: {
      validate: (_value, { row }) => accept || row.id !== 4 || "invalid",
    },
  });
  const session = beginRangeEdit(start)!;
  await session.ready;
  const draft = "x".repeat(20000);
  for (let attempt = 0; attempt < 6; attempt++)
    expect(await session.submit(draft)).toEqual({ status: "invalid" });
  accept = true;
  expect(await session.submit(draft)).toMatchObject({ status: "committed" });
});

test("rejects synchronous invalidation even when the returned promise hangs", async () => {
  let current = true;
  const { start, history } = setup({
    edit: {
      editable: () => {
        current = false;
        return new Promise(() => {});
      },
    },
  });
  const session = beginRangeEdit({ ...start, isCurrent: () => current })!;
  await session.ready;
  const pending = session.submit("Ready");
  await Promise.resolve();
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(await pending).toMatchObject({ status: "refused", reason: "stale" });
});

test("rejects an invalid normalized enum before the model veto", async () => {
  const { start, history } = setup({
    options: {
      normalize: ({ fields }) =>
        fields.map((f) => ({
          ...f,
          after: { present: true, value: "Unknown" },
        })),
    },
  });
  const beforeRowChange = vi.fn();
  const session = beginRangeEdit({ ...start, beforeRowChange })!;
  await session.ready;
  expect(await session.submit("Ready")).toMatchObject({ status: "refused" });
  expect(beforeRowChange).not.toHaveBeenCalled();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test("rejects parser divergence before normalization can hide it", async () => {
  const normalize = vi.fn(() => false as const);
  const { start } = setup({
    columnId: "team",
    edit: { parseEditValue: (_raw, { row }) => row.team },
    options: { normalize },
  });
  const session = beginRangeEdit(start)!;
  await session.ready;
  expect(await session.submit("A")).toEqual({ status: "invalid" });
  expect(normalize).not.toHaveBeenCalled();
  session.cancel();
});

test("rejects noncanonical dates returned by parsers and normalization", async () => {
  const padded = " 2025-01-01 ";
  const parsed = setup({
    columnId: "day",
    edit: { parseEditValue: () => padded },
  });
  const first = beginRangeEdit(parsed.start)!;
  await first.ready;
  expect(await first.submit("2025-01-01")).toEqual({ status: "invalid" });
  first.cancel();

  const normalized = setup({
    columnId: "day",
    options: {
      normalize: ({ fields }) =>
        fields.map((f) => ({ ...f, after: { present: true, value: padded } })),
    },
  });
  const second = beginRangeEdit(normalized.start)!;
  await second.ready;
  expect(await second.submit("2025-01-01")).toMatchObject({
    status: "refused",
  });
  expect(normalized.history.getSnapshot().undoCount).toBe(0);
});

test("declines a direct custom identity field before revealing the review", async () => {
  const { input, rows } = setup({ columnId: "team", length: 3 });
  const model = createLocalRowModel({
    rows,
    columns,
    getRowId: (row) => row.team,
  });
  const snapshot = model.getState().snapshot;
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const ranges = [
    {
      start: { rowId: "0", columnId: "team" },
      end: { rowId: "2", columnId: "team" },
    },
  ];
  const area = resolveRangeEdit({ ...input, model, snapshot, ranges })!;
  const session = beginRangeEdit({
    area,
    snapshot,
    history,
    isCurrent: () => true,
  })!;
  expect(await session.ready).toBeUndefined();
  expect(history.getSnapshot().lastRefusal).toBe("unsupported");
});

test("declines an endpoint replaced between resolution and capture", async () => {
  const { start } = setup();
  const dataRowAt = (i: number) => start.snapshot.dataRowAt(i === 1 ? 0 : i);
  const session = beginRangeEdit({ ...start, snapshot: { dataRowAt } })!;
  expect(await session.ready).toBeUndefined();
  expect(start.history.getSnapshot().lastRefusal).toBe("stale");
});

test("allows editing amounts that happen to equal every selected row ID", async () => {
  const { input, rows } = setup({ columnId: "amount" });
  const model = createLocalRowModel({
    columns,
    rows: rows.map((row) => ({ ...row, amount: row.id })),
  });
  const snapshot = model.getState().snapshot;
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const area = resolveRangeEdit({ ...input, model, snapshot })!;
  const session = beginRangeEdit({
    area,
    snapshot,
    history,
    isCurrent: () => true,
  })!;
  expect(await session.ready).toMatchObject({ ids: [2, 3, 4] });
  expect(await session.submit("21")).toMatchObject({
    status: "committed",
    changedFields: 3,
  });
});

test.each([
  (row: Order) => (row.amount === 20 ? row.id : -1),
  (row: Order) => ("amount" in row ? row.id : -1),
  (row: Order) => (Object.hasOwn(row, "amount") ? row.id : -1),
])(
  "blocks review when any part of the ID depends on the selected field",
  async (getRowId) => {
    const { start, rows } = setup({ columnId: "amount" });
    const history = createRowsHistory<Order, number>({
      owner: "orders",
      getRowId,
      getRow: (id) => rows[id - 1],
      policy: "allow-all",
      compareAndSwap: () => false,
      compareAndSwapRange: () => false,
    });
    const session = beginRangeEdit({ ...start, history })!;
    expect(await session.ready).toBeUndefined();
    expect(history.getSnapshot().lastRefusal).toBe("unsupported");
    const edit = history.begin("edit")!;
    expect(edit.capture(2)).toBe(true);
    edit.cancel();
  },
);

const fillGrant = { ...grant, fillDown: true };
function fillSetup(options: Parameters<typeof setup>[0] = {}, end = 4) {
  const fixture = setup(options);
  const area = resolveRangeEdit({
    ...fixture.input,
    grant: fillGrant,
    operation: "fillDown",
    ranges: [range(end, 2, options.columnId)],
  })!;
  return { ...fixture, start: { ...fixture.start, area } };
}

test("Fill Down requires an explicit boolean grant and a source-aware controller", () => {
  const { input, history } = setup();
  expect(() => assertRangeEdit(fillGrant, columns, history)).not.toThrow();
  const legacy = { supportsRangeEdit: true };
  expect(() =>
    assertRangeEdit({ ...grant, fillDown: false }, columns, legacy),
  ).not.toThrow();
  expect(() => assertRangeEdit(fillGrant, columns, legacy)).toThrow(TypeError);
  for (const fillDown of [1, "yes", null]) {
    expect(() =>
      assertRangeEdit({ ...grant, fillDown } as typeof grant, columns, history),
    ).toThrow(TypeError);
  }
  expect(resolveRangeEdit({ ...input, operation: "fillDown" })).toBeUndefined();
  expect(resolveRangeEdit({ ...input, grant: fillGrant })?.operation).toBe(
    "apply",
  );
});

test("Fill Down rejects custom conversions and oversized selections before enumeration", () => {
  const { input } = setup({ length: 18 });
  const read = vi.fn(input.snapshot.dataRowAt);
  const args = {
    ...input,
    grant: fillGrant,
    operation: "fillDown" as const,
    snapshot: { ...input.snapshot, dataRowAt: read },
  };
  const status = input.displayed[2]!;
  const displayed = [{ ...status, parseEditValue: (raw: string) => raw }];
  expect(
    resolveRangeEdit({ ...args, displayed, operation: "apply" }),
  ).toBeDefined();
  expect(resolveRangeEdit({ ...args, displayed })).toBeUndefined();
  expect(
    resolveRangeEdit({
      ...args,
      displayed: [{ ...status, formatEditValue: () => "x" }],
    }),
  ).toBeUndefined();
  expect(resolveRangeEdit({ ...args, ranges: [range(17, 1)] })).toBeUndefined();
  expect(resolveRangeEdit({ ...args, ranges: [range(16, 1)] })?.count).toBe(16);
  expect(read).not.toHaveBeenCalled();
});

test("reverse Fill Down previews the top locked source and checks only ordered destinations, including matches", async () => {
  const editable = vi.fn(({ row }: { row: Order }) => row.id !== 2);
  const validate = vi.fn(
    (_value: unknown, { row }: { row: Order }) => row.id !== 2 || "locked",
  );
  const authorize = vi.fn(() => true);
  const beforeRowChange = vi.fn();
  const { start, model, history } = fillSetup({
    edit: { editable, validate },
    options: { policy: { generation: () => 1, authorize } },
  });
  const session = beginRangeEdit({ ...start, beforeRowChange })!;
  const review = await session.ready;
  expect(review).toMatchObject({
    ids: [2, 3, 4],
    previousId: 1,
    nextId: 5,
    fillDown: {
      source: { rowId: 2, value: "Pending" },
      destinations: [
        { rowId: 3, value: "Ready", matches: false },
        { rowId: 4, value: "Pending", matches: true },
      ],
      changed: 1,
      matched: 1,
    },
  });
  expect(editable).not.toHaveBeenCalled();
  expect(Object.isFrozen(review!.fillDown!.destinations[0])).toBe(true);
  expect(await session.submit()).toMatchObject({
    status: "committed",
    accepted: 2,
    changedFields: 1,
  });
  expect(editable.mock.calls.map(([input]) => input.row.id)).toEqual([3, 4]);
  expect(
    validate.mock.calls.map(([value, input]) => [value, input.row.id]),
  ).toEqual([
    ["Pending", 3],
    ["Pending", 4],
  ]);
  const destinations = [3, 4].map((rowId) =>
    expect.objectContaining({ rowId }),
  );
  expect(beforeRowChange).toHaveBeenCalledExactlyOnceWith(destinations);
  expect(authorize).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ fields: destinations }),
  );
  const status = () => model.getState().snapshot.dataRowAt(2)?.row.status;
  expect(status()).toBe("Pending");
  await history.undo();
  expect(status()).toBe("Ready");
  await history.redo();
  expect(status()).toBe("Pending");
});

test.each([
  ["active", false, true],
  ["amount", 0, 10],
  ["amount", -0, 0],
  ["day", "2024-02-29", "2024-03-01"],
  ["team", "  spaced  ", ""],
  ["status", "Ready", "Pending"],
] as const)(
  "two-cell Fill Down copies the stored %s scalar exactly",
  async (columnId, value, previous) => {
    const { start, model } = fillSetup(
      {
        columnId,
        prepareRows(rows) {
          Object.assign(rows[1]!, { [columnId]: value });
          Object.assign(rows[2]!, { [columnId]: previous });
        },
      },
      3,
    );
    const session = beginRangeEdit(start)!;
    expect((await session.ready)?.fillDown?.source.value).toBe(value);
    expect(await session.submit()).toMatchObject({
      status: "committed",
      changedFields: 1,
    });
    expect(model.getState().snapshot.dataRowAt(2)?.row[columnId]).toBe(value);
  },
);

test.each([
  ["team", undefined, "blank"],
  ["team", null, "blank"],
  ["team", "", "blank"],
  ["team", " \t ", "blank"],
  ["amount", Infinity, "invalid"],
  ["active", "false", "invalid"],
  ["day", "2025-02-29", "invalid"],
  ["status", "Unknown", "invalid"],
] as const)(
  "blocks %s source %s before checking editability",
  async (columnId, value, sourceError) => {
    const editable = vi.fn(() => true);
    const { start, history } = fillSetup({
      columnId,
      edit: { editable },
      prepareRows(rows) {
        if (value === undefined) Reflect.deleteProperty(rows[1]!, columnId);
        else Object.assign(rows[1]!, { [columnId]: value });
      },
    });
    const session = beginRangeEdit(start)!;
    expect((await session.ready)?.fillDown?.sourceError).toBe(sourceError);
    expect(await session.submit()).toEqual({ status: "invalid" });
    expect(editable).not.toHaveBeenCalled();
    session.cancel();
    expect(history.getSnapshot()).toMatchObject({ undoCount: 0 });
    expect(history.getSnapshot().pending).toBeUndefined();
  },
);

test("a locked matching destination blocks a mixed fill", async () => {
  const { start, history, model } = fillSetup({
    edit: { editable: ({ row }) => row.id !== 4 },
  });
  const session = beginRangeEdit(start)!;
  await session.ready;
  expect(await session.submit()).toEqual({ status: "locked", rowId: 4 });
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(model.getState().snapshot.revision).toBe(0);
});

test("an all-match preview skips write hooks and closing preserves Redo", async () => {
  const editable = vi.fn(() => false);
  const validate = vi.fn(() => true as const);
  const authorize = vi.fn(() => true);
  const beforeRowChange = vi.fn();
  const { input, start, model, history } = fillSetup({
    columnId: "active",
    edit: { editable, validate },
    options: { policy: { generation: () => 1, authorize } },
  });
  const apply = beginRangeEdit({
    ...start,
    area: resolveRangeEdit({ ...input, ranges: [range()] })!,
  })!;
  await apply.submit("Ready");
  await history.undo();
  authorize.mockClear();
  const session = beginRangeEdit({
    ...start,
    snapshot: model.getState().snapshot,
    beforeRowChange,
  })!;
  expect((await session.ready)?.fillDown).toMatchObject({
    changed: 0,
    matched: 2,
  });
  session.cancel();
  for (const hook of [editable, validate, authorize, beforeRowChange])
    expect(hook).not.toHaveBeenCalled();
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(history.getSnapshot().redoCount).toBe(1);
  expect(await history.redo()).toMatchObject({ status: "committed" });
});

test("cancelling Fill Down interrupts a hung validator and releases the lease", async () => {
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const { start, history } = fillSetup({
    edit: {
      validate: () => {
        entered();
        return new Promise(() => {});
      },
    },
  });
  const session = beginRangeEdit(start)!;
  expect((await session.ready)?.fillDown).toBeDefined();
  const pending = session.submit();
  await waiting;
  expect(await session.submit()).toMatchObject({ reason: "busy" });
  session.cancel();
  expect(await pending).toMatchObject({
    status: "refused",
    reason: "cancelled",
  });
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test("replacing the source with an equal row during validation blocks Fill Down", async () => {
  const validate = vi.fn(async () => {
    rows[1] = { ...rows[1]! };
    return true as const;
  });
  const { start, rows } = fillSetup({ edit: { validate } });
  const swap = vi.fn(() => false);
  const history = createRowsHistory<Order, number>({
    owner: "orders",
    getRowId: (row) => row.id,
    getRow: (id) => rows[id - 1],
    compareAndSwap: swap,
    compareAndSwapRange: swap,
    policy: "allow-all",
  });
  const session = beginRangeEdit({ ...start, history })!;
  expect(await session.submit()).toMatchObject({
    status: "refused",
    reason: "stale",
  });
  expect(swap).not.toHaveBeenCalled();
  expect(validate).toHaveBeenCalledTimes(1);
});

test("normalizing all destinations away from the previewed value blocks Fill Down before veto", async () => {
  const { start, history } = fillSetup({
    options: {
      normalize: ({ fields }) =>
        fields.map((field) => ({
          ...field,
          after: { present: true, value: "Ready" },
        })),
    },
  });
  const beforeRowChange = vi.fn();
  const session = beginRangeEdit({ ...start, beforeRowChange })!;
  expect(await session.submit()).toMatchObject({ status: "refused" });
  expect(beforeRowChange).not.toHaveBeenCalled();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test("Fill Down charges the typed preview against the working budget", async () => {
  const { start, history } = fillSetup({
    columnId: "team",
    prepareRows(rows) {
      rows[1]!.team = "x".repeat(300000);
    },
  });
  const session = beginRangeEdit(start)!;
  expect(await session.ready).toBeUndefined();
  expect(history.getSnapshot().lastRefusal).toBe("limit");
});

test("a policy change during capture prevents disclosure of the Fill Down review", async () => {
  let generation = 1;
  const { start, history } = fillSetup({
    options: {
      policy: { generation: () => generation, authorize: () => true },
    },
  });
  const session = beginRangeEdit({
    ...start,
    snapshot: {
      dataRowAt(i) {
        if (i === 3) generation++;
        return start.snapshot.dataRowAt(i);
      },
    },
  })!;
  expect(await session.ready).toBeUndefined();
  expect(history.getSnapshot().lastRefusal).toBe("stale");
});

test("revoking access before the review promise settles suppresses the captured preview", async () => {
  let generation = 1;
  const { start, history } = fillSetup({
    options: {
      policy: { generation: () => generation, authorize: () => true },
    },
  });
  const session = beginRangeEdit(start)!;
  generation++;
  expect(await session.ready).toBeUndefined();
  expect(history.getSnapshot().pending).toBeUndefined();
});

test("a veto that revokes permission releases even if its promise never settles", async () => {
  let generation = 1;
  const { start, history } = fillSetup({
    options: {
      policy: { generation: () => generation, authorize: () => true },
    },
  });
  const session = beginRangeEdit({
    ...start,
    beforeRowChange() {
      generation++;
      return new Promise(() => {});
    },
  })!;
  expect(await session.submit()).toMatchObject({
    status: "refused",
    reason: "stale",
  });
  expect(history.getSnapshot().pending).toBeUndefined();
});
