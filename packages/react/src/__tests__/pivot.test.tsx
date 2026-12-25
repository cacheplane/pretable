// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import {
  createLocalRowModel,
  createModelHistory,
  createColumnHelper,
  type PretablePivotScopeSnapshot,
  type PretableMultiPivotConfig,
  type PretablePivotConfig,
} from "@pretable/core";
import { afterEach, expect, test, vi } from "vitest";
import { Pretable, PretableSurface } from "../public_api";
import { Details } from "../pivot/details";
import { defaults } from "../pivot/messages";
import { targetAt } from "../pivot/position";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
type Order = {
  id: number;
  region: string;
  quarter: string;
  amount: number | null;
  status: string;
};
const c = createColumnHelper<Order>();
const columns = [
  c.accessor("region", { type: "text", header: "Region" }),
  c.accessor("quarter", { type: "text", header: "Quarter" }),
  c.accessor("amount", { type: "number", header: "Amount" }),
  c.accessor("status", { type: "text", header: "Status" }),
] as const;
const rows: Order[] = [
  { id: 1, region: "West", quarter: "Q1", amount: 0, status: "Sent" },
  { id: 2, region: "West", quarter: "Q2", amount: null, status: "Sent" },
  { id: 3, region: "East", quarter: "Q2", amount: 12, status: "Sent" },
];
const config = {
  rows: "region",
  columns: "quarter",
  measure: { kind: "avg", field: "amount" },
} as const;
function store() {
  let snapshot: PretablePivotScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "quarter", "amount"],
    detailFields: ["amount"],
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    listeners,
    publish(change: Partial<PretablePivotScopeSnapshot>) {
      act(() => {
        snapshot = {
          ...snapshot,
          generation: snapshot.generation + 1,
          ...change,
        };
        for (const fn of listeners) fn();
      });
    },
  };
}
const props = { ariaLabel: "Orders", rows, columns };
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const tab = () => screen.getByRole("tab", { name: /Pivot settings/ });
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name }), {
    target: { value },
  });
const cell = (name: RegExp) => screen.findByRole("gridcell", { name });
test("an explicitly undefined measures property preserves single-measure semantics", async () => {
  const scope = store();
  const count = { ...config, measure: { kind: "count" } } as const;
  // Consumers without exactOptionalPropertyTypes can supply this shape.
  const supplied = { ...count, measures: undefined };
  const single: PretablePivotConfig = supplied;
  const view = render(
    <Pretable {...props} pivot={{ scope, config: single }} />,
  );
  click("Pivot");
  expect(await cell(/^West, Q1, Count rows/)).toHaveTextContent("1");
  click("Swap");
  view.rerender(<Pretable {...props} pivot={{ scope, config: count }} />);
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("quarter");
});

test("switches a rows grid, preserves drafts across sections and restores the original table", async () => {
  const scope = store();
  render(<Pretable {...props} pivot={{ scope }} />);
  const original = screen.getByRole("grid");
  original.scrollTop = 20;
  click("Pivot");
  expect(screen.queryByRole("combobox", { name: "Field" })).toBeNull();
  change("Rows", "region");
  change("Columns", "region");
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  change("Columns", "quarter");
  change("Measure", "avg");
  change("Field", "amount");
  click("Apply");
  expect(await cell(/West.*Q1.*Average.*0/)).toHaveTextContent("0");
  click("Swap");
  expect(tab()).toHaveAccessibleName(/unapplied/i);
  fireEvent.click(screen.getByRole("tab", { name: "Columns" }));
  fireEvent.click(tab());
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("quarter");
  const empty = await cell(/East.*Q1.*No matching records/);
  fireEvent.click(empty);
  expect(screen.queryByRole("dialog")).toBeNull();
  const missing = await cell(/West.*Q2.*No numeric values/);
  fireEvent.keyDown(missing, { key: "Enter" });
  const dialog = screen.getByRole("dialog", { name: /West.*Q2/ });
  expect(await within(dialog).findByText(/Missing value/)).toBeInTheDocument();
  expect(within(dialog).queryByText("Status")).toBeNull();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(missing).toHaveFocus();
  expect(tab()).toHaveAccessibleName(/unapplied/i);
  click("Cancel");
  expect(screen.queryByRole("tabpanel")).toBeNull();
  fireEvent.click(tab());
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("region");
  click("Table");
  expect(screen.getByRole("grid")).toBe(original);
  expect(original.scrollTop).toBe(20);
});
test("returning to Pivot rebuilds the applied settings against current rows and filters", async () => {
  const scope = store();
  const model = createLocalRowModel({ rows, columns });
  const create = vi.spyOn(model, "createPivot");
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope }}
    />,
  );
  click("Pivot");
  change("Rows", "region");
  change("Columns", "quarter");
  change("Measure", "sum");
  click("Apply");
  const first = await cell(/West.*Q1.*Sum/);
  click("Swap");
  click("Table");
  expect(first).not.toBeInTheDocument();
  expect(scope.listeners.size).toBe(1);
  await act(async () => {
    model.setRows([...rows, { ...rows[0]!, id: 4, amount: 23 }]);
    await model.setQuery({
      sort: [],
      rowGroups: [],
      filters: [{ columnId: "region", operator: "equals", value: "West" }],
    }).finished;
  });
  expect(create).toHaveBeenCalledTimes(1);
  click("Pivot");
  expect(create).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("region");
  expect(screen.getByRole("combobox", { name: "Columns" })).toHaveValue(
    "quarter",
  );
  expect(screen.getByRole("combobox", { name: "Measure" })).toHaveValue("sum");
  expect(screen.getByRole("combobox", { name: "Field" })).toHaveValue("amount");
  expect(await cell(/West.*Q1.*Sum/)).toHaveTextContent("23");
  expect(screen.queryByRole("gridcell", { name: /East/ })).toBeNull();
  expect(tab()).not.toHaveAccessibleName(/unapplied/i);
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
});

test("equivalent host defaults preserve applied edits after a cancelled sidebar build", async () => {
  const scope = store();
  const view = render(<Pretable {...props} pivot={{ scope, config }} />);
  click("Pivot");
  await cell(/West.*Q1/);
  click("Swap");
  click("Apply");
  await cell(/Q1.*West/);
  change("Measure", "sum");
  click("Apply");
  click("Table");
  view.rerender(
    <Pretable
      {...props}
      pivot={{ scope, config: { ...config, measure: { ...config.measure } } }}
    />,
  );
  click("Pivot");
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("quarter");
  await cell(/Q1.*West.*Average/);
});

test.each(["Table", "Pivot"])(
  "a host replacement in %s survives an interrupted first build until removed",
  async (mode) => {
    const scope = store();
    const view = render(<Pretable {...props} pivot={{ scope, config }} />);
    click("Pivot");
    await cell(/West.*Q1/);
    click("Swap");
    click("Apply");
    const previous = await cell(/Q1.*West.*Average/);
    if (mode === "Table") click("Table");
    const replacement = { ...config, measure: { kind: "count" } } as const;
    view.rerender(
      <Pretable {...props} pivot={{ scope, config: replacement }} />,
    );
    if (mode === "Table") click("Pivot");
    else expect(previous).toBeInTheDocument();
    click("Table"); // Cancel the build before the new host config settles.
    click("Pivot");
    expect(screen.getByRole("combobox", { name: "Measure" })).toHaveValue(
      "count",
    );
    await cell(/West.*Q1.*Count rows/);
    click("Table");
    view.rerender(<Pretable {...props} pivot={{ scope }} />);
    click("Pivot");
    expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("");
  },
);

