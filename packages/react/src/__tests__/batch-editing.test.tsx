import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode, Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "@pretable/core";
import { PretableSurface, type PretableSurfaceGrid } from "../pretable-surface";
import { Pretable } from "../pretable";

afterEach(cleanup);
const rows = [1, 2].map((id) => ({
  id,
  status: "Pending",
  amount: 20,
  active: false,
}));
type Row = (typeof rows)[number];
const helper = createColumnHelper<Row>();
const columns = [
  helper.accessor("status", { header: "Status", type: "text", editable: true }),
  helper.accessor("amount", {
    header: "Amount",
    type: "number",
    editable: true,
  }),
  helper.accessor("active", {
    header: "Active",
    type: "boolean",
    editable: true,
  }),
] as const;
type Grid = PretableSurfaceGrid<Row, number, typeof columns>;
const batchEdit = {
  coverage: "complete",
  owner: "orders",
  generation: 0,
  columnIds: ["status", "amount", "active"],
  rowLabel: (id: number) => "Order " + id,
} as const;
const config = {
  owner: "orders",
  policy: { generation: () => 1, authorize: () => true },
} as const;
const props = {
  ariaLabel: "Orders",
  viewportHeight: 220,
  toolPanel: false,
  batchEdit,
} as const;
function local() {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, config);
  return { ...props, model, history };
}
function button(name: string | RegExp) {
  return screen.getByRole("button", { name });
}
function start() {
  fireEvent.click(button("Batch edit"));
}
const cells = () => screen.getAllByRole("gridcell");
async function edit(index = 0, value = "Ready", key = "Enter") {
  await act(async () => {
    fireEvent.doubleClick(cells()[index]!);
  });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    fireEvent.keyDown(input, { key });
  });
}
test("opts in explicitly and rejects incomplete or unguarded configurations", () => {
  const shared = local();
  const view = render(<PretableSurface {...shared} batchEdit={undefined} />);
  expect(screen.queryByText("Batch edit")).toBeNull();
  view.unmount();
  for (const bad of [
    { history: undefined },
    { batchEdit: { ...batchEdit, columnIds: ["id"] } },
    { processing: { sort: "external" } },
  ]) {
    expect(() =>
      render(
        <PretableSurface
          {...({ ...shared, ...bad } as unknown as typeof shared)}
        />,
      ),
    ).toThrow(/batchEdit|history/i);
  }
});
test("keeps draft values out of body callbacks even when discarded", async () => {
  const shared = local();
  const observe = vi.fn(
    (_source: string, _value: unknown, _text: string, _saved: number) => {},
  );
  render(
    <PretableSurface
      {...shared}
      getBodyCellProps={({ columnId, value, formattedValue, row }) => {
        if (columnId === "amount")
          observe("props", value, formattedValue, row.amount);
        return undefined;
      }}
      getBodyCellClassName={({ columnId, value, formattedValue, row }) => {
        if (columnId === "amount")
          observe("class", value, formattedValue, row.amount);
        return undefined;
      }}
      renderBodyCell={({ columnId, value, formattedValue, row }) => {
        if (columnId === "amount")
          observe("render", value, formattedValue, row.amount);
        return columnId === "amount" ? "Saved " + row.amount : formattedValue;
      }}
    />,
  );
  start();
  observe.mockClear();
  await edit(1, "55");
  expect(
    observe.mock.calls.every(
      ([, value, text, saved]) => value === saved && text === String(saved),
    ),
  ).toBe(true);
  expect(observe).toHaveBeenCalledWith("props", 20, "20", 20);
  expect(observe).toHaveBeenCalledWith("class", 20, "20", 20);
  fireEvent.click(button("Review 1 change"));
  expect(screen.getByRole("listitem")).toHaveTextContent(/Amount.*20.*55/);
  expect(cells()[1]).toHaveTextContent(/^55$/);
  await act(async () => {
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  });
  expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
  fireEvent.click(button("Discard"));
  fireEvent.click(button("Discard changes"));
  expect(cells()[1]).toHaveTextContent("Saved 20");
  expect(screen.getAllByRole("checkbox")[0]).not.toBeChecked();
  expect(observe).toHaveBeenCalledWith("render", 20, "20", 20);
  expect(shared.history.getSnapshot().undoCount).toBe(0);
});
test("reviews in order, keeps saved values, vetoes once with whole candidates and replays once", async () => {
  const shared = local();
  const beforeRowChange = vi.fn();
  let grid!: Grid;
  render(
    <StrictMode>
      <Pretable
        {...shared}
        beforeRowChange={beforeRowChange}
        onGridReady={(g) => {
          grid = g;
        }}
      />
    </StrictMode>,
  );
  const viewport = screen.getByRole("grid");
  start();
  await edit();
  await edit(0, "Released");
  await act(async () => {
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  });
  expect(grid.batchEdit?.getSnapshot()).toMatchObject({
    dirty: true,
    draftCount: 2,
  });
  expect(cells()[0]).toHaveTextContent("Released");
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  expect(shared.model.getState().snapshot.dataRowAt(0)?.row).toEqual(rows[0]);
  fireEvent.click(button("Review 2 changes"));
  expect(screen.getByRole("heading", { name: /Changes/ })).toHaveFocus();
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    expect.stringMatching(/Order 1.*Status.*Pending.*Released/),
    expect.stringMatching(/Order 1.*Active/),
  ]);
  expect(screen.getByRole("grid")).toBe(viewport);
  await act(async () => {
    fireEvent.click(button("Save 2 changes"));
  });
  expect(beforeRowChange).toHaveBeenCalledWith(
    ["status", "active"].map((columnId) =>
      expect.objectContaining({
        columnId,
        row: { ...rows[0], status: "Released", active: true },
      }),
    ),
  );
  expect(shared.history.getSnapshot().undoCount).toBe(1);
  await act(async () => {
    fireEvent.click(button(/Undo.*2/));
  });
  expect(shared.model.getState().snapshot.dataRowAt(0)?.row).toEqual(rows[0]);
  expect(screen.getByRole("status")).toHaveTextContent("Undid 2 changes");
});
test("rechecks hidden drafts after report changes, confirms discard and restores focus", async () => {
  const shared = local();
  render(<PretableSurface {...shared} />);
  start();
  await edit();
  await act(async () => {
    await shared.model.setQuery({
      sort: [],
      rowGroups: [],
      filters: [{ columnId: "status", operator: "equals", value: "Ready" }],
    });
  });
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  expect(screen.getByText(/Filtered out/)).toBeInTheDocument();
  expect(button("Save 1 hidden change")).toBeEnabled();
  fireEvent.click(button("Discard"));
  expect(button("Keep editing")).toHaveFocus();
  fireEvent.keyDown(button("Keep editing"), { key: "Escape" });
  expect(button("Discard")).toHaveFocus();
  fireEvent.click(button("Discard"));
  fireEvent.click(button("Discard changes"));
  expect(button("Batch edit")).toBeEnabled();
});
test("publishes immutable batch echoes without re-reading every row ID", async () => {
  const original = Array.from({ length: 500 }, (_, i) => ({
    ...rows[0]!,
    id: i,
  }));
  const getRowId = vi.fn((row: Row) => row.id);
  let data = original;
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId,
    getRow: (id) => data[id],
    compareAndSwap: () => false,
    compareAndSwapRange: () => false,
  });
  const surface = () => (
    <PretableSurface
      {...props}
      columns={columns}
      rows={data}
      getRowId={getRowId}
      history={history}
    />
  );
  const view = render(surface());
  data = original.slice();
  data[0] = { ...original[0]!, status: "Published" };
  getRowId.mockClear();
  view.rerender(surface());
  await waitFor(() => expect(cells()[0]).toHaveTextContent("Published"));
  expect(getRowId.mock.calls.length).toBeLessThan(original.length);
});

