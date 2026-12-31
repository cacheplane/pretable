// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { measureRenderedRowHeight } from "../row-height";

/**
 * jsdom does no layout, so this MODELS the one layout fact that matters: a
 * filling child is as tall as its cell unless the cell's height is `auto`.
 * What real engines do is proved by
 * `apps/website/e2e/row-height-settles.spec.ts`.
 */
const BORDER = 1;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function mount(options: {
  fills: boolean;
  natural: number;
  overflow: number;
  applied: number;
}) {
  const row = document.createElement("div");
  // jsdom computes an unset border width as a non-zero one.
  row.style.borderWidth = "0px";
  const cell = document.createElement("div");
  cell.setAttribute("data-pretable-cell", "");
  cell.style.cssText = `height: 100%; border-width: 0px 0px ${BORDER}px; color: red;`;
  cell.append(document.createElement("div"));
  row.append(cell);
  document.body.append(row);
  const apply = (height: number) =>
    row.style.setProperty("height", `${height}px`);
  apply(options.applied);
  const cellHeight = () => parseFloat(row.style.height);
  cell.getBoundingClientRect = () => new DOMRect(0, 0, 120, cellHeight());
  const createRange = document.createRange.bind(document);
  const measure = vi.fn(() => {
    const stretched = options.fills && cell.style.height !== "auto";
    const box = stretched ? cellHeight() - BORDER : options.natural;
    return new DOMRect(0, 0, 120, box + options.overflow);
  });
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = createRange();
    range.getBoundingClientRect = measure;
    return range;
  });
  /** Feeds each height back as the applied one, as the surface does. */
  const run = (passes: number, floor = 20) =>
    Array.from({ length: passes }, () => {
      const height = measureRenderedRowHeight(row, floor);
      apply(height);
      return height;
    });
  return { cell, measure, run };
}

test("a filled cell with overflowing text comes down to its own height, and stays", () => {
  const { run } = mount({
    fills: true,
    natural: 40,
    overflow: 0.24,
    applied: 48,
  });
  expect(run(4)).toEqual([42, 42, 42, 42]);
});

test("a row does not shrink while one of its cells is being edited", () => {
  const { cell, run } = mount({
    fills: true,
    natural: 40,
    overflow: 0.24,
    applied: 48,
  });
  cell.setAttribute("data-pretable-edit-status", "editing");
  expect(run(3)).toEqual([48, 48, 48]);
  cell.removeAttribute("data-pretable-edit-status");
  expect(run(2)).toEqual([42, 42]);
});

test("a filled cell too short for its content grows once, to fit", () => {
  const { run } = mount({
    fills: true,
    natural: 40,
    overflow: 0.24,
    applied: 24,
  });
  expect(run(4)).toEqual([42, 42, 42, 42]);
});

test("content that does not fill its cell still sets the row height", () => {
  const { run } = mount({
    fills: false,
    natural: 90,
    overflow: 0,
    applied: 48,
  });
  expect(run(3)).toEqual([91, 91, 91]);
});

test("measuring leaves the cell's inline style alone, and contents that do not fill cost one pass", () => {
  const { cell, measure, run } = mount({
    fills: false,
    natural: 40,
    overflow: 0,
    applied: 48,
  });
  const before = cell.getAttribute("style");
  run(1);
  expect(measure).toHaveBeenCalledTimes(1);
  const grown = mount({ fills: true, natural: 60, overflow: 2, applied: 48 });
  grown.run(1);
  expect(grown.cell.getAttribute("style")).toBe(before);
});