test("external settings always use the host config after switching away from the sidebar", async () => {
  const scope = store();
  const view = render(<Pretable {...props} pivot={{ scope, config }} />);
  click("Pivot");
  await cell(/West.*Q1/);
  click("Swap");
  click("Apply");
  await cell(/Q1.*West/);
  click("Table");
  view.rerender(
    <Pretable {...props} pivot={{ scope, config }} toolPanel={false} />,
  );
  click("Pivot");
  await cell(/West.*Q1/);
  expect(screen.queryByRole("tab", { name: /Pivot settings/ })).toBeNull();
  view.rerender(<Pretable {...props} pivot={{ scope }} toolPanel={false} />);
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
});

test.each([
  "generation",
  "access",
  "coverage",
  "schema id",
  "schema type",
  "model",
  "unmount",
])(
  "returning to Pivot forgets applied edits after a change in %s",
  async (boundary) => {
    const scope = store();
    const model = createLocalRowModel({ rows, columns });
    const pivot = { scope, config };
    const grid = <Pretable {...props} pivot={pivot} />;
    const surface = { model, pivot, ariaLabel: "Orders", viewportHeight: 320 };
    const view = render(
      boundary === "model" ? <PretableSurface {...surface} /> : grid,
    );
    click("Pivot");
    await cell(/West.*Q1/);
    click("Swap");
    click("Apply");
    await cell(/Q1.*West/);
    click("Table");
    switch (boundary) {
      case "generation":
        scope.publish({});
        break;
      case "access":
        scope.publish({ canInspect: false });
        scope.publish({ canInspect: true });
        break;
      case "coverage":
        view.rerender(
          <Pretable
            {...props}
            pivot={pivot}
            resultMeta={{
              datasetKey: "test",
              window: { start: 2, hasMore: true },
            }}
          />,
        );
        view.rerender(grid);
        break;
      case "schema id":
        view.rerender(
          <Pretable {...props} pivot={pivot} columns={columns.slice(0, 3)} />,
        );
        break;
      case "schema type":
        view.rerender(
          <Pretable
            {...props}
            pivot={pivot}
            columns={[
              columns[0],
              columns[1],
              columns[2],
              c.accessor("status", { type: "enum" }),
            ]}
          />,
        );
        break;
      case "model":
        view.rerender(
          <PretableSurface
            {...surface}
            model={createLocalRowModel({ rows, columns })}
          />,
        );
        break;
      case "unmount":
        view.unmount();
        render(grid);
        break;
    }
    fireEvent.click(await screen.findByRole("button", { name: "Pivot" }));
    expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue(
      "region",
    );
    await cell(/West.*Q1/);
  },
);