test("keeps publication busy until the immutable rows owner echoes and rejects duplicate submission", async () => {
  let current = rows[0]!;
  let grid!: Grid;
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId: (r) => r.id,
    getRow: () => current,
    compareAndSwap: () => false,
    compareAndSwapRange: (batch) => {
      if (!batch.isCurrent() || batch.targets[0]?.version !== current)
        return false;
      current = batch.rows[0]!.row;
      return true;
    },
  });
  const surface = () => (
    <PretableSurface
      {...props}
      columns={columns}
      rows={[current, { ...rows[1]! }]}
      batchEdit={{ ...batchEdit, rowLabel: (id) => "Order " + id }}
      history={history}
      onGridReady={(g) => {
        grid = g;
      }}
    />
  );
  const view = render(surface());
  const originalHandle = grid.batchEdit;
  start();
  await edit();
  view.rerender(surface());
  expect(grid.batchEdit).toBe(originalHandle);
  expect(grid.batchEdit?.getSnapshot().draftCount).toBe(1);
  await waitFor(() => expect(button("Save 1 change")).toBeEnabled());
  await act(async () => {
    expect(await grid.batchEdit?.save()).toBe(true);
  });
  expect(current.status).toBe("Ready");
  expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
  expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
  expect(button(/Undo/)).toHaveAttribute("aria-disabled", "true");
  expect(grid.batchEdit?.discard()).toBe(false);
  act(() => {
    grid.beginEdit({ rowId: 1, columnId: "status", value: "Unexpected" });
  });
  await act(async () => {
    fireEvent.doubleClick(cells()[0]!);
  });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(await grid.batchEdit?.save()).toBe(false);
  current = { ...current, status: "Newer" };
  view.rerender(surface());
  await waitFor(() => expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"));
  expect(cells()[0]).toHaveTextContent("Newer");
  expect(
    document.querySelector("[data-pretable-batch-info]"),
  ).toHaveTextContent("Saved 1 change");
  expect(screen.getByRole("status")).toHaveTextContent("Saved 1 change");
});
const suspended = new Promise<void>(() => {});
function Pause({ hidden }: { hidden: boolean }) {
  if (hidden) throw suspended;
  return null;
}
function delayedReplay(initial = rows, undo?: Promise<boolean> | "allow-all") {
  let data = initial;
  let swaps = 0;
  let grid!: Grid;
  const getRowId = (row: Row) => row.id;
  const history = createRowsHistory<Row, number>({
    ...config,
    getRowId,
    getRow: (id) => data.find((row) => row.id === id),
    policy:
      undo === "allow-all"
        ? undo
        : {
            ...config.policy,
            authorize: ({ direction }) =>
              direction === "undo" && undo ? undo : true,
          },
    compareAndSwap: () => false,
    compareAndSwapRange(batch) {
      if (!batch.isCurrent()) return false;
      data = data.map(
        (row) => batch.rows.find((entry) => entry.rowId === row.id)?.row ?? row,
      );
      swaps++;
      return true;
    },
  });
  const surface = (
    shown = data,
    generation: number | null = 0,
    hidden = false,
  ) => (
    <Suspense fallback="Waiting">
      <PretableSurface
        {...props}
        columns={columns}
        rows={shown}
        batchEdit={
          generation === null ? undefined : { ...batchEdit, generation }
        }
        getRowId={getRowId}
        history={history}
        onGridReady={(g) => {
          grid = g;
        }}
      />
      <Pause hidden={hidden} />
    </Suspense>
  );
  const view = render(surface());
  return {
    history,
    view,
    grid,
    surface,
    current: () => data,
    swapCount: () => swaps,
    replace: (rows: Row[]) => {
      data = rows;
    },
  };
}
test.each(["save", "undo"])(
  "preserves the %s publication wait while Suspense hides the grid",
  async (direction) => {
    const { view, grid, surface, current, swapCount } = delayedReplay();
    start();
    await edit();
    await act(async () => {
      fireEvent.click(button("Save 1 change"));
    });
    const stale = direction === "save" ? rows : current();
    if (direction === "undo") {
      view.rerender(surface());
      await waitFor(() =>
        expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"),
      );
      await act(async () => {
        fireEvent.click(button(/Undo/));
      });
    }
    expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
    view.rerender(surface(stale, 0, true));
    expect(screen.getByText("Waiting")).toBeInTheDocument();
    view.rerender(surface(stale));
    expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    expect(grid.batchEdit?.start()).toBe(false);
    view.rerender(surface());
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        direction === "save" ? "Saved 1 change" : "Undid 1 change",
      ),
    );
    expect(swapCount()).toBe(direction === "save" ? 1 : 2);
  },
);
test.each(["keep", "discard"])(
  "waits for an external replay across unrelated drafts (%s)",
  async (decision) => {
    const { view, grid, surface, history, swapCount } = delayedReplay();
    start();
    await edit();
    await act(async () => {
      fireEvent.click(button("Save 1 change"));
    });
    view.rerender(surface());
    await waitFor(() =>
      expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"),
    );
    start();
    await edit(3, "Released");
    if (decision === "keep") fireEvent.click(button("Review 1 change"));
    await act(async () => {
      await history.undo();
    });
    expect(screen.getByRole("status")).not.toHaveTextContent("Undid");
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    expect(grid.batchEdit?.getSnapshot().draftCount).toBe(1);
    expect(cells()[3]).toHaveTextContent("Released");
    expect(button("Save 1 change")).toBeDisabled();
    expect(await grid.batchEdit?.save()).toBe(false);
    if (decision === "discard") {
      fireEvent.click(button("Discard"));
      fireEvent.click(button("Discard changes"));
      expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
      expect(grid.batchEdit?.start()).toBe(false);
      expect(button(/Redo/)).toHaveAttribute("aria-disabled", "true");
    }
    view.rerender(surface());
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Undid 1 change"),
    );
    if (decision === "keep") {
      expect(cells()[3]).toHaveTextContent("Released");
      expect(button("Save 1 change")).toBeEnabled();
    } else expect(button("Batch edit")).toBeEnabled();
    expect(swapCount()).toBe(2);
  },
);
test("holds a sibling's draft writes until its own echo without announcing twice", async () => {
  const { view, grid, surface, swapCount } = delayedReplay();
  start();
  await edit();
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  view.rerender(surface());
  await waitFor(() => expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"));
  start();
  await edit(3, "Released");
  const sibling = render(surface());
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: /Undo/ })[1]!);
  });
  sibling.rerender(surface());
  await waitFor(() =>
    expect(screen.getAllByRole("status")[1]).toHaveTextContent(
      "Undid 1 change",
    ),
  );
  expect(button("Save 1 change")).toBeDisabled();
  expect(await grid.batchEdit?.save()).toBe(false);
  view.rerender(surface());
  await waitFor(() => expect(button("Save 1 change")).toBeEnabled());
  expect(screen.getAllByRole("status")[0]).not.toHaveTextContent("Undid");
  expect(grid.batchEdit?.getSnapshot().draftCount).toBe(1);
  expect(swapCount()).toBe(2);
});
test("settles only the latest replay when an owner queues Undo at Save confirmation", async () => {
  const { view, grid, surface, history, swapCount } = delayedReplay(
    rows,
    "allow-all",
  );
  const stop = history.subscribe(() => {
    const result = history.getSnapshot().lastResult;
    if (result?.status === "committed" && result.direction === "edit") {
      stop();
      queueMicrotask(() => void history.undo());
    }
  });
  start();
  await edit();
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  expect(swapCount()).toBe(2);
  expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
  expect(screen.getByRole("status")).not.toHaveTextContent(/Undid|Saved/);
  view.rerender(surface());
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("Undid 1 change"),
  );
  expect(grid.batchEdit?.getSnapshot().phase).toBe("idle");
});
async function pendingUndo(initial = rows) {
  let approve!: (value: boolean) => void;
  const pending = new Promise<boolean>((resolve) => {
    approve = resolve;
  });
  const host = delayedReplay(initial, pending);
  start();
  await edit();
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  host.view.rerender(host.surface());
  await waitFor(() =>
    expect(button(/Undo/)).toHaveAttribute("aria-disabled", "false"),
  );
  fireEvent.click(button(/Undo/));
  expect(host.history.getSnapshot().pending).toBe("undo");
  return { ...host, approve: () => approve(true) };
}
test("waits for rows when a batch replay is authorized during a cooperative sort", async () => {
  const data = Array.from({ length: 5001 }, (_, i) => ({
    ...rows[0]!,
    id: i + 1,
  }));
  const { view, grid, surface, history, approve, swapCount } =
    await pendingUndo(data);
  await act(async () => {
    const sort = grid.setQuery({
      filters: [],
      rowGroups: [],
      sort: [{ columnId: "amount", direction: "desc" }],
    });
    expect(grid.rowModel.getState().status.kind).toBe("rebuilding");
    approve();
    await sort?.finished;
  });
  expect(history.getSnapshot().canRedo).toBe(true);
  expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
  expect(button(/Redo/)).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("status")).not.toHaveTextContent("Undid");
  view.rerender(surface());
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("Undid 1 change"),
  );
  expect(swapCount()).toBe(2);
});
test.each([1, null])(
  "retires a pending batch Undo when its origin changes grant to %s",
  async (generation) => {
    const { view, current, surface, history, approve, swapCount } =
      await pendingUndo();
    view.rerender(surface(current(), generation));
    await act(async () => {
      approve();
    });
    expect(swapCount()).toBe(1);
    expect(history.getSnapshot().canUndo).toBe(true);
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(screen.getByRole("status").textContent).toBe("");
  },
);
test("keeps a pending batch Undo when only a sibling changes grant", async () => {
  const { view, current, surface, history, approve, swapCount } =
    await pendingUndo();
  const sibling = render(surface());
  sibling.rerender(surface(current(), 1));
  expect(history.getSnapshot().pending).toBe("undo");
  await act(async () => {
    approve();
  });
  view.rerender(surface());
  await waitFor(() =>
    expect(screen.getAllByRole("status")[0]).toHaveTextContent(
      "Undid 1 change",
    ),
  );
  expect(swapCount()).toBe(2);
});
test("an ordinary Undo survives a change to the grid's batch grant", async () => {
  let approve!: (value: boolean) => void;
  const pending = new Promise<boolean>((resolve) => {
    approve = resolve;
  });
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, {
    ...config,
    policy: {
      ...config.policy,
      authorize: ({ direction }) => (direction === "undo" ? pending : true),
    },
  });
  const surface = (generation: number) => (
    <PretableSurface
      {...props}
      batchEdit={{ ...batchEdit, generation }}
      model={model}
      history={history}
    />
  );
  const view = render(surface(0));
  await edit();
  fireEvent.click(button(/Undo/));
  expect(history.getSnapshot().pending).toBe("undo");
  view.rerender(surface(1));
  expect(history.getSnapshot().pending).toBe("undo");
  await act(async () => {
    approve(true);
  });
  expect(history.getSnapshot().canRedo).toBe(true);
  expect(cells()[0]).toHaveTextContent("Pending");
});
test("waits for all touched rows before announcing batch Undo and Redo", async () => {
  const { view, grid, surface, current, swapCount, replace } = delayedReplay();
  const busy = () => {
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    expect(grid.batchEdit?.getSnapshot().phase).toBe("publishing");
    expect(grid.batchEdit?.start()).toBe(false);
  };
  const echo = async (message: string) => {
    view.rerender(surface());
    await waitFor(() =>
      expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"),
    );
    expect(screen.getByRole("status")).toHaveTextContent(message);
    expect(button("Batch edit")).toBeEnabled();
  };
  start();
  await edit();
  await edit(3, "Released");
  await act(async () => {
    fireEvent.click(button("Save 2 changes"));
  });
  busy();
  expect(screen.getByRole("status")).not.toHaveTextContent("Saved 2 changes");
  const saved = current();
  await echo("Saved 2 changes");
  await act(async () => {
    fireEvent.click(button(/Undo/));
  });
  expect(current()).toEqual(rows);
  busy();
  expect(button(/Redo/)).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("status")).not.toHaveTextContent("Undid");
  view.rerender(surface([current()[0]!, saved[1]!]));
  await waitFor(() => expect(cells()[0]).toHaveTextContent("Pending"));
  busy();
  await act(async () => {
    fireEvent.doubleClick(cells()[0]!);
    fireEvent.keyDown(cells()[0]!, { key: "y", ctrlKey: true });
  });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(swapCount()).toBe(2);
  await echo("Undid 2 changes");
  await act(async () => {
    fireEvent.keyDown(cells()[0]!, { key: "y", ctrlKey: true });
  });
  expect(current()).toEqual(saved);
  busy();
  expect(button(/Undo/)).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("status")).not.toHaveTextContent("Redid");
  replace([{ ...current()[0]!, status: "Newer" }]);
  await echo("Redid 2 changes");
  expect(cells()[0]).toHaveTextContent("Newer");
  expect(cells()).toHaveLength(3);
  expect(swapCount()).toBe(3);
});
test("routes a shared batch replay to the grid that invoked it", async () => {
  const { view, grid, surface, swapCount } = delayedReplay();
  start();
  await edit();
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  view.rerender(surface());
  await waitFor(() => expect(grid.batchEdit?.getSnapshot().phase).toBe("idle"));
  const sibling = render(surface());
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: /Undo/ })[1]!);
  });
  expect(grid.batchEdit?.getSnapshot().phase).toBe("idle");
  expect(screen.getAllByRole("grid")[1]).toHaveAttribute("aria-busy", "true");
  view.rerender(surface());
  expect(screen.getAllByRole("status")[0]).not.toHaveTextContent("Undid");
  expect(screen.getAllByRole("status")[1]).not.toHaveTextContent("Undid");
  sibling.rerender(surface());
  await waitFor(() =>
    expect(screen.getAllByRole("status")[1]).toHaveTextContent(
      "Undid 1 change",
    ),
  );
  expect(swapCount()).toBe(2);
});
test.each(["barrier", "rotate", "unmount"])(
  "releases a waiting batch replay without announcing on %s",
  async (cause) => {
    const { history, view, grid, surface, current, swapCount } =
      delayedReplay();
    const handle = grid.batchEdit!;
    start();
    await edit();
    await act(async () => {
      fireEvent.click(button("Save 1 change"));
    });
    const saved = current();
    view.rerender(surface());
    await waitFor(() => expect(handle.getSnapshot().phase).toBe("idle"));
    await act(async () => {
      fireEvent.click(button(/Undo/));
    });
    expect(handle.getSnapshot().phase).toBe("publishing");
    if (cause === "barrier") act(() => history.barrier());
    else if (cause === "rotate") view.rerender(surface(saved, 1));
    else view.unmount();
    expect(handle.getSnapshot().phase).toBe("idle");
    expect(handle.start()).toBe(false);
    if (cause !== "unmount") {
      view.rerender(surface(current(), cause === "rotate" ? 1 : 0));
      await waitFor(() => expect(cells()[0]).toHaveTextContent("Pending"));
      expect(screen.getByRole("status").textContent).toBe("");
      expect(button("Batch edit")).toBeEnabled();
    }
    expect(swapCount()).toBe(2);
  },
);
test("blocks history, bulk and stale commands, drops drafts on access rotation", async () => {
  const shared = local();
  let grid!: Grid;
  const surface = (generation: number) => (
    <PretableSurface
      {...shared}
      batchEdit={{ ...batchEdit, generation }}
      rangeEdit={{ ...batchEdit, columnIds: ["status"] }}
      onGridReady={(g) => {
        grid = g;
      }}
    />
  );
  const view = render(surface(0));
  await edit(0, "Saved");
  const old = grid.batchEdit!;
  start();
  await edit(0, "Private");
  fireEvent.keyDown(cells()[0]!, { key: "z", ctrlKey: true });
  fireEvent.paste(cells()[0]!, { clipboardData: { getData: () => "Pasted" } });
  expect(button(/Apply to selection/)).toHaveAttribute("aria-disabled", "true");
  expect(button(/Undo/)).toHaveAttribute("aria-disabled", "true");
  expect(shared.model.getState().snapshot.dataRowAt(0)?.row.status).toBe(
    "Saved",
  );
  act(() => {
    old.review();
  });
  view.rerender(surface(1));
  expect(screen.queryByText("Private")).toBeNull();
  expect(old.getSnapshot().dirty).toBe(false);
  expect(old.start()).toBe(false);
  expect(await old.save()).toBe(false);
  expect(shared.history.getSnapshot().undoCount).toBe(1);
});
test("shows conflicts, revalidates explicitly, and allows using the latest value", async () => {
  const shared = local();
  render(<PretableSurface {...shared} />);
  start();
  await edit();
  fireEvent.click(button("Review 1 change"));
  act(() => {
    shared.model.applyTransaction({
      update: [{ id: 1, changes: { status: "New" } }],
    });
  });
  expect(screen.getByRole("listitem")).toHaveTextContent("New");
  await act(async () => {
    fireEvent.click(button("Review again"));
  });
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  act(() => {
    shared.model.applyTransaction({
      update: [{ id: 1, changes: { status: "Latest" } }],
    });
  });
  fireEvent.click(button("Use current"));
  expect(cells()[0]).toHaveTextContent("Latest");
  fireEvent.click(button("Done"));
});

