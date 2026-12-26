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
import { PretableSurface } from "../pretable-surface";

import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import { renderToString } from "react-dom/server";
import { fixture, remoteColumns } from "./remote-fixture";

const rows = [
  { id: "a", amount: 10 },
  { id: "b", amount: 20 },
];
const columns = [{ id: "amount", type: "number", header: "Amount" }] as const;
const selectionStatistics = {
  coverage: "complete",
  columns: ["amount"],
  generation: 1,
} as const;
const props = {
  ariaLabel: "Orders",
  columns,
  rows,
  toolPanel: false,
  selectionStatistics,
} as const;
const region = { name: "Selection statistics" };

afterEach(cleanup);

it.each(["preset", "surface"])(
  "reserves an idle region outside the %s grid",
  (mode) => {
    const view = render(
      mode === "preset" ? (
        <Pretable {...props} />
      ) : (
        <PretableSurface {...props} viewportHeight={320} />
      ),
    );
    const strip = view.getByRole("region", region);
    expect(strip).toHaveTextContent("Select cells to see statistics");
    expect(view.getByRole("grid")).not.toContainElement(strip);
  },
);

const selection = {
  ranges: [
    {
      startRowId: "a",
      endRowId: "b",
      startColumnId: "amount" as const,
      endColumnId: "amount" as const,
    },
  ],
  anchor: null,
};
const selected = {
  ...props,
  state: { selection },
  viewportHeight: 320,
} as const;
const schema = [
  createColumnHelper<(typeof rows)[number]>().accessor("amount", {
    type: "number",
    editable: true,
  }),
] as const;

it.each([
  { resultMeta: { window: { start: 0, hasMore: false } } },
  { resultMeta: { total: { kind: "estimate", count: 2 } } },
  { resultMeta: { total: { kind: "unknown" } } },
  { resultMeta: { total: { kind: "exact", count: 3 } } },
  { processing: { sort: "external" } },
  { processing: { filter: "external" } },
  { selectionStatistics: undefined },
] as const)("keeps unsupported and disabled grids bare %j", (overrides) => {
  const view = render(<PretableSurface {...selected} {...overrides} />);
  expect(view.queryByRole("region", region)).toBeNull();
  expect(view.getByRole("grid").parentNode).toBe(view.container);
  expect(view.getByRole("grid").style.height).toBe("320px");
});

it("ignores a statistics request passed from JS to a managed remote model", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const remote = {
    remoteModel: model,
    columns: remoteColumns,
    ariaLabel: "Remote",
  };
  const view = render(<Pretable {...remote} />);
  read.mockClear();
  const invalid = { ...remote, selectionStatistics } as typeof remote;
  view.rerender(<Pretable {...invalid} />);
  expect(view.queryByRole("region", region)).toBeNull();
  expect(read).not.toHaveBeenCalled();
  view.unmount();
  model.dispose();
});

it("publishes controlled committed ranges and clears counts and speech on revocation", async () => {
  const view = render(
    <PretableSurface
      {...selected}
      resultMeta={{ total: { kind: "exact", count: 2 } }}
    />,
  );
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  expect(strip).toHaveTextContent("2 cells");
  expect(strip).toHaveTextContent("2 numbers");
  await waitFor(() =>
    expect(within(strip).getByRole("status")).toHaveTextContent("Sum 30"),
  );
  view.rerender(
    <PretableSurface
      {...selected}
      selectionStatistics={{
        ...selectionStatistics,
        columns: [],
        generation: 2,
      }}
    />,
  );
  expect(strip).not.toHaveTextContent(/30|cells|numbers/);
  expect(within(strip).getByRole("status")).toBeEmptyDOMElement();
  await within(strip).findByText("Statistics unavailable");
});

it("invalidates a rejected replacement and recovers on a new committed revision", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const view = render(<PretableSurface {...selected} />);
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  view.rerender(<PretableSurface {...selected} rows={[rows[0]!, rows[0]!]} />);
  expect(strip).toHaveTextContent("Statistics unavailable");
  view.rerender(
    <PretableSurface {...selected} rows={[{ id: "a", amount: 7 }, rows[1]!]} />,
  );
  await within(strip).findByText("27");
  warn.mockRestore();
});

