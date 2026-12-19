import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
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
type Row = { id: number; name: string; active: boolean };
const initial: Row = { id: 17, name: "private", active: false };
const column = createColumnHelper<Row>();
const columns = [
  column.accessor("name", { type: "text", editable: true }),
  column.accessor("active", { type: "boolean", editable: true }),
] as const;
const config = { owner: "local", policy: "allow-all" } as const;
const props = {
  ariaLabel: "People",
  viewportHeight: 200,
  toolPanel: false,
} as const;
function app(getVersion?: (row: Row) => number, generation?: () => number) {
  let current = initial;
  const history = createRowsHistory<Row, number>({
    ...config,
    policy: generation ? { generation, authorize: () => true } : config.policy,
    getVersion,
    getRowId: (row) => row.id,
    getRow: () => current,
    compareAndSwap: ({ rows }) => {
      if (rows[0]?.previousRow !== current) return false;
      current = rows[0].row;
      return true;
    },
  });
  return {
    history,
    row: () => current,
    replace(row: Row) {
      current = row;
    },
  };
}
async function edit() {
  fireEvent.doubleClick(screen.getAllByRole("gridcell")[0]!);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "secret" } });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
}
test.each(["surface", "preset"])(
  "confirms %s rows edit without waiting for another render",
  async (mode) => {
    const { history, row } = app();
    const shared = { ...props, history, columns, rows: [initial] };
    render(
      <StrictMode>
        {mode === "surface" ? (
          <PretableSurface {...shared} />
        ) : (
          <Pretable {...shared} />
        )}
      </StrictMode>,
    );
    await edit();
    expect(row().name).toBe("secret");
    expect(screen.queryByRole("textbox")).toBeNull();
    await act(async () => {
      await history.undo();
    });
    expect(row()).toEqual(initial);
  },
);
test.each(["surface", "preset"])(
  "saves one %s model edit and only runs its veto forward",
  async (mode) => {
    const model = createLocalRowModel({ rows: [initial], columns });
    const history = createModelHistory(model, {
      owner: 1,
      policy: { generation: () => 1, authorize: () => true },
    });
    const beforeRowChange = vi.fn();
    const shared = { ...props, model, history, beforeRowChange };
    render(
      mode === "surface" ? (
        <PretableSurface {...shared} />
      ) : (
        <Pretable {...shared} />
      ),
    );
    await edit();
    expect(history.getSnapshot().undoCount).toBe(1);
    expect(beforeRowChange).toHaveBeenCalledWith([
      expect.objectContaining({ row: { ...initial, name: "secret" } }),
    ]);
    await act(async () => {
      await history.undo();
      await history.redo();
    });
    expect(beforeRowChange).toHaveBeenCalledOnce();
    expect(model.getState().snapshot.dataRowAt(0)?.row.name).toBe("secret");
  },
);
test("rejects mixed writers, wrong owners and remote results before editing", () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const other = createLocalRowModel({ rows: [initial], columns });
  const local = { model, history: createModelHistory(model, config) };
  const rows = { rows: [initial], columns, history: app().history };
  for (const invalid of [
    { ...local, model: other },
    { ...local, history: rows.history },
    { ...rows, history: local.history },
    { ...rows, onRowChange: vi.fn() },
    { ...rows, onPaste: vi.fn() },
    { ...rows, beforeRowChange: vi.fn() },
    { ...local, onRowChange: vi.fn() },
    { ...local, beforeRowChange: vi.fn() },
    { ...rows, resultMeta: { window: { start: 0, hasMore: true } } },
    { ...local, processing: { sort: "external" } },
  ]) {
    const bad = invalid as unknown as typeof rows;
    expect(() => render(<PretableSurface {...props} {...bad} />)).toThrow(
      /history/i,
    );
  }
});
test("releases pending validation on cancel from the public grid", async () => {
  const { history, row } = app();
  let resolve!: (value: true) => void;
  let cancel!: () => void;
  const validating = [
    column.accessor("name", {
      type: "text",
      editable: true,
      validate: () =>
        new Promise<true>((done) => {
          resolve = done;
        }),
    }),
  ] as const;
  render(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={validating}
      history={history}
      onGridReady={(grid) => {
        cancel = () => grid.cancelEdit();
      }}
    />,
  );
  await edit();
  expect(history.getSnapshot().pending).toBe("edit");
  act(() => cancel());
  expect(history.getSnapshot().pending).toBeUndefined();
  await act(async () => resolve(true));
  expect(row()).toBe(initial);
});
test("releases a pending boolean gate on escape and refuses stale completion", async () => {
  const { history, row } = app();
  let allow!: (value: boolean) => void;
  const gated = [
    column.accessor("active", {
      type: "boolean",
      editable: () =>
        new Promise<boolean>((done) => {
          allow = done;
        }),
    }),
  ] as const;
  render(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={gated}
      history={history}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox"));
  expect(history.getSnapshot().pending).toBe("edit");
  fireEvent.keyDown(screen.getByRole("grid"), { key: "Escape" });
  await act(async () => allow(true));
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(row()).toBe(initial);
});
test("keeps localized controls outside the viewport and focused after undo", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const history = createModelHistory(model, config);
  render(
    <PretableSurface
      {...props}
      history={history}
      model={model}
      summaries={{ all: { authority: "engine" } }}
      messages={{
        historyAction: ({ direction }) =>
          direction === "undo" ? "Annuler" : "Rétablir",
      }}
    />,
  );
  const undo = screen.getByRole("button", { name: "Annuler" });
  const grid = screen.getByRole("grid");
  expect(grid).not.toContainElement(undo);
  expect(grid).not.toContainElement(screen.getByRole("table"));
  expect(grid).toHaveAttribute("aria-rowcount", "2");
  expect(undo).toHaveAttribute("aria-disabled", "true");
  await edit();
  undo.focus();
  await act(async () => {
    fireEvent.click(undo);
  });
  expect(undo).toHaveFocus();
  expect(undo).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("button", { name: "Rétablir" })).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  fireEvent.click(undo);
  expect(history.getSnapshot().lastResult?.direction).toBe("undo");
});
test("owns available shortcuts only in this grid and preserves focus and selection", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const history = createModelHistory(model, config);
  const changed = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onSelectionChange={changed}
    />,
  );
  const cell = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(cell);
  expect(fireEvent.keyDown(cell, { ctrlKey: true, key: "z" })).toBe(true);
  await edit();
  cell.focus();
  changed.mockClear();
  expect(
    fireEvent.keyDown(cell, { key: "z", ctrlKey: true, isComposing: true }),
  ).toBe(true);
  for (const child of [
    "input",
    "textarea",
    "select",
    "menu",
    "dialog",
    "grid",
    "treegrid",
    "textbox",
    "contenteditable",
  ]) {
    const inner = document.createElement(
      ["input", "textarea", "select"].includes(child) ? child : "div",
    );
    if (child === "contenteditable")
      inner.setAttribute("contenteditable", "true");
    else inner.setAttribute("role", child);
    cell.appendChild(inner);
    expect(fireEvent.keyDown(inner, { ctrlKey: true, key: "z" })).toBe(true);
    inner.remove();
  }
  const handled = new KeyboardEvent("keydown", {
    key: "z",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  handled.preventDefault();
  fireEvent(cell, handled);
  expect(history.getSnapshot().canUndo).toBe(true);
  for (const [mod, key, shiftKey, after] of [
    ["metaKey", "z", false, "private"],
    ["ctrlKey", "Z", true, "secret"],
    ["ctrlKey", "z", false, "private"],
    ["ctrlKey", "y", false, "secret"],
  ] as const) {
    await act(async () => {
      expect(fireEvent.keyDown(cell, { [mod]: true, key, shiftKey })).toBe(
        false,
      );
    });
    expect(model.getState().snapshot.dataRowAt(0)?.row.name).toBe(after);
    expect(cell).toHaveFocus();
  }
  expect(changed).not.toHaveBeenCalled();
  fireEvent.doubleClick(cell);
  expect(
    fireEvent.keyDown(screen.getByRole("textbox"), { ctrlKey: true, key: "z" }),
  ).toBe(true);
  expect(history.getSnapshot().undoCount).toBe(1);
});
test("shares availability but announces a conflict once, without values, and allows clearing", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const history = createModelHistory(model, config);
  const shared = { ...props, history, model };
  render(
    <StrictMode>
      <PretableSurface {...shared} />
      <PretableSurface {...shared} />
    </StrictMode>,
  );
  await edit();
  const actions = screen.getAllByRole("button", { name: "Undo edit" });
  expect(actions).toHaveLength(2);
  act(() => {
    model.applyTransaction({
      update: [{ id: 17, changes: { name: "other" } }],
    });
  });
  await act(async () => {
    fireEvent.click(actions[1]!);
  });
  expect(history.getSnapshot().lastRefusal).toBe("conflict");
  const live = screen
    .getAllByRole("status")
    .map((el) => el.textContent)
    .filter(Boolean);
  expect(live).toEqual([
    "Edit saved",
    "Cannot undo edit. One of the edited values changed.",
  ]);
  fireEvent.click(screen.getAllByRole("button", { name: "Clear history" })[0]!);
  expect(history.getSnapshot().undoCount).toBe(0);
});
test("drops an open draft when its owner is replaced", () => {
  const first = app();
  const second = app();
  const common = { ...props, columns, rows: [initial] };
  const view = render(<PretableSurface {...common} history={first.history} />);
  fireEvent.doubleClick(screen.getAllByRole("gridcell")[0]!);
  expect(first.history.getSnapshot().pending).toBe("edit");
  view.rerender(<PretableSurface {...common} history={second.history} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(first.history.getSnapshot().pending).toBeUndefined();
  expect(second.history.getSnapshot().pending).toBeUndefined();
});
test("closes a pending editor immediately when the owner cancels", async () => {
  const { history } = app();
  const validating = [
    column.accessor("name", {
      type: "text",
      editable: true,
      validate: () => new Promise<true>(() => {}),
    }),
  ] as const;
  render(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={validating}
      history={history}
    />,
  );
  await edit();
  await act(async () => {
    history.cancelPending();
  });
  expect(screen.queryByRole("textbox")).toBeNull();
});
test("toggles a boolean as a single confirmed edit", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const history = createModelHistory(model, config);
  render(<PretableSurface {...props} model={model} history={history} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("checkbox"));
  });
  expect(model.getState().snapshot.dataRowAt(0)?.row.active).toBe(true);
  expect(history.getSnapshot().undoCount).toBe(1);
  await act(async () => {
    await history.undo();
  });
  expect(model.getState().snapshot.dataRowAt(0)?.row).toEqual(initial);
});
test.each([
  "a reused ID and version",
  "a changed schema",
  "an ordinary render",
])("handles a validation retry after %s", async (mode) => {
  const { history, row, replace } = app(() => 1);
  const editable = vi.fn(() => true);
  const validate = vi.fn((value: unknown) =>
    value === "secret" ? "invalid" : (true as const),
  );
  const schema = [
    column.accessor("name", { type: "text", editable, validate }),
  ] as const;
  const shared = { ...props, history, rows: [initial], columns: schema };
  const view = render(<PretableSurface {...shared} />);
  await act(async () => {
    fireEvent.doubleClick(screen.getByRole("gridcell"));
  });
  const editor = screen.getByRole("textbox");
  fireEvent.change(editor, { target: { value: "secret" } });
  await act(async () => {
    fireEvent.keyDown(editor, { key: "Enter" });
  });
  expect(editor).toHaveAttribute("aria-invalid", "true");
  expect(history.getSnapshot().pending).toBeUndefined();

  if (mode !== "an ordinary render") act(() => history.barrier());
  if (mode === "a reused ID and version") replace({ ...initial, name: "new" });
  const target = row();
  const next = [
    column.accessor("name", {
      type: "text",
      editable: true,
      setValue: () => ({ active: true }),
    }),
  ] as const;
  view.rerender(
    <PretableSurface
      {...shared}
      rows={[target]}
      columns={mode === "a changed schema" ? next : schema}
    />,
  );
  await act(async () => {
    fireEvent.change(editor, { target: { value: "corrected" } });
    fireEvent.keyDown(editor, { key: "Enter" });
  });
  if (mode === "an ordinary render") {
    expect(row().name).toBe("corrected");
    expect(history.getSnapshot().undoCount).toBe(1);
    expect(editable).toHaveBeenCalledOnce();
  } else {
    expect(row()).toBe(target);
    expect(history.getSnapshot().undoCount).toBe(0);
    expect(validate).toHaveBeenCalledOnce();
  }
  expect(screen.queryByRole("textbox")).toBeNull();
});
test.each(["before", "during", "token only", "policy only"])(
  "rejects stale retry validation (%s)",
  async (when) => {
    let version = 1;
    let policy = 1;
    const { history, row, replace } = app(
      () => version,
      () => policy,
    );
    const replacement = { ...initial, name: "new", active: true };
    const update = () => {
      replace(replacement);
      version++;
    };
    const validate = vi.fn(async (value: unknown) => {
      if (value === "secret") return "invalid";
      if (when === "during") update();
      return true as const;
    });
    const setValue = vi.fn(() => ({ name: "corrected" }));
    const schema = [
      column.accessor("name", {
        type: "text",
        editable: ({ row }: { row: Row }) => !row.active,
        validate,
        setValue,
      }),
    ] as const;
    render(
      <PretableSurface
        {...props}
        rows={[initial]}
        columns={schema}
        history={history}
      />,
    );
    await act(async () => {
      fireEvent.doubleClick(screen.getByRole("gridcell"));
    });
    const editor = screen.getByRole("textbox");
    fireEvent.change(editor, { target: { value: "secret" } });
    await act(async () => {
      fireEvent.keyDown(editor, { key: "Enter" });
    });
    expect(editor).toHaveAttribute("aria-invalid", "true");
    if (when === "before") update();
    if (when === "token only") version++;
    if (when === "policy only") policy++;
    await act(async () => {
      fireEvent.change(editor, { target: { value: "corrected" } });
      fireEvent.keyDown(editor, { key: "Enter" });
    });
    expect(history.getSnapshot().lastRefusal).toBe("stale");
    expect(validate).toHaveBeenCalledTimes(when === "during" ? 2 : 1);
    expect(setValue).not.toHaveBeenCalled();
    expect(row()).toBe(
      when === "before" || when === "during" ? replacement : initial,
    );
    expect(history.getSnapshot().undoCount).toBe(0);
  },
);
test("reserves the original value again on every retry of an oversized edit", async () => {
  const { history, row, replace } = app();
  const large = { ...initial, name: "x".repeat(300000) };
  replace(large);
  render(
    <PretableSurface
      {...props}
      rows={[large]}
      columns={columns}
      history={history}
    />,
  );
  await edit();
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  const first = history.getSnapshot().lastResult!;
  await act(async () => {
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  });
  expect(history.getSnapshot().lastRefusal).toBe("limit");
  expect(history.getSnapshot().lastResult?.requestId).toBeGreaterThan(
    first.requestId,
  );
  expect(history.getSnapshot().lastResult?.pendingBytes).toBe(
    first.pendingBytes,
  );
  expect(row()).toBe(large);
});
test.each(["grid", "history"])(
  "releases the retry lease when a subscriber cancels via %s during begin",
  async (source) => {
    const { history, row } = app();
    let cancel!: () => void;
    const validate = vi.fn(() => "invalid");
    const schema = [
      column.accessor("name", { type: "text", editable: true, validate }),
    ] as const;
    render(
      <PretableSurface
        {...props}
        rows={[initial]}
        columns={schema}
        history={history}
        onGridReady={(grid) => {
          cancel = () => grid.cancelEdit();
        }}
      />,
    );
    await edit();
    const editor = screen.getByRole("textbox");
    expect(editor).toHaveAttribute("aria-invalid", "true");
    expect(history.getSnapshot().pending).toBeUndefined();
    const unsubscribe = history.subscribe(() => {
      if (history.getSnapshot().pending !== "edit") return;
      if (source === "grid") cancel();
      else history.cancelPending();
    });
    await act(async () => {
      fireEvent.keyDown(editor, { key: "Enter" });
    });
    unsubscribe();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(validate).toHaveBeenCalledOnce();
    expect(row()).toBe(initial);
  },
);
test("retains the originating setter across a rerender during validation", async () => {
  let resolve!: (result: true) => void;
  const original = vi.fn(() => ({ name: "first" }));
  const replacement = vi.fn(() => ({ name: "second" }));
  const schema = (setValue: typeof original) =>
    [
      column.accessor("name", {
        type: "text",
        editable: true,
        setValue,
        validate: () =>
          new Promise<true>((done) => {
            resolve = done;
          }),
      }),
    ] as const;
  const { history, row } = app();
  const view = render(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={schema(original)}
      history={history}
    />,
  );
  await edit();
  view.rerender(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={schema(replacement)}
      history={history}
    />,
  );
  await act(async () => resolve(true));
  expect(replacement).not.toHaveBeenCalled();
  expect(row().name).toBe("first");
});
test("doesn't move on a rejected patch or read an accessor supplied by a setter", async () => {
  const get = vi.fn(() => "secret");
  const schema = [
    column.accessor("name", {
      type: "text",
      editable: true,
      setValue: () =>
        Object.defineProperty({}, "name", { enumerable: true, get }),
    }),
  ] as const;
  const { history, row } = app();
  render(
    <PretableSurface
      {...props}
      columns={schema}
      rows={[initial]}
      history={history}
    />,
  );
  await edit();
  expect(get).not.toHaveBeenCalled();
  expect(row()).toEqual(initial);
  expect(history.getSnapshot().lastRefusal).toBe("unsupported");
  expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
});
test("announces a public toolbar replay exactly once across multiple surfaces", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  const history = createModelHistory(model, config);
  const shared = { ...props, history, model };
  render(
    <>
      <PretableSurface {...shared} />
      <PretableSurface {...shared} />
    </>,
  );
  await edit();
  await act(async () => {
    await history.undo();
  });
  expect(
    screen
      .getAllByRole("status")
      .filter((element) => element.textContent === "Undid edit"),
  ).toHaveLength(1);
});
test("reserves parsed edit values before entering asynchronous validation", async () => {
  const validate = vi.fn(async () => true as const);
  const schema = [
    column.accessor("name", {
      type: "text",
      editable: true,
      parseEditValue: () => "X".repeat(524288),
      validate,
    }),
  ] as const;
  const { history, row } = app();
  render(
    <PretableSurface
      {...props}
      columns={schema}
      rows={[initial]}
      history={history}
    />,
  );
  await edit();
  expect(validate).not.toHaveBeenCalled();
  expect(row()).toBe(initial);
  expect(history.getSnapshot().lastRefusal).toBe("limit");
});
test.each(["idle", "validating"])(
  "releases the %s editor hidden by a filter without cancelling the next shared request",
  async (phase) => {
    let resolve!: (result: true) => void;
    const schema = [
      column.accessor("name", {
        type: "text",
        editable: true,
        validate: () =>
          new Promise<true>((done) => {
            resolve = done;
          }),
      }),
    ] as const;
    const model = createLocalRowModel({
      rows: [initial, { ...initial, id: 18, name: "visible" }],
      columns: schema,
    });
    const history = createModelHistory(model, config);
    const shared = { ...props, model, history };
    render(
      <>
        <PretableSurface {...shared} />
        <PretableSurface {...shared} />
      </>,
    );
    if (phase === "validating") await edit();
    else fireEvent.doubleClick(screen.getAllByRole("gridcell")[0]!);
    expect(history.getSnapshot().pending).toBe("edit");
    await act(async () => {
      await model.setQuery({
        filters: [{ columnId: "name", operator: "startsWith", value: "vis" }],
        sort: [],
        rowGroups: [],
      }).finished;
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(history.getSnapshot().pending).toBeUndefined();
    fireEvent.doubleClick(screen.getAllByRole("gridcell").at(-1)!);
    expect(screen.getByRole("textbox")).toHaveValue("visible");
    if (phase === "validating") await act(async () => resolve(true));
    expect(history.getSnapshot().pending).toBe("edit");
    expect(history.getSnapshot().undoCount).toBe(0);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(history.getSnapshot().pending).toBeUndefined();
  },
);
test("keeps a confirmed edit whose own write hides the target", async () => {
  const model = createLocalRowModel({ rows: [initial], columns });
  await model.setQuery({
    filters: [{ columnId: "name", operator: "startsWith", value: "priv" }],
    sort: [],
    rowGroups: [],
  }).finished;
  const history = createModelHistory(model, config);
  render(<PretableSurface {...props} model={model} history={history} />);
  await edit();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(model.getState().snapshot.visibleDataRowCount).toBe(0);
  expect(history.getSnapshot()).toMatchObject({
    canUndo: true,
    lastResult: { status: "committed" },
  });
  await act(async () => {
    await history.undo();
  });
  expect(model.getState().snapshot.dataRowAt(0)?.row).toEqual(initial);
});
test("collapsing a group releases the hidden editor's lease", async () => {
  const model = createLocalRowModel({
    rows: [initial],
    columns,
    initialExpansion: { kind: "expanded" },
  });
  await model.setQuery({
    filters: [],
    sort: [],
    rowGroups: [{ columnId: "active" }],
  }).finished;
  const history = createModelHistory(model, config);
  render(<PretableSurface {...props} model={model} history={history} />);
  fireEvent.doubleClick(
    screen.getByText("private").closest('[role="gridcell"]')!,
  );
  expect(history.getSnapshot().pending).toBe("edit");
  act(() => {
    model.collapseAll();
  });
  expect(model.getState().snapshot.visibleDataRowCount).toBe(0);
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test.each(["setter", "veto", "refused", "validation", "boolean"])(
  "announces one localized history failure without disclosing %s details",
  async (mode) => {
    const details = "17: private exception";
    const fail = (): never => {
      throw new Error(details);
    };
    const schema = [
      column.accessor("name", {
        type: "text",
        editable: true,
        ...(mode === "setter" ? { setValue: fail } : {}),
        ...(mode === "validation" ? { validate: () => details } : {}),
      }),
      column.accessor("active", { type: "boolean", editable: true }),
    ] as const;
    const model = createLocalRowModel({ rows: [initial], columns: schema });
    const history = createModelHistory(model, {
      owner: 1,
      policy: { generation: () => 1, authorize: () => mode !== "refused" },
    });
    const historyAnnouncement = vi.fn(() => "Échec de la modification");
    const view = render(
      <PretableSurface
        {...props}
        model={model}
        history={history}
        beforeRowChange={
          mode === "veto" || mode === "boolean" ? fail : undefined
        }
        messages={{ historyAnnouncement }}
      />,
    );
    if (mode === "boolean")
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox"));
      });
    else await edit();
    expect(history.getSnapshot().lastResult?.status).toBe("refused");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Échec de la modification",
    );
    expect(historyAnnouncement).toHaveBeenCalledOnce();
    expect(view.container.innerHTML).not.toContain(details);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      view.container.querySelector("[data-pretable-edit-error]"),
    ).toHaveTextContent("Échec de la modification");
    expect(
      screen.getByRole(mode === "boolean" ? "checkbox" : "textbox"),
    ).toHaveAttribute("aria-invalid", "true");
  },
);
test("retains the legacy editor's alert when history is disabled", async () => {
  render(
    <PretableSurface
      {...props}
      rows={[initial]}
      columns={columns}
      onRowChange={() => {
        throw new Error("Legacy error");
      }}
    />,
  );
  await edit();
  expect(screen.getByRole("alert")).toHaveTextContent("Legacy error");
});
