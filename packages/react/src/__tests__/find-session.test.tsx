import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ROW_SELECT_COLUMN_ID } from "../constants";
import type { PretableFind } from "../find/source";
import { useFind, type FindRequest } from "../find/use-find";
import { compileValueFormatters } from "../value-formatting";

const rows = ["a", "b", "c"].map((id) => ({ id, amount: 20 }));
type Row = (typeof rows)[number];
const display = { id: "amount", source: "display" } as const;

function fixture(input = rows) {
  const read = vi.fn((row: Row) => row.amount);
  const denied = vi.fn((row: Row) => row.id);
  const helper = createColumnHelper<Row>();
  const amount = helper.accessor("amount", read, { type: "number" });
  const id = helper.accessor("id", denied, { type: "text" });
  const model = createLocalRowModel({
    columns: [amount, id] as const,
    rows: input,
  });
  const schema = [
    {
      id: "amount",
      accessor: read,
      value: read,
      numberFormat: { style: "currency", currency: "USD" },
    },
    { id: "id", accessor: denied, value: denied },
  ] as const;
  const request: FindRequest<Row, string> = {
    model,
    snapshot: model.getState().snapshot,
    grant: { coverage: "complete", generation: 1, columns: [display] },
    schema,
    columns: schema,
    phase: "ready",
    locale: "en-US",
    valueFormatters: compileValueFormatters(schema, "en-US"),
  };
  denied.mockClear();
  read.mockClear();
  return { request, model, read, denied };
}
function mount(request?: FindRequest<Row, string>) {
  return renderHook((props: typeof request) => useFind(props), {
    initialProps: request,
    wrapper: StrictMode,
  });
}
function search(
  { result }: Pick<ReturnType<typeof mount>, "result">,
  query = "$20",
) {
  act(() => result.current.open());
  act(() => result.current.setQuery(query));
}
function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MessageChannel", undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps disabled, closed, empty and composing sessions inert, then scans the latest input once", () => {
  const { request, read, denied, model } = fixture();
  const watch = vi.spyOn(model, "ɵsubscribeColumnSources");
  const view = mount();
  search(view);
  expect(view.result.current.isOpen).toBe(false);
  view.rerender(request);
  tick(500);
  act(() => view.result.current.open());
  tick(500);
  expect(watch).not.toHaveBeenCalled();
  act(() => view.result.current.setComposing(true));
  act(() => view.result.current.setQuery("2"));
  tick(500);
  act(() => view.result.current.setComposing(false));
  tick(100);
  act(() => view.result.current.setQuery("$20"));
  tick(119);
  expect(read).not.toHaveBeenCalled();
  tick(10);
  expect(view.result.current).toMatchObject({
    status: "ready",
    total: 3,
    current: { rowId: "a", ordinal: 1 },
    reveal: { rowId: "a" },
    announcement: null,
  });
  expect(
    view.result.current.decorate(rows[0]!, "a", "amount", "$20.00"),
  ).toEqual({
    current: true,
    spans: [{ start: 0, end: 3 }],
  });
  expect(view.result.current.decorate(rows[0]!, "a", "id", "$20")).toBeNull();
  view.rerender({ ...request, columns: [...request.columns] });
  act(() => view.result.current.manualScroll());
  tick(500);
  expect(read).toHaveBeenCalledTimes(3);
  expect(denied).not.toHaveBeenCalled();
  expect(view.result.current.announcement).toEqual({
    kind: "match",
    ordinal: 1,
    total: 3,
    row: 1,
    columnId: "amount",
    wrapped: null,
  });
  act(() => view.result.current.setQuery("absent"));
  expect(view.result.current).toMatchObject({
    current: null,
    total: null,
    reveal: null,
    announcement: null,
  });
  tick(130);
  expect(view.result.current.total).toBe(0);
  tick(300);
  expect(view.result.current.announcement).toEqual({ kind: "empty" });
  act(() => view.result.current.setQuery(""));
  expect(view.result.current).toMatchObject({
    status: "idle",
    current: null,
    announcement: null,
  });
});

