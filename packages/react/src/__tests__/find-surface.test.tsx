import { createExcelAdapter } from "../excel/adapter";
import type { ExcelCommand } from "../excel/bridge";
import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { renderToString } from "react-dom/server";
import { fixture, remoteColumns } from "./remote-fixture";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Pretable } from "../pretable";
import type { PretableSurfaceFocusState } from "../surface-types";
import { PretableSurface } from "../pretable-surface";

const rows = [100, 20, 20, 20, null].map((amount, i) => ({
  id: `000${i + 1}`,
  region: "West",
  amount,
}));
const columns = [
  { id: "id", header: "Order" },
  { id: "region", header: "Region" },
  {
    id: "amount",
    type: "number",
    header: "Amount",
    format: ({ value }: { value: unknown }) =>
      value === null ? "" : `$${value}`,
  },
] as const;
const grant = {
  coverage: "complete",
  columns: [{ id: "amount", source: "display" }],
  generation: 1,
} as const;
const props = {
  ariaLabel: "Orders",
  columns,
  rows,
  toolPanel: false,
  find: grant,
} as const;
const selection = {
  ranges: [
    {
      startRowId: "0001",
      endRowId: "0005",
      startColumnId: "amount" as const,
      endColumnId: "amount" as const,
    },
  ],
  anchor: { rowId: "0001", columnId: "amount" as const },
};
afterEach(cleanup);

it("visits one of three matching West orders and leaves all five Amount cells selected", async () => {
  const onSelectionChange = vi.fn();
  const view = render(
    <PretableSurface
      {...props}
      state={{ selection }}
      onSelectionChange={onSelectionChange}
      viewportHeight={320}
      selectionStatistics={{ ...grant, columns: ["amount"] }}
    />,
  );
  const grid = view.getByRole("grid");
  fireEvent.click(view.getByRole("button", { name: "Find" }));
  const search = within(view.getByRole("search", { name: "Find in Orders" }));
  const field = search.getByRole("textbox", { name: "Find in Orders" });
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: "$20" } });
  await search.findByText("1 of 3");
  expect(grid.querySelectorAll("mark")).toHaveLength(3);
  fireEvent.keyDown(field, { key: "Enter" });
  await search.findByText("2 of 3");
  expect(field).toHaveFocus();
  await waitFor(() =>
    expect(search.getByRole("status")).toHaveTextContent(
      "2 of 3, Amount, row 3",
    ),
  );
  fireEvent.keyDown(field, { key: "Escape" });
  expect(view.getAllByRole("gridcell")[8]).toHaveFocus();
  expect(grid.querySelector("mark")).toBeNull();
  const strip = view.getByRole("region", { name: "Selection statistics" });
  expect(strip).toHaveTextContent("5 cells");
  expect(strip).toHaveTextContent("4 numbers");
  expect(strip).toHaveTextContent("160");
  expect(strip).toHaveTextContent("40");
  expect(onSelectionChange).not.toHaveBeenCalled();
});

function launch(view: ReturnType<typeof render>, value = "") {
  fireEvent.click(view.getByRole("button", { name: "Find" }));
  const field = view.getByRole("textbox", { name: "Find in Orders" });
  if (value) fireEvent.change(field, { target: { value } });
  return field;
}
const schema = [
  createColumnHelper<(typeof rows)[number]>().accessor("amount", {
    type: "number",
    header: "Amount",
    editable: true,
  }),
] as const;
const surface = { ...props, viewportHeight: 320 };

it.each([
  { locale: ["zz-ZZ", "tr-TR"], query: "ı" },
  { locale: "zz-ZZ", query: "I".toLocaleLowerCase() },
])(
  "uses the Find counter's resolved locale for $locale",
  async ({ locale, query }) => {
    const view = render(
      <PretableSurface
        {...surface}
        rows={[{ ...rows[0], region: "I" }]}
        find={{ ...grant, columns: [{ id: "region", source: "display" }] }}
        locale={locale}
      />,
    );
    launch(view, query);
    await waitFor(() =>
      expect(view.getByRole("grid").querySelector("mark")).toHaveTextContent(
        "I",
      ),
    );
  },
);