test("the toolbar and details share grouped source filters and honor message overrides", async () => {
  const scope = store();
  const model = createLocalRowModel({
    rows,
    columns,
    query: {
      filters: [
        { columnId: "status", operator: "equals", value: "Sent" },
        {
          op: "or",
          children: [
            { columnId: "region", operator: "startsWith", value: "East" },
            {
              op: "and",
              children: [
                { columnId: "amount", operator: "between", value: [0, 12] },
                { columnId: "quarter", operator: "isNotEmpty" },
              ],
            },
          ],
        },
      ],
      sort: [],
      rowGroups: [],
    },
  });
  const source = { model, ariaLabel: "Orders", viewportHeight: 320 };
  const view = render(
    <PretableSurface {...source} pivot={{ scope, config }} />,
  );
  click("Pivot");
  const description =
    'Status equals "Sent" and (Region starts with "East" or (Amount is between 0 and 12 inclusive and Quarter is not empty))';
  expect(screen.getByTitle(description)).toHaveTextContent(
    "Source filters · " + description,
  );
  fireEvent.click(await cell(/West.*Q1/));
  const dialog = within(screen.getByRole("dialog"));
  expect(
    dialog.getByText("Source filters · " + description),
  ).toBeInTheDocument();

  const filter = vi.fn((label: string) => label);
  const messages = { filters: "Filtros", and: "y", or: "o", filter };
  view.rerender(
    <PretableSurface {...source} pivot={{ scope, config, messages }} />,
  );
  const localized = "Status y (Region o (Amount y Quarter))";
  expect(screen.getByTitle(localized)).toHaveTextContent(
    "Filtros · " + localized,
  );
  expect(dialog.getByText("Filtros · " + localized)).toBeInTheDocument();
  expect(filter).toHaveBeenCalledWith("Region", "startsWith", "East");
  expect(filter).toHaveBeenCalledWith("Amount", "between", [0, 12]);
  expect(filter).toHaveBeenCalledWith("Quarter", "isNotEmpty", undefined);
});
test("includes collapsed groups, stale details reopen only while populated and focus follows keys", async () => {
  const scope = store();
  const model = createLocalRowModel({
    rows,
    columns,
    query: {
      filters: [{ columnId: "status", operator: "equals", value: "Sent" }],
      sort: [],
      rowGroups: [{ columnId: "region" }],
    },
  });
  model.collapseAll();
  const create = vi.spyOn(model, "createPivot");
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope, config }}
    />,
  );
  click("Pivot");
  const first = await cell(/West.*Q1/);
  fireEvent.keyDown(first, { key: "End" });
  expect(await cell(/West.*All quarters/)).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "End", ctrlKey: true });
  const grand = await cell(/All regions.*All quarters/);
  expect(grand).toHaveFocus();
  expect(grand).toHaveTextContent("6");
  fireEvent.click(await cell(/West.*Q2/));
  const dialog = within(screen.getByRole("dialog"));
  const close = dialog.getByRole("button", { name: "Close" });
  expect(screen.getByRole("dialog")).toHaveTextContent("Sent");
  (await dialog.findByRole("region")).focus();
  act(() => {
    model.setRows([...rows].reverse());
  });
  expect(screen.getByRole("dialog")).toHaveTextContent(/changed/i);
  expect(close).toHaveFocus();
  const reopen = await dialog.findByRole("button", { name: "Reopen" });
  reopen.focus();
  fireEvent.click(reopen);
  expect(close).toHaveFocus();
  await screen.findByText("Missing value");
  expect(close).toHaveFocus();
  act(() => {
    model.setRows([rows[2]!, rows[0]!]);
  });
  await cell(/West.*Q2.*No matching records/);
  expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
  click("Close");
  expect(await cell(/West.*Q2/)).toHaveFocus();
  expect(create).toHaveBeenCalledTimes(1);
});
test("revocation clears an open dialog, rejects out-of-order scope generations and drops settings", async () => {
  const scope = store();
  const view = render(<Pretable {...props} pivot={{ scope }} />);
  click("Pivot");
  change("Rows", "region");
  change("Columns", "quarter");
  click("Apply");
  click("Swap");
  fireEvent.click(await cell(/West.*Q1/));
  scope.publish({ canInspect: false, generation: 6 });
  expect(screen.queryByRole("dialog")).toBeNull();
  scope.publish({ canInspect: true, generation: 4 });
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  scope.publish({ generation: 7 });
  click("Pivot");
  expect(screen.queryByRole("gridcell", { name: /West.*Q1/ })).toBeNull();
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("");
  view.unmount();
  expect(scope.listeners.size).toBe(0);
});
test("only offers Pivot on explicitly authorized complete local sources", () => {
  const scope = store();
  const pivot = { scope };
  const view = render(<Pretable {...props} />);
  const absent = () =>
    expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  absent();
  view.rerender(
    <Pretable {...props} pivot={pivot} processing={{ filter: "external" }} />,
  );
  absent();
  view.rerender(
    <Pretable
      {...props}
      pivot={pivot}
      resultMeta={{ datasetKey: "test", window: { start: 2, hasMore: true } }}
    />,
  );
  absent();
  scope.publish({ coverage: "partial" });
  view.rerender(<Pretable {...props} pivot={pivot} />);
  absent();
  scope.publish({ coverage: "complete" });
  view.rerender(
    <Pretable {...props} pivot={pivot} toolPanel={{ sections: ["filters"] }} />,
  );
  absent();
  view.rerender(
    <Pretable
      {...props}
      toolPanel={{
        sections: [
          {
            id: "pivot",
            label: "Old",
            icon: () => null,
            render: () => "Custom",
          },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Old" }));
  expect(screen.getByText("Custom")).toBeInTheDocument();
});
function orders(length: number) {
  return Array.from({ length }, (_, id) => ({ ...rows[0]!, id, amount: id }));
}

test("paging keeps keyboard focus, announces ranges and resets scroll in both directions", async () => {
  render(
    <Pretable
      {...props}
      rows={orders(201)}
      pivot={{ scope: store(), config }}
    />,
  );
  click("Pivot");
  const source = await cell(/West.*Q1/);
  fireEvent.keyDown(source, { key: "Enter" });
  const dialog = within(screen.getByRole("dialog"));
  const range = await dialog.findByText("1–100");
  const button = (name: string) => dialog.getByRole("button", { name });
  button("Next").focus();
  for (const [direction, page, focus] of [
    ["Next", "101–200", "Next"],
    ["Next", "201–201", "Previous"],
    ["Previous", "101–200", "Previous"],
    ["Previous", "1–100", "Next"],
  ] as const) {
    dialog.getByRole("region").scrollTop = 120;
    const control = button(direction);
    fireEvent.click(control);
    expect(control).toHaveFocus();
    expect(control).toHaveAttribute("aria-disabled", "true");
    expect(dialog.queryByRole("table")).toBeNull();
    fireEvent.click(control); // A repeated activation must not start another page.
    expect(await dialog.findByText(page)).toBe(range);
    expect(dialog.getByRole("region").scrollTop).toBe(0);
    expect(button(focus)).toHaveFocus();
  }
  // A pointer click can leave focus in the region that's about to unmount.
  dialog.getByRole("region").focus();
  fireEvent.click(button("Next"));
  expect(button("Next")).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(source).toHaveFocus();
});

test("Escape releases a resolved page before React commits its records", async () => {
  const model = createLocalRowModel({ rows, columns });
  const session = model.createPivot!(store());
  const report = await session.build(config).finished;
  if (report.status !== "ready") throw new Error(report.reason);
  const request = report.details(null, null);
  const owner = { ...report, details: () => request };
  const view = render(
    <Details
      inspection={{
        owner,
        r: 0,
        c: 0,
        row: null,
        column: null,
        address: report.lookup(null, null)!.address,
        name: "Total",
      }}
      current={owner}
      liveRegion={null}
      title="Total"
      fields={["amount"]}
      numeric={new Set(["amount"])}
      label={String}
      measure="Average"
      value={(cell) => String(cell.value)}
      formatNumber={String}
      filter=""
      m={defaults}
      dismiss={() => view.unmount()}
      reopen={() => {}}
    />,
  );
  await act(async () => {
    // Records registered its completion callback first. Hold its render until dismissal.
    const page = await request.finished;
    if (page.status !== "ready") throw new Error(page.reason);
    expect(page.valid).toBe(true);
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(page.valid).toBe(false);
  });
  session.dispose();
});

test("a failed page leaves focus on Close and clears the prior records", async () => {
  const scope = store();
  scope.publish({ detailFields: ["status"] });
  const status = {
    ...columns[3],
    accessor: (row: Order) => {
      if (row.id === 100) throw new Error("private");
      return row.status;
    },
  };
  render(
    <Pretable
      {...props}
      rows={orders(101)}
      columns={[columns[0], columns[1], columns[2], status]}
      pivot={{ scope, config, messages: { failure: () => "Page unavailable" } }}
    />,
  );
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  const dialog = within(screen.getByRole("dialog"));
  const next = await dialog.findByRole("button", { name: "Next" });
  next.focus();
  fireEvent.click(next);
  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Page unavailable",
  );
  expect(dialog.queryByRole("table")).toBeNull();
  expect(dialog.getByRole("button", { name: "Close" })).toHaveFocus();
});
test("pages through authorized records with external config, disabled rail and localized labels", async () => {
  render(
    <Pretable
      {...props}
      rows={orders(101)}
      toolPanel={false}
      locale="ar-EG-u-nu-arab"
      pivot={{ scope: store(), config, messages: { pivot: "Informe" } }}
    />,
  );
  click("Informe");
  fireEvent.click(await cell(/West.*Q1/));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("99");
  expect(dialog.queryByText("100")).toBeNull();
  const next = dialog.getByRole("button", { name: "Next" });
  next.focus();
  fireEvent.click(next);
  const close = dialog.getByRole("button", { name: "Close" });
  close.focus();
  await dialog.findByText("100");
  expect(close).toHaveFocus();
  expect(dialog.getByText("١٠١–١٠١")).toHaveAttribute("role", "status");
  expect(dialog.queryByText("99")).toBeNull();
  click("Previous");
  await dialog.findByText("99");
});
test("controlled section and width stay host-owned and semantic config rerenders preserve drafts", async () => {
  const scope = store(),
    onActiveSectionChange = vi.fn();
  const host = (activeSection: string | null) => (
    <Pretable
      {...props}
      pivot={{ scope, config: { ...config } }}
      toolPanel={{
        activeSection,
        paneWidthPx: 240,
        onActiveSectionChange,
        sections: ["filters", "pivot"],
      }}
    />
  );
  const view = render(host(null));
  click("Pivot");
  expect(onActiveSectionChange).toHaveBeenCalledWith("pivot");
  expect(screen.queryByRole("tabpanel")).toBeNull();
  view.rerender(host("pivot"));
  await cell(/West.*Q1/);
  expect(screen.getByRole("tabpanel")).toHaveStyle({ inlineSize: "240px" });
  click("Swap");
  view.rerender(host("pivot"));
  expect(tab()).toHaveAccessibleName(/unapplied/i);
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Rows" }), {
    key: "Escape",
  });
  expect(tab()).toHaveFocus();
});
test("drawer escape retains the draft and applying or restoring the report closes the drawer", async () => {
  narrowPanel();
  render(<Pretable {...props} pivot={{ scope: store() }} />);
  click("Pivot");
  change("Rows", "region");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(tab()).toHaveFocus();
  fireEvent.click(tab());
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("region");
  change("Columns", "quarter");
  click("Apply");
  await cell(/West.*Q1/);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(tab()).toHaveFocus();
  click("Table");
  click("Pivot");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await cell(/West.*Q1/)).toBeInTheDocument();
  expect(tab()).toHaveFocus();
  expect(tab()).not.toHaveAccessibleName(/unapplied/i);
});
function manyRegions() {
  return Array.from({ length: 101 }, (_, id) => ({
    ...rows[0]!,
    id,
    region: "Region " + id,
  }));
}

test.each(["Table", "Pivot"])(
  "external settings take over in %s and retry the host layout after filtering",
  async (mode) => {
    const scope = store();
    const model = createLocalRowModel({ rows, columns });
    const source = { model, ariaLabel: "Orders", viewportHeight: 320 };
    const pivot = {
      scope,
      config: { ...config, rows: "quarter", columns: "region" },
    };
    const view = render(<PretableSurface {...source} pivot={pivot} />);
    click("Pivot");
    await cell(/Q1.*West/);
    click("Swap");
    click("Apply");
    await cell(/West.*Q1/);
    if (mode === "Table") click("Table");
    act(() => {
      model.setRows(manyRegions());
    });
    if (mode === "Pivot") await cell(/Region 0.*Q1/);
    view.rerender(
      <PretableSurface {...source} pivot={pivot} toolPanel={false} />,
    );
    if (mode === "Table") click("Pivot");
    await screen.findByText(/Too many columns/);
    expect(screen.queryByRole("gridcell", { name: /Region 0.*Q1/ })).toBeNull();
    await act(async () => {
      await model.setQuery({
        sort: [],
        rowGroups: [],
        filters: [
          { columnId: "region", operator: "equals", value: "Region 0" },
        ],
      }).finished;
    });
    await cell(/Q1.*Region 0/);
    expect(screen.queryByText(/Too many columns/)).toBeNull();
  },
);

