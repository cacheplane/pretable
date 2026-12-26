import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import { afterEach, expect, test, vi } from "vitest";
import { PretableSurface, useLocalRowModel } from "../../public_api";
import { createExcelAdapter, type ExcelDialogProps } from "../adapter";
import type { ExcelScopeSnapshot } from "../types";
import type { ExcelCommand } from "../bridge";

afterEach(cleanup);
const rows = [
  { id: 1, region: "West", quarter: "Q1" },
  { id: 2, region: "East", quarter: "Q2" },
];
const c = createColumnHelper<(typeof rows)[number]>();
const columns = [
  c.accessor("region", { type: "text", header: "Region" }),
  c.accessor("quarter", { type: "text", header: "Quarter" }),
] as const;
const plain = columns.map(({ id, header }) => ({ id, header }));
const props = { rows, columns, ariaLabel: "Orders", viewportHeight: 180 };

function setup() {
  const snapshot: ExcelScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    views: ["table", "pivot"],
    fields: ["region", "quarter"],
    coverage: "complete",
    measures: [{ kind: "count" }],
  };
  const listeners = new Set<() => void>();
  const scope = {
    getSnapshot: vi.fn(() => snapshot),
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  function Dialog({ controller, state, dirty }: ExcelDialogProps) {
    return (
      <div data-testid="review">
        {state.phase === "review"
          ? JSON.stringify(state.preview.cells)
          : state.phase === "error"
            ? state.reason
            : state.phase}
        {dirty && " draft"}
        <button onClick={controller.close}>Dismiss</button>
      </div>
    );
  }
  const excelExport = createExcelAdapter(
    { sourceId: "orders", scope, createWorker: vi.fn() },
    Dialog,
  );
  let handle: ExcelCommand;
  return {
    excelExport,
    scope,
    listeners,
    onGridReady: (grid: ExcelCommand) => {
      handle = grid;
    },
    open: () => {
      let status;
      act(() => {
        status = handle.openExcelExport();
      });
      return status;
    },
  };
}

test("is lazy on the server and reports unavailable without configuration", () => {
  const h = setup();
  renderToString(<PretableSurface {...props} excelExport={h.excelExport} />);
  expect(h.scope.getSnapshot).not.toHaveBeenCalled();
  render(<PretableSurface {...props} onGridReady={h.onGridReady} />);
  expect(h.open()).toBe("unavailable");
});