it("uses independent grants on a shared model and suppresses same-revision reader divergence", async () => {
  const model = createLocalRowModel({ columns: schema, rows });
  const local = {
    ariaLabel: "Model",
    model,
    toolPanel: false,
    state: { selection },
    viewportHeight: 320,
  } as const;
  const view = render(
    <React.StrictMode>
      <PretableSurface {...local} selectionStatistics={selectionStatistics} />
      <PretableSurface
        {...local}
        selectionStatistics={{ ...selectionStatistics, columns: [] }}
      />
    </React.StrictMode>,
  );
  const [first, second] = view.getAllByRole("region", region);
  await within(first!).findByText("30");
  await within(second!).findByText("Statistics unavailable");
  const before = model.getState().snapshot.revision;
  const read = vi.fn(() => 9999);
  act(() => {
    model.setDerivations([{ ...schema[0], accessor: read }]);
  });
  expect(model.getState().snapshot.revision).toBe(before);
  expect(first).not.toHaveTextContent("30");
  await within(first!).findByText("Statistics unavailable");
  expect(read).not.toHaveBeenCalled();
  view.unmount();
  model.dispose();
});

it("keeps hydration deterministic and changes only committed values during edits and undo", async () => {
  const model = createLocalRowModel({ columns: schema, rows });
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const element = (
    <Pretable
      model={model}
      ariaLabel="Model"
      toolPanel={false}
      state={{ selection }}
      history={history}
      selectionStatistics={selectionStatistics}
    />
  );
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(element);
  expect(
    container.querySelector("[data-pretable-selection-statistics]"),
  ).not.toHaveTextContent("30");
  const view = render(element, { container, hydrate: true });
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  fireEvent.doubleClick(view.getAllByRole("gridcell")[0]!);
  const input = view.getByRole("textbox");
  fireEvent.change(input, { target: { value: "5" } });
  expect(strip).toHaveTextContent("30");
  await act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
  await within(strip).findByText("25");
  await act(async () => {
    await history.undo();
  });
  await within(strip).findByText("30");
  view.unmount();
  model.dispose();
});

it("holds the controlled range until the host accepts a gesture", async () => {
  const onSelectionChange = vi.fn();
  const view = render(
    <PretableSurface {...selected} onSelectionChange={onSelectionChange} />,
  );
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  fireEvent.click(view.getAllByRole("gridcell")[0]!);
  expect(onSelectionChange).toHaveBeenCalled();
  await within(strip).findByText("30");
  const next = onSelectionChange.mock.calls[0]![0];
  view.rerender(<PretableSurface {...selected} state={{ selection: next }} />);
  await within(strip).findByText("1 cell");
  expect(strip).not.toHaveTextContent(/numbers|Sum/);
});

it("reformats native percentages without scanning the hidden rows again on locale, sizing, focus or scroll", async () => {
  const data = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    amount: i / 100,
  }));
  const middle = vi.fn();
  function read(row: (typeof data)[number]) {
    if (row.id === "60") middle();
    return row.amount;
  }
  const state = {
    selection: {
      ...selection,
      ranges: [{ ...selection.ranges[0]!, startRowId: "0", endRowId: "99" }],
    },
  };
  const percent = [
    {
      ...columns[0],
      value: read,
      numberFormat: { style: "percent", maximumFractionDigits: 1 },
    },
  ] as const;
  const options = {
    ...selected,
    rows: data,
    state,
    columns: percent,
    locale: "en-US",
  };
  const view = render(<PretableSurface {...options} />);
  const strip = view.getByRole("region", region);
  await within(strip).findByText("49.5%");
  middle.mockClear();
  const grid = view.getByRole("grid");
  fireEvent.scroll(grid, { target: { scrollTop: 220 } });
  fireEvent.focus(grid);
  view.rerender(
    <PretableSurface
      {...options}
      columns={[{ ...percent[0], widthPx: 120 }]}
      locale="de-DE"
    />,
  );
  expect(strip).toHaveTextContent(/49,5\s*%/);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(middle).not.toHaveBeenCalled();
});