test("failed replacements keep the prior report and a cancellable editable draft", async () => {
  const many = manyRegions();
  render(
    <Pretable {...props} rows={many} pivot={{ scope: store(), config }} />,
  );
  click("Pivot");
  await cell(/Region 0.*Q1/);
  change("Measure", "count");
  click("Apply");
  await cell(/Region 0.*Q1.*Count rows/);
  click("Swap");
  click("Apply");
  await screen.findByText(/Too many columns/);
  expect(await cell(/Region 0.*Q1/)).toBeInTheDocument();
  click("Table");
  click("Pivot");
  expect(screen.getByRole("combobox", { name: "Measure" })).toHaveValue(
    "count",
  );
  await cell(/Region 0.*Q1.*Count rows/);
  click("Swap");
  click("Apply");
  click("Cancel");
  await waitFor(() => expect(screen.queryByRole("tabpanel")).toBeNull());
  expect(await cell(/Region 0.*Q1/)).toBeInTheDocument();
});
test("a pivot-only roster and enabling or disabling pivot keep one viewport", async () => {
  const toolPanel = { sections: ["pivot"] } as const;
  const view = render(<Pretable {...props} toolPanel={toolPanel} />);
  const original = screen.getByRole("grid");
  view.rerender(
    <Pretable
      {...props}
      toolPanel={toolPanel}
      pivot={{ scope: store(), config }}
    />,
  );
  expect(screen.getByRole("grid")).toBe(original);
  click("Pivot");
  await cell(/West.*Q1/);
  click("Table");
  expect(screen.getByRole("grid")).toBe(original);
});
test("rebuilds a changed same-revision accessor and restores focus to the grid for a vanished axis", async () => {
  const model = createLocalRowModel({ rows, columns });
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope: store(), config }}
    />,
  );
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  const changed = {
    ...columns[2],
    accessor: (row: Order) => (row.amount ?? 0) + 27,
  };
  await act(async () => {
    await model.setDerivations([columns[0], columns[1], changed, columns[3]])
      .finished;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
  expect(screen.getByRole("dialog")).toHaveAccessibleName(/West.*Q1.*27/);
  act(() => {
    model.setRows([rows[2]!]);
  });
  await cell(/East.*Q2/);
  click("Close");
  expect(screen.getByRole("grid")).toHaveFocus();
  expect(screen.getByText(/no longer in the report/)).toBeInTheDocument();
});
test("handles empty populations and rejects an externally sorted explicit model", async () => {
  const scope = store();
  const external = { rows, columns, ɵsortAuthority: "external" } as const;
  const manual = createLocalRowModel(external);
  const view = render(
    <PretableSurface
      model={manual}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope, config }}
    />,
  );
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  view.rerender(<Pretable {...props} rows={[]} pivot={{ scope, config }} />);
  click("Pivot");
  expect(
    await screen.findByText(/Change the source filters/),
  ).toBeInTheDocument();
  expect(screen.queryByRole("gridcell")).toBeNull();
  click("Source filters");
  expect(screen.getByRole("tab", { name: "Filters" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});
test("cancels an editor, keeps the source read-only while hidden and releases the session on replacement", async () => {
  const save = vi.fn();
  const scope = store();
  const editable = [{ ...columns[0], editable: true }, ...columns.slice(1)];
  const view = render(
    <Pretable
      {...props}
      columns={editable}
      onRowChange={save}
      pivot={{ scope, config }}
    />,
  );
  const original = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(original);
  fireEvent.keyDown(original, { key: "Enter" });
  const editor = await screen.findByRole("textbox");
  fireEvent.change(editor, { target: { value: "North" } });
  click("Pivot");
  await cell(/West.*Q1/);
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.keyDown(original, { key: "Enter" });
  fireEvent.paste(original, { clipboardData: { getData: () => "Edited" } });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(await cell(/West.*Q1/));
  view.rerender(<Pretable {...props} pivot={{ scope: store(), config }} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(scope.listeners.size).toBe(0);
});
test("typed keys sharing a label stay distinct through reordering", async () => {
  type Mixed = { id: number; key: string | number; group: string };
  const column = createColumnHelper<Mixed>();
  const schema = [
    column.accessor("key", { type: "text" }),
    column.accessor("group", { type: "text" }),
  ] as const;
  const data: Mixed[] = [
    { id: 1, key: 1, group: "a" },
    { id: 2, key: "1", group: "a" },
  ];
  const model = createLocalRowModel({ rows: data, columns: schema });
  const scope = store();
  scope.publish({ pivotFields: ["key", "group"], detailFields: ["key"] });
  render(
    <PretableSurface
      model={model}
      ariaLabel="Mixed"
      viewportHeight={320}
      pivot={{
        scope,
        config: { rows: "key", columns: "group", measure: { kind: "count" } },
      }}
    />,
  );
  click("Pivot");
  fireEvent.click(await cell(/^1 \(number\), a/));
  act(() => {
    model.setRows([...data].reverse());
  });
  await screen.findByRole("button", { name: "Reopen" });
  click("Close");
  expect(await cell(/^1 \(number\), a/)).toHaveFocus();
});
test("Escape during a resize restores the original width even from a settings control", () => {
  render(
    <Pretable
      {...props}
      pivot={{ scope: store() }}
      toolPanel={{ defaultPaneWidthPx: 240 }}
    />,
  );
  click("Pivot");
  const handle = screen.getByRole("separator", { name: "Resize tool panel" });
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 300, button: 0 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 260 });
  expect(handle).toHaveAttribute("aria-valuenow", "280");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Rows" }), {
    key: "Escape",
  });
  expect(handle).toHaveAttribute("aria-valuenow", "240");
});
test("details summarize the selected axes and result without pagination for one page", async () => {
  render(<Pretable {...props} pivot={{ scope: store(), config }} />);
  click("Pivot");
  fireEvent.click(await cell(/East.*Q2/));
  const dialog = within(screen.getByRole("dialog"));
  expect(
    dialog.getByRole("heading", { name: "East × Q2" }),
  ).toBeInTheDocument();
  expect(dialog.getByText("1 match, 1 contributor")).toBeInTheDocument();
  await dialog.findByText("Included");
  expect(dialog.queryByRole("button", { name: "Next" })).toBeNull();
});

