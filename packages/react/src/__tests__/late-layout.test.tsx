// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { observeLateLayout } from "../late-layout";
import { PretableSurface } from "../pretable-surface";
import type { PretableColumn } from "../types";

interface Row {
  id: string;
  name: string;
}

const ROWS: Row[] = [{ id: "a", name: "Row a" }];
const COLUMNS: PretableColumn<Row>[] = [
  { id: "name", header: "Name", widthPx: 120 },
];
const getRowId = (row: Row) => row.id;
const WATCHED = ["transitionend", "transitioncancel", "loading"];

/** Listeners this module added and has not removed, as `type` entries. */
let live: { target: EventTarget; type: string; listener: unknown }[];
let fonts: EventTarget;

beforeEach(() => {
  live = [];
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(
    function (this: EventTarget, type, listener, options) {
      // React's own delegated listeners are on the container, not the grid.
      const ours =
        this === fonts ||
        (this instanceof Element &&
          this.matches("[data-pretable-scroll-viewport]"));
      if (ours && WATCHED.includes(type))
        live.push({ target: this, type, listener });
      return add.call(this, type, listener, options);
    },
  );
  vi.spyOn(EventTarget.prototype, "removeEventListener").mockImplementation(
    function (this: EventTarget, type, listener, options) {
      live = live.filter(
        (entry) =>
          entry.target !== this ||
          entry.type !== type ||
          entry.listener !== listener,
      );
      return remove.call(this, type, listener, options);
    },
  );
  fonts = Object.assign(new EventTarget(), {
    status: "loaded",
    ready: Promise.resolve(),
  });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: fonts,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "fonts");
});

it("keeps one set of late-layout listeners under StrictMode and none after unmount", async () => {
  const view = render(
    <StrictMode>
      <PretableSurface
        ariaLabel="Late layout"
        columns={COLUMNS}
        getRowId={getRowId}
        rows={ROWS}
        viewportHeight={200}
      />
    </StrictMode>,
  );
  expect(live.map(({ type }) => type).sort()).toEqual([...WATCHED].sort());

  // A frame that is still waiting must not run against the unmounted grid.
  const cancel = vi.spyOn(globalThis, "cancelAnimationFrame");
  const request = vi.spyOn(globalThis, "requestAnimationFrame");
  const cell = view.container.querySelector(
    "[data-pretable-row] [data-pretable-cell]",
  )!;
  act(() => {
    cell.dispatchEvent(
      Object.assign(new Event("transitionend", { bubbles: true }), {
        propertyName: "width",
      }),
    );
  });
  const frame = request.mock.results.at(-1)!.value as number;
  view.unmount();
  expect(cancel).toHaveBeenCalledWith(frame);
  expect(live).toEqual([]);
});

it("measures again for a transition of layout only, in any window", async () => {
  // Another window's elements are not instances of this one's Element.
  const frame = document.body.appendChild(document.createElement("iframe"));
  const doc = frame.contentDocument!;
  const viewport = doc.body.appendChild(doc.createElement("div"));
  viewport.innerHTML = "<div data-pretable-row><i></i></div>";
  const target = viewport.querySelector("i")!;
  expect(target instanceof Element).toBe(false);
  const onRows = vi.fn();
  const stop = observeLateLayout(viewport, onRows, vi.fn());
  const asks = async (propertyName: string) => {
    onRows.mockClear();
    target.dispatchEvent(
      Object.assign(new Event("transitionend", { bubbles: true }), {
        propertyName,
      }),
    );
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return onRows.mock.calls.length === 1;
  };
  for (const property of [
    "all",
    "width",
    "max-height",
    "inline-size",
    "padding-left",
    "margin-top",
    "border-bottom-width",
    "row-gap",
    "flex-basis",
    "font-size",
    "line-height",
    "letter-spacing",
    "--cell-width",
  ])
    expect(await asks(property), property).toBe(true);
  for (const property of [
    "color",
    "border-bottom-color",
    "border-top-left-radius",
    "background-size",
    "fill",
    "stroke-width",
    "stroke-dashoffset",
    "clip-path",
    "transform",
    "opacity",
    "outline-width",
    "text-decoration-color",
  ])
    expect(await asks(property), property).toBe(false);
  stop();
  frame.remove();
});