it("waits for release and 300 ms of quiet before speaking, and cancels superseded speech", async () => {
  vi.useFakeTimers();
  try {
    const view = render(<PretableSurface {...selected} />);
    const strip = view.getByRole("region", region);
    const status = within(strip).getByRole("status");
    fireEvent.pointerDown(view.getByRole("grid"));
    act(() => vi.advanceTimersByTime(1));
    expect(strip).toHaveTextContent("30");
    act(() => vi.advanceTimersByTime(400));
    expect(status).toBeEmptyDOMElement();
    fireEvent.pointerUp(window);
    act(() => vi.advanceTimersByTime(299));
    expect(status).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1));
    expect(status).toHaveTextContent("Sum 30");
    fireEvent.pointerDown(view.getByRole("columnheader"));
    expect(status).toHaveTextContent("Sum 30");
    fireEvent.pointerUp(window);
    expect(status).toHaveTextContent("Sum 30");
    view.rerender(
      <PretableSurface
        {...selected}
        selectionStatistics={{ ...selectionStatistics, columns: [] }}
      />,
    );
    act(() => vi.advanceTimersByTime(1));
    expect(status).toBeEmptyDOMElement();
    view.rerender(
      <PretableSurface
        {...props}
        viewportHeight={320}
        state={{ selection: { ranges: [], anchor: null } }}
      />,
    );
    act(() => vi.advanceTimersByTime(400));
    expect(status).toBeEmptyDOMElement();
  } finally {
    vi.useRealTimers();
  }
});

it("clears old figures on rebuild and delays pending text for 150 ms", async () => {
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
  const model = createLocalRowModel({ rows, columns: schema, ...scheduling });
  const view = render(
    <Pretable
      model={model}
      ariaLabel="Orders"
      state={{ selection }}
      selectionStatistics={selectionStatistics}
    />,
  );
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  vi.useFakeTimers();
  try {
    act(() => {
      model.setQuery({
        filters: [],
        rowGroups: [],
        sort: [{ columnId: "amount", direction: "desc" }],
      });
    });
    expect(model.getState().status.kind).toBe("rebuilding");
    act(() => vi.advanceTimersByTime(149));
    expect(strip).not.toHaveTextContent(/Calculating|30/);
    act(() => vi.advanceTimersByTime(1));
    expect(strip).toHaveTextContent("Calculating…");
    act(() => {
      for (const task of tasks) task();
    });
    expect(model.getState().status.kind).toBe("ready");
    vi.useRealTimers();
    await within(strip).findByText("30");
  } finally {
    vi.useRealTimers();
    view.unmount();
    model.dispose();
  }
});

it("removes the strip in Pivot and restores it in Table", () => {
  const helper = createColumnHelper<(typeof rows)[number]>();
  const fields = [helper.accessor("id", { type: "text" }), ...schema] as const;
  const snapshot = {
    sourceId: "Orders",
    coverage: "complete",
    generation: 1,
    pivotFields: ["id", "amount"],
    detailFields: ["amount"],
    canInspect: true,
  } as const;
  const scope = { getSnapshot: () => snapshot, subscribe: () => () => {} };
  const view = render(
    <Pretable
      {...props}
      toolPanel
      columns={fields}
      pivot={{
        scope,
        config: { rows: "id", columns: "amount", measure: { kind: "count" } },
      }}
    />,
  );
  expect(view.getByRole("region", region)).toBeInTheDocument();
  fireEvent.click(view.getByRole("button", { name: "Pivot" }));
  expect(
    view.container.querySelector("[data-pretable-selection-statistics]"),
  ).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Table" }));
  expect(view.getByRole("region", region)).toBeInTheDocument();
});

