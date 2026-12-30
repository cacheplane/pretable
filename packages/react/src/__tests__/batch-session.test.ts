import { expect, test } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type PretableRowsHistoryOptions,
} from "@pretable/core";
import { createBatchSession, type BatchRequest } from "../batch-edit/session";
import { assertBatchEdit } from "../batch-edit/grant";
import type { PretableColumn } from "../types";

type Order = {
  id: string;
  status: string;
  amount: number | null;
  priority: string;
  rush?: boolean;
  note?: string;
  date: string | null;
};
type Request = BatchRequest<Order, string>;
type Options = PretableRowsHistoryOptions<Order, string>;
const helper = createColumnHelper<Order>();
const schema = [
  helper.accessor("status", { type: "text", editable: true }),
  helper.accessor("amount", { type: "number", editable: true }),
  {
    ...helper.accessor("priority", { type: "enum", editable: true }),
    options: [
      { value: "Normal", label: "Normal" },
      { value: "High", label: "High" },
    ],
  },
  helper.accessor("note", { type: "text", editable: true }),
  helper.accessor("rush", { type: "boolean", editable: true }),
  helper.accessor("date", { type: "date", editable: true }),
] as const;
const grant = {
  owner: "orders",
  coverage: "complete" as const,
  generation: 0,
  columnIds: schema.map((c) => c.id),
  rowLabel: (id: string) => "Order " + id,
};
function fixture(kind = "rows", opts: Partial<Options> = {}, count = 5) {
  const original: Order[] = Array.from({ length: count }, (_, i) => ({
    id: String(i + 1).padStart(4, "0"),
    amount: i === 0 ? 100 : i === 4 ? null : 20,
    status: "Pending",
    priority: "Normal",
    date: null,
  }));
  const rows = new Map(original.map((o) => [o.id, o]));
  const writes: Order[][] = [];
  const model = createLocalRowModel({ rows: original, columns: schema });
  const policy = { generation: () => 0, authorize: () => true };
  const options: Options = {
    owner: grant.owner,
    policy,
    getRow: (id) => rows.get(id),
    getRowId: (row) => row.id,
    compareAndSwap(batch) {
      if (
        !batch.rows.every(
          ({ rowId, previousRow }) => rows.get(rowId) === previousRow,
        )
      )
        return false;
      writes.push(batch.rows.map(({ row }) => row));
      for (const { rowId, row } of batch.rows) rows.set(rowId, row);
      return true;
    },
    compareAndSwapRange(batch) {
      return (
        batch.isCurrent() &&
        batch.targets.every(
          ({ rowId, version }) => rows.get(rowId) === version,
        ) &&
        options.compareAndSwap(batch)
      );
    },
    ...opts,
  };
  const history =
    kind === "model"
      ? createModelHistory(model, { owner: grant.owner, policy })
      : createRowsHistory(options);
  const columns = schema.map((c) => ({ ...c })) as PretableColumn<Order>[];
  const view: ReturnType<Request["getView"]> = {
    snapshot: model.getState().snapshot,
  };
  const request: Request = {
    grant: { ...grant },
    history,
    model,
    columns,
    getView: () => view,
    isCurrent: () => true,
  };
  const start = (extra: Partial<Request> = {}) =>
    createBatchSession({ ...request, ...extra });
  const session = start();
  const stage = async (id: string, column: string, value: unknown) => {
    const edit = session.capture(id, column)!;
    expect(await edit.ready).toBe(true);
    return edit.stage(value);
  };
  function publish() {
    if (kind === "rows") model.setRows([...rows.values()]);
    view.snapshot = model.getState().snapshot;
    session.refresh();
  }
  return {
    request,
    rows,
    history,
    model,
    columns,
    writes,
    session,
    stage,
    start,
    publish,
    view,
  };
}
test.each(["rows", "model"])(
  "stages three Orders corrections and waits for one %s publication",
  async (kind) => {
    const { session, stage, writes, history, model, publish } = fixture(kind);
    await stage("0002", "status", "Ready");
    await stage("0003", "amount", 55);
    await stage("0005", "priority", "High");
    expect(session.getSnapshot()).toMatchObject({
      draftCount: 3,
      dirty: true,
      phase: "editing",
    });
    expect(writes).toHaveLength(0);
    expect(history.getSnapshot().pending).toBeUndefined();
    const sum = () =>
      Array.from(
        { length: 5 },
        (_, i) => model.getState().snapshot.dataRowAt(i)!.row.amount ?? 0,
      ).reduce((a, b) => a + b, 0);
    expect(sum()).toBe(160);
    expect(await session.save()).toMatchObject({
      status: "committed",
      changedFields: 3,
    });
    expect(session.getSnapshot().phase).toBe("publishing");
    expect((await session.save()).status).toBe("refused");
    expect(history.getSnapshot().undoCount).toBe(1);
    publish();
    expect(session.getSnapshot()).toMatchObject({
      phase: "idle",
      dirty: false,
    });
    expect(sum()).toBe(195);
    expect(history.getSnapshot().nextUndo?.batchCount).toBe(3);
  },
);

