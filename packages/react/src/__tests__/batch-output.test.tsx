import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import { createExcelExport } from "../excel";
import { PretableSurface, type PretableSurfaceGrid } from "../pretable-surface";

afterEach(cleanup);
const rows = [
  { id: 1, status: "Pending", amount: 20 },
  { id: 2, status: "Pending", amount: 10 },
];
type Order = (typeof rows)[number];
const c = createColumnHelper<Order>();
const columns = [
  c.accessor("status", { type: "text", header: "Status", editable: true }),
  c.accessor("amount", {
    type: "number",
    header: "Amount",
    aggregate: "sum",
    editable: true,
  }),
] as const;
const selection = {
  anchor: null,
  ranges: [
    {
      startRowId: 1,
      endRowId: 2,
      startColumnId: "amount" as const,
      endColumnId: "amount" as const,
    },
  ],
};
const grant = { coverage: "complete", generation: 0 } as const;
const batchEdit = {
  ...grant,
  columnIds: ["amount", "status"],
  owner: "orders",
  rowLabel: (id: number) => "Order " + id,
} as const;
const scope = {
  ...grant,
  sourceId: "orders",
  views: ["table"],
  fields: ["status", "amount"],
} as const;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
function setup(grouped = false) {
  const model = createLocalRowModel({
    rows,
    columns,
    initialExpansion: { kind: "expanded" },
    query: {
      sort: [],
      filters: [],
      rowGroups: grouped ? [{ columnId: "status" }] : [],
    },
  });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: "allow-all",
  });
  let handle!: PretableSurfaceGrid<Order, number, typeof columns>;
  const saveFile = vi.fn();
  const copyToClipboard = vi.fn();
  const excelExport = createExcelExport({
    sourceId: scope.sourceId,
    scope: { getSnapshot: () => scope, subscribe: () => () => {} },
    createWorker() {
      throw Error("Preview only");
    },
  });
  const view = render(
    <PretableSurface
      model={model}
      history={history}
      batchEdit={batchEdit}
      ariaLabel="Orders"
      viewportHeight={320}
      toolPanel={false}
      find={{ ...grant, columns: [{ id: "status", source: "display" }] }}
      summaries={{ all: { authority: "engine" } }}
      selectionStatistics={{ ...grant, columns: ["amount"] }}
      state={{ selection }}
      onSelectionChange={() => {}}
      onGridReady={(g) => {
        handle = g;
      }}
      {...{ saveFile, copyToClipboard, excelExport }}
    />,
  );
  const cell = () =>
    view.container.querySelector(
      '[data-pretable-row-id="1"] [data-pretable-cell][data-pretable-column-id="amount"]',
    )!;
  async function stage() {
    fireEvent.click(button("Batch edit"));
    await act(async () => {
      fireEvent.doubleClick(cell());
    });
    const input = cell().querySelector("input")!;
    fireEvent.change(input, { target: { value: "9876" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    await screen.findByRole("button", { name: "Review 1 change" });
  }
  return { handle, saveFile, copyToClipboard, stage, cell, model, history };
}

test("keeps statistics, clipboard, CSV and Excel on saved records and pauses Find", async () => {
  const { handle, saveFile, copyToClipboard, stage, cell } = setup();
  const strip = screen.getByRole("region", { name: "Selection statistics" });
  await waitFor(() => expect(strip).toHaveTextContent("Sum 30"));
  fireEvent.click(button("Find"));
  const search = screen.getByRole("textbox", { name: "Find in Orders" });
  fireEvent.change(search, { target: { value: "Pending" } });
  await screen.findByText("1 of 2");
  await stage();
  expect(screen.queryByText("1 of 2")).toBeNull();
  expect(strip).toHaveTextContent("Saved values");
  expect(within(strip).getByRole("status")).toHaveTextContent("Sum 30");
  expect(screen.getByRole("table")).toHaveTextContent("Saved values");
  expect(cell()).toHaveTextContent(/9,?876/);
  expect(document.body).toHaveTextContent(/Saved values only/i);
  fireEvent.keyDown(cell(), { ctrlKey: true, key: "c" });
  expect(copyToClipboard.mock.calls[0]?.[0].text.trim()).toMatch(/^20\r?\n10$/);
  await waitFor(() =>
    expect(document.body).toHaveTextContent("Copied saved values"),
  );
  act(() => handle.exportCsv());
  const csv = saveFile.mock.calls[0]?.[0].text;
  expect(csv).toContain("20");
  expect(csv).not.toMatch(/9,?876/);
  act(() => {
    expect(handle.openExcelExport()).toBe("opened");
  });
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(/Saved values only/i);
  expect(dialog).not.toHaveTextContent(/9,?876/);
});

test("a closed group and a hidden column count once and stay closed during review", async () => {
  const { handle, stage, model, history } = setup(true);
  await stage();
  act(() => {
    model.collapseAll();
  });
  fireEvent.click(button("Review 1 change"));
  expect(await screen.findByText(/In closed group/i)).toBeVisible();
  expect(handle.batchEdit?.getSnapshot().hiddenCount).toBe(1);
  act(() => handle.setColumnVisible("amount", false));
  expect(handle.batchEdit?.getSnapshot().hiddenCount).toBe(1);
  expect(await screen.findByText(/Hidden column/i)).toBeVisible();
  expect(model.getState().snapshot.visibleDataRowCount).toBe(0);
  fireEvent.click(button(/Revert/));
  expect(handle.batchEdit?.getSnapshot().dirty).toBe(false);
  expect(history.getSnapshot().undoCount).toBe(0);
});
