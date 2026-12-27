import "@testing-library/jest-dom/vitest";
import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as React from "react";
import { flushSync } from "react-dom";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { Pretable } from "../pretable";
import { PretableSurface } from "../pretable-surface";
import { fixture, remoteColumns } from "./remote-fixture";

const rows = [100, 20, 20, 20, null].map((amount, i) => ({
  id: `000${i + 1}`,
  quarter: i ? "Q2" : "Q1",
  amount,
  verified: true,
}));
const columns = [
  { id: "id", header: "Order" },
  { id: "quarter", header: "Quarter" },
  {
    id: "amount",
    header: "Amount",
    type: "number",
    format: ({ value }: { value: unknown }) =>
      value === null ? "" : `$${value}`,
  },
] as const;
const grant = {
  coverage: "complete",
  generation: 1,
  columns: [
    { id: "quarter", source: "display" },
    { id: "amount", source: "display" },
  ],
} as const;
const props = {
  rows,
  columns,
  ariaLabel: "Orders",
  toolPanel: false,
  quickFilter: grant,
} as const;
const surface = { ...props, viewportHeight: 320 };
const empty = { filters: [], sort: [], rowGroups: [] } as const;
const schema = [
  createColumnHelper<(typeof rows)[number]>().accessor("amount", {
    type: "number",
    header: "Amount",
  }),
] as const;
const explicit = () =>
  createLocalRowModel({
    rows,
    columns: schema,
    quickFilter: { ...grant, columns: [grant.columns[1]] },
    query: { ...empty, quickFilterText: "20" },
  });
type View = ReturnType<typeof render>;
const field = (v: View) =>
  v.getByRole("textbox", { name: "Quick filter in Orders" });
const clear = (v: View) =>
  v.getByRole("button", { name: "Clear quick filter" });
function change(v: View, value: string) {
  fireEvent.change(field(v), { target: { value } });
}
function submit(v: View, value: string) {
  change(v, value);
  fireEvent.keyDown(field(v), { key: "Enter" });
}
const count = (v: View, n: number, total = 5) =>
  waitFor(() =>
    expect(
      v.container.querySelector("[data-pretable-quick-filter-count]"),
    ).toHaveTextContent(`${n} of ${total} rows`),
  );
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps a shared dock and one viewport, and searches the committed result", async () => {
  const observe = vi.fn();
  const v = render(
    <Pretable {...props} find={grant} onQueryChange={observe} />,
  );
  const grid = v.getByRole("grid");
  expect(grid.style.height).toBe("268px");
  expect(field(v)).toHaveAttribute("placeholder", "Filter rows");
  await count(v, 5);
  act(() => field(v).focus());
  change(v, "Q2 $20");
  expect(grid).toHaveAttribute("aria-busy", "true");
  expect(v.getByRole("button", { name: "Find" })).toBeDisabled();
  expect(grid).toHaveTextContent("0001");
  fireEvent.keyDown(field(v), { key: "Enter" });
  fireEvent.blur(field(v));
  await count(v, 3);
  expect(observe).toHaveBeenCalledExactlyOnceWith({
    ...empty,
    quickFilterText: "Q2 $20",
  });
  expect(Object.isFrozen(observe.mock.calls[0]![0])).toBe(true);
  expect(grid).not.toHaveTextContent("0001");
  expect(grid).not.toHaveTextContent("0005");
  expect(grid.querySelector("mark")).toBeNull();
  fireEvent.click(v.getByRole("button", { name: "Find" }));
  expect(field(v)).toHaveValue("Q2 $20");
  const search = within(v.getByRole("search"));
  fireEvent.change(search.getByRole("textbox"), { target: { value: "Q2" } });
  await search.findByText("1 of 3");
  expect(grid.querySelectorAll("mark")).toHaveLength(3);
  fireEvent.keyDown(search.getByRole("textbox"), { key: "Escape" });
  change(v, "Q1");
  expect(fireEvent.mouseDown(clear(v))).toBe(false);
  fireEvent.click(clear(v));
  expect(field(v)).toHaveFocus();
  await count(v, 5);
  expect(observe).toHaveBeenCalledTimes(2);
  expect(observe).toHaveBeenLastCalledWith(empty);
  expect(v.getByRole("grid")).toBe(grid);
});