test("admission requires a matching owner, complete coverage and unique direct fields", () => {
  const { columns, history, start } = fixture();
  for (const override of [
    { coverage: "partial" },
    { owner: "other" },
    { generation: -1 },
    { columnIds: [] },
    { columnIds: ["id"] },
    { columnIds: ["status", "status"] },
    { columnIds: ["unknown"] },
    { rowLabel: null },
  ]) {
    expect(() =>
      assertBatchEdit(
        { ...grant, ...override } as typeof grant,
        columns,
        history,
      ),
    ).toThrow(/batchEdit/);
  }
  for (const override of [
    { format: () => "" },
    { render: () => null },
    { formatEditValue: () => "" },
    { parseEditValue: () => "" },
    { renderEditor: () => null },
    { setValue: () => ({}) },
    { accessorKey: "amount" },
    { editable: false },
  ]) {
    expect(() =>
      start({
        columns: [{ ...columns[0]!, ...override }, ...columns.slice(1)],
      }),
    ).toThrow(/batchEdit/);
  }
  const accessor = () => "masked";
  expect(() =>
    start({
      columns: [
        Object.assign({}, columns[0]!, { accessor, value: accessor }),
        ...columns.slice(1),
      ],
    }),
  ).toThrow(/batchEdit/);
  expect(
    start({ grant: { ...grant, columnIds: ["amount"] } }).capture(
      "0001",
      "priority",
    ),
  ).toBeUndefined();
});

test("an untouched absent field is a guarded no-op and undefined cannot overwrite a proposal", async () => {
  const { session, stage, columns, writes } = fixture();
  const validated: unknown[] = [];
  columns[3]!.validate = (value) => {
    validated.push(value);
    return true;
  };
  const stale = session.capture("0001", "note")!;
  expect(await stage("0001", "note", undefined)).toBe(true);
  expect(await stale.stage(undefined)).toBe("stale");
  expect(await stage("0001", "amount", undefined)).toBe("invalid");
  expect(session.entries()).toHaveLength(0);
  expect(await stage("0001", "note", "")).toBe(true);
  expect(await stage("0001", "note", undefined)).toBe("invalid");
  expect(session.entries()).toMatchObject([{ value: "" }]);
  expect((await session.save()).status).toBe("committed");
  expect(validated).toEqual(["", ""]);
  expect(writes).toMatchObject([[{ note: "" }]]);
});