test("an unreadable live scope fails closed even before its notification arrives", async () => {
  const scope = store();
  const view = render(<Pretable {...props} pivot={{ scope, config }} />);
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  const read = vi.spyOn(scope, "getSnapshot").mockImplementation(() => {
    throw new Error("private");
  });
  view.rerender(<Pretable {...props} pivot={{ scope, config }} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  read.mockRestore();
  scope.publish({ generation: 2 });
  expect(screen.getByRole("button", { name: "Pivot" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

function narrowPanel(width = 370) {
  let notify = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {}
      observe(element: Element) {
        if (element.hasAttribute("data-pretable-tool-layout"))
          notify = this.callback;
      }
      disconnect() {}
      unobserve() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.hasAttribute("data-pretable-tool-layout") ? width : 0;
    },
  );
  return (next: number) =>
    act(() => {
      width = next;
      notify();
    });
}
test("a source filter recovers an over-limit automatic rebuild without losing the draft", async () => {
  const many = Array.from({ length: 101 }, (_, id) => ({
    ...rows[0]!,
    id,
    quarter: "Q" + id,
    status: id === 100 ? "Void" : "Sent",
  }));
  const model = createLocalRowModel({ rows, columns });
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope: store(), config }}
    />,
  );
  click("Pivot");
  await cell(/West.*Q1/);
  click("Swap");
  act(() => {
    model.setRows(many);
  });
  await screen.findByText(/Too many columns/);
  expect(screen.queryByRole("gridcell", { name: /West.*Q1/ })).toBeNull();
  await act(async () => {
    await model.setQuery({
      sort: [],
      rowGroups: [],
      filters: [{ columnId: "status", operator: "equals", value: "Sent" }],
    }).finished;
  });
  await cell(/West, Q99,/);
  expect(screen.queryByText(/Too many columns/)).toBeNull();
  expect(tab()).toHaveAccessibleName(/unapplied/i);
});
test("the keyboard can reach and scroll all 100 matches on a single page", async () => {
  const many = Array.from({ length: 100 }, (_, id) => ({ ...rows[0]!, id }));
  render(
    <Pretable {...props} rows={many} pivot={{ scope: store(), config }} />,
  );
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByRole("table");
  const close = dialog.getByRole("button", { name: "Close" });
  expect(fireEvent.keyDown(close, { key: "Tab" })).toBe(true);
  const region = dialog.getByRole("region", { name: "Matching records" });
  expect(region.tabIndex).toBe(0);
  region.focus();
  expect(fireEvent.keyDown(region, { key: "PageDown" })).toBe(true);
  fireEvent.keyDown(region, { key: "Tab" });
  expect(close).toHaveFocus();
});
test("a failed first Apply displays the localized recovery message in the drawer", async () => {
  narrowPanel();
  const many = Array.from({ length: 101 }, (_, id) => ({
    ...rows[0]!,
    id,
    quarter: "Q" + id,
  }));
  render(
    <Pretable
      {...props}
      rows={many}
      pivot={{
        scope: store(),
        messages: { failure: () => "Choisissez une autre colonne." },
      }}
    />,
  );
  click("Pivot");
  change("Rows", "region");
  change("Columns", "quarter");
  click("Apply");
  await screen.findByText("Choisissez une autre colonne.");
  expect(
    within(screen.getByRole("dialog")).getByRole("alert"),
  ).toHaveTextContent("Choisissez une autre colonne.");
  click("Swap");
  click("Apply");
  await cell(/Q0.*West/);
  expect(screen.queryByRole("dialog")).toBeNull();
});
test("closing stale details after all matches disappear focuses the visible empty state", async () => {
  const model = createLocalRowModel({ rows, columns });
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope: store(), config }}
    />,
  );
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  act(() => {
    model.setRows([]);
  });
  const empty = await screen.findByText(/Change the source filters/);
  click("Close");
  expect(empty).toHaveFocus();
  expect(screen.getByText(/no longer in the report/)).toBeInTheDocument();
});
test("narrowing during inspection leaves a single dialog and a retained draft on the rail", async () => {
  const resize = narrowPanel(900);
  render(<Pretable {...props} pivot={{ scope: store(), config }} />);
  click("Pivot");
  await cell(/West.*Q2/);
  click("Swap");
  fireEvent.click(await cell(/West.*Q2/));
  resize(370);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName(/West.*Q2/);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await cell(/West.*Q2/)).toHaveFocus();
  fireEvent.click(tab());
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("quarter");
});
test("End and drag keep the pivot pane docked and releasing the pane retires a captured drag", () => {
  const resize = narrowPanel(800);
  const onPaneWidthChange = vi.fn();
  render(
    <Pretable
      {...props}
      pivot={{ scope: store() }}
      toolPanel={{
        sections: ["pivot"],
        defaultPaneWidthPx: 264,
        onPaneWidthChange,
      }}
    />,
  );
  click("Pivot");
  const handle = screen.getByRole("separator", { name: "Resize tool panel" });
  fireEvent.keyDown(handle, { key: "End" });
  expect(handle).toHaveAttribute("aria-valuenow", "444");
  fireEvent.keyDown(handle, { key: "Enter" });
  const release = vi.fn();
  Object.assign(handle, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: release,
  });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 5, clientX: 500 });
  fireEvent.pointerMove(handle, { pointerId: 5, clientX: 300 });
  expect(handle).toHaveAttribute("aria-valuenow", "444");
  resize(370);
  expect(handle).not.toBeInTheDocument();
  expect(release).toHaveBeenCalledWith(5);
  onPaneWidthChange.mockClear();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onPaneWidthChange).not.toHaveBeenCalled();
});
test("typed hints and truncated axes stay distinct without expanding long keys into every cell", async () => {
  type Mixed = { id: number; key: string | number | null; group: string };
  const column = createColumnHelper<Mixed>();
  const schema = [
    column.accessor("key", { type: "text" }),
    column.accessor("group", { type: "text" }),
  ] as const;
  const long = "A".repeat(100_000);
  const data = [
    1,
    "1 (number)",
    null,
    "Blank (null)",
    long + "A",
    long + "B",
  ].map((key, id) => ({ id, key, group: "Q" + id }));
  const scope = store();
  scope.publish({ pivotFields: ["key", "group"], detailFields: ["group"] });
  render(
    <Pretable
      rows={data}
      columns={schema}
      ariaLabel="Mixed"
      pivot={{
        scope,
        config: { rows: "key", columns: "group", measure: { kind: "count" } },
      }}
    />,
  );
  click("Pivot");
  await cell(/^1 \(number\), Q0, Count rows/);
  const labels = screen
    .getAllByRole("rowheader")
    .map((node) => node.textContent);
  expect(new Set(labels).size).toBe(labels.length);
  const names = screen
    .getAllByRole("gridcell")
    .map((node) => node.getAttribute("aria-label")!);
  expect(names.every((name) => name.length < 512)).toBe(true);
  expect(new Set(names).size).toBe(names.length);
  fireEvent.click(await cell(/^#6 "AAA.*Q5, Count rows, 1,/));
  await within(screen.getByRole("dialog")).findByText("Q5");
});
test("restores both table offsets when a hidden viewport reports zero after reflow", async () => {
  const resize = narrowPanel(900);
  const many = Array.from({ length: 201 }, (_, id) => ({ ...rows[0]!, id }));
  render(
    <Pretable {...props} rows={many} pivot={{ scope: store(), config }} />,
  );
  const table = screen.getByRole("grid");
  table.scrollTop = 800;
  table.scrollLeft = 64;
  fireEvent.scroll(table);
  click("Pivot");
  await cell(/West.*Q1/);
  // Chromium may deliver an earlier scroll after the viewport has lost its box.
  table.scrollTop = 0;
  table.scrollLeft = 0;
  fireEvent.scroll(table);
  resize(780);
  click("Table");
  expect(screen.getByRole("grid")).toBe(table);
  expect(table.scrollTop).toBe(800);
  expect(table.scrollLeft).toBe(64);
});

test("rows mode checks detail access against newly committed columns and drops removed fields", async () => {
  const scope = store();
  const initial = [columns[0], columns[1]] as const;
  scope.publish({
    pivotFields: ["region", "quarter"],
    detailFields: ["region"],
  });
  const view = render(
    <PretableSurface
      ariaLabel="Orders"
      rows={rows}
      columns={initial}
      viewportHeight={320}
      pivot={{ scope }}
    />,
  );
  expect(screen.getByRole("button", { name: "Pivot" })).toBeInTheDocument();
  view.rerender(
    <PretableSurface
      ariaLabel="Orders"
      rows={rows}
      columns={columns}
      viewportHeight={320}
      pivot={{ scope, config }}
    />,
  );
  scope.publish({
    pivotFields: ["region", "quarter", "amount"],
    detailFields: ["amount"],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Pivot" }));
  fireEvent.click(await cell(/West.*Q1.*Average/));
  await within(screen.getByRole("dialog")).findByRole("columnheader", {
    name: "Amount",
  });
  view.rerender(
    <PretableSurface
      ariaLabel="Orders"
      rows={rows}
      columns={initial}
      viewportHeight={320}
      pivot={{ scope }}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  scope.publish({ detailFields: ["amount"] });
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  scope.publish({ generation: 2, detailFields: ["region"] });
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
  scope.publish({ generation: 5, detailFields: ["region"] });
  expect(await screen.findByRole("button", { name: "Pivot" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
test("removing a detail field from the original rows schema denies access even with unchanged scope", async () => {
  const scope = store();
  const view = render(<Pretable {...props} pivot={{ scope, config }} />);
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  view.rerender(
    <Pretable
      {...props}
      columns={[columns[0], columns[1]]}
      pivot={{ scope, config }}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
});
test.each(["plain", "helper", "recreated helper"])(
  "label-only changes keep an open inspection and draft with %s columns",
  async (kind) => {
    const original =
      kind === "plain"
        ? columns.map(({ id, type, header }) => ({ id, type, header }))
        : columns;
    const scope = store();
    const view = render(
      <Pretable {...props} columns={original} pivot={{ scope, config }} />,
    );
    click("Pivot");
    await cell(/West.*Q1/);
    click("Swap");
    fireEvent.click(await cell(/West.*Q1/));
    const detail = screen.getByRole("dialog");
    const renamed = original.map((column) => {
      if (column.id !== "amount") return column;
      return kind === "recreated helper"
        ? c.accessor("amount", { type: "number", header: "Price" })
        : { ...column, header: "Price" };
    });
    view.rerender(
      <Pretable {...props} columns={renamed} pivot={{ scope, config }} />,
    );
    expect(screen.getByRole("dialog")).toBe(detail);
    await within(detail).findByRole("columnheader", { name: "Price" });
    click("Close");
    expect(tab()).toHaveAccessibleName(/unapplied/i);
    expect(await cell(/West.*Q1.*Price/)).toBeInTheDocument();
  },
);
test("explicit model uses its own schema for authorized detail-only fields", async () => {
  const scope = store();
  scope.publish({
    pivotFields: ["region", "quarter"],
    detailFields: ["amount"],
  });
  const model = createLocalRowModel({ rows, columns });
  render(
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope, config: { ...config, measure: { kind: "count" } } }}
    />,
  );
  click("Pivot");
  fireEvent.click(await cell(/West.*Q1/));
  await within(screen.getByRole("dialog")).findByRole("columnheader", {
    name: "Amount",
  });
  scope.publish({ detailFields: ["unknown"] });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Pivot" })).toBeNull();
});

test("undo and redo refresh an open pivot and require reopening its detail records", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: "allow-all",
  });
  const lease = history.begin("edit")!;
  lease.capture(3);
  await lease.submit([
    { rowId: 3, columnId: "amount", changes: { amount: 27 } },
  ]);
  render(
    <PretableSurface
      model={model}
      history={history}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope: store(), config }}
    />,
  );
  expect(screen.getByRole("button", { name: /Undo/ })).toBeEnabled();
  click("Pivot");
  expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  fireEvent.click(await cell(/East.*Q2/));
  expect(screen.getByRole("dialog")).toHaveTextContent("27");
  for (const [direction, amount] of [
    ["undo", "12"],
    ["redo", "27"],
  ] as const) {
    await act(async () => {
      await history[direction]();
    });
    expect(
      within(screen.getByRole("dialog")).getByText(
        direction === "undo" ? "Undid edit" : "Redid edit",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(/changed/i);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveTextContent(amount),
    );
  }
  click("Close");
  expect(await cell(/East.*Q2/)).toHaveTextContent("27");
  expect(history.getSnapshot()).toMatchObject({ undoCount: 1, redoCount: 0 });
});

test("switching to a pivot cancels a pending history paste from that surface", async () => {
  const editable = [
    { ...columns[0], editable: () => new Promise<boolean>(() => {}) },
    columns[1],
    columns[2],
    columns[3],
  ] as const;
  const model = createLocalRowModel({ rows, columns: editable });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: "allow-all",
  });
  render(
    <PretableSurface
      model={model}
      history={history}
      ariaLabel="Orders"
      viewportHeight={320}
      pivot={{ scope: store(), config }}
    />,
  );
  const first = screen.getAllByRole("gridcell")[0]!;
  fireEvent.click(first);
  fireEvent.paste(first, { clipboardData: { getData: () => "North" } });
  expect(history.getSnapshot().pending).toBe("paste");
  click("Pivot");
  await cell(/West.*Q1/);
  expect(history.getSnapshot()).toMatchObject({
    lastRefusal: "cancelled",
    undoCount: 0,
  });
});

test("a source column fold survives a pivot round trip without hiding its measure", async () => {
  render(
    <Pretable
      {...props}
      columnGroups={[
        {
          id: "order",
          header: "Order details",
          children: ["amount", "status"],
          collapsedColumns: ["status"],
        },
      ]}
      pivot={{ scope: store(), config }}
    />,
  );
  click("Pivot");
  await cell(/West.*Q1/);
  click("Table");
  fireEvent.click(screen.getByRole("columnheader", { name: "Order details" }));
  expect(
    screen.queryByRole("columnheader", { name: "Sort Amount" }),
  ).toBeNull();
  click("Pivot");
  await cell(/West.*Q1/);
  click("Table");
  expect(
    screen.getByRole("columnheader", { name: "Order details" }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("columnheader", { name: "Sort Amount" }),
  ).toBeNull();
});

const comparison = {
  rows: "region",
  columns: "quarter",
  measures: [{ kind: "count" }, config.measure],
} as const;

const priced = [
  columns[0],
  columns[1],
  c.accessor("amount", {
    type: "number",
    header: "Amount",
    numberFormat: { style: "currency", currency: "USD" },
  }),
  columns[3],
] as const;

test("multiple measures share column groups, format totals independently and inspect the selected contributors", async () => {
  render(
    <Pretable
      {...props}
      columns={priced}
      locale="en-US"
      pivot={{ scope: store(), config: comparison }}
    />,
  );
  click("Pivot");
  const first = await cell(/^West, Q1, Count records, 1,/);
  const grid = screen.getByRole("grid");
  expect(grid).toHaveAttribute("aria-rowcount", "5");
  expect(grid).toHaveAttribute("aria-colcount", "7");
  const headers = within(grid).getAllByRole("row");
  expect(
    within(headers[0]!).getByRole("columnheader", { name: "Q1" }),
  ).toHaveAttribute("aria-colspan", "2");
  expect(
    within(headers[0]!).getByRole("columnheader", { name: "Total" }),
  ).toHaveAttribute("aria-colindex", "6");
  expect(
    within(headers[1]!)
      .getAllByRole("columnheader")
      .map((h) => h.textContent),
  ).toEqual([
    "Region",
    "Count records",
    "Average Amount",
    "Count records",
    "Average Amount",
    "Count records",
    "Average Amount",
  ]);
  expect(first.closest('[role="row"]')).toHaveAttribute("aria-rowindex", "3");
  fireEvent.keyDown(first, { key: "ArrowRight" });
  expect(await cell(/^West, Q1, Average Amount, \$0.00/)).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "End" });
  expect(await cell(/^West, All quarters, Average Amount/)).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "End", ctrlKey: true });
  const grand = await cell(/Grand total, Average Amount, \$6.00/);
  expect(grand).toHaveFocus();
  expect(grand).toHaveAttribute("aria-colindex", "7");
  fireEvent.keyDown(grand, { key: " " });
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText("Missing value");
  expect(within(dialog).getByText("$6.00")).toBeVisible();
  expect(within(dialog).getByText("3 matches, 2 contributors")).toBeVisible();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(grand).toHaveFocus();
  fireEvent.keyDown(grand, { key: "Home", ctrlKey: true });
  expect(first).toHaveFocus();
  expect(await cell(/^East, Q1, Count records, No matching/)).toHaveTextContent(
    "—",
  );
  expect(await cell(/^West, Q2, Average Amount/)).toHaveTextContent(
    "No numeric values",
  );
  fireEvent.click(await cell(/^West, All quarters, Count records/));
  expect(
    await within(screen.getByRole("dialog")).findAllByText("Included"),
  ).toHaveLength(2);
});