test("Tab skips ungranted columns, Shift+Tab goes back, Escape restores, and review locates the original draft", async () => {
  const shared = local();
  render(
    <PretableSurface
      {...shared}
      batchEdit={{ ...batchEdit, columnIds: ["status", "amount"] as const }}
    />,
  );
  start();
  await edit(1, "55", "Tab");
  expect(cells()[3]).toHaveFocus();
  await act(async () => {
    fireEvent.doubleClick(cells()[3]!);
  });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Held" } });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
  });
  expect(cells()[1]).toHaveFocus();
  await edit(1, "64", "Escape");
  expect(cells()[1]).toHaveTextContent("55");
  fireEvent.click(button("Review 2 changes"));
  fireEvent.click(button(/Order 1.*Amount.*Saved.*Draft/));
  expect(cells()[1]).toHaveFocus();
  fireEvent.keyDown(cells()[1]!, { key: "Escape" });
  expect(button("Review 2 changes")).toHaveFocus();
});

test("an invalid edit blocks blur, review, discard, save and navigation until Escape", async () => {
  const shared = local();
  render(<PretableSurface {...shared} />);
  start();
  await edit();
  await act(async () => {
    fireEvent.doubleClick(cells()[1]!);
  });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "oops" } });
  await act(async () => {
    fireEvent.blur(input);
    fireEvent.click(button("Review 1 change"));
  });
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("heading")).toBeNull();
  fireEvent.click(button("Discard"));
  expect(screen.queryByText("Keep editing")).toBeNull();
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
    fireEvent.doubleClick(cells()[3]!);
  });
  expect(input).toHaveValue("oops");
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  expect(button("Review 1 change")).toBeEnabled();
});