it("publishes the first verified hit, queues the latest direction and coalesces wrap speech", () => {
  const { request } = fixture();
  const view = mount(request);
  search(view);
  act(() => view.result.current.step(1));
  act(() => view.result.current.step(-1));
  tick(120);
  expect(view.result.current).toMatchObject({
    status: "first",
    total: null,
    reveal: { rowId: "a" },
  });
  tick(10);
  expect(view.result.current).toMatchObject({
    total: 3,
    reveal: { rowId: "c" },
    current: { ordinal: 3 },
  });
  tick(200);
  act(() => view.result.current.step(1));
  tick(10);
  expect(view.result.current.current?.rowId).toBe("a");
  tick(200);
  expect(view.result.current.announcement).toBeNull();
  tick(100);
  expect(view.result.current.announcement).toMatchObject({
    ordinal: 1,
    wrapped: 1,
  });
  act(() => view.result.current.step(-1));
  tick(10);
  tick(300);
  expect(view.result.current.announcement).toMatchObject({
    ordinal: 3,
    wrapped: -1,
  });
});

it("uses only a safe custom provider and respects manual scroll until an explicit step", () => {
  const { request, read } = fixture();
  const getText = vi.fn(({ rowId }: { rowId: string }) =>
    rowId === "b" ? null : "masked",
  );
  const view = mount({
    ...request,
    customBody: true,
    grant: { ...request.grant, columns: [{ id: "amount", getText }] },
  });
  search(view, "mask");
  act(() => view.result.current.manualScroll());
  tick(130);
  expect(view.result.current).toMatchObject({ total: 2, reveal: null });
  for (let i = 0; i < 3; i++) {
    expect(
      view.result.current.decorate(rows[0]!, "a", "amount", "secret"),
    ).toEqual({ current: true, spans: null });
  }
  expect(getText).toHaveBeenCalledTimes(4);
  expect(getText).toHaveBeenCalledWith({
    row: rows[0],
    rowId: "a",
    columnId: "amount",
  });
  act(() => view.result.current.step(1));
  tick(10);
  expect(view.result.current.reveal?.rowId).toBe("c");
  expect(read).not.toHaveBeenCalled();
});

it.each([
  { coverage: "partial" },
  { generation: -1 },
  { generation: 1.5 },
  { generation: Number.MAX_SAFE_INTEGER + 1 },
  { columns: [display, display] },
  { columns: [display, { ...display, id: "missing" }] },
  { columns: [display, { ...display, id: ROW_SELECT_COLUMN_ID }] },
  { columns: [{ ...display, getText: () => "bad" }] },
  { columns: [{ id: "amount" }] },
])("rejects invalid grants before reading any cells %j", (override) => {
  const { request, read } = fixture();
  const view = mount({
    ...request,
    grant: { ...request.grant, ...override } as PretableFind<Row, string>,
  });
  search(view);
  tick(500);
  expect(view.result.current.status).toBe("unavailable");
  expect(read).not.toHaveBeenCalled();
});

it("fails closed on rejected writes, custom paint and mismatched readers, and distinguishes hidden grants", () => {
  const { request, read } = fixture();
  const shadow = vi.fn(() => 99);
  const view = mount({ ...request, phase: "unavailable" });
  search(view);
  expect(view.result.current.status).toBe("unavailable");
  for (const change of [
    { customBody: true },
    { schema: [{ ...request.schema[0]!, render: () => "masked" }] },
    { schema: [{ ...request.schema[0]!, value: shadow }] },
    { columns: [{ ...request.columns[0]!, value: shadow }] },
  ]) {
    view.rerender({ ...request, ...change });
    tick(500);
    expect(view.result.current.status).toBe("unavailable");
  }
  view.rerender({ ...request, columns: [] });
  tick(500);
  expect(view.result.current.status).toBe("no-columns");
  expect(read).not.toHaveBeenCalled();
  expect(shadow).not.toHaveBeenCalled();
});

it.each([
  () => {
    throw new Error("private");
  },
  () => 42,
])("erases even an early hit when a provider fails", (bad) => {
  const { request } = fixture();
  const getText = vi
    .fn(() => bad() as unknown as string)
    .mockReturnValueOnce("ok");
  const view = mount({
    ...request,
    grant: { ...request.grant, columns: [{ id: "amount", getText }] },
  });
  search(view, "ok");
  tick(120);
  expect(view.result.current.status).toBe("first");
  tick(500);
  expect(view.result.current).toMatchObject({
    status: "unavailable",
    current: null,
    total: null,
    reveal: null,
    announcement: null,
  });
});

