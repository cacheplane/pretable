import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import BenchPage from "../app/bench/page";

afterEach(cleanup);

/**
 * `row_height_error_p95_px` cannot detect anything on a grid whose cells cannot
 * wrap: a cell's content height is floored at its box, so where text never
 * breaks, no row height — however wrong — moves the number. Three of the four
 * adapters in the archived runset were not wrapping (#400), so the values the
 * page used to print for them were a box-model constant, and the page read an
 * inference about AG Grid's *wrapped-cell* layout out of one of them (#414).
 *
 * These pin the distinction the fix rests on. Reporting "no opinion" the same
 * way as "scored zero" is the whole defect, so both halves are asserted: the
 * three unmeasurable adapters say n/a, and the one adapter that WAS wrapping
 * still prints its number.
 */
/**
 * Three tables on the page name every grid, so each query goes through the May
 * scroll table itself.
 */
function rowHeightCellFor(label: string): HTMLElement {
  const table = screen.getByRole("table", { name: "May 2026 scroll results" });
  const row = within(table)
    .getByRole("rowheader", { name: label })
    .closest("tr")!;
  const column = within(table)
    .getAllByRole("columnheader")
    .findIndex((header) => header.textContent === "Row height error (px)");
  expect(column).toBeGreaterThan(0);
  // The row heading is not a cell, so cells start at the second column.
  return within(row).getAllByRole("cell")[column - 1]!;
}

it("prints n/a, not a score, for every adapter the metric could not have caught", () => {
  render(<BenchPage />);

  for (const label of [
    "AG Grid Community",
    "TanStack Table",
    "MUI X Data Grid",
  ]) {
    expect(rowHeightCellFor(label).textContent?.trim()).toBe("n/a");
  }
});

it("still prints the number for the one adapter that was wrapping", () => {
  render(<BenchPage />);

  // The load-bearing positive. Rendering n/a everywhere would satisfy the test
  // above while quietly deleting a real measurement — pretable wrapped in this
  // runset, so its rows could have been laid out wrong and were not.
  expect(rowHeightCellFor("pretable").textContent?.trim()).toBe("1");
});

it("explains what n/a means rather than leaving it to be read as a dash", () => {
  const { container } = render(<BenchPage />);
  const text = container.textContent ?? "";

  expect(text).toContain("n/a means the grid was not wrapping text");
});

it("no longer infers anything about AG Grid's wrapped-cell layout", () => {
  const { container } = render(<BenchPage />);
  const text = container.textContent ?? "";

  // The withdrawn claim: AG Grid's 2px was read as evidence that "wrapped-cell
  // layout doesn't round-trip through its line-height pipeline as cleanly as
  // pretable's text-core does" — drawn about a grid that was not wrapping.
  expect(text).not.toContain("line-height pipeline");
  expect(text).not.toContain("drifts 2px on row height");
});

it("puts the August run first and reports where pretable is behind", () => {
  const { container } = render(<BenchPage />);

  expect(container.querySelectorAll("h1")).toHaveLength(1);
  const [first] = screen.getAllByRole("table");
  const sort = within(first!)
    .getByRole("rowheader", { name: "Sort" })
    .closest("tr")!;
  // Range, not a median: pretable, AG Grid, MUI X, TanStack.
  expect(
    within(sort)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual(["50 to 67 ms", "75 to 100 ms", "50 ms", "17 to 42 ms"]);
  expect(container.textContent).not.toMatch(/fastest|\u2014/i);
});

it("marks the best result in each August row, ties included", () => {
  render(<BenchPage />);
  const [first] = screen.getAllByRole("table");
  // Columns: pretable, AG Grid, MUI X, TanStack.
  const marked = (name: string) =>
    within(within(first!).getByRole("rowheader", { name }).closest("tr")!)
      .getAllByRole("cell")
      .map((cell) => cell.querySelector("[data-best]") !== null);

  expect(marked("Frame time while scrolling, 95th percentile")).toEqual([
    true,
    false,
    false,
    false,
  ]);
  expect(marked("Content jump while scrolling")).toEqual([
    true,
    true,
    true,
    false,
  ]);
  expect(marked("Row height error")).toEqual([false, false, false, true]);
  // TanStack's slowest sort, 42 ms, beats MUI X's steady 50 ms.
  expect(marked("Sort")).toEqual([false, false, false, true]);
  expect(marked("First render")).toEqual([false, false, false, true]);
  expect(marked("Version tested")).toEqual([false, false, false, false]);
});