test.each(["cancel", "rotate", "barrier", "unmount"])(
  "retires pending validation on %s and ignores late veto responses",
  async (reason) => {
    const shared = local();
    let grid!: Grid;
    let finish!: () => void;
    const beforeRowChange = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    const surface = (generation: number) => (
      <PretableSurface
        {...shared}
        beforeRowChange={beforeRowChange}
        batchEdit={{ ...batchEdit, generation }}
        onGridReady={(g) => {
          grid = g;
        }}
      />
    );
    const view = render(surface(0));
    start();
    const old = grid;
    const handle = old.batchEdit!;
    await edit();
    await act(async () => {
      fireEvent.click(button("Save 1 change"));
    });
    expect(handle.getSnapshot().phase).toBe("checking");
    expect(button("Cancel")).toHaveFocus();
    act(() => {
      old.beginEdit({ rowId: 1, columnId: "status", value: "Bypass" });
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(await handle.save()).toBe(false);
    if (reason === "cancel")
      await act(async () => {
        fireEvent.keyDown(button("Cancel"), { key: "Escape" });
      });
    else if (reason === "rotate") view.rerender(surface(1));
    else if (reason === "barrier") act(() => shared.history.barrier());
    else view.unmount();
    await act(async () => finish());
    expect(shared.history.getSnapshot().undoCount).toBe(0);
    expect(shared.history.getSnapshot().pending).toBeUndefined();
    expect(handle.getSnapshot().dirty).toBe(reason === "cancel");
    if (reason === "cancel") {
      expect(screen.getByRole("listitem")).toHaveTextContent("Ready");
      expect(button("Save 1 change")).toBeEnabled();
    } else if (reason !== "unmount") {
      expect(screen.queryByText("Ready")).toBeNull();
      expect(handle.start()).toBe(false);
      act(() => {
        old.beginEdit({ rowId: 1, columnId: "status", value: "Bypass" });
      });
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe("");
    }
  },
);

test.each(["resolve", "reject"])(
  "stops a late Tab permission on new keyboard input (%s)",
  async (outcome) => {
    const checked: number[] = [];
    let finish!: () => void;
    const gated = [
      helper.accessor("status", {
        type: "text",
        editable: ({ row }) => {
          checked.push(row.id);
          if (row.id !== 2) return true;
          return new Promise<boolean>((resolve, reject) => {
            finish = () =>
              outcome === "resolve" ? resolve(false) : reject(Error("failed"));
          });
        },
      }),
    ] as const;
    const model = createLocalRowModel({
      rows: [...rows, { ...rows[1]!, id: 3 }],
      columns: gated,
    });
    const history = createModelHistory(model, config);
    render(
      <PretableSurface
        {...props}
        model={model}
        history={history}
        batchEdit={{ ...batchEdit, columnIds: ["status"] as const }}
      />,
    );
    start();
    await edit(0, "Ready", "Tab");
    expect(checked).toEqual([1, 2]);
    fireEvent.keyDown(cells()[0]!, { key: "ArrowDown" });
    await act(async () => finish());
    expect(checked).toEqual([1, 2]);
  },
);

test("Tab yields in long locked runs, then stops when review opens", async () => {
  const checked: number[] = [];
  let open!: () => void;
  const gated = [
    helper.accessor("status", {
      type: "text",
      editable: ({ row }) => {
        checked.push(row.id);
        if (row.id === 2) setTimeout(open, 0);
        return row.id === 1;
      },
    }),
  ] as const;
  const model = createLocalRowModel({
    rows: Array.from({ length: 500 }, (_, i) => ({ ...rows[0]!, id: i + 1 })),
    columns: gated,
  });
  const history = createModelHistory(model, config);
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      batchEdit={{ ...batchEdit, columnIds: ["status"] as const }}
      onGridReady={(grid) => {
        open = () => grid.batchEdit?.review();
      }}
    />,
  );
  start();
  await edit(0, "Ready", "Tab");
  await screen.findByRole("heading");
  expect(checked.length).toBeLessThan(500);
});

test("retains drafts and blocks submission while a cooperative sort rebuilds", async () => {
  const tasks = new Set<() => void>();
  const scheduling = {
    ɵsortFastPathRowLimit: 0,
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(task: () => void) {
        tasks.add(task);
        return () => {
          tasks.delete(task);
        };
      },
    },
  };
  const model = createLocalRowModel({ rows, columns, ...scheduling });
  const history = createModelHistory(model, config);
  let grid!: Grid;
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onGridReady={(g) => {
        grid = g;
      }}
    />,
  );
  start();
  const original = grid.batchEdit!;
  await edit();
  act(() => {
    model.setQuery({
      filters: [],
      rowGroups: [],
      sort: [{ columnId: "amount", direction: "desc" }],
    });
  });
  expect(model.getState().status.kind).toBe("rebuilding");
  expect(original.getSnapshot().dirty).toBe(true);
  expect(await original.save()).toBe(false);
  act(() => {
    for (const task of tasks) task();
  });
  expect(grid.batchEdit).toBe(original);
  expect(original.getSnapshot().draftCount).toBe(1);
  await waitFor(() => expect(button("Save 1 change")).toBeEnabled());
  expect(cells()[0]).toHaveTextContent("Ready");
  await act(async () => {
    expect(await original.save()).toBe(true);
  });
});