it("rechecks revisions and column order without revealing and retains the preferred address", () => {
  const { request, model } = fixture();
  const view = mount(request);
  search(view);
  tick(130);
  act(() => view.result.current.step(1));
  tick(10);
  act(() => {
    model.setRows([rows[1]!, rows[2]!]);
  });
  const next = { ...request, snapshot: model.getState().snapshot };
  view.rerender({ ...next, phase: "rebuilding" });
  expect(view.result.current).toMatchObject({
    query: "$20",
    current: null,
    reveal: null,
  });
  view.rerender(next);
  tick(500);
  expect(view.result.current).toMatchObject({
    total: 2,
    current: { rowId: "b", ordinal: 1 },
    reveal: null,
  });
  view.rerender({ ...next, columns: [...next.columns].reverse() });
  expect(view.result.current.total).toBeNull();
  tick(130);
  expect(view.result.current).toMatchObject({ total: 2, reveal: null });
});

it("retires same-revision reader changes immediately even on shared models", () => {
  const { request, model, read } = fixture();
  const first = mount(request);
  const second = mount(request);
  search(first);
  search(second, "99");
  tick(130);
  expect(first.result.current.total).toBe(3);
  expect(second.result.current.total).toBe(0);
  const shadow = vi.fn(() => 99);
  const [amount, id] = model.getColumns();
  act(() => {
    model.setDerivations([{ ...amount, accessor: shadow }, id]);
  });
  expect(model.getState().snapshot).toBe(request.snapshot);
  expect(first.result.current.current).toBeNull();
  tick(500);
  expect(first.result.current.status).toBe("unavailable");
  expect(second.result.current.announcement).toBeNull();
  expect(shadow).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(6);
});

it("expires on access, model or eligibility change and cancels pending work on dismissal and disposal", () => {
  const { request, read } = fixture();
  const view = mount(request);
  for (const next of [
    { ...request, grant: { ...request.grant, generation: 2 } },
    { ...request, grant: { ...request.grant, columns: [] } },
    fixture().request,
    undefined,
  ]) {
    search(view);
    tick(120);
    view.rerender(next);
    expect(view.result.current).toMatchObject({
      isOpen: false,
      query: "",
      current: null,
      reveal: null,
      announcement: null,
    });
    view.rerender(request);
  }
  search(view);
  act(() => view.result.current.dismiss());
  search(view);
  view.unmount();
  tick(500);
  expect(read).toHaveBeenCalledTimes(4);
});

it("retires custom paint before any read during a revoking render", () => {
  const { request } = fixture();
  const getText = vi.fn(() => "masked");
  const initial = {
    ...request,
    grant: { ...request.grant, columns: [{ id: "amount", getText }] },
  };
  const view = renderHook(
    ({ generation, index }) => {
      const find = useFind({
        ...initial,
        grant: { ...initial.grant, generation },
      });
      const row = rows[index]!;
      find.decorate(row, row.id, "amount", "");
      return find;
    },
    { initialProps: { generation: 1, index: 0 } },
  );
  search(view, "mask");
  tick(130);
  expect(view.result.current.total).toBe(3);
  getText.mockClear();
  view.rerender({ generation: 2, index: 1 });
  expect(getText).not.toHaveBeenCalled();
});

it("discards all output on a provider error while scrolling without a new scan", () => {
  const { request } = fixture();
  const getText = vi.fn(() => "masked");
  const grant = { ...request.grant, columns: [{ id: "amount", getText }] };
  const view = renderHook(
    (index: number) => {
      const find = useFind({ ...request, grant });
      const row = rows[index]!;
      find.decorate(row, row.id, "amount", "");
      return find;
    },
    { initialProps: 0 },
  );
  search(view, "mask");
  tick(130);
  tick(300);
  expect(view.result.current.total).toBe(3);
  getText.mockImplementation(() => {
    throw Error("private");
  });
  view.rerender(1);
  expect(view.result.current).toMatchObject({
    status: "unavailable",
    total: null,
    current: null,
    reveal: null,
    announcement: null,
  });
});

