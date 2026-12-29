import "@testing-library/jest-dom/vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { PretableSurface } from "../pretable-surface";
import { measureRenderedRowHeight } from "../row-height";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "elementFromPoint");
});

const rows = Array.from({ length: 20 }, (_, index) => ({
  id: index + 1,
  priority: index === 1 || index === 3 ? "High" : "Normal",
}));
const column = createColumnHelper<(typeof rows)[number]>();
const grant = {
  columnIds: ["priority"],
  coverage: "complete",
  generation: 1,
  fillDown: true,
  fillHandle: true,
} as const;
function selected(endRowId: number) {
  return {
    anchor: { rowId: 2, columnId: "priority" as const },
    ranges: [
      {
        startRowId: 2,
        endRowId,
        startColumnId: "priority" as const,
        endColumnId: "priority" as const,
      },
    ],
  };
}
const target = () =>
  document.querySelector<HTMLElement>("[data-pretable-fill-handle]");
const preview = () => document.querySelectorAll("[data-pretable-fill-preview]");
const pointer = {
  pointerType: "mouse",
  pointerId: 7,
  isPrimary: true,
  button: 0,
  buttons: 1,
  clientX: 115,
  clientY: 91,
};
const press = () => fireEvent.pointerDown(target()!, pointer);
const move = (clientY: number) =>
  fireEvent.pointerMove(window, { ...pointer, clientY });
const release = (clientY: number, pointerId = 7) =>
  fireEvent.pointerUp(window, { ...pointer, buttons: 0, clientY, pointerId });

function mount(
  control: "accept" | "ignore" | "uncontrolled" = "uncontrolled",
  enabled = true,
  data = rows,
  startIndex = 1,
) {
  const validate = vi.fn(() => true as const);
  const model = createLocalRowModel({
    rows: data,
    columns: [
      column.accessor("priority", { type: "text", editable: true, validate }),
    ] as const,
  });
  const history = createModelHistory(model, {
    owner: "local",
    policy: "allow-all",
  });
  const publish = vi.fn();
  const activate = vi.fn();
  // Only geometry and native hit testing are absent in jsdom. Keep the
  // rendered row window, focus, history and selection paths intact.
  const row = (i: number) =>
    document.querySelector<HTMLElement>(`[data-pretable-row-index="${i}"]`);
  const cell = (i: number) =>
    row(i)?.querySelector<HTMLElement>("[data-pretable-cell]");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.hasAttribute("data-pretable-scroll-viewport"))
        return new DOMRect(0, 0, 400, 720);
      const index = this.closest<HTMLElement>("[data-pretable-row-index]")
        ?.dataset.pretableRowIndex;
      return index == null
        ? new DOMRect(0, 0, 400, 32)
        : new DOMRect(0, 36 + Number(index) * 32, 120, 32);
    },
  );
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: (_x: number, y: number) => cell(Math.floor((y - 36) / 32)) ?? null,
  });
  function Host({
    generation,
    handle,
  }: {
    generation: number;
    handle: boolean;
  }) {
    const [selection, setSelection] = useState(selected(2));
    return (
      <PretableSurface
        ariaLabel="Orders"
        toolPanel={false}
        viewportHeight={720}
        model={model}
        history={history}
        state={control === "uncontrolled" ? undefined : { selection }}
        rangeEdit={{ ...grant, generation, fillHandle: handle }}
        onSelectionChange={(next) => {
          publish(next);
          if (control === "accept")
            setSelection(selected(next.ranges[0]!.endRowId as number));
        }}
        onRowActivate={activate}
        getBodyCellProps={() => ({ "aria-describedby": "host-help" })}
      />
    );
  }
  const app = (generation = 1, handle = true) => (
    <StrictMode>
      <Host generation={generation} handle={handle} />
    </StrictMode>
  );
  const view = render(app(1, enabled));
  const source = cell(startIndex)!;
  fireEvent.click(source);
  publish.mockClear();
  activate.mockClear();
  return {
    ...view,
    app,
    cell,
    source,
    history,
    model,
    publish,
    activate,
    validate,
  };
}