it("debounces, defers IME and cancels an unsubmitted draft on Escape", () => {
  vi.useFakeTimers();
  const observe = vi.fn();
  const v = render(<PretableSurface {...surface} onQueryChange={observe} />);
  const input = field(v);
  act(() => input.focus());
  fireEvent.compositionStart(input);
  change(v, "Q1");
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(true);
  act(() => vi.advanceTimersByTime(600));
  expect(observe).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  act(() => vi.advanceTimersByTime(199));
  expect(observe).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(observe).toHaveBeenCalledTimes(1);
  change(v, "Q2");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveValue("Q1");
  expect(input).not.toHaveFocus();
  act(() => vi.advanceTimersByTime(300));
  expect(observe).toHaveBeenCalledTimes(1);
});

it("requires a synchronous controlled echo and accepts a different host replacement", async () => {
  const host = vi.fn();
  const v = render(
    <PretableSurface {...surface} query={empty} onQueryChange={host} />,
  );
  change(v, "Q2");
  fireEvent.blur(field(v));
  expect(host).toHaveBeenCalledTimes(1);
  expect(field(v)).toHaveValue("");
  expect(
    v.container.querySelector("[data-pretable-quick-filter] [role=status]"),
  ).toHaveTextContent("Filter not applied");
  expect(v.getByRole("grid")).toHaveTextContent("0001");
  v.rerender(
    <PretableSurface
      {...surface}
      query={{ ...empty, quickFilterText: "Q1" }}
      onQueryChange={host}
    />,
  );
  await count(v, 1);
  expect(field(v)).toHaveValue("Q1");
  expect(host).toHaveBeenCalledTimes(1);
});

it("retains the new draft while the host changes the typed tree, and clears only text", async () => {
  const observe = vi.fn();
  const typed = [
    { columnId: "quarter", operator: "equals", value: "Q1" },
  ] as const;
  function Controlled() {
    const [query, setQuery] = React.useState<{
      filters: typeof typed | readonly [];
      sort: readonly [];
      rowGroups: readonly [];
      quickFilterText?: string;
    }>(empty);
    return (
      <>
        <button onClick={() => setQuery({ ...query, filters: typed })}>
          Set quarter
        </button>
        <PretableSurface
          {...surface}
          query={query}
          onQueryChange={(next) => {
            observe(next);
            setQuery(next as typeof query);
          }}
        />
      </>
    );
  }
  const v = render(<Controlled />);
  change(v, "$20");
  fireEvent.click(v.getByText("Set quarter"));
  expect(field(v)).toHaveValue("$20");
  fireEvent.keyDown(field(v), { key: "Enter" });
  await count(v, 0);
  expect(v.getByText("No matching rows")).toBeVisible();
  change(v, "");
  expect(observe).toHaveBeenCalledTimes(2);
  expect(observe).toHaveBeenLastCalledWith({ ...empty, filters: typed });
  await count(v, 1);
});

it("holds explicit ownership through StrictMode hydration and releases it without disposal", async () => {
  const model = explicit();
  const grid = (
    <React.StrictMode>
      <Pretable
        ariaLabel="Orders"
        model={model}
        quickFilter
        toolPanel={false}
      />
    </React.StrictMode>
  );
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(grid);
  expect(container.querySelector("[data-pretable-row]")).toBeNull();
  const v = render(grid, { container, hydrate: true });
  await count(v, 3);
  expect(field(v)).toHaveValue("20");
  expect(() =>
    render(
      <PretableSurface model={model} ariaLabel="Second" viewportHeight={320} />,
    ),
  ).toThrow(/presentation/);
  expect(model.getState().snapshot.matchingRowCount).toBe(3);
  v.unmount();
  expect(model.getState().snapshot.matchingRowCount).toBeUndefined();
  const second = render(grid);
  await count(second, 3);
  submit(second, "100");
  await count(second, 1);
  second.unmount();
  model.dispose();
});

it("counts matching leaves under collapsed groups without reading auto-hidden fields", async () => {
  const denied = vi.fn(() => "forbidden");
  const v = render(
    <PretableSurface
      {...surface}
      query={{
        ...empty,
        rowGroups: [{ columnId: "quarter" }],
        quickFilterText: "$20",
      }}
      onQueryChange={() => {}}
      initialExpansion={{ kind: "collapsed" }}
      quickFilter={{
        ...grant,
        columns: [{ id: "quarter", getText: denied }, grant.columns[1]],
      }}
    />,
  );
  await count(v, 3);
  expect(v.getByRole("treegrid")).toHaveTextContent("Q2");
  expect(denied).not.toHaveBeenCalled();
  expect(v.container.querySelector("[data-pretable-row]")).toBeNull();
});

