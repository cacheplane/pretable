import {
  createRemoteModel,
  remoteGroupId,
  type PretableRemoteModelOptions,
  type PretableRemoteViewBudget,
} from "@pretable/core";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useRemoteSelection } from "../remote/use-remote-selection";
import { fixture } from "./remote-fixture";

afterEach(cleanup);

const cell = (row: number, column = 0) => ({ row, column });
async function setup(f = fixture(), options?: PretableRemoteModelOptions) {
  const { provider, query } = f;
  const model = options ? createRemoteModel(provider, options) : f.model;
  if (options) f.model.dispose();
  await model.setQuery(query);
  const budget = model.createViewBudget();
  const hook = renderHook(
    (attached = true) =>
      useRemoteSelection({
        model,
        snapshot: model.getSnapshot(),
        budget: attached ? budget : undefined,
        columnCount: 2,
      }),
    { wrapper: StrictMode, initialProps: true },
  );
  return { ...f, model, budget, ...hook };
}

test("selects only loaded leaves at the time of the command, including those outside the viewport", async () => {
  const { model, result, rerender, unmount } = await setup(
    fixture(false, 6, 2),
  );
  act(() => result.current.selectLoaded(true));
  expect(result.current.selectedIds).toEqual([0, 1]);
  expect(result.current.allLoaded).toBe(true);
  await model.demandViewport({ start: 4, end: 6 });
  rerender(false);
  expect(result.current).toMatchObject({
    loadedCount: 4,
    selectedLoadedCount: 2,
    someLoaded: true,
    allLoaded: false,
  });
  rerender(true);
  act(() => result.current.selectLoaded(true));
  expect(result.current.selectedIds).toEqual([0, 1, 4, 5]);
  unmount();
  expect(model.getDiagnostics().selectedIds).toBe(0);
  model.dispose();
});

test("preserves collapsed IDs while excluding cached descendants and group nodes from header actions", async () => {
  const { model, result, rerender } = await setup(fixture(true, 2));
  const group = (key: number) => remoteGroupId([{ columnId: "amount", key }]);
  expect(result.current.loadedCount).toBe(0);
  model.setExpanded(group(0), true);
  model.setExpanded(group(1), true);
  await model.demandViewport({ start: 0, end: 6 });
  rerender();
  act(() => result.current.selectLoaded(true));
  expect(result.current.selectedIds).toEqual([0, 1, 2, 3]);
  model.setExpanded(group(0), false);
  rerender();
  expect(result.current.loadedCount).toBe(2);
  act(() => result.current.selectLoaded(false));
  expect(result.current.selectedIds).toEqual([0, 1]);
  expect(result.current.selectedLoadedCount).toBe(0);
  act(() => result.current.clear());
  expect(result.current.selectedIds).toEqual([]);
  model.dispose();
});

test("retains ID and rectangle intent through eviction and refuses selection across gaps without fetching", async () => {
  const { model, result, rerender, read } = await setup(fixture(false, 10), {
    blockSize: 2,
    limits: { payloadEntries: 2 },
  });
  act(() => {
    result.current.toggle(0);
    expect(result.current.selectRange(cell(1, 1), cell(0))).toBe(true);
  });
  await model.demandViewport({ start: 8, end: 10 });
  rerender();
  expect(result.current.selectedIds).toEqual([0]);
  expect(result.current.selectedLoadedCount).toBe(0);
  act(() => {
    expect(result.current.selectRange(cell(0), cell(9))).toBe(false);
  });
  expect(result.current.announcement).toMatch(/not loaded/i);
  expect(result.current.range).toEqual({
    startRow: 0,
    endRow: 1,
    startColumn: 0,
    endColumn: 1,
  });
  expect(read).toHaveBeenCalledTimes(2);
  act(() => result.current.clearRange());
  expect(result.current.range).toBeUndefined();
  expect(model.getDiagnostics()).toMatchObject({
    cellRanges: 0,
    selectedIds: 1,
  });
  model.dispose();
});

