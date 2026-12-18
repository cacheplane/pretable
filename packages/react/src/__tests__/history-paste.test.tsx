import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "@pretable/core";
import { PretableSurface } from "../pretable-surface";
import { Pretable } from "../pretable";
afterEach(cleanup);
type Row = { id: number; name: string; note: string };
const row: Row = { id: 1, name: "Ada", note: "a" };
const column = createColumnHelper<Row>();
const props = {
  ariaLabel: "People",
  viewportHeight: 200,
  toolPanel: false,
} as const;
const config = { owner: 1, policy: "allow-all" } as const;
async function paste(raw: string) {
  const cell = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(cell);
  await act(async () => {
    fireEvent.paste(cell, { clipboardData: { getData: () => raw } });
  });
}
test("submits one mixed, clipped paste in order, replays without either veto or setter", async () => {
  const setValue = vi.fn(({ value, row }: { value: string; row: Row }) => ({
    name: value,
    note: row.name,
  }));
  const columns = [
    column.accessor("name", { type: "text", editable: true, setValue }),
    column.accessor("note", {
      type: "text",
      editable: true,
      validate: (v) => (v === "bad" ? "private error" : true),
    }),
  ] as const;
  const model = createLocalRowModel({
    rows: [row, { ...row, id: 2 }],
    columns,
  });
  const history = createModelHistory(model, {
    owner: 1,
    policy: { generation: () => 1, authorize: () => true },
  });
  const beforeRowChange = vi.fn();
  const onPaste = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      beforeRowChange={beforeRowChange}
      onPaste={onPaste}
    />,
  );
  const snapshot = () => model.getState().snapshot;
  const revision = snapshot().revision;
  await paste("x\tlast\textra\ny\tbad\nz");
  expect(history.getSnapshot().nextUndo).toMatchObject({
    accepted: 3,
    rejected: 1,
    clipped: 2,
  });
  expect(snapshot().revision).toBe(revision + 1);
  expect(snapshot().dataRowAt(0)?.row).toEqual({
    ...row,
    name: "x",
    note: "last",
  });
  expect(snapshot().dataRowAt(1)?.row.note).toBe("Ada");
  expect(onPaste).toHaveBeenCalledWith(
    expect.objectContaining({
      clipped: { rows: 1, columns: 1 },
      rejected: [
        expect.objectContaining({ raw: "bad", message: "private error" }),
      ],
    }),
  );
  await act(async () => {
    await history.undo();
  });
  expect(snapshot().dataRowAt(0)?.row).toEqual(row);
  await act(async () => {
    await history.redo();
  });
  expect(beforeRowChange).toHaveBeenCalledOnce();
  expect(onPaste).toHaveBeenCalledOnce();
  expect(setValue).toHaveBeenCalledTimes(2);
});
test("sends one confirmed batch to the application for a paste", async () => {
  const columns = [
    column.accessor("name", { type: "text", editable: true }),
    column.accessor("note", { type: "text", editable: true }),
  ] as const;
  const compareAndSwap = vi.fn(() => true);
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId: (r) => r.id,
    getRow: () => row,
    compareAndSwap,
  });
  render(
    <Pretable {...props} rows={[row]} columns={columns} history={history} />,
  );
  await paste("A\tB");
  expect(compareAndSwap).toHaveBeenCalledOnce();
  expect(history.getSnapshot().nextUndo?.accepted).toBe(2);
});
test("bounds all-invalid work and refuses excessive diagnostics before notifying", async () => {
  const validate = vi.fn(() => "private");
  const columns = [
    column.accessor("name", { type: "text", editable: true, validate }),
  ] as const;
  const model = createLocalRowModel({ rows: [row], columns });
  const history = createModelHistory(model, config);
  const onPaste = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onPaste={onPaste}
    />,
  );
  await paste("A");
  expect(history.getSnapshot().lastResult).toMatchObject({
    status: "noop",
    rejected: 1,
  });
  validate.mockReturnValue("!".repeat(524288));
  await paste("B");
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  expect(onPaste).toHaveBeenCalledOnce();
});
test("refuses a 1x1 tile across 10,001 targets before expansion or validation", async () => {
  const validate = vi.fn(() => true as const);
  const columns = [
    column.accessor("name", { type: "text", editable: true, validate }),
  ] as const;
  const model = createLocalRowModel({
    rows: Array.from({ length: 10001 }, (_, i) => ({ ...row, id: i + 1 })),
    columns,
  });
  const history = createModelHistory(model, config);
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      state={{
        selection: {
          ranges: [
            {
              startRowId: 1,
              endRowId: 10001,
              startColumnId: "name",
              endColumnId: "name",
            },
          ],
          anchor: { rowId: 1, columnId: "name" },
        },
      }}
    />,
  );
  await act(async () => {
    fireEvent.paste(screen.getByRole("grid"), {
      clipboardData: { getData: () => "A" },
    });
  });
  expect(validate).not.toHaveBeenCalled();
  expect(history.getSnapshot().lastRefusal).toBe("limit");
});
test("captures every target before validation, drops later work on unmount", async () => {
  let resolve!: (x: true) => void;
  const validate = vi.fn(
    () =>
      new Promise<true>((done) => {
        resolve = done;
      }),
  );
  const columns = [
    column.accessor("name", { type: "text", editable: true, validate }),
  ] as const;
  const model = createLocalRowModel({ rows: [row], columns });
  const history = createModelHistory(model, config);
  const onPaste = vi.fn();
  const view = render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onPaste={onPaste}
    />,
  );
  await paste("X");
  expect(history.getSnapshot().pending).toBe("paste");
  view.unmount();
  expect(history.getSnapshot().pending).toBeUndefined();
  await act(async () => resolve(true));
  expect(onPaste).not.toHaveBeenCalled();
});
test.each(["validate", "veto"])(
  "finishes cancellation even when %s never resolves",
  async (phase) => {
    const { pasteWithHistory } = await import("../history/paste");
    const columns = [column.accessor("name", { type: "text" })] as const;
    const model = createLocalRowModel({ rows: [row], columns });
    const history = createModelHistory(model, config);
    const lease = history.begin("paste")!;
    const hanging = vi.fn(() => new Promise<never>(() => {}));
    const notify = vi.fn();
    const inputColumn = {
      id: "name",
      accessorKey: "name",
      editable: true,
      validate: phase === "validate" ? hanging : undefined,
    };
    const promise = pasteWithHistory(
      lease,
      {
        matrix: [["B"]],
        anchor: { ref: { kind: "data", rowId: 1 }, columnId: "name" },
        selectionSize: { rows: 1, columns: 1 },
        rowModelSnapshot: model.getState().snapshot,
        columns: [inputColumn],
      },
      phase === "veto" ? hanging : undefined,
      notify,
      history,
    );
    await vi.waitFor(() => expect(hanging).toHaveBeenCalledOnce());
    history.cancelPending();
    const done = vi.fn();
    void promise.then(done, done);
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce(), {
      timeout: 250,
    });
    expect(notify).not.toHaveBeenCalled();
  },
);
test("captures later batches before async validation and refuses a changed target", async () => {
  let resume!: (value: true) => void;
  const validate = vi
    .fn(() => Promise.resolve(true as const))
    .mockImplementationOnce(
      () =>
        new Promise<true>((done) => {
          resume = done;
        }),
    );
  const columns = [
    column.accessor("name", { type: "text", editable: true, validate }),
  ] as const;
  const model = createLocalRowModel({
    rows: Array.from({ length: 257 }, (_, i) => ({ ...row, id: i + 1 })),
    columns,
  });
  const history = createModelHistory(model, config);
  render(<PretableSurface {...props} model={model} history={history} />);
  await paste(Array.from({ length: 257 }, () => "B").join("\n"));
  expect(validate).toHaveBeenCalledTimes(256);
  act(() => {
    model.applyTransaction({
      update: [{ id: 257, changes: { note: "lock" } }],
    });
  });
  await act(async () => resume(true));
  expect(history.getSnapshot().lastRefusal).toBe("stale");
  expect(model.getState().snapshot.dataRowAt(0)?.row).toEqual(row);
});
test("honors a thrown original notification veto and leaves both rows unchanged", async () => {
  const columns = [
    column.accessor("name", { type: "text", editable: true }),
  ] as const;
  const model = createLocalRowModel({
    rows: [row, { ...row, id: 2 }],
    columns,
  });
  const history = createModelHistory(model, config);
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onPaste={() => {
        throw new Error("private error");
      }}
    />,
  );
  const revision = model.getState().snapshot.revision;
  await paste("B\nC");
  expect(history.getSnapshot().lastRefusal).toBe("refused");
  expect(model.getState().snapshot.revision).toBe(revision);
  expect(screen.getByRole("status")).not.toHaveTextContent("private error");
});
test("skips a read-only object without trying to stage its display value", async () => {
  const columns = [
    { id: "name", editable: true },
    { id: "info", editable: false, value: () => ({}) },
  ];
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId: (r) => r.id,
    getRow: () => row,
    compareAndSwap: () => true,
  });
  render(
    <Pretable {...props} rows={[row]} columns={columns} history={history} />,
  );
  await paste("A\tignored");
  expect(history.getSnapshot().nextUndo).toMatchObject({
    accepted: 1,
    rejected: 1,
  });
  expect(screen.getByRole("status")).toHaveTextContent(
    "1 cell pasted, 1 rejected",
  );
});
test("checks editability before admitting a computed object to paste history", async () => {
  const info = { locked: true };
  const editable = vi.fn(() => Promise.resolve(false));
  const columns = [
    { id: "name", editable: true },
    { id: "info", editable, value: () => info },
  ];
  const compareAndSwap = vi.fn(() => true);
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId: (r) => r.id,
    getRow: () => row,
    compareAndSwap,
  });
  render(
    <Pretable {...props} rows={[row]} columns={columns} history={history} />,
  );
  await paste("A\tignored");
  expect(editable).toHaveBeenCalledWith(
    expect.objectContaining({ value: info }),
  );
  expect(history.getSnapshot().nextUndo).toMatchObject({
    accepted: 1,
    rejected: 1,
  });
  editable.mockResolvedValue(true);
  await paste("B\tunsupported");
  expect(history.getSnapshot().lastRefusal).toBe("unsupported");
  expect(compareAndSwap).toHaveBeenCalledOnce();
});
test("charges large computed strings before waiting for editability", async () => {
  const editable = vi.fn(() => new Promise<boolean>(() => {}));
  const columns = [{ id: "name", editable, value: () => "X".repeat(524288) }];
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId: (r) => r.id,
    getRow: () => row,
    compareAndSwap: () => true,
  });
  render(
    <Pretable {...props} rows={[row]} columns={columns} history={history} />,
  );
  await paste("B");
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  expect(editable).not.toHaveBeenCalled();
});
test("skips the editable predicate if resolving the value cancels the paste", async () => {
  const { pasteWithHistory } = await import("../history/paste");
  const columns = [column.accessor("name", { type: "text" })] as const;
  const model = createLocalRowModel({ rows: [row], columns });
  const history = createModelHistory(model, config);
  const editable = vi.fn(() => true);
  const value = () => {
    history.cancelPending();
    return row.name;
  };
  await pasteWithHistory(
    history.begin("paste")!,
    {
      matrix: [["B"]],
      anchor: { ref: { kind: "data", rowId: 1 }, columnId: "name" },
      selectionSize: { rows: 1, columns: 1 },
      rowModelSnapshot: model.getState().snapshot,
      columns: [{ id: "name", value, editable }],
    },
    undefined,
    undefined,
    history,
  );
  expect(editable).not.toHaveBeenCalled();
});
test("Escape cancels only the owning grid's pending paste", async () => {
  const columns = [
    column.accessor("name", {
      type: "text",
      editable: true,
      validate: () => new Promise<true>(() => {}),
    }),
  ] as const;
  const model = createLocalRowModel({ rows: [row], columns });
  const history = createModelHistory(model, config);
  const shared = { ...props, model, history };
  render(
    <>
      <PretableSurface {...shared} />
      <PretableSurface {...shared} />
    </>,
  );
  await paste("B");
  const [first, second] = screen.getAllByRole("grid");
  fireEvent.keyDown(second!, { key: "Escape" });
  expect(history.getSnapshot().pending).toBe("paste");
  fireEvent.keyDown(first!, { key: "Escape" });
  expect(history.getSnapshot().pending).toBeUndefined();
});
test.each(["beforeRowChange", "onPaste", "stale", "limit"])(
  "preserves skipped and clipped counts after a %s save refusal",
  async (reason) => {
    const columns = [
      column.accessor("name", {
        type: "text",
        editable: true,
        setValue: ({ value }) => ({
          name: reason === "limit" ? "X".repeat(524288) : value,
        }),
      }),
      column.accessor("note", {
        type: "text",
        editable: true,
        validate: () => "private rejection",
      }),
    ] as const;
    const model = createLocalRowModel({ rows: [row], columns });
    const history = createModelHistory(model, {
      owner: 1,
      policy: { generation: () => 1, authorize: () => true },
    });
    const veto = () => {
      throw new Error("private veto");
    };
    const onPaste = () => {
      if (reason === "onPaste") veto();
      if (reason === "stale")
        model.applyTransaction({
          update: [{ id: 1, changes: { note: "locked" } }],
        });
    };
    render(
      <PretableSurface
        {...props}
        model={model}
        history={history}
        onPaste={onPaste}
        beforeRowChange={reason === "beforeRowChange" ? veto : undefined}
      />,
    );
    await paste("accepted\tbad\tclipped");
    expect(history.getSnapshot().lastResult).toMatchObject({
      status: "refused",
      accepted: 1,
      rejected: 1,
      clipped: 1,
    });
    expect(model.getState().snapshot.dataRowAt(0)?.row.name).toBe(row.name);
    expect(screen.getByRole("status")).toHaveTextContent(
      /Cannot paste.*No cells saved, 1 rejected, 1 clipped/,
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("private");
  },
);