it("rescans when the calendar changes without changing the counter locale", async () => {
  const dates = {
    ...surface,
    columns: [
      {
        id: "date",
        header: "Date",
        type: "date",
        dateFormat: { year: "numeric" },
      },
    ],
    rows: [{ id: "1", date: "2026-12-27" }],
    find: { ...grant, columns: [{ id: "date", source: "display" }] },
  } as const;
  const view = render(<PretableSurface {...dates} locale="en-US" />);
  launch(view, "2026");
  const search = within(view.getByRole("search"));
  await search.findByText("1 of 1");
  view.rerender(<PretableSurface {...dates} locale="en-US-u-ca-buddhist" />);
  await search.findByText("No matches");
});

it("keeps form submission, composition, button focus, wrapping and Clear independent", async () => {
  const submit = vi.fn();
  const view = render(
    <form onSubmit={submit}>
      <Pretable {...props} />
      <button>After</button>
    </form>,
  );
  const grid = view.getByRole("grid");
  const opener = view.getByRole("button", { name: "Find" });
  expect(opener.tabIndex).toBe(0);
  expect(
    opener.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const field = launch(view);
  const search = within(view.getByRole("search"));
  const next = search.getByRole("button", { name: "Next match" });
  expect(next).toBeDisabled();
  fireEvent.compositionStart(field);
  fireEvent.change(field, { target: { value: "$20" } });
  fireEvent.keyDown(field, { key: "Escape", isComposing: true });
  expect(field).toHaveFocus();
  fireEvent.compositionEnd(field);
  expect(fireEvent.keyDown(field, { key: "Enter", shiftKey: true })).toBe(
    false,
  );
  await search.findByText("3 of 3");
  await waitFor(() =>
    expect(search.getByRole("status")).toHaveTextContent("Wrapped to end"),
  );
  fireEvent.mouseDown(next);
  fireEvent.click(next);
  await search.findByText("1 of 3");
  expect(next).toHaveFocus();
  fireEvent.click(search.getByRole("button", { name: "Clear search" }));
  expect(field).toHaveFocus();
  expect(field).toHaveValue("");
  expect(search.getByRole("status")).toBeEmptyDOMElement();
  expect(grid.querySelector("mark")).toBeNull();
  expect(submit).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(field, { key: "Tab" })).toBe(true);
  const after = view.getByRole("button", { name: "After" });
  act(() => after.focus());
  expect(view.queryByRole("search")).toBeNull();
  expect(after).toHaveFocus();
  expect(view.getByRole("grid")).toBe(grid);
  expect(launch(view)).toHaveValue("");
});

it.each([
  { resultMeta: { window: { start: 0, hasMore: false } } },
  { resultMeta: { total: { kind: "estimate", count: 5 } } },
  { resultMeta: { total: { kind: "exact", count: 6 } } },
  { resultMeta: { total: { kind: "unknown" } } },
  { processing: { sort: "external" } },
  { processing: { filter: "external" } },
  { summaries: { all: { authority: "engine", completeness: "partial" } } },
  { find: undefined },
] as const)("retires the session and releases the dock for %j", (overrides) => {
  const view = render(
    <PretableSurface
      {...surface}
      summaries={
        "summaries" in overrides ? { all: { authority: "engine" } } : undefined
      }
    />,
  );
  const grid = view.getByRole("grid");
  launch(view, "$20");
  view.rerender(<PretableSurface {...surface} {...overrides} />);
  expect(view.queryByRole("search")).toBeNull();
  expect(view.queryByRole("button", { name: "Find" })).toBeNull();
  expect(view.getByRole("grid")).toBe(grid);
  if (!("summaries" in overrides)) expect(grid.style.height).toBe("320px");
});

it("never starts remote work for a JavaScript caller passing Find", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const remote = {
    remoteModel: model,
    columns: remoteColumns,
    ariaLabel: "Orders",
  };
  const view = render(<Pretable {...remote} />);
  read.mockClear();
  const invalid = { ...remote, find: grant } as typeof remote;
  view.rerender(<Pretable {...invalid} />);
  expect(view.queryByRole("button", { name: "Find" })).toBeNull();
  expect(read).not.toHaveBeenCalled();
  view.unmount();
  model.dispose();
});