it("blocks obsolete membership on fold and skips controls and unfilterable columns", async () => {
  const denied = vi.fn(() => "forbidden");
  const input = {
    ...surface,
    columns: [
      { ...columns[0], filterable: false },
      columns[1],
      columns[2],
      { id: "verified", type: "boolean" },
    ],
    quickFilter: {
      ...grant,
      columns: [
        { id: "id", getText: denied },
        grant.columns[1],
        { id: "verified", getText: denied },
      ],
    },
    columnGroups: [
      {
        id: "sales",
        header: "Sales",
        children: ["quarter", "amount"],
        collapsedColumns: ["quarter"],
      },
    ],
  } as const;
  const v = render(<PretableSurface {...input} />);
  submit(v, "$20");
  await count(v, 3);
  v.rerender(
    <PretableSurface {...input} collapsedColumnGroupIds={["sales"]} />,
  );
  expect(v.getByRole("grid")).not.toHaveTextContent("0002");
  expect(
    v.container.querySelector("[data-pretable-quick-filter-count]"),
  ).toHaveTextContent("No filterable columns");
  expect(denied).not.toHaveBeenCalled();
  fireEvent.click(clear(v));
  await count(v, 5);
  expect(field(v)).toBeDisabled();
});

it("reports sanitized errors, supports retry and suppresses invalid input", async () => {
  let failing = true;
  const getText = vi.fn(() => {
    if (failing) throw new Error("sensitive");
    return "safe";
  });
  const v = render(
    <Pretable
      {...props}
      quickFilter={{ ...grant, columns: [{ id: "id", getText }] }}
    />,
  );
  submit(v, "safe");
  const retry = await v.findByRole("button", { name: "Retry" });
  expect(v.container).not.toHaveTextContent("sensitive");
  failing = false;
  fireEvent.click(retry);
  await count(v, 5);
  getText.mockClear();
  submit(v, "x".repeat(513));
  expect(v.container).toHaveTextContent("512");
  expect(getText).not.toHaveBeenCalled();
  fireEvent.click(clear(v));
  await count(v, 5);
});

it("discards a proposal when the observer synchronously replaces the grant and rows", async () => {
  const getText = vi.fn(() => "Ada");
  const replacement = rows.map((row) => ({ ...row, id: "new-" + row.id }));
  const observe = vi.fn(() => {
    flushSync(() => {
      v.rerender(
        <PretableSurface
          {...surface}
          rows={replacement}
          quickFilter={{
            ...grant,
            generation: 2,
            columns: [{ id: "id", getText }],
          }}
        />,
      );
    });
  });
  const v = render(<PretableSurface {...surface} onQueryChange={observe} />);
  submit(v, "Ada");
  expect(observe).toHaveBeenCalledExactlyOnceWith({
    ...empty,
    quickFilterText: "Ada",
  });
  expect(getText).not.toHaveBeenCalled();
  expect(field(v)).toHaveValue("");
  await count(v, 5);
  expect(v.getByRole("grid")).toHaveTextContent("new-0001");
  submit(v, "Ada");
  await count(v, 5);
  expect(getText).toHaveBeenCalledTimes(5);
});

it("does not let an old Clear erase a query issued under a replacement grant", async () => {
  let issueReplacement!: () => void;
  const observe = vi.fn(() => {
    flushSync(() => {
      v.rerender(
        <PretableSurface
          {...surface}
          quickFilter={{ ...grant, generation: 2 }}
        />,
      );
    });
    issueReplacement();
  });
  const v = render(
    <PretableSurface
      {...surface}
      onGridReady={(grid) => {
        issueReplacement = () =>
          grid.setQuery({ ...empty, quickFilterText: "Q2" });
      }}
    />,
  );
  submit(v, "Q1");
  await count(v, 1);
  v.rerender(<PretableSurface {...surface} onQueryChange={observe} />);
  fireEvent.click(clear(v));
  expect(observe).toHaveBeenCalledExactlyOnceWith(empty);
  expect(field(v)).toHaveValue("Q2");
  await count(v, 4);
});

it.each([true, false])(
  "drops a proposal when the observer changes query ownership (initially controlled %s)",
  async (controlled) => {
    function show(isControlled: boolean): React.ReactElement {
      return isControlled ? (
        <PretableSurface {...surface} query={empty} onQueryChange={observe} />
      ) : (
        <PretableSurface {...surface} onQueryChange={observe} />
      );
    }
    const observe = vi.fn(() => {
      flushSync(() => v.rerender(show(!controlled)));
    });
    const v = render(show(controlled));
    submit(v, "Q1");
    expect(observe).toHaveBeenCalledExactlyOnceWith({
      ...empty,
      quickFilterText: "Q1",
    });
    expect(field(v)).toHaveValue("");
    await count(v, 5);
  },
);