test("a validation failure clears hidden acknowledgement even after cancelling the editor", async () => {
  const { stage, session, columns, view, writes } = fixture();
  view.hidden = (id) => (id === "0002" ? "filtered" : undefined);
  await stage("0002", "status", "Ready");
  session.review();
  expect(session.acknowledged).toBe(true);
  columns[1]!.validate = () => "Invalid";
  const edit = session.capture("0003", "amount")!;
  expect(await edit.stage(45)).toBe("invalid");
  edit.cancel();
  expect(session.acknowledged).toBe(false);
  expect(await session.save()).toEqual({ status: "review" });
  expect(writes).toHaveLength(0);
});

test("preserves first edit order, typed blanks, absent properties, zero and false", async () => {
  const { session, stage, rows, history } = fixture();
  await stage("0002", "amount", null);
  await stage("0001", "rush", false);
  await stage("0003", "note", "");
  await stage("0002", "amount", 0);
  await stage("0004", "date", "2028-02-29");
  await stage("0005", "priority", "High");
  await stage("0005", "priority", "Normal");
  expect(
    session.entries().map((e) => [e.rowId, e.present, e.original, e.value]),
  ).toEqual([
    ["0002", true, 20, 0],
    ["0001", false, undefined, false],
    ["0003", false, undefined, ""],
    ["0004", true, null, "2028-02-29"],
  ]);
  expect(Object.isFrozen(session.entries()[0])).toBe(true);
  expect(Object.isFrozen(session.getSnapshot())).toBe(true);
  session.revert("0003", "note");
  await session.save();
  expect(rows.get("0001")!.rush).toBe(false);
  await history.undo();
  expect(rows.get("0001")).not.toHaveProperty("rush");
});
test.each([
  ["amount", Infinity],
  ["amount", "2"],
  ["priority", "Unknown"],
  ["date", "2025-02-29"],
  ["rush", 0],
  ["note", {}],
])("rejects unrepresentable %s %s", async (column, value) => {
  const { stage, session } = fixture();
  expect(await stage("0002", column as string, value)).toBe("invalid");
  expect(session.entries()).toHaveLength(0);
});

test("retains the first 16 changes when a cell or the combined working set exceeds its limit", async () => {
  const { stage, session } = fixture("rows", {}, 17);
  for (let i = 1; i <= 16; i++)
    expect(await stage(String(i).padStart(4, "0"), "note", "x")).toBe(true);
  expect(session.capture("0017", "note")).toBeUndefined();
  expect(await stage("0001", "note", "X".repeat(200000))).toBe("limit");
  expect(session.entries()[0]!.value).toBe("x");
  expect(await stage("0001", "note", "")).toBe(true);
  session.revert("0002", "note");
  expect(await stage("0017", "note", "ok")).toBe(true);
  session.discard();
  expect(session.getSnapshot().phase).toBe("idle");
  expect(session.capture("0001", "note")).toBeUndefined();
});

test("hidden changes require a fresh confirmation after view or draft changes and no idle refresh notifications", async () => {
  const { stage, session, view, writes } = fixture();
  await stage("0002", "status", "Ready");
  view.hidden = () => "filtered";
  session.refresh();
  expect(session.getSnapshot().hiddenCount).toBe(1);
  let changes = 0;
  session.subscribe(() => changes++);
  session.refresh();
  expect(changes).toBe(0);
  expect((await session.save()).status).toBe("review");
  expect(session.getSnapshot().phase).toBe("review");
  view.key = 1;
  expect((await session.save()).status).toBe("review");
  await stage("0002", "status", "New");
  expect((await session.save()).status).toBe("review");
  expect(writes).toHaveLength(0);
  expect((await session.save()).status).toBe("committed");
});