test("Values keeps a distinct ordered draft, focuses changed items and applies all measures together", async () => {
  const scope = store();
  render(<Pretable {...props} pivot={{ scope, config }} />);
  click("Pivot");
  await cell(/^West, Q1, Average/);
  expect(
    screen.getByRole("button", { name: /Remove.*Average Amount/ }),
  ).toBeDisabled();
  click("Add measure");
  expect(screen.getByText(/4 data columns/)).toBeVisible();
  expect(screen.getByRole("grid")).toHaveAttribute("aria-colcount", "4");
  const measures = () => screen.getAllByRole("combobox", { name: /Measure/ });
  expect(measures()[1]).toHaveFocus();
  fireEvent.change(measures()[1]!, { target: { value: "avg" } });
  expect(screen.getByRole("alert")).toHaveTextContent(/different measure/);
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  fireEvent.change(measures()[1]!, { target: { value: "sum" } });
  click("Move up Sum Amount");
  expect(measures()[0]).toHaveFocus();
  expect(measures()[0]).toHaveValue("sum");
  click("Apply");
  await cell(/^West, Q1, Sum/);
  expect(screen.getByRole("grid")).toHaveAttribute("aria-colcount", "7");
  click("Add measure");
  click("Add measure");
  expect(screen.getByRole("button", { name: "Add measure" })).toBeDisabled();
  fireEvent.change(measures()[3]!, { target: { value: "count" } });
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  click("Remove Average Amount");
  expect(measures()[1]).toHaveFocus();
  click("Move down Sum Amount");
  expect(measures()[1]).toHaveFocus();
  click("Cancel");
  fireEvent.click(tab());
  expect(measures().map((x) => (x as HTMLSelectElement).value)).toEqual([
    "sum",
    "avg",
  ]);
  click("Table");
  click("Pivot");
  await cell(/^West, Q1, Sum/);
  expect(measures().map((x) => (x as HTMLSelectElement).value)).toEqual([
    "sum",
    "avg",
  ]);
  click("Remove Average Amount");
  expect(measures()[0]).toHaveFocus();
  click("Apply");
  await waitFor(() =>
    expect(screen.getByRole("grid")).toHaveAttribute("aria-colcount", "4"),
  );
});