it("hydrates closed, shares a model without sharing a query, and expires the grant", async () => {
  const model = createLocalRowModel({ columns: schema, rows });
  const local = {
    ariaLabel: "Orders",
    model,
    toolPanel: false,
    find: grant,
  } as const;
  const tables = (generation: number) => (
    <React.StrictMode>
      <Pretable {...local} find={{ ...grant, generation }} />
      <PretableSurface {...local} viewportHeight={320} />
    </React.StrictMode>
  );
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(tables(1));
  expect(container.querySelector("input")).toBeNull();
  const view = render(tables(1), { container, hydrate: true });
  fireEvent.click(view.getAllByRole("button", { name: "Find" })[0]!);
  fireEvent.change(view.getByRole("textbox"), { target: { value: "20" } });
  await view.findByText("1 of 3");
  const [first, second] = view.getAllByRole("grid");
  expect(first!.querySelectorAll("mark")).toHaveLength(3);
  expect(second!.querySelector("mark")).toBeNull();
  view.rerender(tables(2));
  expect(view.queryByRole("search")).toBeNull();
  expect(first!.querySelector("mark")).toBeNull();
  fireEvent.doubleClick(within(second!).getAllByRole("gridcell")[0]!);
  const opener = view.getAllByRole("button", { name: "Find" })[1]!;
  expect(opener).toBeDisabled();
  const draft = view.getByRole("textbox");
  fireEvent.change(draft, { target: { value: "17" } });
  expect(fireEvent.pointerDown(opener, { button: 0 })).toBe(false);
  expect(draft).toHaveFocus();
  expect(draft).toHaveValue("17");
  view.unmount();
  model.dispose();
});

it("returns to an immediately accepted controlled address without replaying the opening cell", async () => {
  const onFocusChange = vi.fn();
  function Controlled() {
    const [focus, setFocus] = React.useState<
      PretableSurfaceFocusState<string, typeof columns>
    >({ ref: { kind: "data", rowId: "0001" }, columnId: "amount" });
    return (
      <PretableSurface
        {...surface}
        state={{ focus }}
        onFocusChange={(next) => {
          onFocusChange(next);
          setFocus(next);
        }}
      />
    );
  }
  const view = render(<Controlled />);
  const field = launch(view, "$20");
  await view.findByText("1 of 3");
  fireEvent.keyDown(field, { key: "Escape" });
  expect(onFocusChange).toHaveBeenCalledExactlyOnceWith({
    ref: { kind: "data", rowId: "0002" },
    columnId: "amount",
  });
  expect(view.getAllByRole("gridcell")[5]).toHaveFocus();
});

it("returns to the opening cell when a wheel event prevented the first reveal", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    region: "West",
    amount: i,
  }));
  const onFocusChange = vi.fn();
  const view = render(
    <PretableSurface {...surface} rows={data} onFocusChange={onFocusChange} />,
  );
  const grid = view.getByRole("grid");
  const start = view.getAllByRole("gridcell")[1]!;
  act(() => start.focus());
  onFocusChange.mockClear();
  const field = launch(view, "$99");
  fireEvent.wheel(grid, { deltaY: 20 });
  await view.findByText("1 of 1");
  expect(grid.scrollTop).toBe(0);
  fireEvent.keyDown(field, { key: "Escape" });
  expect(onFocusChange).toHaveBeenCalledExactlyOnceWith({
    ref: { kind: "data", rowId: "0" },
    columnId: "region",
  });
  expect(grid.scrollTop).toBe(0);
  expect(start).toHaveFocus();
});

it("remembers a revealed hit when the reader scrolls afterwards", async () => {
  const view = render(<PretableSurface {...surface} />);
  const field = launch(view, "$20");
  await view.findByText("1 of 3");
  fireEvent.wheel(view.getByRole("grid"), { deltaY: 20 });
  fireEvent.keyDown(field, { key: "Escape" });
  expect(view.getAllByRole("gridcell")[5]).toHaveFocus();
});