test("two imperative saves cannot acknowledge unseen hidden proposals", async () => {
  const shared = local();
  let grid!: Grid;
  render(
    <PretableSurface
      {...shared}
      onGridReady={(g) => {
        grid = g;
      }}
    />,
  );
  start();
  await edit();
  act(() => grid.setColumnVisible("status", false));
  await act(async () => {
    const a = grid.batchEdit!.save();
    const b = grid.batchEdit!.save();
    expect(await Promise.all([a, b])).toEqual([false, false]);
  });
  expect(button("Save 1 hidden change")).toBeEnabled();
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  await act(async () => {
    expect(await grid.batchEdit!.save()).toBe(true);
  });
});

test("cancelling a deferred editor leaves earlier drafts staged", async () => {
  const gated = [
    helper.accessor("status", {
      type: "text",
      editable: true,
      validate: (_value, { row }) =>
        row.id === 1 ? true : new Promise<true>(() => {}),
    }),
    columns[1],
    columns[2],
  ] as const;
  const model = createLocalRowModel({ rows, columns: gated });
  const history = createModelHistory(model, config);
  let save!: () => Promise<boolean>;
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      onGridReady={(g) => {
        save = g.batchEdit!.save;
      }}
    />,
  );
  start();
  await edit();
  await act(async () => {
    fireEvent.doubleClick(cells()[3]!);
  });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Held" } });
  let submission!: Promise<boolean>;
  await act(async () => {
    submission = save();
  });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Escape" });
  });
  expect(await submission).toBe(false);
  expect(history.getSnapshot().undoCount).toBe(0);
  expect(button("Review 1 change")).toBeEnabled();
});