test("external measure order, data refresh and access changes respect the inspected address", async () => {
  const scope = store();
  const model = createLocalRowModel({ rows, columns: priced });
  const surface = (measures: PretableMultiPivotConfig["measures"]) => (
    <PretableSurface
      model={model}
      ariaLabel="Orders"
      viewportHeight={320}
      locale="en-US"
      toolPanel={false}
      pivot={{ scope, config: { ...comparison, measures } }}
    />
  );
  const view = render(surface(comparison.measures));
  click("Pivot");
  fireEvent.click(await cell(/^West, Q2, Average/));
  await screen.findByText("Missing value");
  view.rerender(surface([{ kind: "count" }, { ...config.measure }]));
  expect(screen.queryByText(/out of date/)).toBeNull();
  view.rerender(surface([config.measure, { kind: "count" }]));
  await screen.findByRole("button", { name: "Reopen" });
  click("Close");
  const moved = await cell(/^West, Q2, Average/);
  expect(moved).toHaveAttribute("aria-colindex", "4");
  expect(moved).toHaveFocus();
  fireEvent.keyDown(moved, { key: "Enter" });
  act(() => {
    model.setRows([...rows].reverse().map((row) => ({ ...row, amount: 20 })));
  });
  view.rerender(surface(comparison.measures));
  await cell(/^West, Q2, Average Amount, \$20.00/);
  await waitFor(() =>
    expect(
      screen.getByRole("gridcell", { name: /^West, Q2, Average/ }),
    ).toHaveAttribute("aria-colindex", "3"),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
  const reopened = within(screen.getByRole("dialog"));
  await reopened.findByText("Included");
  expect(reopened.getByRole("heading")).toHaveTextContent("West × Q2");
  expect(reopened.getByText("Average Amount")).toBeVisible();
  expect(reopened.getByText("$20.00")).toBeVisible();
  expect(screen.getByRole("dialog")).toHaveAccessibleName(
    /West, Q2, Average Amount, \$20.00/,
  );
  view.rerender(surface([{ kind: "count" }, { kind: "sum", field: "amount" }]));
  await cell(/^West, Q2, Sum/);
  expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
  click("Close");
  expect(await cell(/^West, Q2, Sum/)).toHaveFocus();
  expect(screen.getByText(/no longer in the report/)).toBeVisible();
  fireEvent.click(await cell(/^West, Q2, Sum/));
  scope.publish({ pivotFields: ["region", "quarter"] });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("gridcell", { name: /West, Q2/ })).toBeNull();
  click("Pivot");
  await screen.findByRole("alert");
  expect(screen.queryByRole("gridcell", { name: /West, Q2/ })).toBeNull();
});

test("a rejected multi-measure build preserves the previous report, corrected draft and field identities", async () => {
  const scope = store();
  scope.publish({ pivotFields: ["region", "quarter", "amount", "id"] });
  const schema = [
    ...columns,
    c.accessor("id", { type: "number", header: "Amount" }),
  ] as const;
  const many = Array.from({ length: 51 }, (_, id) => ({
    ...rows[0]!,
    id,
    region: "R" + id,
  }));
  render(
    <Pretable
      {...props}
      rows={many}
      columns={schema}
      pivot={{ scope, config: comparison }}
    />,
  );
  click("Pivot");
  await cell(/^R0, Q1, Average Amount \(amount\)/);
  expect(
    within(screen.getByRole("combobox", { name: "Field" })).getByRole(
      "option",
      { name: "Amount (id)" },
    ),
  ).toBeDefined();
  click("Swap");
  expect(screen.getByText(/102 data columns/)).toHaveTextContent(
    /limit is 100/,
  );
  click("Apply");
  await screen.findByText(/Too many columns/);
  expect(await cell(/^R0, Q1, Count/)).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Rows" })).toHaveValue("quarter");
  click("Swap");
  change("Field", "id");
  click("Apply");
  expect(await cell(/^R0, Q1, Average Amount \(id\)/)).toBeInTheDocument();
});