test("two surfaces conflict on the entire row, reapply needs explicit review, and use-current drops that row only", async () => {
  const { session, start, stage, rows } = fixture();
  const other = start();
  await stage("0002", "status", "Ready");
  await stage("0002", "amount", 50);
  await stage("0003", "amount", 55);
  const edit = other.capture("0002", "amount")!;
  await edit.ready;
  await edit.stage(30);
  await other.save();
  expect(session.getSnapshot().issueCount).toBe(2);
  expect(session.entries()[1]).toMatchObject({
    issue: "conflict",
    current: 30,
  });
  expect((await session.save()).status).toBe("refused");
  expect(await session.reapply("0002")).toBe(true);
  expect(session.entries()[1]).toMatchObject({ original: 30, value: 50 });
  expect(rows.get("0002")!.amount).toBe(30);
  rows.set("0002", { ...rows.get("0002")!, priority: "High" });
  session.refresh();
  session.useCurrent("0002");
  expect(session.entries().map((e) => e.rowId)).toEqual(["0003"]);
});

test("model veto sees one frozen prospective record per row, in first-edit order, once per save", async () => {
  const { start, columns, history } = fixture("model");
  const attempts: Order[][] = [];
  const session = start({
    beforeRowChange(changes) {
      attempts.push(changes.map((c) => c.row));
      expect(changes[0]!.row).toBe(changes[2]!.row);
      throw Error("private");
    },
  });
  const validated: Order[] = [];
  columns[1]!.validate = (_, input) => {
    validated.push(input.row);
    return true;
  };
  for (const [id, col, val] of [
    ["0001", "amount", 10],
    ["0002", "amount", 15],
    ["0001", "status", "Ready"],
  ] as const) {
    const edit = session.capture(id, col)!;
    await edit.ready;
    expect(await edit.stage(val)).toBe(true);
  }
  expect((await session.save()).status).toBe("refused");
  expect(attempts).toHaveLength(1);
  expect(attempts[0]![0]).toEqual(
    expect.objectContaining({ amount: 10, status: "Ready" }),
  );
  expect(attempts[0]![0]).toBe(attempts[0]![2]);
  expect(Object.isFrozen(attempts[0]![0])).toBe(true);
  expect(validated.at(-2)).toBe(attempts[0]![0]);
  expect(history.getSnapshot().undoCount).toBe(0);
  expect(session.getSnapshot().draftCount).toBe(3);
});