test("invalid numeric input blocks hiding its column from the tool panel", async () => {
  render(
    <PretableSurface
      {...local()}
      toolPanel={{ defaultActiveSection: "columns" }}
    />,
  );
  start();
  await act(async () => {
    fireEvent.doubleClick(cells()[1]!);
  });
  const field = screen.getByRole("textbox", { name: "Amount" });
  fireEvent.change(field, { target: { value: "bad" } });
  await act(async () => {
    fireEvent.click(screen.getByLabelText("Show Amount"));
  });
  expect(field).toHaveFocus();
  expect(field).toHaveValue("bad");
  expect(field).toHaveAttribute("aria-invalid", "true");
});

test("disambiguates duplicate column labels without exposing schema keys", async () => {
  const alike = [
    { ...columns[0], header: "Amount" },
    columns[1],
    columns[2],
  ] as const;
  const model = createLocalRowModel({ rows, columns: alike });
  const history = createModelHistory(model, config);
  render(<PretableSurface {...props} model={model} history={history} />);
  start();
  await edit();
  await edit(1, "55");
  fireEvent.click(button("Review 2 changes"));
  expect(button(/Revert Order 1.*Amount.*Column 1/)).toBeEnabled();
  expect(button(/Revert Order 1.*Amount.*Column 2/)).toBeEnabled();
});