it("preserves the bare viewport, focus and offsets across opt-in and authority changes", () => {
  const original = (
    <PretableSurface {...selected} selectionStatistics={undefined} />
  );
  const view = render(original);
  const grid = view.getByRole("grid");
  act(() => grid.focus());
  fireEvent.scroll(grid, { target: { scrollTop: 12, scrollLeft: 6 } });
  for (const overrides of [
    {},
    { resultMeta: { total: { kind: "unknown" } } },
    { selectionStatistics: undefined },
  ] as const) {
    view.rerender(<PretableSurface {...selected} {...overrides} />);
    expect(view.getByRole("grid")).toBe(grid);
    expect(grid).toHaveFocus();
    expect(grid.scrollTop).toBe(12);
    expect(grid.scrollLeft).toBe(6);
  }
});

it("retains a settled answer for equivalent native property readers, even with new formatting", async () => {
  const helper = createColumnHelper<(typeof rows)[number]>();
  const view = render(
    <PretableSurface
      {...selected}
      columns={[helper.accessor("amount", { type: "number" })]}
    />,
  );
  const strip = view.getByRole("region", region);
  await within(strip).findByText("30");
  view.rerender(
    <PretableSurface
      {...selected}
      columns={[
        helper.accessor("amount", {
          type: "number",
          numberFormat: { minimumFractionDigits: 2 },
        }),
      ]}
      locale="en-US"
    />,
  );
  expect(strip).toHaveTextContent("30.00");
});

it("uses translated labels, reserving extra room in every state and enabling keyboard access only on overflow", async () => {
  const messages = {
    selectionStatisticsLabel: ({ part }: { part: string }) =>
      part === "region"
        ? "Auswahlstatistik"
        : part === "metrics"
          ? "Werte"
          : "Lang übersetzter Titel für " + part,
  };
  const view = render(<PretableSurface {...selected} messages={messages} />);
  const strip = view.getByRole("region", { name: "Auswahlstatistik" });
  const band = strip.querySelector("[data-pretable-selection-band]")!;
  expect(band).not.toHaveAttribute("tabindex");
  Object.defineProperty(band, "scrollWidth", { value: 810 });
  Object.defineProperty(band, "clientWidth", { value: 690 });
  await within(strip).findByText("30");
  expect(strip).toHaveAttribute("data-pretable-long-labels");
  expect(view.getByRole("region", { name: "Werte" })).toHaveAttribute(
    "tabindex",
    "0",
  );
  view.rerender(
    <PretableSurface
      {...selected}
      messages={messages}
      state={{ selection: { ranges: [], anchor: null } }}
    />,
  );
  expect(strip).toHaveAttribute("data-pretable-long-labels");
});