test("permission and validator failures keep the whole batch and use saved and complete rows respectively", async () => {
  const { stage, session, columns, writes } = fixture();
  await stage("0002", "status", "Ready");
  await stage("0002", "amount", 0);
  columns[1]!.editable = ({ row }) => row.status === "Ready";
  expect((await session.save()).status).toBe("refused");
  expect(session.entries()[1]!.issue).toBe("locked");
  columns[1]!.editable = true;
  columns[1]!.validate = (_, input) =>
    input.row.status === "Ready" ? "Needs amount" : true;
  expect((await session.save()).status).toBe("refused");
  expect(session.entries()[1]).toMatchObject({
    issue: "invalid",
    message: "Needs amount",
  });
  expect(writes).toEqual([]);
  columns[1]!.validate = () => true;
  expect((await session.save()).status).toBe("committed");
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
test("captured versions precede async permission, stale or cancelled editor answers cannot stage", async () => {
  const { session, rows, columns } = fixture();
  const gate = deferred<boolean>();
  columns[1]!.editable = () => gate.promise;
  const edit = session.capture("0002", "amount")!;
  rows.set("0002", { ...rows.get("0002")! });
  gate.resolve(true);
  expect(await edit.ready).toBe(false);
  columns[1]!.editable = true;
  const next = session.capture("0002", "amount")!;
  await next.ready;
  const late = deferred<true>();
  columns[1]!.validate = () => late.promise;
  const pending = next.stage(80);
  next.cancel();
  expect(await pending).toBe("stale");
  late.resolve(true);
  expect(session.entries()).toHaveLength(0);
});
test.each(["cancel", "barrier", "view", "grant", "version", "purge"])(
  "interrupts hung validation on %s without late writes",
  async (cause) => {
    const { session, stage, columns, request, history, view, writes, rows } =
      fixture();
    await stage("0002", "amount", 30);
    const gate = deferred<true>();
    const entered = deferred<boolean>();
    columns[1]!.validate = () => {
      entered.resolve(true);
      return gate.promise;
    };
    const pending = session.save();
    await entered.promise;
    expect(session.getSnapshot().phase).toBe("checking");
    expect((await session.save()).status).toBe("refused");
    if (cause === "cancel") session.cancel();
    if (cause === "barrier") history.barrier();
    if (cause === "view") view.key = 1;
    if (cause === "version") rows.set("0002", { ...rows.get("0002")! });
    if (cause === "grant") Object.assign(request.grant, { generation: 2 });
    if (cause === "purge") session.purge();
    session.refresh();
    expect((await pending).status).toBe("refused");
    expect(session.entries()).toHaveLength(
      ["barrier", "grant", "purge"].includes(cause) ? 0 : 1,
    );
    gate.resolve(true);
    await Promise.resolve();
    expect(writes).toEqual([]);
    expect(history.getSnapshot().pending).toBeUndefined();
  },
);

test.each(["rows", "model"])(
  "a newer matching revision acknowledges a %s save even if the first revision was skipped",
  async (kind) => {
    const { session, stage, history, publish } = fixture(kind);
    await stage("0002", "amount", 45);
    await session.save();
    await history.undo();
    expect(session.getSnapshot().phase).toBe("publishing");
    publish();
    expect(session.getSnapshot().phase).toBe("idle");
  },
);

test("refuses a changed authorization predicate during async validation and a changed report at confirmation", async () => {
  const { session, stage, columns, writes } = fixture();
  await stage("0002", "amount", 35);
  const gate = deferred<true>();
  const entered = deferred<boolean>();
  columns[1]!.validate = () => {
    entered.resolve(true);
    return gate.promise;
  };
  const saved = session.save();
  await entered.promise;
  columns[1]!.editable = false;
  gate.resolve(true);
  expect((await saved).status).toBe("refused");
  expect(writes).toEqual([]);
  const other = fixture("rows", {
    write(_proposal, confirm) {
      other.view.key = "new";
      confirm();
    },
  });
  await other.stage("0002", "amount", 55);
  expect((await other.session.save()).status).toBe("refused");
  expect(other.writes).toEqual([]);
});

test("losing direct read access purges all values during stage and invalidates the old editor", async () => {
  const { stage, session, columns } = fixture();
  await stage("0003", "amount", 35);
  const edit = session.capture("0002", "amount")!;
  expect(await edit.ready).toBe(true);
  columns[1]!.format = () => "masked";
  session.refresh();
  expect(session.entries()).toEqual([]);
  expect(edit.value).toBeUndefined();
  expect(await edit.stage(77)).toBe("stale");
});

test("hanging editor validation unwinds on a synchronous loss of coverage", async () => {
  let current = true;
  const { start, columns } = fixture();
  const session = start({ isCurrent: () => current });
  const edit = session.capture("0001", "status")!;
  await edit.ready;
  columns[0]!.validate = () => {
    current = false;
    return new Promise(() => {});
  };
  expect(await edit.stage("Waiting")).toBe("stale");
  expect(session.getSnapshot().phase).toBe("idle");
});

test("keeping the editor open permits correcting a validation error without losing earlier drafts", async () => {
  const { session, stage, columns } = fixture();
  await stage("0002", "amount", 35);
  columns[1]!.validate = (v) => (v === 0 ? "Positive amount" : true);
  const edit = session.capture("0002", "amount")!;
  expect(edit.value).toBe(35);
  expect(await edit.stage(0)).toBe("invalid");
  expect(edit.message).toBe("Positive amount");
  expect(session.entries()[0]!.value).toBe(35);
  expect(await edit.stage(45)).toBe(true);
  expect(edit.message).toBeUndefined();
  expect(session.entries()[0]!.value).toBe(45);
});

test("reapply revalidates one complete row and ignores obsolete or cancelled replies", async () => {
  const { stage, session, rows, columns } = fixture();
  await stage("0002", "amount", 35);
  await stage("0002", "status", "Ready");
  rows.set("0002", { ...rows.get("0002")!, priority: "High" });
  session.refresh();
  const gate = deferred<true>();
  const entered = deferred<Order>();
  columns[1]!.validate = (_, input) => {
    entered.resolve(input.row);
    return gate.promise;
  };
  const reapplying = session.reapply("0002");
  expect(await entered.promise).toMatchObject({
    priority: "High",
    status: "Ready",
    amount: 35,
  });
  expect(session.revert("0002", "amount")).toBe(false);
  rows.set("0002", { ...rows.get("0002")!, amount: 88 });
  session.refresh();
  expect(await reapplying).toBe(false);
  gate.resolve(true);
  expect(session.entries()[0]).toMatchObject({
    issue: "conflict",
    original: 20,
    current: 88,
  });
});

test("a missing target cannot be rebound, a refused swap keeps drafts and no command", async () => {
  const { rows, session, stage, history } = fixture("rows", {
    compareAndSwapRange: () => false,
  });
  await stage("0002", "amount", 35);
  expect((await session.save()).status).toBe("refused");
  expect(history.getSnapshot().undoCount).toBe(0);
  rows.delete("0002");
  session.refresh();
  rows.set("0002", { ...rows.get("0004")!, id: "0002" });
  expect(await session.reapply("0002")).toBe(false);
  expect(session.entries()[0]?.issue).toBe("missing");
});

test.each(["throw", "reject"])(
  "validation service %s keeps the old proposals and does not disclose exceptions",
  async (kind) => {
    const { columns, stage, session } = fixture();
    await stage("0002", "amount", 35);
    columns[1]!.validate = () => {
      const err = new Error("sensitive");
      if (kind === "throw") throw err;
      return Promise.reject(err);
    };
    expect((await session.save()).status).toBe("refused");
    expect(session.entries()[0]?.issue).toBe("error");
    expect(session.entries()[0]?.message).toBeUndefined();
  },
);

test("a synchronous cancellation during Save prevents a validator and a nested save from writing", async () => {
  const { stage, session, writes } = fixture();
  await stage("0002", "amount", 45);
  let nested: ReturnType<typeof session.save> | undefined;
  session.subscribe(() => {
    if (session.getSnapshot().phase === "checking") {
      nested = session.save();
      session.cancel();
    }
  });
  expect((await session.save()).status).toBe("refused");
  expect(await nested).toMatchObject({ status: "refused" });
  expect(writes).toEqual([]);
});

test("publishing waits through a wrong echo and accepts a later authoritative removal", async () => {
  const { stage, session, model, view, rows, publish } = fixture();
  await stage("0002", "amount", 35);
  await session.save();
  model.setRows([...rows.values()].map((row) => ({ ...row })));
  view.snapshot = model.getState().snapshot;
  session.refresh();
  expect(session.getSnapshot().phase).toBe("publishing");
  rows.delete("0002");
  publish();
  expect(session.getSnapshot().phase).toBe("idle");
});

test("a hung admission which revokes access cannot retain an earlier draft", async () => {
  const { stage, session, columns, request } = fixture();
  await stage("0002", "amount", 35);
  columns[0]!.editable = () => {
    Object.assign(request.grant, { generation: 4 });
    return new Promise(() => {});
  };
  const edit = session.capture("0001", "status")!;
  expect(await edit.ready).toBe(false);
  expect(session.entries()).toEqual([]);
  expect(session.getSnapshot().phase).toBe("idle");
});

test("a second version change during conflict review requires seeing the new version before reapply", async () => {
  let version = 0;
  const { stage, session } = fixture("rows", { getVersion: () => version });
  await stage("0002", "amount", 35);
  version++;
  session.refresh();
  expect(session.entries()[0]?.issue).toBe("conflict");
  version++;
  expect(await session.reapply("0002")).toBe(false);
  expect(await session.reapply("0002")).toBe(true);
});

test("oversized conflict values cannot enter a retained review", async () => {
  const { stage, session, rows } = fixture();
  await stage("0002", "note", "short");
  rows.set("0002", { ...rows.get("0002")!, note: "a".repeat(600000) });
  session.refresh();
  expect(session.entries()[0]?.current).toBeUndefined();
  expect(session.failure).toBe("limit");
  expect(await session.reapply("0002")).toBe(false);
  expect(session.useCurrent("0002")).toBe(true);
});

test("a newer input supersedes even a hung validator on the same editor", async () => {
  const { session, columns } = fixture();
  const first = deferred<true>();
  const entered = deferred<boolean>();
  columns[1]!.validate = (value) => {
    if (value !== 35) return true;
    entered.resolve(true);
    return first.promise;
  };
  const edit = session.capture("0002", "amount")!;
  const stale = edit.stage(35);
  await entered.promise;
  expect(await edit.stage(55)).toBe(true);
  expect(await stale).toBe("stale");
  first.resolve(true);
  expect(session.entries()[0]?.value).toBe(55);
});

test("editing unparsed input interrupts validation without discarding the accepted draft", async () => {
  const { session, columns, stage } = fixture();
  await stage("0002", "amount", 25);
  const first = deferred<true>();
  const entered = deferred<boolean>();
  columns[1]!.validate = (value) => {
    if (value !== 35) return true;
    entered.resolve(true);
    return first.promise;
  };
  const edit = session.capture("0002", "amount")!;
  const stale = edit.stage(35);
  await entered.promise;
  edit.inputChanged();
  expect(await stale).toBe("stale");
  first.resolve(true);
  expect(session.entries()[0]?.value).toBe(25);
  expect(await edit.stage(55)).toBe(true);
  expect(session.entries()[0]?.value).toBe(55);
});

test("unchanged input needs no candidate, validator or new label, even for oversized records", async () => {
  const { stage, session, rows, columns } = fixture();
  let calls = 0;
  columns[1]!.validate = columns[3]!.validate = () => {
    calls++;
    return "Should not run";
  };
  const huge = "a".repeat(600000);
  rows.set("0002", { ...rows.get("0002")!, note: huge });
  rows.set("0003", {
    ...rows.get("0003")!,
    ...Object.fromEntries(
      Array.from({ length: 10001 }, (_, i) => ["key" + i, 0]),
    ),
  });
  expect(await stage("0002", "note", huge)).toBe(true);
  expect(await stage("0003", "amount", 20)).toBe(true);
  expect(calls).toBe(0);
  expect(session.entries()).toEqual([]);
  expect(await stage("0003", "amount", 25)).toBe("limit");
});

test("returning to the original removes only that cell without validating its saved value", async () => {
  const { session, stage, columns } = fixture();
  await stage("0002", "amount", 35);
  await stage("0002", "status", "Ready");
  columns[1]!.validate = () => "Cannot validate this saved value";
  expect(await stage("0002", "amount", 20)).toBe(true);
  expect(session.entries().map((entry) => entry.value)).toEqual(["Ready"]);
});

test.each(["invalid", "locked"])(
  "failed reapply preserves the rejected field's %s issue alongside the row conflict",
  async (issue) => {
    const { session, stage, columns, rows } = fixture();
    await stage("0002", "amount", 35);
    await stage("0002", "status", "Ready");
    rows.set("0002", { ...rows.get("0002")!, priority: "High" });
    session.refresh();
    if (issue === "locked") columns[1]!.editable = false;
    else columns[1]!.validate = () => "Check amount for high priority";
    expect(await session.reapply("0002")).toBe(false);
    const [amount, status] = session.entries();
    expect(amount).toMatchObject({
      issue: "conflict",
      validationIssue: issue,
      original: 20,
      current: 20,
      value: 35,
    });
    expect(amount?.message).toBe(
      issue === "invalid" ? "Check amount for high priority" : undefined,
    );
    expect(status?.issue).toBe("conflict");
    expect(status?.validationIssue).toBeUndefined();
    expect(status?.message).toBeUndefined();
    expect(session.getSnapshot().issueCount).toBe(2);
    expect(session.useCurrent("0002")).toBe(true);
  },
);

test("a synchronous history barrier inside a refresh notification immediately purges the editor and review", async () => {
  const { stage, session, view, history } = fixture();
  await stage("0002", "amount", 40);
  const ticket = session.capture("0002", "amount")!;
  await ticket.ready;
  let seen;
  session.subscribe(() => {
    if (session.getSnapshot().hiddenCount === 1) {
      history.barrier();
      seen = session.entries();
    }
  });
  view.hidden = () => "filtered";
  session.refresh();
  expect(seen).toEqual([]);
  expect(session.entries()).toEqual([]);
  expect(session.getSnapshot()).toMatchObject({ phase: "idle", dirty: false });
  expect(ticket.value).toBeUndefined();
  expect(await ticket.stage(55)).toBe("stale");
  expect(session.review()).toBe(false);
});

test.each(["enable", "insert", "replace"])(
  "a schema mutation cannot %s a second writable alias before Save",
  async (change) => {
    const { columns, start, writes } = fixture();
    const alias = {
      ...columns[1]!,
      id: "duplicate",
      accessorKey: "amount",
      editable: false,
    };
    const other = { ...alias, accessorKey: "other" };
    const schema = [...columns, change === "enable" ? alias : other];
    const session = start({ columns: schema });
    const ticket = session.capture("0002", "amount")!;
    expect(await ticket.stage(40)).toBe(true);
    alias.editable = true;
    if (change === "insert") schema.push(alias);
    if (change === "replace") schema[schema.length - 1] = alias;
    session.refresh();
    expect(session.getSnapshot().phase).toBe("idle");
    expect(session.entries()).toEqual([]);
    expect((await session.save()).status).toBe("refused");
    expect(writes).toEqual([]);
  },
);

test("grant loss via an alias interrupts a pending validator before confirmation", async () => {
  const { columns, start, writes, history } = fixture();
  const alias = {
    ...columns[1]!,
    id: "duplicate",
    accessorKey: "amount",
    editable: false,
  };
  const session = start({ columns: [...columns, alias] });
  const ticket = session.capture("0002", "amount")!;
  expect(await ticket.stage(40)).toBe(true);
  const gate = deferred<true>();
  const entered = deferred<boolean>();
  columns[1]!.validate = () => {
    entered.resolve(true);
    return gate.promise;
  };
  const pending = session.save();
  await entered.promise;
  alias.editable = true;
  session.refresh();
  expect(session.getSnapshot().phase).toBe("idle");
  expect(history.getSnapshot().pending).toBeUndefined();
  expect((await pending).status).toBe("refused");
  gate.resolve(true);
  expect(writes).toEqual([]);
});

test("replacing a hung field validator cancels the attempt while allowing fresh input on the same ticket", async () => {
  const { session, columns } = fixture();
  const entered = deferred<boolean>();
  columns[1]!.validate = () => {
    entered.resolve(true);
    return new Promise(() => {});
  };
  const edit = session.capture("0002", "amount")!;
  const pending = edit.stage(35);
  await entered.promise;
  columns[1]!.validate = (value) => (value === 55 ? true : "Expected 55");
  session.refresh();
  expect(await pending).toBe("stale");
  expect(session.entries()).toEqual([]);
  expect(await edit.stage(35)).toBe("invalid");
  expect(edit.message).toBe("Expected 55");
  expect(await edit.stage(55)).toBe(true);
  expect(session.entries()[0]?.value).toBe(55);
}, 1000);