test("rejects computed value readers with a direct field configuration error", () => {
  const accessor = (row: Row) => row.status.toUpperCase();
  const computed = [
    { ...columns[0], accessor, value: accessor },
    columns[1],
    columns[2],
  ] as const;
  const model = createLocalRowModel({ rows, columns: computed });
  const history = createModelHistory(model, config);
  expect(() =>
    render(<PretableSurface {...props} model={model} history={history} />),
  ).toThrow(/batchEdit.*direct/i);
});

test("at the draft limit Tab visits only previously staged cells", async () => {
  const checked: number[] = [];
  const schema = [
    helper.accessor("status", {
      type: "text",
      editable: ({ row }) => {
        checked.push(row.id);
        return true;
      },
    }),
  ] as const;
  const model = createLocalRowModel({
    rows: Array.from({ length: 18 }, (_, i) => ({ ...rows[0]!, id: i + 1 })),
    columns: schema,
  });
  const history = createModelHistory(model, config);
  const view = render(
    <PretableSurface
      {...props}
      viewportHeight={1000}
      model={model}
      history={history}
      batchEdit={{ ...batchEdit, columnIds: ["status"] as const }}
    />,
  );
  start();
  for (const id of [...Array.from({ length: 15 }, (_, i) => i + 1), 17]) {
    const cell = view.container.querySelector(
      '[data-pretable-row-id="' + id + '"] [data-pretable-cell]',
    )!;
    await act(async () => {
      fireEvent.doubleClick(cell);
    });
    const input = cell.querySelector("input")!;
    fireEvent.change(input, { target: { value: "Ready" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
  }
  expect(button("Review 16 changes")).toBeEnabled();
  checked.length = 0;
  await edit(14, "Changed", "Tab");
  expect(checked).toEqual([15, 17]);
  expect(cells()[16]).toHaveFocus();
});

test("ordinary paste survives removing and restoring batch eligibility on the same grid", async () => {
  const shared = local();
  const view = render(<PretableSurface {...shared} />);
  start();
  await edit();
  async function paste(value: string) {
    const cell = cells()[0]!;
    fireEvent.click(cell);
    await act(async () => {
      fireEvent.paste(cell, { clipboardData: { getData: () => value } });
    });
    expect(shared.model.getState().snapshot.dataRowAt(0)?.row.status).toBe(
      value,
    );
  }
  view.rerender(<PretableSurface {...shared} batchEdit={undefined} />);
  expect(screen.queryByText("Ready")).toBeNull();
  await paste("Held");
  view.rerender(<PretableSurface {...shared} />);
  await paste("Released");
  expect(shared.history.getSnapshot().undoCount).toBe(2);
});

test("resize observation follows the current viewport across batch eligibility changes", () => {
  const targets = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private notify: () => void) {}
      observe(node: Element) {
        targets.set(node, this.notify);
      }
      disconnect() {
        for (const [node, notify] of targets)
          if (notify === this.notify) targets.delete(node);
      }
    },
  );
  try {
    const schema = [
      columns[0],
      columns[1],
      { ...columns[2], pinned: "right" as const, widthPx: 80 },
    ] as const;
    const model = createLocalRowModel({ rows, columns: schema });
    const history = createModelHistory(model, config);
    const shared = { ...props, model, history };
    const view = render(<PretableSurface {...shared} />);
    for (const [i, grant] of [batchEdit, undefined, batchEdit].entries()) {
      view.rerender(<PretableSurface {...shared} batchEdit={grant} />);
      const viewport = screen.getByRole("grid");
      const width = 440 + 40 * i;
      Object.defineProperty(viewport, "clientWidth", {
        configurable: true,
        value: width,
      });
      expect(targets.has(viewport)).toBe(true);
      act(() => targets.get(viewport)!());
      expect(cells()[2]).toHaveStyle({ left: width - 80 + "px" });
      expect([...targets.keys()].every((node) => node.isConnected)).toBe(true);
    }
    view.unmount();
    expect(targets.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("retired grid handles cannot observe or hide a fresh editor", async () => {
  const shared = local();
  let grid!: Grid;
  const surface = (generation: number) => (
    <PretableSurface
      {...shared}
      batchEdit={{ ...batchEdit, generation }}
      onGridReady={(g) => {
        grid = g;
      }}
    />
  );
  const view = render(surface(0));
  const prior = grid;
  const observer = vi.fn();
  const off = prior.subscribe(observer);
  view.rerender(surface(1));
  observer.mockClear();
  const late = prior.subscribe(observer);
  start();
  await act(async () => {
    fireEvent.doubleClick(cells()[0]!);
  });
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "Fresh draft" } });
  expect(grid.getState().editing?.value).toBe("Fresh draft");
  expect(prior.getState().editing).toBeNull();
  expect(observer).not.toHaveBeenCalled();
  act(() => {
    prior.setColumnVisible("status", false);
    prior.setColumnGroupMask(new Set(["status"]));
  });
  expect(field).toHaveFocus();
  expect(grid.getState().editing?.value).toBe("Fresh draft");
  late();
  off();
});

test.each(["cancel", "hide"])(
  "imperative Save respects active IME composition and resets on %s",
  async (teardown) => {
    const shared = local();
    let grid!: Grid;
    render(
      <PretableSurface
        {...shared}
        onGridReady={(g) => {
          grid = g;
        }}
      />,
    );
    start();
    await edit(1, "50");
    await act(async () => {
      fireEvent.doubleClick(cells()[3]!);
    });
    const input = screen.getByRole("textbox");
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "進" } });
    await act(async () => {
      expect(await grid.batchEdit!.save()).toBe(false);
    });
    expect(input).toHaveFocus();
    expect(input).toHaveValue("進");
    expect(grid.batchEdit!.getSnapshot().draftCount).toBe(1);
    act(() =>
      teardown === "cancel"
        ? grid.cancelEdit()
        : grid.setColumnVisible("status", false),
    );
    expect(button("Save 1 change")).toBeEnabled();
    await act(async () => {
      expect(await grid.batchEdit!.save()).toBe(true);
    });
    expect(shared.model.getState().snapshot.dataRowAt(1)?.row.status).toBe(
      "Pending",
    );
  },
);