it.each(["retained", "deleted"])(
  "returns only to a verified visited address after immutable replacement (%s)",
  async (change) => {
    const view = render(<PretableSurface {...surface} />);
    const start = view.getAllByRole("gridcell")[1]!;
    act(() => start.focus());
    const field = launch(view, "$20");
    await view.findByText("1 of 3");
    fireEvent.click(view.getByRole("button", { name: "Next match" }));
    await view.findByText("2 of 3");
    const removed = change === "deleted" ? "0003" : "0002";
    const replacement = rows
      .filter((row) => row.id !== removed)
      .map((row) => ({ ...row }));
    view.rerender(<PretableSurface {...surface} rows={replacement} />);
    await view.findByText("1 of 2");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(
      view.getAllByRole("gridcell")[change === "retained" ? 5 : 1],
    ).toHaveFocus();
  },
);

it("forgets a visit when a new query finds the same cell without revealing it", async () => {
  const view = render(<PretableSurface {...surface} />);
  const start = view.getAllByRole("gridcell")[1]!;
  act(() => start.focus());
  const field = launch(view, "$20");
  await view.findByText("1 of 3");
  fireEvent.change(field, { target: { value: "20" } });
  fireEvent.wheel(view.getByRole("grid"), { deltaY: 20 });
  await view.findByText("1 of 3");
  fireEvent.keyDown(field, { key: "Escape" });
  expect(start).toHaveFocus();
});

it("requests a controlled address once and respects a declined or delayed update", async () => {
  const onFocusChange = vi.fn();
  const focus = {
    ref: { kind: "data", rowId: "0001" },
    columnId: "region",
  } as const;
  const table = (rowId: string) => (
    <>
      <PretableSurface
        {...surface}
        state={{ selection, focus: { ...focus, ref: { ...focus.ref, rowId } } }}
        onFocusChange={onFocusChange}
      />
      <button>After</button>
    </>
  );
  const view = render(table("0001"));
  const field = launch(view, "$20");
  await view.findByText("1 of 3");
  expect(field).toHaveFocus();
  expect(onFocusChange).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Close Find" }));
  expect(onFocusChange).toHaveBeenCalledExactlyOnceWith({
    ref: { kind: "data", rowId: "0002" },
    columnId: "amount",
  });
  expect(view.getAllByRole("gridcell")[1]).toHaveFocus();
  const after = view.getByRole("button", { name: "After" });
  act(() => after.focus());
  view.rerender(table("0002"));
  expect(after).toHaveFocus();
  expect(onFocusChange).toHaveBeenCalledOnce();
});

it("announces a settled miss, returns to the opening address and leaves ordinary clicks alone", async () => {
  const view = render(<PretableSurface {...surface} />);
  const cells = view.getAllByRole("gridcell");
  act(() => cells[3]!.focus());
  const field = launch(view, "no such order");
  const status = within(view.getByRole("search")).getByRole("status");
  await waitFor(() => expect(status).toHaveTextContent("No matches"));
  fireEvent.keyDown(field, { key: "Escape" });
  expect(cells[3]).toHaveFocus();
  launch(view);
  fireEvent.pointerDown(cells[2]!, { button: 0, pointerId: 1 });
  act(() => cells[2]!.focus());
  fireEvent.pointerUp(cells[2]!, { pointerId: 1 });
  fireEvent.click(cells[2]!);
  expect(view.queryByRole("search")).toBeNull();
  expect(cells[2]).toHaveFocus();
  expect(cells[2]).toHaveAttribute("data-pretable-focused", "true");
});

it("reconciles visible hits, rejects invalid writes and permits recovery", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const view = render(<PretableSurface {...surface} />);
    const field = launch(view, "$20");
    await view.findByText("1 of 3");
    fireEvent.keyDown(field, { key: "Enter" });
    await view.findByText("2 of 3");
    view.rerender(<PretableSurface {...surface} rows={rows.slice(2)} />);
    await view.findByText("1 of 2");
    expect(
      view.container.querySelector("[data-pretable-find-current]")
        ?.parentElement,
    ).toHaveAttribute("data-pretable-row-id", "0003");
    view.rerender(<PretableSurface {...surface} rows={[rows[0]!, rows[0]!]} />);
    await view.findByText("Find unavailable");
    expect(view.container.querySelector("mark")).toBeNull();
    view.rerender(<PretableSurface {...surface} rows={rows.slice(3)} />);
    await view.findByText("1 of 1");
    expect(view.getByRole("button", { name: "Next match" })).toBeDisabled();
    expect(field).toHaveFocus();
  } finally {
    warn.mockRestore();
  }
});