test("invalidates cell ranges on projection changes even after a batched collapse and expansion", async () => {
  const { model, result, rerender } = await setup(fixture(true, 1));
  const group = remoteGroupId([{ columnId: "amount", key: 0 }]);
  model.setExpanded(group, true);
  await model.demandViewport({ start: 0, end: 3 });
  rerender();
  act(() => {
    result.current.toggle(0);
    expect(result.current.selectRange(cell(1), cell(2))).toBe(true);
  });
  model.setExpanded(group, false);
  model.setExpanded(group, true);
  rerender(false);
  expect(result.current.range).toBeUndefined();
  expect(result.current.announcement).toMatch(/range.*cleared/i);
  expect(result.current.selectedIds).toEqual([0]);
  expect(model.getDiagnostics()).toMatchObject({
    cellRanges: 0,
    selectedIds: 1,
  });
  model.dispose();
});

test("refuses oversized changes atomically and keeps prior selection", async () => {
  const { model, result } = await setup(fixture(), {
    limits: { selectedIds: 2, cellRanges: 0 },
  });
  act(() => result.current.toggle(1));
  act(() => result.current.selectLoaded(true));
  expect(result.current.selectedIds).toEqual([1]);
  expect(result.current.announcement).toMatch(/limit/i);
  act(() => {
    expect(result.current.selectRange(cell(1), cell(1))).toBe(false);
  });
  expect(result.current.announcement).toMatch(/limit/i);
  expect(model.getDiagnostics()).toMatchObject({
    selectedIds: 1,
    cellRanges: 0,
  });
  model.dispose();
});

test("keeps negative zero, positive zero and string IDs distinct", async () => {
  const f = fixture();
  f.read.mockImplementationOnce(async (request) => ({
    ok: true,
    value: {
      ...request,
      siblingCount: 3,
      entries: [-0, 0, "0"].map((id) => ({
        kind: "leaf" as const,
        id,
        row: { amount: 1 },
      })),
    },
  }));
  const { model, result } = await setup(f);
  act(() => result.current.selectLoaded(true));
  expect(result.current.selectedIds).toEqual([-0, 0, "0"]);
  act(() => result.current.toggle(0));
  expect(result.current.isSelected(-0)).toBe(true);
  expect(result.current.isSelected(0)).toBe(false);
  expect(result.current.isSelected("0")).toBe(true);
  model.dispose();
});

test.each(["refresh", "query", "authScope"])(
  "clears on %s start and blocks stale callbacks even if replacement fails",
  async (action) => {
    const { model, query, result, rerender, provider } = await setup();
    act(() => {
      result.current.toggle(0);
      result.current.selectRange(cell(0), cell(1));
    });
    const previous = result.current;
    vi.spyOn(provider, "open").mockResolvedValueOnce({
      ok: false,
      error: { code: "invalid-response" },
    });
    const replacement =
      action === "refresh"
        ? model.refresh()
        : model.setQuery({
            ...query,
            [action === "query" ? "locale" : "authScope"]: "fr",
          });
    rerender(false);
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.range).toBeUndefined();
    expect(result.current.announcement).toMatch(/selection.*cleared/i);
    expect(model.getDiagnostics()).toMatchObject({
      selectedIds: 0,
      cellRanges: 0,
    });
    act(() => {
      previous.toggle(1);
      result.current.selectLoaded(true);
    });
    await replacement;
    rerender();
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.loadedCount).toBe(0);
    model.dispose();
  },
);

test.each(["expired", "unauthorized"] as const)(
  "handles %s without a generation change",
  async (code) => {
    const { model, result, read, rerender } = await setup(fixture(false, 4, 2));
    act(() => result.current.toggle(0));
    read.mockResolvedValueOnce({
      ok: false,
      error: code === "expired" ? { code } : { code, scope: "range" },
    });
    await model.demandViewport({ start: 2, end: 4 });
    rerender(false);
    expect(result.current.selectedIds).toEqual([0]);
    model.dispose();
  },
);

test("a replacement with the same backend token clears IDs even when the stale publication was skipped", async () => {
  const { model, result, rerender } = await setup();
  act(() => result.current.selectLoaded(true));
  await model.refresh();
  rerender();
  expect(result.current.selectedIds).toEqual([]);
  expect(result.current.loadedCount).toBe(3);
  expect(result.current.announcement).toMatch(/selection.*cleared/i);
  model.dispose();
});

