// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useRef, useSyncExternalStore } from "react";
import { afterEach, onTestFinished, expect, it, vi } from "vitest";
import { createRemoteModel } from "@pretable/core";
import { useRemoteNavigation } from "../remote/use-remote-navigation";
import { fixture } from "./remote-fixture";

afterEach(cleanup);

// Separate model delivery from layout publication. The adapter can commit a
// frame later, including a frame in which a previously focused cell remounts.
async function setup(grouped = false, evictParent = false) {
  const { model: original, provider, query, read } = fixture(grouped, 8, 2);
  if (evictParent) original.dispose();
  const model = evictParent
    ? createRemoteModel(provider, {
        blockSize: 1,
        limits: { payloadEntries: 3 },
      })
    : original;
  const budget = evictParent ? model.createViewBudget() : undefined;
  onTestFinished(() => model.dispose());
  await model.setQuery(query);
  const reveal = vi.fn();
  const selectRange = vi.fn(() => true);
  const clearRange = vi.fn();
  const toggle = vi.fn();
  const selectAll = vi.fn();
  function Grid({
    published = true,
    revision = budget?.identityRevision ?? 0,
  }: {
    published?: boolean;
    revision?: number;
  }) {
    const viewportRef = useRef<HTMLDivElement>(null);
    const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);
    const { viewportProps, cellProps, announcement, focused } =
      useRemoteNavigation({
        model,
        snapshot,
        viewportRef,
        reveal,
        selectRange,
        clearRange,
        toggle,
        selectAll,
        columnCount: 2,
        viewportHeight: 108,
        identityRevision: revision,
      });
    return (
      <>
        <div ref={viewportRef} {...viewportProps} data-testid="viewport">
          {published &&
            Array.from(snapshot.loadedEntries(), ({ index }) => (
              <div key={index} data-pretable-remote-index={index}>
                {[0, 1].map((column) => (
                  <div key={column} {...cellProps(index, column)}>
                    {index},{column}
                  </div>
                ))}
              </div>
            ))}
          <button>Retry</button>
        </div>
        <output>{announcement}</output>
        <span data-testid="focused">
          Current {focused && [focused.row, focused.column].join(",")}
        </span>
        <button>Leave</button>
      </>
    );
  }
  const view = render(<Grid />);
  const viewport = screen.getByTestId("viewport");
  const live = screen.getByRole("status");
  function key(key: string, modifiers: KeyboardEventInit = {}) {
    return fireEvent.keyDown(document.activeElement!, { key, ...modifiers });
  }
  const publish = (published: boolean, revision?: number) =>
    view.rerender(<Grid published={published} revision={revision} />);
  const load = (start: number) =>
    act(async () => {
      await model.demandViewport({ start, end: start + 1 });
    });
  const cell = (row: number, column = 0) =>
    screen.getByText([row, column].join(","));
  return {
    model,
    read,
    viewport,
    live,
    key,
    publish,
    load,
    cell,
    reveal,
    selectRange,
    clearRange,
    toggle,
    selectAll,
  };
}

it("parks focus for a missing cell and restores only the latest request after layout publishes", async () => {
  const { viewport, key, live, reveal, cell, publish, load } = await setup();
  viewport.focus();
  key("ArrowDown");
  expect(cell(0)).toHaveFocus();
  key("PageDown");
  expect(viewport).toHaveFocus();
  expect(live).toHaveTextContent(/loading/i);
  key("End", { ctrlKey: true });
  expect(reveal).toHaveBeenLastCalledWith(7);
  await load(3);
  expect(viewport).toHaveFocus();
  publish(false);
  await load(7);
  expect(viewport).toHaveFocus();
  publish(true);
  expect(cell(7, 1)).toHaveFocus();
  expect(live).toBeEmptyDOMElement();
  expect(screen.getByTestId("focused")).toHaveTextContent("7,1");
  publish(false);
  publish(true);
  expect(cell(7, 1)).toHaveFocus();
});

it.each(["Escape", "Tab", "blur", "Refresh", "revocation"])(
  "cancels a pending target on %s",
  async (reason) => {
    const { viewport, key, cell, live, load, model, publish } = await setup();
    fireEvent.click(cell(1));
    key("ArrowDown");
    expect(live).toHaveTextContent(/loading/i);
    const other = screen.getByText("Leave");
    if (reason === "Tab") expect(key("Tab")).toBe(true);
    if (reason === "Escape") key("Escape");
    if (reason === "blur") act(() => other.focus());
    if (reason === "Refresh")
      await act(async () => {
        await model.refresh();
      });
    if (reason === "revocation") publish(true, 1);
    await load(2);
    expect(live).toBeEmptyDOMElement();
    expect(reason === "blur" ? other : viewport).toHaveFocus();
  },
);