test("requires opt-in, DOM focus and an unobstructed fully visible source", () => {
  const { source, rerender, app } = mount("uncontrolled", false);
  expect(target()).toBeNull();
  rerender(app());
  expect(target()).toBeInTheDocument();
  expect(source).toContainElement(target());
  expect(source.textContent).toBe("High");
  expect(source.getAttribute("aria-describedby")?.split(" ")).toContain(
    "host-help",
  );
  expect(source).toHaveAccessibleDescription(
    /select a range and choose Fill Down/,
  );
  expect(target()).toHaveAttribute("title", "Drag down to fill");
  act(() => source.blur());
  expect(source).toHaveAttribute("aria-describedby", "host-help");
  expect(target()).toBeNull();
  act(() => source.focus());
  expect(target()).toBeInTheDocument();
  fireEvent.compositionStart(source);
  expect(target()).toBeNull();
  fireEvent.compositionEnd(source);
  expect(target()).toBeInTheDocument();
  const control = source.appendChild(document.createElement("button"));
  rerender(app());
  expect(target()).toBeNull();
  control.remove();
  vi.spyOn(source, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 12, 120, 32),
  );
  rerender(app());
  expect(target()).toBeNull();
});

test.each(["uncontrolled", "accept"] as const)(
  "keeps the %s preview private, drops the final row, confirms once and undoes",
  async (owner) => {
    const { source, publish, activate, validate, history, model } =
      mount(owner);
    press();
    move(94);
    expect(preview()).toHaveLength(0);
    move(125);
    await screen.findByText("1 destination");
    expect(preview()).toHaveLength(1);
    expect(source).toHaveFocus();
    expect(publish).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(history.getSnapshot().pending).toBeUndefined();
    release(153, 8);
    expect(preview()).toHaveLength(1);
    move(153);
    release(175);
    expect(preview()).toHaveLength(0);
    expect(publish).toHaveBeenCalledExactlyOnceWith(selected(5));
    const confirm = await screen.findByRole("button", { name: "Fill 2 cells" });
    expect(screen.getByRole("heading", { name: "Fill Down" })).toHaveFocus();
    expect(activate).not.toHaveBeenCalled();
    expect(history.getSnapshot().undoCount).toBe(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(history.getSnapshot().undoCount).toBe(1));
    expect(model.getState().snapshot.dataRowAt(4)?.row.priority).toBe("High");
    await act(async () => {
      await history.undo();
    });
    expect(model.getState().snapshot.dataRowAt(4)?.row.priority).toBe("Normal");
  },
);

test.each([
  "escape",
  "blur",
  "pointercancel",
  "lost button",
  "second contact",
  "external focus",
  "source blurred",
  "outside",
  "source",
  "revoke",
  "unmount",
] as const)(
  "retires the preview on %s and ignores late releases",
  async (reason) => {
    const { source, publish, validate, history, rerender, app, unmount } =
      mount();
    press();
    move(175);
    await screen.findByText("3 destinations");
    switch (reason) {
      case "escape":
        fireEvent.keyDown(source, { key: "Escape" });
        break;
      case "blur":
        fireEvent.blur(window);
        break;
      case "pointercancel":
        fireEvent.pointerCancel(window, pointer);
        break;
      case "lost button":
        fireEvent.pointerMove(window, { ...pointer, buttons: 0 });
        break;
      case "second contact":
        fireEvent.pointerDown(window, { ...pointer, pointerId: 8 });
        break;
      case "external focus":
        act(() => screen.getByRole("button", { name: "Fill Down" }).focus());
        break;
      case "source blurred":
        act(() => source.blur());
        await waitFor(() => expect(preview()).toHaveLength(0));
        break;
      case "outside":
        release(0);
        break;
      case "source":
        release(80);
        break;
      case "revoke":
        rerender(app(2));
        break;
      case "unmount":
        unmount();
        break;
    }
    expect(preview()).toHaveLength(0);
    expect(screen.queryByText("3 destinations")).toBeNull();
    release(175);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(publish).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
  },
);