it("applies rapid ready steps relative to the last requested ordinal", () => {
  const view = mount(fixture().request);
  search(view);
  tick(130);
  act(() => {
    view.result.current.step(1);
    view.result.current.step(1);
  });
  tick(10);
  expect(view.result.current.current?.ordinal).toBe(3);
});

it("shows progress only after 150ms of work and retires a pending channel callback", () => {
  const close = vi.fn();
  const port1 = { onmessage: () => {}, close };
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port1;
      port2 = { postMessage: vi.fn(), close };
    },
  );
  const { request, read } = fixture(
    Array.from({ length: 10000 }, (_, i) => ({ id: String(i), amount: 1 })),
  );
  const view = mount(request);
  search(view);
  tick(269);
  expect(view.result.current.status).toBe("waiting");
  expect(read.mock.calls.length).toBeLessThan(10000);
  tick(1);
  expect(view.result.current.status).toBe("searching");
  act(() => view.result.current.dismiss());
  expect(close).toHaveBeenCalledTimes(2);
  read.mockClear();
  act(() => port1.onmessage());
  expect(read).not.toHaveBeenCalled();
});

it("keeps a preferred address on same-revision changes to ungranted readers", () => {
  const { request, model } = fixture();
  const view = mount(request);
  search(view);
  tick(130);
  act(() => view.result.current.step(1));
  tick(5);
  const [amount, id] = model.getColumns();
  act(() => {
    model.setDerivations([amount, { ...id, accessor: () => "" }]);
  });
  tick(130);
  expect(view.result.current).toMatchObject({
    current: { rowId: "b", ordinal: 2 },
    reveal: null,
  });
});

it("expires on replacement with an ambiguous grant even if the supplied provider is undefined", () => {
  const { request } = fixture();
  const view = mount(request);
  search(view);
  tick(130);
  view.rerender({
    ...request,
    grant: { ...request.grant, columns: [{ ...display, getText: undefined }] },
  });
  expect(view.result.current.isOpen).toBe(false);
});

it("shows long rechecks and applies their pending step relative to the first result", () => {
  const { request } = fixture();
  const view = mount(request);
  search(view);
  tick(130);
  act(() => view.result.current.step(1));
  tick(5);
  expect(view.result.current.current?.ordinal).toBe(2);
  const port1 = { onmessage: () => {}, close: vi.fn() };
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port1;
      port2 = { postMessage: vi.fn(), close: vi.fn() };
    },
  );
  view.rerender({ ...request, locale: "en-CA" });
  act(() => view.result.current.step(-1));
  tick(160);
  expect(view.result.current.status).toBe("searching");
  act(() => port1.onmessage());
  act(() => port1.onmessage());
  expect(view.result.current.current?.ordinal).toBe(3);
});

it("keeps a manual scroll after a queued step until a new navigation request", () => {
  const view = mount(fixture().request);
  search(view);
  act(() => {
    view.result.current.step(1);
    view.result.current.manualScroll();
  });
  tick(130);
  expect(view.result.current.current?.ordinal).toBe(2);
  expect(view.result.current.reveal).toBeNull();
  act(() => view.result.current.step(1));
  tick(10);
  expect(view.result.current.reveal?.ordinal).toBe(3);
});

it("rechecks metadata consumed by a stable formatter while ignoring changes to layout", () => {
  const { request, read } = fixture();
  const format = ({
    column,
    value,
  }: {
    column: { header?: string };
    value: unknown;
  }) => String(column.header) + String(value);
  const input = (header: string, widthPx: number) => {
    const schema = [{ ...request.schema[0]!, header, widthPx, format }];
    return { ...request, schema, columns: schema };
  };
  const view = mount(input("USD", 100));
  search(view, "USD20");
  tick(130);
  expect(view.result.current.total).toBe(3);
  view.rerender(input("USD", 150));
  tick(130);
  expect(read).toHaveBeenCalledTimes(3);
  view.rerender(input("EUR", 150));
  expect(view.result.current.total).toBeNull();
  tick(130);
  expect(view.result.current.total).toBe(0);
});
