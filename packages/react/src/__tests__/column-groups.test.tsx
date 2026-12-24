// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PretableSurface } from "../pretable-surface";

afterEach(cleanup);
const rows = [{ id: "a", desk: "East", plan: 8, actual: 9, total: 17 }];
const columns = ["desk", "plan", "actual", "total"].map((id) => ({
  id,
  header: id,
  widthPx: 100,
}));
const groups = [
  {
    id: "year",
    header: "Year",
    children: [
      {
        id: "sales",
        header: "Sales",
        children: ["plan", "actual"],
        collapsedColumns: ["actual"],
      },
      "total",
    ],
    collapsedColumns: ["total"],
  },
];
const props = {
  ariaLabel: "Sales report",
  columns,
  rows,
  columnGroups: groups,
  viewportHeight: 320,
};
const group = (id: string) =>
  document.querySelector<HTMLElement>(
    '[data-pretable-column-group="' + id + '"]',
  )!;
const leaf = (id: string) =>
  document.querySelector<HTMLElement>(
    '[data-pretable-header-cell][data-pretable-column-id="' + id + '"]',
  );
test("nested disclosures preserve child state and use the same drawn set as the body", () => {
  const view = render(<PretableSurface {...props} />);
  expect(view.getByRole("grid")).toHaveAttribute("aria-rowcount", "4");
  expect(group("year")).toHaveAttribute("aria-colspan", "3");
  expect(group("sales")).toHaveAttribute("aria-colindex", "2");
  expect(group("sales").style.width).toBe("200px");
  fireEvent.click(group("sales"));
  expect(leaf("plan")).toBeNull();
  expect(view.getAllByRole("gridcell")).toHaveLength(3);
  fireEvent.click(group("year"));
  expect(leaf("actual")).toBeNull();
  fireEvent.click(group("year"));
  expect(leaf("actual")).toBeTruthy();
  expect(leaf("plan")).toBeNull();
});
test("controlled collapse waits for the parent, and pin splits share state", () => {
  const change = vi.fn();
  const pinned = columns.map((c) =>
    c.id === "actual" ? { ...c, pinned: "right" as const } : c,
  );
  const view = render(
    <PretableSurface
      {...props}
      columns={pinned}
      collapsedColumnGroupIds={[]}
      onCollapsedColumnGroupIdsChange={change}
    />,
  );
  expect(
    document.querySelectorAll('[data-pretable-column-group="sales"]'),
  ).toHaveLength(2);
  fireEvent.click(group("sales"));
  expect(change).toHaveBeenCalledWith(["sales"]);
  expect(leaf("plan")).toBeTruthy();
  view.rerender(
    <PretableSurface
      {...props}
      columns={pinned}
      collapsedColumnGroupIds={["sales"]}
    />,
  );
  expect(leaf("plan")).toBeNull();
  expect(group("sales")).toHaveAttribute("data-pretable-pinned", "right");
});
test("arrow keys travel the hierarchy and return to the originating leaf", () => {
  render(<PretableSurface {...props} />);
  act(() => leaf("actual")!.focus());
  const key = (key: string) =>
    fireEvent.keyDown(document.activeElement!, { key });
  key("ArrowUp");
  expect(group("sales")).toHaveFocus();
  key("ArrowUp");
  expect(group("year")).toHaveFocus();
  key("ArrowDown");
  expect(group("sales")).toHaveFocus();
  key("Escape");
  expect(leaf("actual")).toHaveFocus();
});

test("focus follows a disclosure whose surviving leaf moves to a pinned fragment", () => {
  const pinned = columns.map((c) =>
    c.id === "actual" ? { ...c, pinned: "right" as const } : c,
  );
  render(<PretableSurface {...props} columns={pinned} />);
  act(() => leaf("plan")!.focus());
  fireEvent.keyDown(leaf("plan")!, { key: "ArrowUp" });
  fireEvent.click(group("sales"));
  expect(group("sales")).toHaveFocus();
  fireEvent.keyDown(group("sales"), { key: "ArrowDown" });
  expect(leaf("actual")).toHaveFocus();
});