it.each(["unmount", "revoke"])(
  "cancels between turns on %s without reading or speaking stale figures",
  (action) => {
    vi.useFakeTimers();
    vi.stubGlobal("MessageChannel", undefined);
    try {
      const data = Array.from({ length: 12000 }, (_, i) => ({
        id: String(i),
        amount: i,
      }));
      const selectedRows = {
        selection: {
          ...selection,
          ranges: [
            { ...selection.ranges[0]!, startRowId: "0", endRowId: "11999" },
          ],
        },
      };
      const read = vi.fn((row: (typeof data)[number]) => row.amount);
      const options = {
        ...selected,
        rows: data,
        state: selectedRows,
        columns: [{ ...columns[0], value: read }] as const,
      };
      const view = render(<PretableSurface {...options} />);
      const strip = view.getByRole("region", region);
      read.mockClear();
      act(() => vi.advanceTimersByTime(0));
      expect(read.mock.calls.length).toBeGreaterThan(0);
      expect(read.mock.calls.length).toBeLessThan(data.length);
      if (action === "unmount") view.unmount();
      else
        view.rerender(
          <PretableSurface
            {...options}
            selectionStatistics={{
              ...selectionStatistics,
              generation: 2,
              columns: [],
            }}
          />,
        );
      read.mockClear();
      act(() => vi.advanceTimersByTime(1000));
      expect(read).not.toHaveBeenCalled();
      expect(strip).not.toHaveTextContent(/cells|numbers|Sum/);
      if (action === "revoke")
        expect(strip).toHaveTextContent("Statistics unavailable");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);

it.each(["duplicate", "sentinel"])(
  "keeps a denied single cell silent with %s bounds",
  (mode) => {
    vi.useFakeTimers();
    try {
      const one = { ...selection.ranges[0]!, endRowId: "a" };
      const ranges =
        mode === "duplicate"
          ? [one, one]
          : [{ ...one, startColumnId: "__pretable_row_select__" as const }];
      const view = render(
        <PretableSurface
          {...selected}
          state={{ selection: { ranges, anchor: null } }}
          selectionStatistics={{ ...selectionStatistics, columns: [] }}
        />,
      );
      const strip = view.getByRole("region", region);
      act(() => vi.advanceTimersByTime(1));
      expect(strip).toHaveTextContent("Statistics unavailable");
      act(() => vi.advanceTimersByTime(400));
      expect(within(strip).getByRole("status")).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  },
);

it("follows a multi-cell paste, undo and redo on the same range", async () => {
  const model = createLocalRowModel({ columns: schema, rows });
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const view = render(
    <PretableSurface
      ariaLabel="Orders"
      model={model}
      viewportHeight={320}
      toolPanel={false}
      state={{ selection }}
      history={history}
      selectionStatistics={selectionStatistics}
    />,
  );
  const strip = within(view.getByRole("region", region));
  await strip.findByText("30");
  const cell = view.getAllByRole("gridcell")[0]!;
  fireEvent.click(cell);
  await act(async () => {
    fireEvent.paste(cell, { clipboardData: { getData: () => "8\n34" } });
  });
  await strip.findByText("42");
  await act(async () => {
    await history.undo();
  });
  await strip.findByText("30");
  await act(async () => {
    await history.redo();
  });
  await strip.findByText("42");
  view.unmount();
  model.dispose();
});

it("leaves declined controlled gestures unchanged on an unsupported window", () => {
  function gesture(enabled: boolean) {
    const view = render(
      <PretableSurface
        {...selected}
        resultMeta={{
          datasetKey: "scope",
          window: { start: 0, hasMore: false },
        }}
        selectionStatistics={enabled ? selectionStatistics : undefined}
        onSelectionChange={() => {}}
      />,
    );
    fireEvent.click(view.getAllByRole("gridcell")[0]!);
    const painted = view
      .getAllByRole("gridcell")
      .map((cell) => cell.getAttribute("aria-selected"));
    view.unmount();
    return painted;
  }
  expect(gesture(true)).toEqual(gesture(false));
});

it("withholds statistics when an engine summary flags partial input", () => {
  const view = render(
    <PretableSurface
      {...selected}
      summaries={{ all: { authority: "engine", completeness: "partial" } }}
    />,
  );
  expect(view.queryByRole("region", region)).toBeNull();
});

it("keeps a deferred drag proposal anchored while only painting accepted cells", async () => {
  const onSelectionChange = vi.fn();
  const state = { selection: { ranges: [], anchor: null } };
  const view = render(
    <PretableSurface
      {...selected}
      state={state}
      onSelectionChange={onSelectionChange}
    />,
  );
  const [a, b] = view.getAllByRole("gridcell");
  const strip = view.getByRole("region", region);
  fireEvent.pointerDown(a!, { button: 0, pointerId: 8 });
  fireEvent.pointerMove(b!, { pointerId: 8 });
  fireEvent.pointerUp(b!, { pointerId: 8 });
  expect(onSelectionChange.mock.calls.at(-1)?.[0].ranges).toEqual(
    selection.ranges,
  );
  expect(a).not.toHaveAttribute("aria-selected", "true");
  expect(b).not.toHaveAttribute("aria-selected", "true");
  expect(strip).toHaveTextContent("Select cells");
  view.rerender(
    <PretableSurface
      {...selected}
      state={{ selection: onSelectionChange.mock.calls.at(-1)![0] }}
      onSelectionChange={onSelectionChange}
    />,
  );
  await within(strip).findByText("30");
  expect(a).toHaveAttribute("aria-selected", "true");
  expect(b).toHaveAttribute("aria-selected", "true");
});

it("announces only after the initiating pointer releases on a replaced viewport", () => {
  vi.useFakeTimers();
  try {
    const view = render(<PretableSurface {...selected} />);
    view.rerender(
      <PretableSurface {...selected} dataState={{ phase: "idle" }} />,
    );
    act(() => vi.runAllTicks());
    const status = within(view.getByRole("region", region)).getByRole("status");
    fireEvent.pointerDown(view.getByRole("grid"), { pointerId: 1 });
    act(() => vi.advanceTimersByTime(1));
    fireEvent.pointerUp(window, { pointerId: 2 });
    act(() => vi.advanceTimersByTime(350));
    expect(status).toBeEmptyDOMElement();
    fireEvent.pointerUp(window, { pointerId: 1 });
    act(() => vi.advanceTimersByTime(300));
    expect(status).toHaveTextContent("Sum 30");
  } finally {
    vi.useRealTimers();
  }
});

it("copies and pastes the accepted cells after a host declines a pointer proposal", async () => {
  const model = createLocalRowModel({ rows, columns: schema });
  const copy = vi.fn();
  const onSelectionChange = vi.fn();
  const view = render(
    <PretableSurface
      ariaLabel="Orders"
      model={model}
      viewportHeight={320}
      toolPanel={false}
      state={{ selection }}
      selectionStatistics={selectionStatistics}
      onSelectionChange={onSelectionChange}
      copyToClipboard={copy}
    />,
  );
  const strip = within(view.getByRole("region", region));
  await strip.findByText("30");
  const cell = view.getAllByRole("gridcell")[1]!;
  fireEvent.pointerDown(cell, { pointerId: 8, button: 0 });
  fireEvent.pointerUp(cell, { pointerId: 8 });
  fireEvent.click(cell);
  expect(onSelectionChange).toHaveBeenCalledOnce();
  fireEvent.keyDown(cell, { key: "c", ctrlKey: true });
  await waitFor(() => expect(copy).toHaveBeenCalledOnce());
  expect(copy.mock.calls[0]![0].text.trim().split(/\r?\n/)).toEqual([
    "10",
    "20",
  ]);
  await act(async () => {
    fireEvent.paste(cell, { clipboardData: { getData: () => "9" } });
  });
  await strip.findByText("18");
  view.unmount();
  model.dispose();
});

it("restores a stable controlled value on opt-in after a declined proposal", async () => {
  const onSelectionChange = vi.fn();
  const table = (
    <PretableSurface {...selected} onSelectionChange={onSelectionChange} />
  );
  const view = render(table);
  await within(view.getByRole("region", region)).findByText("30");
  fireEvent.click(view.getAllByRole("gridcell")[0]!);
  expect(onSelectionChange).toHaveBeenCalledOnce();
  view.rerender(
    <PretableSurface
      {...selected}
      selectionStatistics={undefined}
      onSelectionChange={onSelectionChange}
    />,
  );
  view.rerender(table);
  await within(view.getByRole("region", region)).findByText("30");
  for (const cell of view.getAllByRole("gridcell"))
    expect(cell).toHaveAttribute("aria-selected", "true");
  expect(onSelectionChange).toHaveBeenCalledOnce();
});

it.each(["ltr", "rtl"])(
  "scrolls overflowing statistics with physical arrow keys in %s",
  async (direction) => {
    const view = render(<PretableSurface {...selected} />);
    const strip = view.getByRole("region", region);
    const band = strip.querySelector<HTMLElement>(
      "[data-pretable-selection-band]",
    )!;
    band.dir = direction;
    const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
    expect(fireEvent.keyDown(band, { key: forward })).toBe(true);
    Object.defineProperty(band, "scrollWidth", { value: 921 });
    Object.defineProperty(band, "clientWidth", { value: 331 });
    await within(strip).findByText("30");
    band.focus();
    expect(fireEvent.keyDown(band, { key: forward, shiftKey: true })).toBe(
      true,
    );
    expect(band.scrollLeft).toBe(0);
    expect(fireEvent.keyDown(band, { key: forward })).toBe(false);
    expect(Math.sign(band.scrollLeft)).toBe(direction === "rtl" ? -1 : 1);
    expect(fireEvent.keyDown(band, { key: back })).toBe(false);
    expect(band.scrollLeft).toBe(0);
    expect(band).toHaveFocus();
  },
);