test("binds a shared adapter separately, including plain id readers, and closes each session on unmount", async () => {
  const h = setup(),
    other = setup();
  const first = render(
    <PretableSurface
      {...props}
      columns={plain}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  const second = render(
    <PretableSurface
      {...props}
      excelExport={h.excelExport}
      onGridReady={other.onGridReady}
    />,
  );
  expect(h.open()).toBe("opened");
  expect(h.open()).toBe("already-open");
  expect(other.open()).toBe("opened");
  await waitFor(() =>
    expect(
      screen.getAllByTestId("review").map((node) => node.textContent),
    ).toEqual([
      expect.stringContaining("West"),
      expect.stringContaining("West"),
    ]),
  );
  expect(h.listeners.size).toBe(2);
  first.unmount();
  expect(h.open()).toBe("unavailable");
  expect(h.listeners.size).toBe(1);
  second.unmount();
  expect(h.listeners.size).toBe(0);
});

test("preserves selection and scrolling, retires on query, edit and locale changes", async () => {
  const h = setup();
  const model = createLocalRowModel({ columns, rows });
  let select!: () => void;
  let edit!: () => void;
  const view = (locale: string) => (
    <PretableSurface
      ariaLabel="Orders"
      model={model}
      viewportHeight={180}
      locale={locale}
      excelExport={h.excelExport}
      onGridReady={(grid) => {
        h.onGridReady(grid);
        select = () => {
          grid.toggleRowSelection(1);
          grid.scrollToRow(2);
        };
        edit = () =>
          grid.beginEdit({ rowId: 1, columnId: "region", value: "East" });
      }}
    />
  );
  const root = render(view("en"));
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
  act(select);
  expect(screen.getByTestId("review").textContent).toContain("West");
  act(() => {
    model.setQuery({
      filters: [],
      rowGroups: [],
      sort: [{ columnId: "region", direction: "asc" }],
    });
  });
  expect(screen.getByTestId("review").textContent).toContain("stale");
  fireEvent.click(screen.getByText("Dismiss"));
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
  root.rerender(view("fr"));
  expect(screen.getByTestId("review").textContent).toContain("stale");
  fireEvent.click(screen.getByText("Dismiss"));
  act(edit);
  expect(h.open()).toBe("unavailable");
  expect(screen.queryByTestId("review")).toBeNull();
});

test("excludes a matching-size application window", async () => {
  const h = setup();
  render(
    <PretableSurface
      {...props}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
      resultMeta={{
        window: { start: 0, hasMore: false },
        total: { kind: "exact", count: rows.length },
      }}
    />,
  );
  h.open();
  await screen.findByText(/unavailable/, { selector: "[data-testid=review]" });
});

test("retires on a history request even before a model revision", async () => {
  const h = setup();
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  render(
    <PretableSurface
      ariaLabel="Orders"
      viewportHeight={180}
      model={model}
      history={history}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
  let release!: () => void;
  act(() => {
    const lease = history.begin("paste")!;
    release = () => lease.cancel();
  });
  expect(screen.getByTestId("review").textContent).toContain("stale");
  fireEvent.click(screen.getByText("Dismiss"));
  h.open();
  await screen.findByText(/busy/, { selector: "[data-testid=review]" });
  act(release);
});

test("rejects the retained snapshot of a hook-owned model after duplicate IDs", async () => {
  const h = setup();
  function Host({ data }: { data: typeof rows }) {
    const model = useLocalRowModel({ rows: data, columns });
    return (
      <PretableSurface
        model={model}
        ariaLabel="Orders"
        viewportHeight={180}
        excelExport={h.excelExport}
        onGridReady={h.onGridReady}
      />
    );
  }
  const root = render(<Host data={rows} />);
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    root.rerender(<Host data={[rows[0]!, rows[0]!]} />);
  } finally {
    warn.mockRestore();
  }
  expect(screen.getByTestId("review").textContent).toContain("stale");
  fireEvent.click(screen.getByText("Dismiss"));
  h.open();
  await screen.findByText(/unavailable/, { selector: "[data-testid=review]" });
});

test("keeps export blocked after Escape while the application is saving an edit", async () => {
  const h = setup();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const onRowChange = vi.fn(() => pending);
  render(
    <PretableSurface
      {...props}
      columns={[c.accessor("region", { type: "text", editable: true })]}
      onRowChange={onRowChange}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  const cell = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(cell);
  fireEvent.keyDown(cell, { key: "Enter" });
  const editor = await screen.findByRole("textbox");
  fireEvent.change(editor, { target: { value: "North" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  await waitFor(() => expect(onRowChange).toHaveBeenCalledOnce());
  fireEvent.keyDown(editor, { key: "Escape" });
  expect(screen.queryByRole("textbox")).toBeNull();
  h.open();
  await screen.findByText(/busy/, { selector: "[data-testid=review]" });
  fireEvent.click(screen.getByText("Dismiss"));
  await act(async () => {
    finish();
    await pending;
  });
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
});

test("blocks overlapping application pastes until both writes settle", async () => {
  const h = setup();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const onPaste = vi.fn(() => Promise.resolve()).mockReturnValueOnce(pending);
  render(
    <PretableSurface
      {...props}
      columns={[c.accessor("region", { type: "text", editable: true })]}
      onPaste={onPaste}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  const cell = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(cell);
  fireEvent.paste(cell, { clipboardData: { getData: () => "North" } });
  await waitFor(() => expect(onPaste).toHaveBeenCalledOnce());
  await act(async () => {
    fireEvent.paste(cell, { clipboardData: { getData: () => "South" } });
  });
  expect(onPaste).toHaveBeenCalledTimes(2);
  h.open();
  await screen.findByText(/busy/, { selector: "[data-testid=review]" });
  fireEvent.click(screen.getByText("Dismiss"));
  await act(async () => {
    finish();
    await pending;
  });
  h.open();
  await screen.findByText(/West/, { selector: "[data-testid=review]" });
});

test("uses the owned model's original group policy after a prop change", async () => {
  const h = setup();
  const grouped = [
    columns[0],
    c.accessor("quarter", { type: "text", aggregate: "count" }),
  ] as const;
  const view = (policy: boolean) => (
    <PretableSurface
      {...props}
      columns={grouped}
      aggregateFilteredRows={policy}
      initialExpansion={{ kind: "expanded" }}
      query={{ rowGroups: [{ columnId: "region" }], filters: [], sort: [] }}
      onQueryChange={() => {}}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />
  );
  const root = render(view(true));
  root.rerender(view(false));
  h.open();
  await screen.findByText(/group-scope/, { selector: "[data-testid=review]" });
});

test("rejects external processing before reading the sheet", async () => {
  const h = setup();
  render(
    <PretableSurface
      {...props}
      processing={{ filter: "external" }}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  h.open();
  await screen.findByText(/unavailable/, { selector: "[data-testid=review]" });
});

test("uses the applied pivot through draft changes and refuses to stack over inspection", async () => {
  const h = setup();
  const authority = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "quarter"],
    detailFields: ["region"],
  } as const;
  const pivot = {
    scope: { getSnapshot: () => authority, subscribe: () => () => {} },
    config: { rows: "region", columns: "quarter", measure: { kind: "count" } },
  } as const;
  render(
    <PretableSurface
      {...props}
      pivot={pivot}
      excelExport={h.excelExport}
      onGridReady={h.onGridReady}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Pivot" }));
  const cell = await screen.findByRole("gridcell", { name: /West, Q1, Count/ });
  h.open();
  await screen.findByText(/Count/, { selector: "[data-testid=review]" });
  fireEvent.click(screen.getByRole("button", { name: "Swap" }));
  expect(screen.getByTestId("review").textContent).toContain("draft");
  expect(screen.getByTestId("review").textContent).toContain("Count");
  fireEvent.click(screen.getByText("Dismiss"));
  fireEvent.click(cell);
  await screen.findByRole("dialog");
  expect(h.open()).toBe("unavailable");
});