it("invalidates pending drafts and committed text on generation changes", async () => {
  const observe = vi.fn();
  const v = render(<Pretable {...props} onQueryChange={observe} />);
  submit(v, "Q1");
  await count(v, 1);
  change(v, "private");
  v.rerender(
    <Pretable
      {...props}
      onQueryChange={observe}
      quickFilter={{ ...grant, generation: 2 }}
    />,
  );
  expect(field(v)).toHaveValue("");
  await count(v, 5);
  expect(v.container).not.toHaveTextContent("private");
  expect(observe).toHaveBeenCalledTimes(1);
});

it.each([
  { resultMeta: { window: { start: 0, hasMore: false } } },
  { resultMeta: { total: { kind: "estimate", count: 5 } } },
  { resultMeta: { total: { kind: "exact", count: 4 } } },
  { resultMeta: { total: { kind: "unknown" } } },
  { processing: { sort: "external" } },
  { processing: { filter: "external" } },
  { summaries: { all: { authority: "engine", completeness: "partial" } } },
  { quickFilter: undefined },
] as const)("ends the local session for %j", async (overrides) => {
  const v = render(
    <PretableSurface
      {...surface}
      summaries={
        "summaries" in overrides ? { all: { authority: "engine" } } : undefined
      }
    />,
  );
  const grid = v.getByRole("grid");
  submit(v, "Q2");
  await count(v, 4);
  v.rerender(<PretableSurface {...surface} {...overrides} />);
  expect(v.queryByRole("textbox")).toBeNull();
  expect(v.getByRole("grid")).toBe(grid);
  v.rerender(<PretableSurface {...surface} />);
  expect(field(v)).toHaveValue("");
  await count(v, 5);
});

it("ignores grants on managed remote models without reading", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const remote = {
    remoteModel: model,
    columns: remoteColumns,
    ariaLabel: "Orders",
  };
  const v = render(<Pretable {...remote} />);
  read.mockClear();
  const invalid = { ...remote, quickFilter: grant } as typeof remote;
  v.rerender(<Pretable {...invalid} />);
  expect(v.queryByRole("textbox")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  v.unmount();
  model.dispose();
});

it("requires a model grant for the explicit preset", () => {
  const model = createLocalRowModel({ rows, columns: schema });
  expect(() =>
    render(<Pretable model={model} ariaLabel="Orders" quickFilter />),
  ).toThrow(/Quick Filter/);
  model.dispose();
});

it("recertifies a replacement accessor and reformats only when content changes", async () => {
  const reader = vi.fn(({ value }: { value: unknown }) =>
    value === null ? "" : `$${value}`,
  );
  const initial = [
    columns[0],
    columns[1],
    { ...columns[2], format: reader },
  ] as const;
  const v = render(<Pretable {...props} columns={initial} />);
  submit(v, "$20");
  await count(v, 3);
  v.rerender(
    <Pretable
      {...props}
      columns={
        [initial[0], initial[1], { ...initial[2], value: () => 0 }] as const
      }
    />,
  );
  await count(v, 0);
  expect(field(v)).toHaveValue("$20");
  v.rerender(<Pretable {...props} columns={initial} />);
  await count(v, 3);
  v.rerender(
    <Pretable
      {...props}
      columns={
        [
          initial[0],
          initial[1],
          { ...initial[2], format: () => "masked" },
        ] as const
      }
    />,
  );
  await count(v, 0);
});

it("retires unchanged controlled text on authority replacement and lets the host reissue", async () => {
  const query = { ...empty, quickFilterText: "Q1" };
  const host = vi.fn();
  const v = render(
    <PretableSurface {...surface} query={query} onQueryChange={host} />,
  );
  await count(v, 1);
  const replacement = { ...surface, quickFilter: { ...grant, generation: 2 } };
  v.rerender(
    <PretableSurface {...replacement} query={query} onQueryChange={host} />,
  );
  expect(field(v)).toHaveValue("");
  expect(v.queryByRole("gridcell")).toBeNull();
  v.rerender(
    <PretableSurface
      {...replacement}
      query={{ ...query }}
      onQueryChange={host}
    />,
  );
  await count(v, 1);
  expect(field(v)).toHaveValue("Q1");
  expect(host).not.toHaveBeenCalled();
});