test("user hiding takes precedence, and restoring a fold preserves widths and order", () => {
  let grid!: {
    setColumnWidth: (id: string, n: number) => void;
    setColumnVisible: (id: string, show: boolean) => void;
    setColumnOrder: (ids: string[]) => void;
  };
  const view = render(
    <PretableSurface
      {...props}
      onGridReady={(g) => {
        grid = g as unknown as typeof grid;
      }}
    />,
  );
  act(() => {
    grid.setColumnWidth("plan", 172);
    grid.setColumnOrder(["plan", "desk", "actual", "total"]);
    grid.setColumnVisible("actual", false);
  });
  fireEvent.click(group("sales"));
  expect(leaf("plan")).toBeVisible();
  expect(leaf("actual")).toBeNull();
  fireEvent.click(group("sales"));
  expect(leaf("actual")).toBeNull();
  act(() => grid.setColumnVisible("actual", true));
  expect(view.getAllByRole("columnheader", { name: "Sales" })).toHaveLength(2);
  fireEvent.click(group("sales"));
  expect(leaf("plan")).toBeNull();
  fireEvent.click(group("sales"));
  expect(leaf("plan")?.style.width).toBe("172px");
  expect(leaf("plan")).toHaveAttribute("aria-colindex", "1");
});
test("window coordinates add heading depth exactly once, preserving unknown totals", () => {
  const external = {
    ...props,
    processing: { filter: "external", sort: "external" } as const,
    query: { filters: [], sort: [], rowGroups: [] },
    onQueryChange: () => {},
  };
  const view = render(
    <PretableSurface
      {...external}
      resultMeta={{
        total: { kind: "exact", count: 45 },
        window: { start: 10, hasMore: true },
        datasetKey: "sales",
      }}
    />,
  );
  expect(view.getByRole("grid")).toHaveAttribute("aria-rowcount", "48");
  expect(
    view.container.querySelector("[data-pretable-row-id]"),
  ).toHaveAttribute("aria-rowindex", "14");
  view.rerender(
    <PretableSurface
      {...external}
      resultMeta={{ total: { kind: "unknown" } }}
    />,
  );
  expect(view.getByRole("grid")).toHaveAttribute("aria-rowcount", "-1");
});
test("removing the definition restores the single row layout and clears only group visibility", () => {
  const view = render(
    <PretableSurface {...props} defaultCollapsedColumnGroupIds={["sales"]} />,
  );
  expect(leaf("plan")).toBeNull();
  view.rerender(<PretableSurface {...props} columnGroups={[]} />);
  expect(leaf("plan")).toBeVisible();
  expect(view.getByRole("grid")).toHaveAttribute("aria-rowcount", "2");
});

test("a controlled ancestor collapse returns focus to its surviving header", () => {
  const view = render(
    <PretableSurface {...props} collapsedColumnGroupIds={[]} />,
  );
  act(() => group("sales").focus());
  view.rerender(
    <PretableSurface {...props} collapsedColumnGroupIds={["year"]} />,
  );
  expect(group("year")).toHaveFocus();
  fireEvent.keyDown(group("year"), { key: "ArrowDown" });
  expect(leaf("total")).toHaveFocus();
});
test("expanding a wide split band keeps focus on a mounted fragment", () => {
  const size = vi
    .spyOn(Element.prototype, "clientWidth", "get")
    .mockReturnValue(300);
  try {
    const ids = Array.from({ length: 100 }, (_, i) => "item" + i);
    const wide = [...ids, "desk", "total"].map((id) => ({
      id,
      header: id,
      widthPx: 100,
    }));
    render(
      <PretableSurface
        {...props}
        columns={wide}
        columnGroups={[
          {
            id: "wide",
            header: "Year",
            children: [...ids, "total"],
            collapsedColumns: ["total"],
          },
        ]}
        defaultCollapsedColumnGroupIds={["wide"]}
      />,
    );
    expect(leaf("total")).toBeVisible();
    fireEvent.click(group("wide"));
    expect(leaf("total")).toBeNull();
    expect(group("wide")).toHaveFocus();
    fireEvent.keyDown(group("wide"), { key: "ArrowDown" });
    expect(leaf("item0")).toHaveFocus();
  } finally {
    size.mockRestore();
  }
});