it("marks a provider match only at the cell boundary and never inspects custom content", async () => {
  const getText = vi.fn(() => "approved");
  const custom = { ...grant, columns: [{ id: "amount", getText }] } as const;
  const body = () => <em>custom</em>;
  const view = render(<PretableSurface {...surface} renderBodyCell={body} />);
  launch(view, "custom");
  await view.findByText("Find unavailable");
  view.rerender(
    <PretableSurface {...surface} renderBodyCell={body} find={custom} />,
  );
  expect(view.queryByRole("search")).toBeNull();
  expect(getText).not.toHaveBeenCalled();
  const field = launch(view, "approved");
  await view.findByText("1 of 5");
  expect(
    view.container.querySelectorAll('[data-pretable-find-match="custom"] em'),
  ).toHaveLength(5);
  expect(view.container.querySelector("mark")).toBeNull();
  fireEvent.change(field, { target: { value: "custom" } });
  expect(view.container.querySelector("[data-pretable-find-match]")).toBeNull();
  await view.findByText("No matches");
});

it("uses translated controls and statuses when there are no searchable columns", async () => {
  const view = render(
    <Pretable
      {...props}
      find={{ ...grant, columns: [] }}
      messages={{
        findLabel: ({ part, table }) => part + " " + table,
        findState: ({ state }) => "state " + state,
      }}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: "open Orders" }));
  fireEvent.change(view.getByRole("textbox", { name: "region Orders" }), {
    target: { value: "West" },
  });
  await within(view.getByRole("search")).findByText("state no-columns", {
    selector: "[data-pretable-find-position]",
  });
});

it("respects deliberate scrolling before the first hit, then reveals on demand", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    region: "West",
    amount: i > 97 ? 20 : 10,
  }));
  const view = render(<PretableSurface {...surface} rows={data} />);
  const grid = view.getByRole("grid");
  const field = launch(view, "$20");
  fireEvent.wheel(grid, { deltaY: 120 });
  await view.findByText("1 of 2");
  expect(grid.scrollTop).toBe(0);
  fireEvent.keyDown(field, { key: "Enter" });
  await view.findByText("2 of 2");
  expect(grid.scrollTop).toBeGreaterThan(3000);
  expect(field).toHaveFocus();
  fireEvent.scroll(grid);
  fireEvent.keyDown(field, { key: "Escape" });
  expect(view.getAllByRole("gridcell").at(-1)).toHaveFocus();
});

it("finishes revealing a distant match after a taller preceding row is measured", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    region: "West",
    amount: i === 90 ? 20 : 10,
  }));
  const height = vi
    .spyOn(Element.prototype, "scrollHeight", "get")
    .mockImplementation(function (this: Element) {
      return this.closest('[data-pretable-row-id="89"]') ? 72 : 0;
    });
  try {
    const view = render(
      <PretableSurface {...surface} rows={data} overscan={2} />,
    );
    const grid = view.getByRole("grid");
    launch(view, "$20");
    await view.findByText("1 of 1");
    const estimated = grid.scrollTop;
    expect(estimated).toBeGreaterThan(3000);
    fireEvent.scroll(grid);
    const measured = Number(
      grid
        .querySelector('[data-pretable-row-id="89"]')
        ?.getAttribute("data-pretable-row-height"),
    );
    expect(measured).toBeGreaterThan(44);
    expect(grid.scrollTop).toBe(estimated + measured - 44);
  } finally {
    height.mockRestore();
  }
});

it("disables the opener during an Excel review without reading its grant", () => {
  const read = vi.fn(
    () =>
      ({
        sourceId: "orders",
        generation: 0,
        views: ["table"],
        fields: ["amount"],
        coverage: "complete",
        measures: [],
      }) as const,
  );
  const excelExport = createExcelAdapter(
    {
      sourceId: "orders",
      scope: { getSnapshot: read, subscribe: () => () => {} },
      createWorker: vi.fn(),
    },
    ({ controller }) => (
      <button type="button" onClick={controller.close}>
        Dismiss
      </button>
    ),
  );
  let handle: ExcelCommand;
  const view = render(
    <PretableSurface
      {...surface}
      excelExport={excelExport}
      onGridReady={(grid) => {
        handle = grid;
      }}
    />,
  );
  const opener = view.getByRole("button", { name: "Find" });
  expect(opener).toBeEnabled();
  expect(read).not.toHaveBeenCalled();
  act(() => {
    handle.openExcelExport();
  });
  expect(opener).toBeDisabled();
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
  expect(opener).toBeEnabled();
});