test("consumes only generated clicks and lets a fresh press activate another row", () => {
  const { source, cell, activate, publish } = mount();
  press();
  release(93);
  fireEvent.click(target()!, { detail: 1 });
  fireEvent.doubleClick(target()!);
  expect(source).toHaveFocus();
  expect(activate).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  const next = cell(2)!;
  fireEvent.pointerDown(next, pointer);
  fireEvent.pointerUp(next, pointer);
  fireEvent.click(next, { detail: 1 });
  expect(activate).toHaveBeenCalledOnce();
});

test("rejects excess, allows backtracking and respects controlled refusal", async () => {
  const { publish } = mount("ignore");
  press();
  move(592);
  await screen.findByText("Up to 15 destinations. Drag back to shorten.");
  release(592);
  expect(publish).not.toHaveBeenCalled();
  press();
  move(592);
  move(560);
  await screen.findByText("15 destinations");
  release(560);
  expect(publish).toHaveBeenCalledExactlyOnceWith(selected(17));
  expect(
    screen.getByText("Select the range and choose Fill Down."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the downward threshold is inclusive at four CSS px, even on a quick pen release", async () => {
  const { publish } = mount();
  const pen = { ...pointer, pointerType: "pen", clientY: 98 };
  fireEvent.pointerDown(target()!, pen);
  fireEvent.pointerUp(window, { ...pen, clientY: 101, buttons: 0 });
  expect(publish).not.toHaveBeenCalled();
  fireEvent.pointerDown(target()!, pen);
  fireEvent.pointerUp(window, { ...pen, clientY: 102, buttons: 0 });
  expect(publish).toHaveBeenCalledExactlyOnceWith(selected(3));
  await screen.findByRole("button", { name: "Fill 1 cell" });
});

test("allows touch input and requires a fine pointer to bring the handle back", () => {
  const { source } = mount();
  expect(
    fireEvent.pointerDown(target()!, { ...pointer, pointerType: "touch" }),
  ).toBe(true);
  fireEvent.pointerUp(source, { ...pointer, pointerType: "touch", buttons: 0 });
  expect(target()).toBeNull();
  expect(source).toHaveAttribute("aria-describedby", "host-help");
  fireEvent.pointerMove(source, { ...pointer, buttons: 0 });
  expect(target()).toBeInTheDocument();
  expect(source).toHaveAccessibleDescription(/select a range/);
});

test("hides the handle on touch-only devices even after keyboard focus", () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { source } = mount();
  expect(source).toHaveFocus();
  expect(target()).toBeNull();
});

test("leaves another grid and its cells out of the drop", () => {
  const { publish } = mount();
  const foreign = screen.getByRole("grid").cloneNode(true) as HTMLElement;
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: () =>
      foreign.querySelector(
        '[data-pretable-row-index="4"] [data-pretable-cell]',
      ),
  });
  press();
  release(175);
  expect(publish).not.toHaveBeenCalled();
  expect(
    screen.getByText("Drag to a data row below the source."),
  ).toBeInTheDocument();
});

test.each(["touch", "pen"] as const)(
  "a second %s in this grid cancels without starting a selection or a new fill",
  async (pointerType) => {
    const { cell, source, publish, activate } = mount();
    press();
    move(175);
    await screen.findByText("3 destinations");
    const contact = { ...pointer, pointerId: 8, pointerType };
    const next = cell(4)!;
    const down = pointerType === "touch" ? next : target()!;
    fireEvent.pointerDown(down, contact);
    expect(preview()).toHaveLength(0);
    fireEvent.pointerUp(next, { ...contact, clientY: 175, buttons: 0 });
    const click = (element: HTMLElement, pointerId: number) =>
      fireEvent(
        element,
        new PointerEvent("click", {
          pointerId,
          detail: 1,
          bubbles: true,
          cancelable: true,
        }),
      );
    click(next, 8);
    release(175);
    click(source, 7);
    expect(source).toHaveFocus();
    expect(publish).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.pointerDown(next, contact);
    fireEvent.pointerUp(next, { ...contact, buttons: 0 });
    click(next, 8);
    expect(activate).toHaveBeenCalledOnce();
  },
);