it("uses approved custom text but refuses display fallback for custom paint", async () => {
  const getText = vi.fn(() => "approved");
  const custom = [
    columns[0],
    columns[1],
    { ...columns[2], render: () => "masked" },
  ] as const;
  const v = render(<Pretable {...props} columns={custom} />);
  expect(v.container).toHaveTextContent("Quick filter couldn’t update");
  v.rerender(
    <Pretable
      {...props}
      columns={custom}
      quickFilter={{
        ...grant,
        generation: 2,
        columns: [{ id: "amount", getText }],
      }}
    />,
  );
  submit(v, "approved");
  await count(v, 5);
  expect(getText).toHaveBeenCalledTimes(5);
});

it("localizes the empty source, state, label and total", () => {
  const v = render(
    <PretableSurface
      {...surface}
      rows={[]}
      messages={{
        quickFilterLabel: ({ part, table }) =>
          part === "field" ? "Filtrer " + table : part,
        quickFilterCount: ({ formattedCount, formattedTotal }) =>
          formattedCount + " sur " + formattedTotal,
        quickFilterState: ({ state }) =>
          state === "no-rows" ? "Aucune ligne" : state,
      }}
    />,
  );
  expect(v.getByRole("textbox", { name: "Filtrer Orders" })).toBeEnabled();
  expect(v.container).toHaveTextContent("0 sur 0");
  expect(v.container).toHaveTextContent("Aucune ligne");
});

it("settles only the latest announcement and clears delayed feedback on revocation", () => {
  vi.useFakeTimers();
  const v = render(<Pretable {...props} />);
  const speech = v.container.querySelector(
    "[data-pretable-quick-filter] [role=status]",
  );
  const input = field(v);
  fireEvent.compositionStart(input);
  change(v, "private");
  expect(speech).toBeEmptyDOMElement();
  act(() => vi.advanceTimersByTime(300));
  expect(speech).toHaveTextContent("Updating");
  expect(speech).not.toHaveTextContent("private");
  v.rerender(<Pretable {...props} quickFilter={undefined} />);
  expect(v.container).not.toHaveTextContent("Updating");
  expect(v.container).not.toHaveTextContent("private");
});

it("never reads a folded-away column during the initial controlled bind", async () => {
  const denied = vi.fn(() => "restricted");
  const v = render(
    <PretableSurface
      {...surface}
      query={{ ...empty, quickFilterText: "Q2" }}
      onQueryChange={() => {}}
      quickFilter={{
        ...grant,
        columns: [{ id: "amount", getText: denied }, grant.columns[0]],
      }}
      columnGroups={[
        {
          id: "sales",
          header: "Sales",
          children: ["quarter", "amount"],
          collapsedColumns: ["quarter"],
        },
      ]}
      defaultCollapsedColumnGroupIds={["sales"]}
    />,
  );
  await count(v, 4);
  expect(denied).not.toHaveBeenCalled();
});

it("discards the explicit presentation's text when entering an incomplete input", async () => {
  const model = explicit();
  const props = {
    model,
    ariaLabel: "Orders",
    viewportHeight: 320,
    toolPanel: false,
  } as const;
  const v = render(<PretableSurface {...props} />);
  await count(v, 3);
  v.rerender(
    <PretableSurface
      {...props}
      resultMeta={{ window: { start: 0, hasMore: false } }}
    />,
  );
  expect(v.queryByRole("textbox")).toBeNull();
  v.rerender(<PretableSurface {...props} />);
  expect(field(v)).toHaveValue("");
  await count(v, 5);
  v.unmount();
  model.dispose();
});

it("retains text on a sort and reuses the presentation when pinning, resizing and reordering", async () => {
  const getText = vi.fn(() => "active");
  const observe = vi.fn();
  let move!: () => void;
  const v = render(
    <PretableSurface
      {...surface}
      onQueryChange={observe}
      quickFilter={{ ...grant, columns: [{ id: "amount", getText }] }}
      onGridReady={(grid) => {
        move = () => {
          grid.setColumnWidth("amount", 196);
          grid.setColumnPinned("amount", "left");
          grid.setColumnOrder(["amount", "quarter", "id"]);
        };
      }}
    />,
  );
  submit(v, "active");
  await count(v, 5);
  getText.mockClear();
  act(move);
  expect(getText).not.toHaveBeenCalled();
  fireEvent.click(v.getByRole("columnheader", { name: "Sort Order" }));
  expect(observe).toHaveBeenLastCalledWith({
    ...empty,
    quickFilterText: "active",
    sort: [{ columnId: "id", direction: "desc" }],
  });
  await count(v, 5);
});