test.each([
  [176, 80, 56, 1],
  [175, 80, 0, 2],
  [132, 80, 0, 1],
  [120, 80, 0, 1],
  [119, 0, 0, 2],
] as const)(
  "grouped navigation keeps a full row visible at %ipx",
  async (height, header, footer, page) => {
    const many = Array.from({ length: 20 }, (_, id) => ({
      ...rows[0]!,
      id,
      region: "R" + id,
    }));
    render(
      <Pretable
        {...props}
        rows={many}
        pivot={{ scope: store(), config: comparison }}
      />,
    );
    click("Pivot");
    const first = await cell(/^R0, Q1, Count/);
    const grid = screen.getByRole("grid");
    Object.defineProperty(grid, "clientHeight", { value: height });
    fireEvent.scroll(grid);
    expect(parseInt(grid.style.scrollPaddingBlockStart, 10)).toBe(header);
    expect(parseInt(grid.style.scrollPaddingBlockEnd, 10)).toBe(footer);
    fireEvent.keyDown(first, { key: "PageDown" });
    expect(await cell(new RegExp("^R" + page + ", Q1, Count"))).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End", ctrlKey: true });
    expect(await cell(/Grand total, Average/)).toHaveFocus();
    if (!footer)
      expect(grid.scrollTop).toBe(80 + (many.length + 1) * 40 - height);
    fireEvent.keyDown(document.activeElement!, { key: "Home", ctrlKey: true });
    expect(await cell(/^R0, Q1, Count/)).toHaveFocus();
    expect(grid.scrollTop).toBeLessThanOrEqual(80 - header);
  },
);

test("grouped PageDown reserves both header rows and a literal Total stays distinct", async () => {
  const many = Array.from({ length: 20 }, (_, id) => ({
    ...rows[0]!,
    id,
    region: "R" + id,
    quarter: "Total",
  }));
  render(
    <Pretable
      {...props}
      rows={many}
      pivot={{
        scope: store(),
        config: comparison,
        messages: { count: "Orders" },
      }}
    />,
  );
  click("Pivot");
  const first = await cell(/^R0, "Total", Orders/);
  expect(screen.getByRole("columnheader", { name: '"Total"' })).toHaveAttribute(
    "aria-colindex",
    "2",
  );
  expect(screen.getByRole("columnheader", { name: "Total" })).toHaveAttribute(
    "aria-colindex",
    "4",
  );
  fireEvent.keyDown(first, { key: "PageDown" });
  expect(await cell(/^R4, "Total", Orders/)).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "PageUp" });
  expect(first).toHaveFocus();
});

test("a live inspection updates its accessible result when only formatting changes", async () => {
  const scope = store();
  const pivot = { scope, config: comparison };
  const view = render(<Pretable {...props} pivot={pivot} locale="en-US" />);
  click("Pivot");
  fireEvent.click(await cell(/^East, Q2, Average Amount/));
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText("Included");
  view.rerender(
    <Pretable {...props} columns={priced} pivot={pivot} locale="en-US" />,
  );
  expect(within(dialog).getByText("$12.00")).toBeVisible();
  expect(dialog).toHaveAccessibleName(/East, Q2, Average Amount, \$12.00/);
});

test("a focused replacement at the same coordinates remains navigable when the group shrinks", async () => {
  const scope = store();
  const surface = (settings: PretableMultiPivotConfig | typeof config) => (
    <Pretable
      {...props}
      toolPanel={false}
      pivot={{ scope, config: settings }}
    />
  );
  const view = render(surface(comparison));
  click("Pivot");
  fireEvent.keyDown(await cell(/^West, Q1, Count/), {
    key: "End",
    ctrlKey: true,
  });
  const last = await cell(/Grand total, Average/);
  expect(last).toHaveFocus();
  view.rerender(
    surface({
      ...comparison,
      measures: [{ kind: "count" }, { kind: "sum", field: "amount" }],
    }),
  );
  const replacement = await cell(/Grand total, Sum/);
  expect(replacement).toBe(last);
  expect(replacement).toHaveFocus();
  view.rerender(surface(config));
  const single = await cell(/Grand total, Average/);
  expect(single).toHaveFocus();
  expect(single).toHaveAttribute("tabindex", "0");
  expect(
    screen.getAllByRole("gridcell").filter((node) => node.tabIndex === 0),
  ).toEqual([single]);
});
test("a queued focus event cannot resolve an expired multi-measure report", async () => {
  const model = createLocalRowModel({ rows, columns });
  const session = model.createPivot!(store());
  const report = await session.buildMulti(comparison).finished;
  if (report.status !== "ready") throw new Error(report.reason);
  session.dispose();
  expect(targetAt(report, 0, 1)).toBeNull();
});

test("group headers expose the full typed bigint without expanding cell labels", async () => {
  const key = BigInt("7".repeat(700));
  const order = { ...rows[0]!, quarter: key };
  const col = createColumnHelper<typeof order>();
  const schema = [
    col.accessor("region", { type: "text", header: "Region" }),
    col.accessor("quarter", { type: "text", header: "Quarter" }),
    col.accessor("amount", { type: "number", header: "Amount" }),
  ] as const;
  render(
    <Pretable
      rows={[order]}
      columns={schema}
      ariaLabel="Orders"
      pivot={{ scope: store(), config: comparison }}
    />,
  );
  click("Pivot");
  const compact = await cell(/^West, #1 .*Average/);
  expect(compact.getAttribute("aria-label")!.length).toBeLessThan(512);
  const full = String(key) + " (bigint)";
  const header = screen.getByRole("columnheader", { name: full });
  expect(header).toHaveAttribute("title", full);
  expect(header).toHaveAttribute("aria-label", full);
});

test("focus follows a single measure through an in-place grouped match and back to a different single measure", async () => {
  const scope = store();
  const surface = (
    settings: PretableMultiPivotConfig | PretablePivotConfig,
  ) => (
    <Pretable
      {...props}
      toolPanel={false}
      pivot={{ scope, config: settings }}
    />
  );
  const view = render(surface(config));
  click("Pivot");
  const first = await cell(/^West, Q1, Average/);
  act(() => first.focus());
  view.rerender(
    surface({ ...comparison, measures: [config.measure, { kind: "count" }] }),
  );
  await cell(/^West, Q1, Count records/);
  expect(await cell(/^West, Q1, Average/)).toBe(first);
  expect(first).toHaveFocus();
  view.rerender(surface({ ...config, measure: { kind: "count" } }));
  const replacement = await cell(/^West, Q1, Count rows/);
  expect(replacement).toHaveFocus();
  fireEvent.keyDown(replacement, { key: "ArrowRight" });
  expect(await cell(/^West, Q2, Count rows/)).toHaveFocus();
});

test("disambiguating repeated field names reserves raw and generated labels", async () => {
  const rows = [
    { id: 1, region: "West", quarter: "Q1", net: 1, gross: 2, raw: 3 },
  ];
  const col = createColumnHelper<(typeof rows)[number]>();
  const columns = [
    col.accessor("region", { type: "text", header: "Region" }),
    col.accessor("quarter", { type: "text", header: "Quarter" }),
    col.accessor("net", { type: "number", header: "Amount" }),
    col.accessor("gross", { type: "number", header: "Amount" }),
    col.accessor("raw", { type: "number", header: "Amount (net)" }),
  ] as const;
  const scope = store();
  scope.publish({
    pivotFields: columns.map((column) => column.id),
    detailFields: ["net", "gross", "raw"],
  });
  render(
    <Pretable
      ariaLabel="Orders"
      rows={rows}
      columns={columns}
      pivot={{
        scope,
        config: {
          rows: "region",
          columns: "quarter",
          measures: [
            { kind: "sum", field: "net" },
            { kind: "sum", field: "gross" },
            { kind: "sum", field: "raw" },
          ],
        },
      }}
    />,
  );
  click("Pivot");
  await screen.findAllByRole("gridcell", { name: /^West, Q1, Sum/ });
  const fields = screen.getAllByRole("combobox", { name: "Field" });
  const labels = within(fields[0]!)
    .getAllByRole("option")
    .slice(1)
    .map((option) => option.textContent);
  expect(new Set(labels).size).toBe(3);
  expect(labels[2]).toBe("Amount (net)");
  const headings = within(screen.getAllByRole("row")[1]!)
    .getAllByRole("columnheader")
    .slice(1, 4);
  expect(headings.map((node) => node.textContent)).toEqual(
    labels.map((label) => "Sum " + label),
  );
});