test("a second contact outside this grid still reaches its target", () => {
  const { publish } = mount();
  const external = vi.fn();
  render(<button onPointerDown={external}>Other</button>);
  press();
  fireEvent.pointerDown(screen.getByText("Other"), {
    ...pointer,
    pointerId: 9,
  });
  release(175);
  expect(external).toHaveBeenCalledOnce();
  expect(publish).not.toHaveBeenCalled();
});

test("a whole-table endpoint gives the same reason before and after release", async () => {
  const { publish, source } = mount("uncontrolled", true, rows.slice(0, 3), 0);
  expect(source).toHaveFocus();
  expect(source).toHaveAttribute("aria-selected", "true");
  fireEvent.pointerDown(target()!, { ...pointer, clientY: 64 });
  move(115);
  const reason = "The range covers the entire table. Drag back to shorten.";
  await screen.findByText(reason);
  expect(preview()).toHaveLength(0);
  release(115);
  expect(
    document.querySelector("[data-pretable-live-region]"),
  ).toHaveTextContent(reason);
  expect(publish).not.toHaveBeenCalled();
  fireEvent.pointerDown(target()!, { ...pointer, clientY: 64 });
  release(85);
  await screen.findByRole("button", { name: "Fill 1 cell" });
});

test("acceptance cannot steal DOM focus moved by the host callback", () => {
  const { publish, history } = mount("accept");
  render(<input aria-label="Other" />);
  const input = screen.getByRole("textbox");
  publish.mockImplementation(() => input.focus());
  press();
  release(175);
  expect(publish).toHaveBeenCalledExactlyOnceWith(selected(5));
  expect(input).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(history.getSnapshot().pending).toBeUndefined();
});

test("declining an offscreen drop reveals the untouched original source", () => {
  const { publish } = mount("ignore");
  const grid = screen.getByRole("grid");
  press();
  grid.scrollTop = 190;
  act(() => grid.focus());
  release(175);
  expect(publish).toHaveBeenCalledExactlyOnceWith(selected(5));
  expect(grid.scrollTop).toBeLessThan(190);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a count too tall for the visible endpoint cannot cover the previous row", async () => {
  const { cell } = mount();
  const grid = screen.getByRole("grid");
  const label = document.querySelector<HTMLElement>(
    "[data-pretable-fill-feedback]",
  )!;
  Object.defineProperties(label, {
    offsetWidth: { value: 98 },
    offsetHeight: { value: 26 },
  });
  // Only 14 px of the destination are visible. The midpoint of the 26 px
  // label fits on that row even though its top would overlap row 3.
  const rect = vi.fn(() => new DOMRect(0, 0, 400, 146));
  Object.defineProperty(grid, "getBoundingClientRect", { value: rect });
  const endpoint = cell(3)!;
  const row = endpoint.parentElement!;
  Object.defineProperty(row, "getBoundingClientRect", {
    value: () => new DOMRect(0, 132, 400, 32),
  });
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: (x: number, y: number) =>
      y < 132 ? cell(2) : x < 120 ? endpoint : row,
  });
  press();
  move(139);
  await screen.findByText("2 destinations");
  expect(label).toHaveAttribute("data-pretable-fill-status");
  rect.mockReturnValue(new DOMRect(0, 0, 400, 180));
  move(148);
  await waitFor(() =>
    expect(label).not.toHaveAttribute("data-pretable-fill-status"),
  );
  fireEvent.pointerCancel(window, pointer);
});