test("does not expose selection across owners with equal generations or charge an old layout", async () => {
  const first = fixture();
  const second = fixture();
  await Promise.all([
    first.model.setQuery(first.query),
    second.model.setQuery(second.query),
  ]);
  const initialProps: {
    model: typeof first.model;
    budget?: PretableRemoteViewBudget;
  } = {
    model: first.model,
    budget: first.model.createViewBudget(),
  };
  const { result, rerender } = renderHook(
    ({ model, budget }) =>
      useRemoteSelection({ model, budget, snapshot: model.getSnapshot() }),
    { initialProps },
  );
  act(() => result.current.toggle(0));
  const saved = result.current;
  rerender({ model: second.model });
  expect(result.current.selectedIds).toEqual([]);
  expect(first.model.getDiagnostics().selectedIds).toBe(0);
  act(() => saved.toggle(1));
  rerender({ model: second.model, budget: second.model.createViewBudget() });
  expect(result.current.selectedIds).toEqual([]);
  expect(second.model.getDiagnostics().selectedIds).toBe(0);
  first.model.dispose();
  second.model.dispose();
});

test("rejects an unloaded interior slot between real endpoints and invalid column bounds", async () => {
  const { model, result, read, rerender } = await setup(fixture(false, 5, 1));
  for (const start of [2, 3, 4])
    await model.demandViewport({ start, end: start + 1 });
  rerender();
  act(() => {
    expect(result.current.selectRange(cell(2), cell(4))).toBe(true);
    expect(result.current.selectRange(cell(0), cell(2))).toBe(false);
    expect(result.current.selectRange(cell(2), cell(3, 2))).toBe(false);
  });
  expect(result.current.range).toMatchObject({ startRow: 2, endRow: 4 });
  expect(read).toHaveBeenCalledTimes(4);
  model.dispose();
});

test("charges retained string bytes once per selection command and releases them on clear", async () => {
  const f = fixture(false, 1);
  const id = "long".repeat(256);
  f.read.mockImplementationOnce(async (request) => ({
    ok: true,
    value: {
      ...request,
      siblingCount: 1,
      entries: [{ kind: "leaf", id, row: { amount: 1 } }],
    },
  }));
  const { model, result, budget } = await setup(f);
  const cost = vi.spyOn(budget, "setSelection");
  const baseline = model.getDiagnostics().metadataBytes;
  act(() => result.current.toggle(id));
  expect(model.getDiagnostics().metadataBytes).toBeGreaterThanOrEqual(
    baseline + 2 * id.length,
  );
  expect(cost).toHaveBeenCalledTimes(1);
  act(() => result.current.clear());
  expect(model.getDiagnostics().metadataBytes).toBe(baseline);
  model.dispose();
});

test("a range denial purges uncertain evicted IDs while retaining independently readable rows", async () => {
  const { model, result, read, rerender } = await setup(fixture(false, 4, 1), {
    blockSize: 1,
    limits: { payloadEntries: 1 },
  });
  act(() => result.current.toggle(0));
  await model.demandViewport({ start: 1, end: 2 });
  rerender();
  act(() => {
    result.current.toggle(1);
    result.current.selectRange(cell(1), cell(1));
  });
  expect(result.current.selectedIds).toEqual([0, 1]);
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await model.demandViewport({ start: 2, end: 3 });
  rerender(false);
  expect(result.current.selectedIds).toEqual([1]);
  expect(result.current.range).toBeUndefined();
  expect(model.getDiagnostics()).toMatchObject({
    selectedIds: 1,
    cellRanges: 0,
  });
  expect(read).toHaveBeenCalledTimes(3);
  model.dispose();
});

test("drops authorized IDs if another view claimed their released selection capacity during denial", async () => {
  const { model, result, read, rerender } = await setup(fixture(false, 4, 2), {
    blockSize: 2,
    limits: { selectedIds: 1 },
  });
  const competitor = model.createViewBudget();
  act(() => result.current.toggle(0));
  expect(result.current.selectedIds).toEqual([0]);
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await model.demandViewport({ start: 2, end: 4 });
  expect(competitor.setSelection(1, 0, 96)).toBe(true);
  rerender();
  competitor.dispose();
  expect(model.getDiagnostics().selectedIds).toBe(0);
  expect(result.current.selectedIds).toEqual([]);
  expect(result.current.announcement).toMatch(/selection limit/i);
  rerender();
  expect(result.current.selectedIds).toEqual([]);
  act(() => result.current.toggle(0));
  expect(model.getDiagnostics().selectedIds).toBe(1);
  model.dispose();
});