it("accepts replacement readers after a grant is enabled on an existing grid", async () => {
  const v = render(<Pretable {...props} quickFilter={undefined} />);
  const grid = v.getByRole("grid");
  v.rerender(<Pretable {...props} />);
  submit(v, "$20");
  await count(v, 3);
  change(v, "Q1");
  expect(field(v)).toHaveAccessibleDescription(/\$20/);
  fireEvent.keyDown(field(v), { key: "Escape" });
  v.rerender(
    <Pretable
      {...props}
      columns={[columns[0], columns[1], { ...columns[2], value: () => 100 }]}
    />,
  );
  await count(v, 0);
  expect(v.getByRole("grid")).toBe(grid);
});

it("canonicalizes controlled whitespace on first paint and after a filter", async () => {
  const host = vi.fn();
  const show = (quickFilterText: string) => (
    <PretableSurface
      {...surface}
      query={{ ...empty, quickFilterText }}
      onQueryChange={host}
    />
  );
  const v = render(show(" \t "));
  expect(field(v)).toHaveValue("");
  await count(v, 5);
  v.rerender(show("Q1"));
  await count(v, 1);
  v.rerender(show(" \u00a0 "));
  expect(field(v)).toHaveValue("");
  await count(v, 5);
  expect(host).not.toHaveBeenCalled();
});

it.each([
  Array.from({ length: 33 }, (_, i) => String(i)).join(" "),
  "a".repeat(513),
])(
  "withholds controlled invalid text initially and after a valid query (%#)",
  async (text) => {
    const host = vi.fn();
    const show = (quickFilterText: string) => (
      <PretableSurface
        {...surface}
        query={{ ...empty, quickFilterText }}
        onQueryChange={host}
      />
    );
    const v = render(show(text));
    expect(field(v)).toHaveValue(text);
    expect(v.container).toHaveTextContent("32 distinct terms");
    expect(v.queryByRole("gridcell")).toBeNull();
    v.rerender(show("Q1"));
    await count(v, 1);
    v.rerender(show(text));
    await act(async () => {
      await Promise.resolve();
    });
    expect(v.container).toHaveTextContent("32 distinct terms");
    expect(v.getByRole("grid")).not.toHaveTextContent("0002");
    v.rerender(show("Q2"));
    await count(v, 4);
    expect(host).not.toHaveBeenCalled();
  },
);