test("remeasuring the visible fill handle preserves intrinsic row height", () => {
  const { source } = mount();
  const square = target()!;
  expect(square.hidden).toBe(false);

  source.style.paddingTop = source.style.paddingBottom = "8px";
  const create = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = create();
    // Model a 16 px text line and a 24 px absolute target. Let the DOM
    // range itself determine which nodes are part of the measurement.
    range.getBoundingClientRect = () =>
      new DOMRect(0, 0, 120, range.intersectsNode(square) ? 24 : 16);
    return range;
  });
  const row = source.parentElement!;
  row.style.borderWidth = "0px";
  source.style.borderWidth = "0px";
  expect(measureRenderedRowHeight(row, 20)).toBe(32);
  expect(measureRenderedRowHeight(row, 20)).toBe(32);
});

function zoomedGrid(headerBottom = 14) {
  const { cell } = mount();
  const grid = screen.getByRole("grid");
  const label = document.querySelector<HTMLElement>(
    "[data-pretable-fill-feedback]",
  )!;
  const bar = label.parentElement!;
  const pair = bar.querySelector("[data-pretable-range-pair]")!;
  const first = cell(0)!;
  const bounds = (element: Element, top: number, height: number) =>
    Object.defineProperty(element, "getBoundingClientRect", {
      value: () => new DOMRect(0, top, 120, height),
    });
  bounds(bar, -80, 58);
  bounds(pair, -72, 42);
  const header = grid.querySelector("[data-pretable-header-cell]")!;
  bounds(grid, headerBottom - 36, 244);
  bounds(header, headerBottom - 36, 35);
  bounds(first, headerBottom, 32);
  Object.defineProperties(label, {
    offsetWidth: { value: 98 },
    offsetHeight: { get: () => (label.style.paddingBlock === "0px" ? 18 : 26) },
  });
  let headerHit = header;
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: (_x: number, y: number) =>
      y < headerBottom
        ? headerHit
        : y < headerBottom + 32
          ? first
          : y > 190
            ? cell(17)
            : cell(3),
  });
  const text = { top: 22 };
  const create = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = create();
    range.getClientRects = () =>
      [
        new DOMRect(
          16,
          header.contains(range.commonAncestorContainer)
            ? headerBottom - 27
            : text.top,
          52,
          12,
        ),
      ] as unknown as DOMRectList;
    return range;
  });
  press();
  return {
    label,
    text,
    hitControl: () => {
      headerHit = grid.querySelector("[data-pretable-resize-handle]")!;
    },
  };
}

test("an offscreen toolbar can lend the count to the visible header only above the first value", async () => {
  const { label, text } = zoomedGrid();
  move(145);
  await screen.findByText("2 destinations");
  expect(label.style.top).toBe("81px");
  expect(label.style.left).toBe("11px");
  expect(label.offsetHeight).toBeLessThan(text.top);

  text.top = 16;
  await waitFor(() =>
    expect(label).toHaveAttribute("data-pretable-fill-status"),
  );
  expect(label.style.top).toBe("16px");
  expect(label.offsetHeight).toBe(26);
  fireEvent.pointerCancel(window, pointer);
});

test("a warning without an endpoint can use the same clear space above the first value", async () => {
  const { label } = zoomedGrid();
  move(201);
  await screen.findByText("Up to 15 destinations. Drag back to shorten.");
  expect(label.style.top).toBe("81px");
  expect(preview()).toHaveLength(0);
  fireEvent.pointerCancel(window, pointer);
});

test.each(["heading", "control"])(
  "compact feedback does not cover a visible header %s",
  async (kind) => {
    const { label, hitControl } = zoomedGrid(kind === "heading" ? 32 : 14);
    if (kind === "control") hitControl();
    move(145);
    await screen.findByText("2 destinations");
    expect(label).toHaveAttribute("data-pretable-fill-status");
    expect(label.style.top).toBe("16px");
    fireEvent.pointerCancel(window, pointer);
  },
);