it("expires the table session when entering pivot and stays hidden during inspection", async () => {
  const authority = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "id"],
    detailFields: ["region"],
  } as const;
  const pivot = {
    scope: { getSnapshot: () => authority, subscribe: () => () => {} },
    config: { rows: "region", columns: "id", measure: { kind: "count" } },
  } as const;
  const view = render(<PretableSurface {...surface} pivot={pivot} />);
  const grid = view.getByRole("grid");
  launch(view, "$20");
  await view.findByText("1 of 3");
  fireEvent.click(view.getByRole("button", { name: "Pivot" }));
  const cell = await view.findByRole("gridcell", { name: /West, 0001, Count/ });
  expect(view.queryByRole("search")).toBeNull();
  expect(view.queryByRole("button", { name: "Find" })).toBeNull();
  fireEvent.click(cell);
  await view.findByRole("dialog");
  expect(view.queryByRole("button", { name: "Find" })).toBeNull();
  expect(grid.querySelector("mark")).toBeNull();
});

it("keeps Find open when replacing the viewed row disables the focused Next control", async () => {
  const view = render(<PretableSurface {...surface} />);
  const field = launch(view, "$20");
  await view.findByText("1 of 3");
  const next = view.getByRole("button", { name: "Next match" });
  act(() => next.focus());
  fireEvent.click(next);
  await view.findByText("2 of 3");
  expect(next).toHaveFocus();
  view.rerender(<PretableSurface {...surface} rows={rows.slice(3)} />);
  await view.findByText("1 of 1");
  expect(next).toBeDisabled();
  expect(field).toHaveFocus();
  expect(field).toHaveValue("$20");
});

it("does not defer a controlled scroll change to a later outside blur", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    region: "West",
    amount: i,
  }));
  const table = (rowId: string) => (
    <>
      <PretableSurface
        {...surface}
        rows={data}
        state={{ focus: { ref: { kind: "data", rowId }, columnId: "region" } }}
      />
      <button>After</button>
    </>
  );
  const view = render(table("0"));
  const grid = view.getByRole("grid");
  const field = launch(view);
  view.rerender(table("99"));
  expect(field).toHaveFocus();
  expect(grid.scrollTop).toBe(0);
  const after = view.getByRole("button", { name: "After" });
  act(() => after.focus());
  expect(after).toHaveFocus();
  expect(grid.scrollTop).toBe(0);
  view.rerender(table("98"));
  expect(grid.scrollTop).toBeGreaterThan(3000);
});

it("excludes checkbox controls even with a provider and leaves their accessible names alone", async () => {
  const getText = vi.fn(() => "true");
  const fields = [
    { id: "active", header: "Active", type: "boolean" },
    { id: "verified", header: "Verified", type: "boolean" },
    { id: "name", header: "Name" },
  ] as const;
  const find = {
    ...grant,
    columns: [
      { id: "active", source: "display" },
      { id: "verified", getText },
      { id: "name", source: "display" },
    ],
  } as const;
  const view = render(
    <Pretable
      {...props}
      rows={[{ id: "a", active: true, verified: true, name: "Ada" }]}
      columns={fields}
      find={find}
    />,
  );
  const cells = view.getAllByRole("gridcell");
  const boxes = view.getAllByRole("checkbox");
  const labels = boxes.map((box) => box.getAttribute("aria-label"));
  launch(view, "true");
  await view.findByText("No matches", {
    selector: "[data-pretable-find-position]",
  });
  expect(getText).not.toHaveBeenCalled();
  expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(labels);
  for (const cell of cells.slice(0, 2)) {
    expect(cell).not.toHaveAttribute("data-pretable-find-match");
    expect(cell).not.toHaveAttribute("aria-label");
  }
});