it.each([true, false])(
  "replays controlled text after restoring folded leaves (initial %s)",
  async (initial) => {
    const host = vi.fn();
    const query = { ...empty, quickFilterText: "$20" };
    const grantAmount = { ...grant, columns: [grant.columns[1]] } as const;
    const show = (folded: boolean, text: boolean) => (
      <PretableSurface
        {...surface}
        quickFilter={grantAmount}
        query={text ? query : empty}
        onQueryChange={host}
        columnGroups={[
          {
            id: "sales",
            header: "Sales",
            children: ["quarter", "amount"],
            collapsedColumns: ["quarter"],
          },
        ]}
        collapsedColumnGroupIds={folded ? ["sales"] : []}
      />
    );
    const v = render(show(true, initial));
    if (!initial) v.rerender(show(true, true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(field(v)).toHaveValue("$20");
    expect(v.container).toHaveTextContent("No filterable columns");
    expect(v.queryByRole("gridcell")).toBeNull();
    v.rerender(show(false, true));
    await count(v, 3);
    expect(host).not.toHaveBeenCalled();
  },
);

it("flushes once after 200ms despite unrelated rerenders and uses the latest observer", () => {
  vi.useFakeTimers();
  const first = vi.fn();
  const second = vi.fn();
  const v = render(<PretableSurface {...surface} onQueryChange={first} />);
  change(v, "Q1");
  act(() => vi.advanceTimersByTime(150));
  v.rerender(
    <PretableSurface
      {...surface}
      onQueryChange={second}
      viewportHeight={400}
    />,
  );
  act(() => vi.advanceTimersByTime(50));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledExactlyOnceWith({
    ...empty,
    quickFilterText: "Q1",
  });
});

it.each(["fold", "filterable", "recovery"])(
  "retires denied readers before a simultaneous rows and %s update",
  async (kind) => {
    const getText = vi.fn(() => "authorized");
    const config = { ...grant, columns: [{ id: "amount", getText }] } as const;
    const show = (deny: boolean, rejected = false) => (
      <PretableSurface
        {...surface}
        rows={
          rejected
            ? [rows[0]!, rows[0]!]
            : deny
              ? rows.map((row) => ({ ...row, amount: 30 }))
              : rows
        }
        columns={
          deny && kind === "filterable"
            ? ([
                columns[0],
                columns[1],
                { ...columns[2], filterable: false },
              ] as const)
            : columns
        }
        quickFilter={config}
        columnGroups={[
          {
            id: "sales",
            header: "Sales",
            children: ["quarter", "amount"],
            collapsedColumns: ["quarter"],
          },
        ]}
        collapsedColumnGroupIds={deny && kind !== "filterable" ? ["sales"] : []}
      />
    );
    const v = render(show(false));
    submit(v, "authorized");
    await count(v, 5);
    if (kind === "recovery") {
      v.rerender(show(false, true));
      expect(v.queryByRole("gridcell")).toBeNull();
    }
    getText.mockClear();
    v.rerender(show(true));
    expect(getText).not.toHaveBeenCalled();
    expect(v.queryByRole("gridcell")).toBeNull();
    v.rerender(show(false));
    await count(v, 5);
  },
);

it("withholds a new grant until rejected rows are corrected", async () => {
  const getText = vi.fn(
    ({ row }: { row: (typeof rows)[number] }) => row.quarter,
  );
  const onQueryChange = vi.fn();
  const next = {
    ...grant,
    generation: 2,
    columns: [{ id: "quarter", getText }],
  } as const;
  const replacement = rows.map((row) => ({ ...row, id: "new-" + row.id }));
  const query = { ...empty, quickFilterText: "Q2" };
  const show = (input: typeof rows) => (
    <PretableSurface
      {...surface}
      rows={input}
      quickFilter={next}
      query={query}
      onQueryChange={onQueryChange}
    />
  );
  const v = render(
    <PretableSurface
      {...surface}
      query={empty}
      onQueryChange={onQueryChange}
    />,
  );
  await count(v, 5);
  v.rerender(show([replacement[0]!, replacement[0]!]));
  await act(async () => {
    await Promise.resolve();
  });
  expect(getText).not.toHaveBeenCalled();
  expect(v.getByRole("grid")).not.toHaveTextContent("0001");
  v.rerender(show(replacement));
  await count(v, 4);
  expect(
    getText.mock.calls.every(([{ row }]) => row.id.startsWith("new-")),
  ).toBe(true);
  expect(onQueryChange).not.toHaveBeenCalled();
});

it("blocks a sort, typed Clear and ungroup before notification when all granted columns are folded", async () => {
  let seed!: () => void;
  const observe = vi.fn();
  const show = (folded: boolean) => (
    <PretableSurface
      {...surface}
      groupPanel={{ enabled: true }}
      columns={[
        ...columns,
        { id: "verified", type: "boolean", header: "Verified" },
      ]}
      onGridReady={(grid) => {
        seed = () => {
          grid.setQuery({
            ...empty,
            quickFilterText: "$20",
            rowGroups: [{ columnId: "verified" }],
            filters: [{ columnId: "id", operator: "contains", value: "0" }],
          } as never);
        };
      }}
      onQueryChange={observe}
      quickFilter={{ ...grant, columns: [grant.columns[1]] }}
      columnGroups={[
        {
          id: "sales",
          header: "Sales",
          children: ["quarter", "amount"],
          collapsedColumns: ["quarter"],
        },
      ]}
      collapsedColumnGroupIds={folded ? ["sales"] : []}
    />
  );
  const v = render(show(false));
  act(seed);
  await count(v, 3);
  v.rerender(show(true));
  expect(v.container).toHaveTextContent("No filterable columns");
  observe.mockClear();
  fireEvent.click(v.getByRole("columnheader", { name: "Sort Order" }));
  fireEvent.click(v.getByRole("button", { name: "Filter Order" }));
  fireEvent.click(
    within(v.getByRole("dialog", { name: "Filter Order" })).getByText("Clear"),
  );
  fireEvent.click(v.container.querySelector("[data-pretable-chip-remove]")!);
  expect(observe).not.toHaveBeenCalled();
  fireEvent.click(clear(v));
  await count(v, 5);
  expect(observe).toHaveBeenCalledExactlyOnceWith({
    ...empty,
    rowGroups: [{ columnId: "verified" }],
    filters: [{ columnId: "id", operator: "contains", value: "0" }],
  });
});

it.each(["together", "later"])(
  "accepts a grant for a column added after mount (%s)",
  async (when) => {
    const getText = vi.fn(({ row }: { row: (typeof rows)[number] }) =>
      String(row.amount),
    );
    const amountGrant = {
      ...grant,
      columns: [{ id: "amount", getText }],
    } as const;
    const show = (enabled: boolean) => (
      <PretableSurface
        {...surface}
        columns={[columns[0], columns[2]]}
        quickFilter={enabled ? amountGrant : undefined}
      />
    );
    const v = render(
      <PretableSurface
        {...surface}
        columns={[columns[0]]}
        quickFilter={undefined}
      />,
    );
    const grid = v.getByRole("grid");
    if (when === "later") v.rerender(show(false));
    v.rerender(show(true));
    await count(v, 5);
    expect(getText).not.toHaveBeenCalled();
    submit(v, "20");
    await count(v, 3);
    expect(getText).toHaveBeenCalled();
    expect(v.getByRole("grid")).toBe(grid);
  },
);

it.each([true, false])(
  "retires an excluded reader before new aggregates commit (same rows %s)",
  async (sameRows) => {
    const getText = vi.fn(() => "authorized");
    const value = (row: (typeof rows)[number]) => row.amount;
    const amountGrant = {
      ...grant,
      columns: [{ id: "amount", getText }],
    } as const;
    let aggregateIds!: () => readonly string[] | undefined;
    const show = (deny: boolean) => (
      <PretableSurface
        {...surface}
        rows={deny && !sameRows ? rows.map((row) => ({ ...row })) : rows}
        columns={[
          columns[0],
          {
            ...columns[2],
            value,
            filterable: !deny,
            aggregate: deny ? "sum" : undefined,
          },
        ]}
        quickFilter={amountGrant}
        onGridReady={(grid) => {
          aggregateIds = () =>
            grid.rowModel.getState().snapshot.aggregateColumnIds;
        }}
      />
    );
    const v = render(show(false));
    submit(v, "authorized");
    await count(v, 5);
    getText.mockClear();
    v.rerender(show(true));
    expect.soft(getText).not.toHaveBeenCalled();
    await waitFor(() => expect(aggregateIds()).toContain("amount"));
    expect(getText).not.toHaveBeenCalled();
    expect(v.container).toHaveTextContent("No filterable columns");
    expect(v.queryByRole("gridcell")).toBeNull();
    fireEvent.click(clear(v));
    await count(v, 5);
    expect(aggregateIds()).toContain("amount");
    expect(getText).not.toHaveBeenCalled();
  },
);

it("withholds a new controlled reader while a new aggregate column is committing", async () => {
  const input = Array.from({ length: 512 }, (_, i) => ({
    ...rows[i % rows.length]!,
    id: String(i),
  }));
  const host = vi.fn();
  const value = (row: (typeof rows)[number]) => row.amount;
  const getText = vi.fn(({ row }: { row: (typeof rows)[number] }) =>
    String(row.amount),
  );
  const v = render(
    <PretableSurface
      {...surface}
      rows={input}
      columns={[columns[0]]}
      quickFilter={undefined}
      query={empty}
      onQueryChange={host}
    />,
  );
  v.rerender(
    <PretableSurface
      {...surface}
      rows={input}
      columns={[columns[0], { ...columns[2], value, aggregate: "sum" }]}
      quickFilter={{ ...grant, columns: [{ id: "amount", getText }] }}
      query={{ ...empty, quickFilterText: "20" }}
      onQueryChange={host}
    />,
  );
  await count(v, 307, input.length);
  expect(getText).toHaveBeenCalled();
  expect(host).not.toHaveBeenCalled();
});

it.each(["failed", "rebuilding"])(
  "waits for a replacement accessor before restarting a %s reader",
  async (phase) => {
    const input =
      phase === "failed"
        ? rows
        : Array.from({ length: 512 }, (_, i) => ({
            ...rows[i % rows.length]!,
            id: String(i),
          }));
    let failing = phase === "failed";
    const getText = vi.fn(() => {
      if (failing) throw new Error("sensitive");
      return "safe";
    });
    const config = { ...grant, columns: [{ id: "id", getText }] } as const;
    const v = render(<Pretable {...props} rows={input} quickFilter={config} />);
    const grid = v.getByRole("grid");
    submit(v, "safe");
    if (failing) await v.findByRole("button", { name: "Retry" });
    else expect(grid).toHaveAttribute("aria-busy", "true");
    failing = false;
    getText.mockClear();
    v.rerender(
      <Pretable
        {...props}
        rows={input}
        quickFilter={config}
        columns={[
          { ...columns[0], value: (row: (typeof rows)[number]) => row.id },
          columns[1],
          columns[2],
        ]}
      />,
    );
    await count(v, input.length, input.length);
    expect(field(v)).toHaveValue("safe");
    expect(v.getByRole("grid")).toBe(grid);
    expect(getText).toHaveBeenCalledTimes(input.length);
  },
);