it("announces failed requests and leaves Retry activation to its native control", async () => {
  const { key, cell, read, live, viewport, load, toggle } = await setup();
  fireEvent.click(cell(1));
  key("ArrowDown");
  read.mockResolvedValueOnce({ ok: false, error: { code: "timeout" } });
  await load(2);
  expect(live).toHaveTextContent(/retry/i);
  expect(viewport).toHaveFocus();
  const retry = screen.getByText("Retry");
  act(() => retry.focus());
  expect(key("Enter")).toBe(true);
  expect(toggle).not.toHaveBeenCalled();
  expect(retry).toHaveFocus();
});

it.each([true, false])(
  "falls back to the parent when collapsing a child (loaded %s)",
  async (loaded) => {
    const { model, key, cell, live, load, toggle } = await setup(true);
    fireEvent.click(cell(0));
    key("ArrowRight");
    const parent = model.readSlot(0);
    if (parent?.kind !== "loaded" || parent.node.kind !== "group")
      throw new Error("Expected parent");
    const id = parent.node.id;
    expect(model.getSnapshot().displayCount).toBe(10);
    if (loaded) await load(1);
    key("ArrowDown");
    if (loaded) expect(cell(1)).toHaveFocus();
    else expect(live).toHaveTextContent(/loading/i);
    act(() => {
      model.setExpanded(id, false);
    });
    expect(cell(0)).toHaveFocus();
    expect(live).toBeEmptyDOMElement();
    key("Enter");
    expect(model.getSnapshot().displayCount).toBe(10);
    key("ArrowLeft");
    expect(model.getSnapshot().displayCount).toBe(8);
    expect(toggle).not.toHaveBeenCalled();
  },
);

it("extends from the original anchor by keyboard, shift-click and drag, and handles row commands", async () => {
  const { key, cell, selectRange, clearRange, toggle, selectAll } =
    await setup();
  fireEvent.click(cell(0));
  key(" ");
  expect(toggle).toHaveBeenCalledWith(0);
  key("a", { metaKey: true });
  expect(selectAll).toHaveBeenCalledOnce();
  key("ArrowDown", { shiftKey: true });
  key("ArrowRight", { shiftKey: true });
  expect(selectRange).toHaveBeenLastCalledWith(
    { row: 0, column: 0 },
    { row: 1, column: 1 },
  );
  fireEvent.click(cell(0, 1), { shiftKey: true });
  expect(selectRange).toHaveBeenLastCalledWith(
    { row: 0, column: 0 },
    { row: 0, column: 1 },
  );
  fireEvent.mouseDown(cell(1), { button: 0, buttons: 1 });
  fireEvent.mouseEnter(cell(0, 1), { buttons: 1 });
  fireEvent.mouseUp(cell(0, 1));
  expect(selectRange).toHaveBeenLastCalledWith(
    { row: 1, column: 0 },
    { row: 0, column: 1 },
  );
  clearRange.mockClear();
  key("Escape");
  expect(clearRange).toHaveBeenCalledOnce();
});

it("also cancels when data has arrived but the requested cell has not mounted", async () => {
  const { key, cell, publish, load, viewport } = await setup();
  fireEvent.click(cell(1));
  key("ArrowDown");
  publish(false);
  await load(2);
  key("Escape");
  publish(true);
  expect(viewport).toHaveFocus();
});

it("discards a pending ordinal after an unrelated expansion moves its address", async () => {
  const { model, key, viewport, cell, live, load } = await setup(true);
  fireEvent.click(cell(1));
  key("ArrowDown");
  expect(live).toHaveTextContent(/loading/i);
  const group = model.readSlot(0);
  if (group?.kind !== "loaded" || group.node.kind !== "group")
    throw new Error("Expected group");
  const id = group.node.id;
  act(() => {
    model.setExpanded(id, true);
  });
  await load(2);
  expect(live).toBeEmptyDOMElement();
  expect(viewport).toHaveFocus();
});

it("starts a new shift range after access changes", async () => {
  const { cell, selectRange, publish } = await setup();
  fireEvent.click(cell(0));
  publish(true, 1);
  fireEvent.click(cell(1), { shiftKey: true });
  expect(selectRange).toHaveBeenLastCalledWith(
    { row: 1, column: 0 },
    { row: 1, column: 0 },
  );
});

it("retains an authorized sibling by identity when denying a parent removes its children above it", async () => {
  const { model, read, cell, key, load } = await setup(true, true);
  fireEvent.click(cell(0));
  key("ArrowRight");
  for (const index of [1, 2, 3]) await load(index);
  expect(model.readSlot(0)?.kind).not.toBe("loaded");
  const sibling = model.readSlot(3);
  expect(sibling?.kind).toBe("loaded");
  fireEvent.click(cell(3, 1));
  expect(cell(3, 1)).toHaveFocus();
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await load(0);
  expect(model.readSlot(1)).toEqual(sibling);
  expect(cell(1, 1)).toHaveFocus();
  expect(read).toHaveBeenCalledTimes(5);
});
