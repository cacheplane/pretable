// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { GROUP_COLUMN_ID } from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ROW_SELECT_COLUMN_ID } from "../constants";
import { PretableSurface } from "../public_api";
import type {
  PretableColumn,
  PretableSurfaceMessages,
  PretableToolPanelConfig,
} from "../public_api";
import type { PretableSurfaceGrid } from "../pretable-surface";
import { ToolPanel } from "../tool-panel";
import { PANE_MIN_WIDTH_PX } from "../tool-panel/pane-resize";
import type {
  ToolPanelSectionDescriptor,
  ToolPanelSectionId,
} from "../tool-panel";
import { chooseOption, readOptions } from "./select-helpers";

afterEach(() => {
  cleanup();
});

/* The shell must not care what a section renders, so these tests exercise it
   with throwaway descriptors rather than the shipped sections — which is also
   what keeps a shell failure legible when a section is what broke. The real
   ones are covered further down, and in `filter-builder.test.tsx`. */

/* Type-level, and the only place it can be asserted: a compile error here IS
   the failure, since `tsconfig.typecheck.json` includes this file. The union
   admits the filters id without a cast — it did not, before Task 6. */
const FILTERS_SECTION_ID = "filters" satisfies ToolPanelSectionId;
const FakeIcon = ({ className }: { className?: string }) => (
  <svg className={className} data-pretable-icon="" />
);

function makeSections(): ToolPanelSectionDescriptor[] {
  return [
    {
      id: "columns",
      icon: FakeIcon,
      label: "Columns",
      render: () => <div data-testid="fake-section" />,
    },
    {
      id: FILTERS_SECTION_ID,
      icon: FakeIcon,
      label: "Filters",
      render: () => <div data-testid="fake-filters-section" />,
    },
  ];
}

/** The shell is controlled; this harness plays the part of Task 6's surface. */
function Host({
  initial = null,
  onChange,
}: {
  initial?: string | null;
  onChange?: (next: string | null) => void;
}) {
  const [active, setActive] = useState<string | null>(initial);
  // The pane-width props are the surface's; this harness pins the untouched
  // state (no inline width, floor-only bounds). The resize behavior itself is
  // tested through the real surface in tool-panel-pane-resize.test.tsx.
  return (
    <ToolPanel
      railLabel="Tool panel"
      resizeLabel="Resize tool panel"
      sections={makeSections()}
      activeSection={active}
      onActiveSectionChange={(next) => {
        onChange?.(next);
        setActive(next);
      }}
      paneWidthPx={null}
      paneBounds={{ min: PANE_MIN_WIDTH_PX, max: null }}
      onPaneWidthChange={() => {}}
      onPaneWidthReset={() => {}}
    />
  );
}

describe("ToolPanel shell", () => {
  it("renders one rail tab per descriptor with role=tab and the label as accessible name", () => {
    const { getByRole, getAllByRole } = render(<Host />);
    expect(getByRole("tablist")).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    const tabs = getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(getByRole("tab", { name: "Columns" })).toBeInTheDocument();
    expect(getByRole("tab", { name: "Filters" })).toBeInTheDocument();
    for (const tab of tabs) {
      expect(tab).toHaveAttribute("data-pretable-tool-tab");
      expect(tab).toHaveAttribute("data-pretable-section");
    }
  });

  it("renders no pane while activeSection is null, and opens one on tab click wired via aria-controls/aria-labelledby", () => {
    const { container, getByRole, queryByRole, getByTestId } = render(<Host />);
    expect(queryByRole("tabpanel")).toBeNull();
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();

    const tab = getByRole("tab", { name: "Columns" });
    fireEvent.click(tab);

    const pane = getByRole("tabpanel");
    expect(pane).toHaveAttribute("data-pretable-tool-pane");
    expect(pane.id).toBe(tab.getAttribute("aria-controls"));
    expect(pane.getAttribute("aria-labelledby")).toBe(tab.id);
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(getByRole("tab", { name: "Filters" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    // The section container the CSS pins, holding the descriptor's output.
    expect(pane.querySelector("[data-pretable-tool-section]")).not.toBeNull();
    expect(getByTestId("fake-section")).toBeInTheDocument();
  });

  it("never leaves a tab's aria-controls or the pane's aria-labelledby pointing at an absent element", () => {
    const { getAllByRole, getByRole, queryByRole, unmount } = render(<Host />);
    const expectCoherent = (active: string | null) => {
      const pane = queryByRole("tabpanel");
      for (const tab of getAllByRole("tab")) {
        const selected = tab.getAttribute("aria-label") === active;
        expect(tab).toHaveAttribute("aria-selected", String(selected));
        if (active === null) {
          expect(tab).not.toHaveAttribute("aria-controls");
        } else {
          // One pane, whose contents the tabs swap: every tab names it.
          expect(
            document.getElementById(tab.getAttribute("aria-controls")!),
          ).toBe(pane);
        }
        if (selected) {
          expect(
            document.getElementById(pane!.getAttribute("aria-labelledby")!),
          ).toBe(tab);
        }
      }
      if (active === null) expect(pane).toBeNull();
      else expect(pane).toBeInTheDocument();
    };

    expectCoherent(null);
    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expectCoherent("Columns");
    fireEvent.click(getByRole("tab", { name: "Filters" }));
    expectCoherent("Filters");
    fireEvent.click(getByRole("tab", { name: "Filters" }));
    expectCoherent(null);

    // A controlled id no section answers to opens no pane either, so a
    // non-null activeSection alone must not bring the reference back.
    unmount();
    render(<Host initial="gone" />);
    expectCoherent(null);
  });

  it("clicking the active tab closes the pane and reports null", () => {
    const onChange = vi.fn();
    const { getByRole, queryByRole } = render(
      <Host initial={"columns"} onChange={onChange} />,
    );
    expect(getByRole("tabpanel")).toBeInTheDocument();

    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(queryByRole("tabpanel")).toBeNull();
  });

  it("ArrowDown moves DOM focus to the next tab without following activation", () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <Host initial={"columns"} onChange={onChange} />,
    );
    const columnsTab = getByRole("tab", { name: "Columns" });
    const filtersTab = getByRole("tab", { name: "Filters" });

    columnsTab.focus();
    fireEvent.keyDown(columnsTab, { key: "ArrowDown" });

    expect(filtersTab).toHaveFocus();
    // Focus moved; activation did not.
    expect(columnsTab).toHaveAttribute("aria-selected", "true");
    expect(filtersTab).toHaveAttribute("aria-selected", "false");
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(filtersTab, { key: "ArrowUp" });
    expect(columnsTab).toHaveFocus();
  });

  it("keeps the rail a single tab stop: exactly one tab has tabIndex 0, before and after arrowing", () => {
    const { getAllByRole, getByRole } = render(<Host initial={"columns"} />);
    const zeroStops = () => getAllByRole("tab").filter((t) => t.tabIndex === 0);
    expect(zeroStops()).toHaveLength(1);
    expect(zeroStops()[0]).toBe(getByRole("tab", { name: "Columns" }));

    const columnsTab = getByRole("tab", { name: "Columns" });
    columnsTab.focus();
    fireEvent.keyDown(columnsTab, { key: "ArrowDown" });
    expect(zeroStops()).toHaveLength(1);
  });

  it("resets the tab stop to the active tab when focus leaves the rail mid-browse", () => {
    const { getByRole } = render(
      <div>
        <Host initial={"columns"} />
        <button type="button">outside</button>
      </div>,
    );
    const columnsTab = getByRole("tab", { name: "Columns" });
    const filtersTab = getByRole("tab", { name: "Filters" });

    columnsTab.focus();
    fireEvent.keyDown(columnsTab, { key: "ArrowDown" });
    expect(filtersTab).toHaveFocus();
    expect(filtersTab.tabIndex).toBe(0);

    // Abandon the browse: focus something outside the rail.
    getByRole("button", { name: "outside" }).focus();
    fireEvent.blur(filtersTab, {
      relatedTarget: getByRole("button", { name: "outside" }),
    });

    // A returning Tab lands on the ACTIVE tab, not where the browse stopped.
    expect(columnsTab.tabIndex).toBe(0);
    expect(filtersTab.tabIndex).toBe(-1);
  });

  it("Escape inside the pane returns focus to the active rail tab", () => {
    const { getByRole, getByTestId } = render(<Host initial={"columns"} />);
    const inner = getByTestId("fake-section");
    inner.focus?.();
    fireEvent.keyDown(inner, { key: "Escape" });
    expect(getByRole("tab", { name: "Columns" })).toHaveFocus();
    // Escape closes nothing — it is a focus hand-back, not a dismissal.
    expect(getByRole("tabpanel")).toBeInTheDocument();
  });
});

/* ---- Task 6: the panel on the surface ---------------------------------- */

type SurfaceRow = { id: string; name: string; amount: number };

const surfaceColumns: PretableColumn<SurfaceRow>[] = [
  { id: "name", header: "Name" },
  { id: "amount", header: "Amount" },
];
const surfaceRows: SurfaceRow[] = [
  { id: "r1", name: "Alpha", amount: 1 },
  { id: "r2", name: "Beta", amount: 2 },
];

function renderSurface(toolPanel?: boolean | PretableToolPanelConfig) {
  return render(
    <PretableSurface
      ariaLabel="Tool panel grid"
      columns={surfaceColumns}
      rows={surfaceRows}
      getRowId={(r: SurfaceRow) => r.id}
      viewportHeight={300}
      {...(toolPanel === undefined ? {} : { toolPanel })}
    />,
  );
}

describe("tool panel on the surface", () => {
  it("is on by default: no toolPanel prop renders the rail with no open pane", () => {
    const { container } = renderSurface();
    expect(container.querySelector("[data-pretable-tool-rail]")).not.toBeNull();
    expect(
      container.querySelector(
        '[data-pretable-tool-tab][data-pretable-section="columns"]',
      ),
    ).not.toBeNull();
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();
  });

  it("toolPanel={false} renders neither rail nor pane", () => {
    const { container } = renderSurface(false);
    expect(container.querySelector("[data-pretable-tool-rail]")).toBeNull();
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();
  });

  it("names the tablist so the rail has an accessible name", () => {
    const { getByRole } = renderSurface();
    expect(getByRole("tablist", { name: "Tool panel" })).toBeInTheDocument();
  });

  it("uncontrolled: defaultActiveSection opens the pane at mount and tab clicks toggle it", () => {
    const { container, getByRole } = renderSurface({
      defaultActiveSection: "columns",
    });
    expect(container.querySelector("[data-pretable-tool-pane]")).not.toBeNull();

    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();

    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expect(container.querySelector("[data-pretable-tool-pane]")).not.toBeNull();
  });

  it("controlled: activeSection pins the pane; a tab click reports but does not mutate", () => {
    const onActiveSectionChange = vi.fn();
    const controlled = (active: ToolPanelSectionId | null) => (
      <PretableSurface
        ariaLabel="Controlled tool panel grid"
        columns={surfaceColumns}
        rows={surfaceRows}
        getRowId={(r: SurfaceRow) => r.id}
        viewportHeight={300}
        toolPanel={{ activeSection: active, onActiveSectionChange }}
      />
    );
    const { container, getByRole, rerender } = render(controlled(null));
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();

    // The click reports the intent…
    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expect(onActiveSectionChange).toHaveBeenLastCalledWith("columns");
    // …but the DOM holds until the prop moves.
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();

    rerender(controlled("columns"));
    expect(container.querySelector("[data-pretable-tool-pane]")).not.toBeNull();

    // And closing under control is the same one-way street.
    fireEvent.click(getByRole("tab", { name: "Columns" }));
    expect(onActiveSectionChange).toHaveBeenLastCalledWith(null);
    expect(container.querySelector("[data-pretable-tool-pane]")).not.toBeNull();
    rerender(controlled(null));
    expect(container.querySelector("[data-pretable-tool-pane]")).toBeNull();
  });

  it("gives the rail three tabs, in columns/filters/grouping order", () => {
    const { container } = renderSurface();
    const tabs = Array.from(
      container.querySelectorAll("[data-pretable-tool-tab]"),
    ).map((el) => el.getAttribute("data-pretable-section"));
    expect(tabs).toEqual(["columns", "filters", "grouping"]);
  });

  it("names the filters tab so it is reachable by accessible name", () => {
    const { getByRole } = renderSurface();
    expect(getByRole("tab", { name: "Filters" })).toBeInTheDocument();
  });

  it("names the grouping tab so it is reachable by accessible name", () => {
    const { getByRole } = renderSurface();
    expect(getByRole("tab", { name: "Grouping" })).toBeInTheDocument();
  });

  it("opening the grouping tab renders the grouping section, not another one", () => {
    const { container, getByRole } = renderSurface();
    fireEvent.click(getByRole("tab", { name: "Grouping" }));
    const pane = container.querySelector("[data-pretable-tool-pane]");
    expect(pane).not.toBeNull();
    expect(pane?.querySelector("[data-pretable-tool-grouping]")).not.toBeNull();
    expect(
      container.querySelector("[data-pretable-tool-column-row]"),
    ).toBeNull();
    expect(container.querySelector("[data-pretable-filter-empty]")).toBeNull();
  });

  it("opening the filters tab renders the builder, not the columns section", () => {
    const { container, getByRole } = renderSurface();
    fireEvent.click(getByRole("tab", { name: "Filters" }));
    const pane = container.querySelector("[data-pretable-tool-pane]");
    expect(pane).not.toBeNull();
    expect(pane?.textContent).toContain(
      "No filters. Every row in the grid is showing.",
    );
    expect(
      container.querySelector("[data-pretable-tool-column-row]"),
    ).toBeNull();
  });

  it("composes with the group panel: the panel wrapper lands inside the tool layout's grid area", () => {
    // Task 6 shipped both wrappers but no test rendered them together; the
    // group-panel wrapper must stack INSIDE the grid area so the pane and
    // rail dock beside the whole vertical stack, panel included.
    const { container } = render(
      <PretableSurface
        ariaLabel="Composed grid"
        columns={surfaceColumns}
        rows={surfaceRows}
        getRowId={(r: SurfaceRow) => r.id}
        groupPanel={{ enabled: true }}
        viewportHeight={300}
      />,
    );
    const gridArea = container.querySelector("[data-pretable-tool-grid-area]");
    expect(gridArea).not.toBeNull();
    expect(
      gridArea?.querySelector("[data-pretable-group-panel-wrapper]"),
    ).not.toBeNull();
  });

  it("keeps the rail and pane inside the card wrapper so the chrome wraps them", () => {
    const { container } = renderSurface({ defaultActiveSection: "columns" });
    const layout = container.querySelector("[data-pretable-tool-layout]");
    expect(layout).not.toBeNull();
    // Visual order inside the row: [grid area][pane][rail].
    const children = [...(layout as HTMLElement).children];
    expect(children[0]?.hasAttribute("data-pretable-tool-grid-area")).toBe(
      true,
    );
    expect(children[1]?.hasAttribute("data-pretable-tool-pane")).toBe(true);
    expect(children[2]?.hasAttribute("data-pretable-tool-rail")).toBe(true);
    // The scroll viewport (and its hydration signal) lives in the grid area.
    expect(
      children[0]?.querySelector("[data-pretable-scroll-viewport]"),
    ).not.toBeNull();
  });
});

/* ---- Task 7: the columns section --------------------------------------- */

type SectionRow = {
  id: string;
  a: string;
  b: string;
  c: string;
  d: string;
};

const sectionRows: SectionRow[] = [
  { id: "r1", a: "1", b: "2", c: "3", d: "4" },
];
const sectionColumns: PretableColumn<SectionRow>[] = [
  { id: "a", header: "Alpha", pinned: "left" },
  { id: "b", header: "Bravo" },
  { id: "c", header: "Charlie" },
  { id: "d", header: "Delta", pinned: "right" },
];

type SectionGrid = PretableSurfaceGrid<
  SectionRow,
  string,
  readonly PretableColumn<SectionRow>[]
>;

function mountColumnsSection(options?: {
  columns?: PretableColumn<SectionRow>[];
  withRowSelect?: boolean;
  rowGroups?: string[];
  open?: boolean;
}) {
  // A ref-shaped holder rather than a `let`: TS's control-flow analysis
  // cannot see the callback assignment, and a property read narrows cleanly
  // at the explicit null check below — no `!`, so an unfired onGridReady
  // fails with its own message instead of a null dereference.
  const captured = { current: null as SectionGrid | null };
  const shared = {
    ariaLabel: "Columns section grid",
    columns: options?.columns ?? sectionColumns,
    getRowId: (r: SectionRow) => r.id,
    onGridReady: (g: unknown) => {
      captured.current = g as SectionGrid;
    },
    rows: sectionRows,
    toolPanel: {
      defaultActiveSection: options?.open === false ? null : "columns",
    } as const,
    viewportHeight: 300,
    ...(options?.withRowSelect
      ? { rowSelectionColumn: { enabled: true as const } }
      : {}),
  };
  // Rendered as two literal JSX branches: `query` controlled-or-absent is a
  // props UNION, and a conditional spread widens every member to `| undefined`
  // — which the union's "absent" arm rejects.
  const view = options?.rowGroups
    ? render(
        <PretableSurface<SectionRow>
          {...shared}
          onQueryChange={() => {}}
          query={{
            filters: [],
            sort: [],
            rowGroups: options.rowGroups.map((columnId) => ({ columnId })),
          }}
        />,
      )
    : render(<PretableSurface<SectionRow> {...shared} />);
  /** Swap the columns PROP mid-session — the roster-change path, not a
   *  runtime layout write. Only meaningful for the non-grouped mount. */
  const rerenderColumns = (nextColumns: PretableColumn<SectionRow>[]) =>
    view.rerender(
      <PretableSurface<SectionRow> {...shared} columns={nextColumns} />,
    );
  const rows = () =>
    Array.from(
      view.container.querySelectorAll("[data-pretable-tool-column-row]"),
    ) as HTMLElement[];
  if (captured.current === null) {
    throw new Error("onGridReady never fired: no grid captured at mount");
  }
  const grid = captured.current;
  return {
    view,
    rerenderColumns,
    grid,
    rows,
    rowByLabel: (label: string) =>
      rows().find(
        (row) =>
          row.querySelector("[data-pretable-tool-column-label]")
            ?.textContent === label,
      ),
    rowLabels: () =>
      rows().map(
        (row) =>
          row.querySelector("[data-pretable-tool-column-label]")?.textContent,
      ),
    groupLabels: () =>
      Array.from(
        view.container.querySelectorAll("[data-pretable-tool-group-label]"),
      ).map((el) => el.textContent),
    /** Group label + row label texts in DOM order — the subgrouping proof. */
    listSequence: () =>
      Array.from(
        view.container.querySelectorAll(
          "[data-pretable-tool-group-label], [data-pretable-tool-column-label]",
        ),
      ).map((el) => el.textContent),
    toggleFor: (label: string) =>
      rows()
        .find(
          (row) =>
            row.querySelector("[data-pretable-tool-column-label]")
              ?.textContent === label,
        )
        ?.querySelector("[data-pretable-tool-column-toggle]") as
        HTMLButtonElement | undefined,
    search: () =>
      view.container.querySelector(
        "[data-pretable-tool-search]",
      ) as HTMLInputElement,
    reset: () =>
      view.container.querySelector(
        "[data-pretable-tool-reset]",
      ) as HTMLButtonElement,
    drawnHeaderIds: () =>
      Array.from(
        view.container.querySelectorAll(
          "[data-pretable-header-cell][data-pretable-column-id]",
        ),
      ).map((el) => el.getAttribute("data-pretable-column-id")),
    kebabFor: (label: string) =>
      rows()
        .find(
          (row) =>
            row.querySelector("[data-pretable-tool-column-label]")
              ?.textContent === label,
        )
        ?.querySelector("button[data-pretable-tool-row-menu-button]") as
        HTMLButtonElement | undefined,
    /** The pin menu lives in an OverlayPortal, so it is queried on document. */
    menu: () =>
      document.querySelector(
        "[data-pretable-column-menu]",
      ) as HTMLElement | null,
    menuItems: () =>
      Array.from(
        document.querySelectorAll("[data-pretable-menu-item]"),
      ) as HTMLButtonElement[],
    engineLayout: () =>
      grid.getState().columnLayout.map((entry) => ({
        id: entry.id,
        pinned: entry.pinned ?? null,
        hidden: entry.hidden === true,
      })),
  };
}

describe("columns section", () => {
  it("lists every layout column in layout order, subgrouped by pin state, hidden rows present and marked", () => {
    const h = mountColumnsSection();
    // Layout order is the drawn order: [left][unpinned][right].
    expect(h.rowLabels()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect(h.listSequence()).toEqual([
      "Pinned left",
      "Alpha",
      "Columns",
      "Bravo",
      "Charlie",
      "Pinned right",
      "Delta",
    ]);
    // Full row anatomy: grip, toggle, label, kebab — grip and kebab inert.
    const row = h.rowByLabel("Bravo")!;
    expect(row.querySelector("[data-pretable-tool-row-grip]")).not.toBeNull();
    expect(
      row.querySelector("[data-pretable-tool-column-toggle]"),
    ).not.toBeNull();
    const kebab = row.querySelector(
      "button[data-pretable-tool-row-menu-button]",
    );
    expect(kebab).not.toBeNull();
    // Wired since Task 8: a closed menu button announces itself as such.
    expect(kebab).toHaveAttribute("aria-haspopup", "menu");
    expect(kebab).toHaveAttribute("aria-expanded", "false");

    // A hidden column stays listed at its position, unchecked and marked.
    act(() => h.grid.setColumnVisible("b", false));
    expect(h.rowLabels()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    const hiddenRow = h.rowByLabel("Bravo")!;
    expect(hiddenRow.getAttribute("data-pretable-column-hidden")).toBe("true");
    expect(h.toggleFor("Bravo")).toHaveAttribute("aria-checked", "false");
    expect(h.toggleFor("Alpha")).toHaveAttribute("aria-checked", "true");
    expect(
      h.rowByLabel("Alpha")!.hasAttribute("data-pretable-column-hidden"),
    ).toBe(false);
  });

  it("excludes the derived group column and the selection column while the engine still draws them", async () => {
    const h = mountColumnsSection({ withRowSelect: true, rowGroups: ["c"] });
    await waitFor(() => {
      // Non-vacuous: both synthetic columns really are in the engine layout.
      const ids = h.engineLayout().map((entry) => entry.id);
      expect(ids).toContain(GROUP_COLUMN_ID);
      expect(ids).toContain(ROW_SELECT_COLUMN_ID);
    });
    // Grouped-away "c" leaves the layout entirely under the default
    // hideGroupedColumns, so the panel lists the remaining schema columns.
    expect(h.rowLabels()).toEqual(["Alpha", "Bravo", "Delta"]);
  });

  it("unchecking hides the column in the grid; the row stays, dimmed", () => {
    const h = mountColumnsSection();
    expect(h.drawnHeaderIds()).toEqual(["a", "b", "c", "d"]);

    fireEvent.click(h.toggleFor("Bravo")!);

    // The engine records the hide…
    expect(h.engineLayout()).toContainEqual({
      id: "b",
      pinned: null,
      hidden: true,
    });
    // …the drawn grid loses the column…
    expect(h.drawnHeaderIds()).toEqual(["a", "c", "d"]);
    // …and the panel keeps the row, dimmed and unchecked.
    const row = h.rowByLabel("Bravo")!;
    expect(row.getAttribute("data-pretable-column-hidden")).toBe("true");
    expect(h.toggleFor("Bravo")).toHaveAttribute("aria-checked", "false");

    // Re-checking restores the column at its old position.
    fireEvent.click(h.toggleFor("Bravo")!);
    expect(h.drawnHeaderIds()).toEqual(["a", "b", "c", "d"]);
    expect(
      h.rowByLabel("Bravo")!.hasAttribute("data-pretable-column-hidden"),
    ).toBe(false);
  });

  it("search narrows rows case-insensitively and hides emptied subgroup labels", () => {
    const h = mountColumnsSection();
    fireEvent.change(h.search(), { target: { value: "RA" } });
    expect(h.rowLabels()).toEqual(["Bravo"]);
    expect(h.groupLabels()).toEqual(["Columns"]);

    fireEvent.change(h.search(), { target: { value: "delta" } });
    expect(h.rowLabels()).toEqual(["Delta"]);
    expect(h.groupLabels()).toEqual(["Pinned right"]);

    fireEvent.change(h.search(), { target: { value: "" } });
    expect(h.rowLabels()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect(h.groupLabels()).toEqual(["Pinned left", "Columns", "Pinned right"]);
  });

  it("reset after hide+pin+reorder restores the initial layout on the engine", () => {
    const h = mountColumnsSection();
    act(() => {
      h.grid.setColumnVisible("b", false);
      h.grid.setColumnPinned("c", "left");
      h.grid.setColumnOrder(["d", "c", "b", "a"]);
    });
    // Sanity: the layout really moved before reset.
    expect(h.engineLayout()).not.toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);

    fireEvent.click(h.reset());

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
  });

  it("reset replays the layout captured at SURFACE mount, even when the pane opened later", () => {
    // The pane starts closed, the layout is mutated, THEN the pane opens: a
    // section-mount capture would treat the mutated layout as the baseline.
    const h = mountColumnsSection({ open: false });
    act(() => {
      h.grid.setColumnVisible("b", false);
      h.grid.setColumnPinned("c", "left");
    });

    fireEvent.click(h.view.getByRole("tab", { name: "Columns" }));
    fireEvent.click(h.reset());

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
  });

  it("reset keeps a column ADDED since mount at its current position while restoring the initial ids", () => {
    // "e" joins the roster after the surface captured its baseline, so the
    // reset has no initial state for it: the order replay must splice it back
    // at its CURRENT index, not drop it (setColumnOrder demands every id) and
    // not shove it to the end.
    const h = mountColumnsSection();
    act(() => {
      h.rerenderColumns([...sectionColumns, { id: "e", header: "Echo" }]);
    });
    act(() => {
      // Park "e" mid-list AND shuffle the initial ids around it: "keep e's
      // position" must be distinguishable from "append it", and the initial
      // ids being out of order is what makes a skipped order replay visible
      // at all — with them already in initial order, setColumnOrder is a
      // no-op and deleting it would go undetected.
      h.grid.setColumnOrder(["a", "c", "e", "b", "d"]);
      h.grid.setColumnVisible("c", false);
    });
    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "c", pinned: null, hidden: true },
      { id: "e", pinned: null, hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);

    fireEvent.click(h.reset());

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "e", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
  });

  it("shows an empty-state line when the search matches nothing", () => {
    const h = mountColumnsSection();
    const empty = () =>
      h.view.container.querySelector("[data-pretable-tool-empty]");
    expect(empty()).toBeNull();

    fireEvent.change(h.search(), { target: { value: "zzz" } });
    expect(h.rows()).toHaveLength(0);
    expect(empty()).not.toBeNull();
    expect(empty()?.textContent).toBe("No columns match");

    fireEvent.change(h.search(), { target: { value: "" } });
    expect(empty()).toBeNull();
  });

  it("reset skips a column REMOVED since mount instead of naming a stale id", () => {
    // "d" is in the captured baseline but gone from the roster: the order
    // replay must filter it out, or setColumnOrder throws invalid-ui-state on
    // the stale id and the reset dies mid-flight.
    const h = mountColumnsSection();
    act(() => {
      h.rerenderColumns(sectionColumns.filter((column) => column.id !== "d"));
    });
    act(() => {
      h.grid.setColumnOrder(["c", "b", "a"]);
      h.grid.setColumnVisible("b", false);
    });
    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "b", pinned: null, hidden: true },
    ]);

    fireEvent.click(h.reset());

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
    ]);
  });
});

/* ---- Task 8: the per-row pin menu -------------------------------------- */

/** Open a row's kebab the way a pointer does: pointerdown, then click. */
function openKebab(button: HTMLElement) {
  fireEvent.pointerDown(button);
  fireEvent.click(button);
}

describe("columns section pin menu", () => {
  it("opens a role=menu with Pin left / Pin right / Unpin, the current state disabled", () => {
    const h = mountColumnsSection();
    const kebab = h.kebabFor("Bravo")!;
    expect(kebab).toHaveAttribute("aria-haspopup", "menu");
    expect(kebab).toHaveAttribute("aria-expanded", "false");

    openKebab(kebab);

    expect(kebab).toHaveAttribute("aria-expanded", "true");
    const menu = h.menu()!;
    expect(menu).not.toBeNull();
    expect(menu).toHaveAttribute("role", "menu");
    // The popover styling contract: portal box surface + menu container.
    expect(menu.hasAttribute("data-pretable-popover")).toBe(true);
    // Portaled, not inline: OverlayPortal mounts into document.body because
    // the viewport's `contain: content` traps AND clips `position: fixed`
    // descendants — jsdom cannot see that clipping, so the DOM location is
    // the enforceable proxy. An inline render would parent it in the pane.
    expect(menu.closest("[data-pretable-overlay-root]")?.parentElement).toBe(
      document.body,
    );
    expect(
      h.view.container.querySelector("[data-pretable-tool-pane]"),
    ).not.toContainElement(menu);
    const items = h.menuItems();
    expect(items.map((item) => item.textContent)).toEqual([
      "Pin left",
      "Pin right",
      "Unpin",
      "Auto width",
    ]);
    // The pin items are commands; the trailing auto-width item is the menu's
    // one checkbox (SP5) — its own describe covers the toggle behavior.
    for (const item of items.slice(0, 3)) {
      expect(item).toHaveAttribute("role", "menuitem");
    }
    expect(items[3]).toHaveAttribute("role", "menuitemcheckbox");
    // Bravo is unpinned, so Unpin is the current state.
    expect(items.map((item) => item.disabled)).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  it("rules off the one-shot commands from the mode-bit checkbox", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Bravo")!);

    const menu = document.querySelector("[data-pretable-column-menu]")!;
    const separators = menu.querySelectorAll("[data-pretable-menu-separator]");
    expect(separators).toHaveLength(1);
    expect(separators[0]).toHaveAttribute("role", "separator");

    // Between the last command and the checkbox, not anywhere in the list:
    // the two kinds of item are what it divides.
    const children = Array.from(menu.children);
    const items = h.menuItems();
    expect(children.indexOf(separators[0]!)).toBe(
      children.indexOf(items[2]!) + 1,
    );
    expect(children.indexOf(items[3]!)).toBe(
      children.indexOf(separators[0]!) + 1,
    );

    // A separator is not an item: the roving contract queries menu items, so
    // it must not become a focus stop.
    expect(separators[0]).not.toHaveAttribute("data-pretable-menu-item");
  });

  it("disables the matching pin item for an already-pinned column", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Alpha")!);
    // Alpha is pinned left.
    expect(h.menuItems().map((item) => item.disabled)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("Pin right calls setColumnPinned, moves the row to the Pinned-right subgroup, keeps a hidden column hidden, and refocuses the kebab", () => {
    const h = mountColumnsSection();
    // Hidden first: pinning must not reveal the column.
    act(() => h.grid.setColumnVisible("b", false));

    openKebab(h.kebabFor("Bravo")!);
    fireEvent.click(
      h.menuItems().find((item) => item.textContent === "Pin right")!,
    );

    expect(h.engineLayout()).toContainEqual({
      id: "b",
      pinned: "right",
      hidden: true,
    });
    // The row now lists under Pinned right — after the group label, with the
    // still-hidden marking intact.
    expect(h.listSequence()).toEqual([
      "Pinned left",
      "Alpha",
      "Columns",
      "Charlie",
      "Pinned right",
      "Bravo",
      "Delta",
    ]);
    expect(
      h.rowByLabel("Bravo")!.getAttribute("data-pretable-column-hidden"),
    ).toBe("true");
    // Selecting closes the menu and hands focus back to the (remounted) kebab.
    expect(h.menu()).toBeNull();
    expect(h.kebabFor("Bravo")).toHaveFocus();
    expect(h.kebabFor("Bravo")).toHaveAttribute("aria-expanded", "false");
  });

  it("Unpin returns a pinned column to the unpinned subgroup", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Delta")!);
    fireEvent.click(
      h.menuItems().find((item) => item.textContent === "Unpin")!,
    );
    expect(h.engineLayout()).toContainEqual({
      id: "d",
      pinned: null,
      hidden: false,
    });
    expect(h.groupLabels()).toEqual(["Pinned left", "Columns"]);
  });

  it("Escape closes, refocuses the kebab, and does NOT yank focus to the rail tab", () => {
    const h = mountColumnsSection();
    const kebab = h.kebabFor("Bravo")!;
    openKebab(kebab);
    const focused = document.activeElement as HTMLElement;
    expect(focused).toHaveAttribute("data-pretable-menu-item");

    fireEvent.keyDown(focused, { key: "Escape" });

    expect(h.menu()).toBeNull();
    expect(kebab).toHaveFocus();
    expect(kebab).toHaveAttribute("aria-expanded", "false");
    // The pane's own Escape handler checks defaultPrevented; had the menu not
    // prevented it, focus would have landed here instead of on the kebab.
    expect(h.view.getByRole("tab", { name: "Columns" })).not.toHaveFocus();
  });

  it("focuses the first enabled item on open and roves with ArrowDown/ArrowUp, skipping the disabled item", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Bravo")!);
    const [pinLeft, pinRight, unpin, autoWidth] = h.menuItems();
    expect(pinLeft).toHaveFocus();
    expect(unpin!.disabled).toBe(true);

    fireEvent.keyDown(pinLeft!, { key: "ArrowDown" });
    expect(pinRight).toHaveFocus();
    // Skips the disabled Unpin to the auto-width toggle (SP5)…
    fireEvent.keyDown(pinRight!, { key: "ArrowDown" });
    expect(autoWidth).toHaveFocus();
    // …then wraps back to the top, and reverses the same way.
    fireEvent.keyDown(autoWidth!, { key: "ArrowDown" });
    expect(pinLeft).toHaveFocus();
    fireEvent.keyDown(pinLeft!, { key: "ArrowUp" });
    expect(autoWidth).toHaveFocus();
  });

  it("follows its kebab through a scroll of the list box, and closes when the anchor scrolls off-screen", () => {
    // jsdom has no layout, so the kebab reports its own rects: a real one at
    // open, a moved one after "scrolling". Non-zero sizes on purpose — the
    // popover machinery treats 0x0 as "cannot measure, do not act".
    const h = mountColumnsSection();
    const kebab = h.kebabFor("Bravo")!;
    kebab.getBoundingClientRect = () => new DOMRect(300, 100, 24, 24);
    openKebab(kebab);
    expect(h.menu()!.style.top).toBe("128px"); // rect.bottom (124) + 4 gap

    // The list box scrolls; the row (and its kebab) is now higher up. Scroll
    // does not bubble, so this only reaches a capture-phase window listener.
    kebab.getBoundingClientRect = () => new DOMRect(300, 60, 24, 24);
    const section = h.view.container.querySelector(
      "[data-pretable-tool-section]",
    )!;
    fireEvent.scroll(section);

    // The menu re-anchored instead of drifting (or closing mid-scroll).
    expect(h.menu()).not.toBeNull();
    expect(h.menu()!.style.top).toBe("88px");

    // Scrolled clean out of the window: nothing left to point at — close.
    kebab.getBoundingClientRect = () => new DOMRect(300, 2000, 24, 24);
    fireEvent.scroll(section);
    expect(h.menu()).toBeNull();
    expect(kebab).toHaveAttribute("aria-expanded", "false");
  });

  it("searching the open row out closes the menu; clearing the search does not resurrect it", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Bravo")!);
    expect(h.menu()).not.toBeNull();

    fireEvent.change(h.search(), { target: { value: "delta" } });
    // The row is gone from the list, so a menu for it has nothing to anchor
    // to — and its STATE is cleared, not just its rendering suppressed.
    expect(h.menu()).toBeNull();

    fireEvent.change(h.search(), { target: { value: "" } });
    // No zombie remount at a stale rect, no focus steal.
    expect(h.menu()).toBeNull();
    expect(h.kebabFor("Bravo")).toHaveAttribute("aria-expanded", "false");
    expect(h.kebabFor("Bravo")).not.toHaveFocus();
  });

  it("closes on an outside pointerdown without stealing focus", () => {
    const h = mountColumnsSection();
    openKebab(h.kebabFor("Bravo")!);
    expect(h.menu()).not.toBeNull();

    fireEvent.pointerDown(document.body);

    expect(h.menu()).toBeNull();
    expect(h.kebabFor("Bravo")).not.toHaveFocus();
  });
});

/* ---- SP5 Task 3: the row menu's auto-width toggle ----------------------- */

/**
 * The semantic under test is the MODE BIT, not a content fit (spec Fact 2):
 * auto membership means the RENDERER owns the drawn width (its 140px
 * fallback in jsdom, or a flex share), while manual means the ENGINE's
 * stored width draws. Nothing measures cell content anywhere in this path,
 * so every width assertion below reads which OWNER the drawn header width
 * follows — never a fit-to-content claim.
 */
describe("columns section row menu — auto width toggle", () => {
  /** One declared width (manual at mount), one undeclared (auto at mount). */
  const widthColumns: PretableColumn<SectionRow>[] = [
    { id: "a", header: "Alpha", widthPx: 120 },
    { id: "b", header: "Bravo" },
  ];
  /** layout-core's `DEFAULT_COLUMN_WIDTH_PX` — what an auto column draws
   *  at, and (since the width-default unification) ALSO what the engine
   *  stores for a column that declared none: one number, so toggling auto
   *  off on a never-resized column freezes in place instead of jumping. */
  const RENDERER_AUTO_WIDTH = 140;

  const drawnWidth = (
    h: ReturnType<typeof mountColumnsSection>,
    columnId: string,
  ) => {
    const cell = h.view.container.querySelector(
      `[data-pretable-header-cell][data-pretable-column-id="${columnId}"]`,
    ) as HTMLElement | null;
    if (cell === null) throw new Error(`No header cell for ${columnId}`);
    return Number.parseFloat(cell.style.width.replace("px", ""));
  };

  const autoWidthItem = (h: ReturnType<typeof mountColumnsSection>) => {
    const item = h
      .menuItems()
      .find((candidate) => candidate.textContent === "Auto width");
    if (item === undefined) throw new Error("No Auto width item in the menu");
    return item;
  };

  it("reflects the live set: a declared-width column opens unchecked, an undeclared one checked", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    openKebab(h.kebabFor("Alpha")!);
    let item = autoWidthItem(h);
    expect(item).toHaveAttribute("role", "menuitemcheckbox");
    expect(item).toHaveAttribute("aria-checked", "false");
    fireEvent.keyDown(item, { key: "Escape" });

    openKebab(h.kebabFor("Bravo")!);
    item = autoWidthItem(h);
    expect(item).toHaveAttribute("role", "menuitemcheckbox");
    expect(item).toHaveAttribute("aria-checked", "true");
  });

  it("toggling flips the PRESSED row's column only, stays open, and aria-checked follows live", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    // Mount state: "a" manual at its declared width, "b" auto at the
    // renderer's default.
    expect(drawnWidth(h, "a")).toBe(120);
    expect(drawnWidth(h, "b")).toBe(RENDERER_AUTO_WIDTH);

    openKebab(h.kebabFor("Bravo")!);
    const item = autoWidthItem(h);
    fireEvent.click(item);

    // Checkbox semantics: the toggle applied and the menu STAYED open, its
    // aria-checked state updated in place (the pin items close; a mode bit
    // does not — the native menuitemcheckbox pattern).
    expect(h.menu()).not.toBeNull();
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "false");
    // Off ⇒ manual at the ENGINE's stored width. For a never-resized
    // undeclared column that stored width IS the renderer's default (the
    // unification), so the pixel does not move — the aria-checked flip
    // above is the membership proof here; column-auto-width.test.tsx pins
    // the freeze at a distinguishable width. The OTHER column is untouched:
    // the write carried the pressed row's id, not some fixed one.
    expect(drawnWidth(h, "b")).toBe(RENDERER_AUTO_WIDTH);
    expect(drawnWidth(h, "a")).toBe(120);

    // And back on: the renderer owns the width again.
    fireEvent.click(autoWidthItem(h));
    expect(h.menu()).not.toBeNull();
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "true");
    expect(drawnWidth(h, "b")).toBe(RENDERER_AUTO_WIDTH);
  });

  it("turning auto ON hands a declared-width column to the renderer, without erasing the store", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    openKebab(h.kebabFor("Alpha")!);
    fireEvent.click(autoWidthItem(h));

    expect(drawnWidth(h, "a")).toBe(RENDERER_AUTO_WIDTH);
    // Non-destructive: the engine still remembers the declared width, so
    // toggling back off restores 120, not a default.
    fireEvent.click(autoWidthItem(h));
    expect(drawnWidth(h, "a")).toBe(120);
  });

  it("is reachable by arrow roving, toggles from the keyboard focus, and Escape still closes with focus return", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    const kebab = h.kebabFor("Bravo")!;
    openKebab(kebab);
    const [first] = h.menuItems();
    expect(first).toHaveFocus();

    // ArrowUp wraps from the first enabled item to the LAST — the toggle.
    fireEvent.keyDown(first!, { key: "ArrowUp" });
    const item = autoWidthItem(h);
    expect(item).toHaveFocus();

    // Activation: a native <button> synthesizes click from Enter/Space, so
    // the click event IS the keyboard activation path jsdom can exercise.
    fireEvent.click(item);
    expect(h.menu()).not.toBeNull();
    expect(autoWidthItem(h)).toHaveFocus();
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "false");

    fireEvent.keyDown(autoWidthItem(h), { key: "Escape" });
    expect(h.menu()).toBeNull();
    expect(kebab).toHaveFocus();
  });

  it("a manual setColumnWidth shows unchecked on next open (old behavior reflected)", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    act(() => h.grid.setColumnWidth("b", 200));
    expect(drawnWidth(h, "b")).toBe(200);

    openKebab(h.kebabFor("Bravo")!);
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "false");
  });

  it("Reset columns restores the initial auto set through the UI, both directions", () => {
    const h = mountColumnsSection({ columns: widthColumns });
    // Drift both ways through the menu itself.
    openKebab(h.kebabFor("Alpha")!);
    fireEvent.click(autoWidthItem(h)); // "a": manual → auto
    fireEvent.keyDown(autoWidthItem(h), { key: "Escape" });
    openKebab(h.kebabFor("Bravo")!);
    fireEvent.click(autoWidthItem(h)); // "b": auto → manual
    fireEvent.keyDown(autoWidthItem(h), { key: "Escape" });
    expect(drawnWidth(h, "a")).toBe(RENDERER_AUTO_WIDTH);
    // "b" froze at its stored width — the renderer's default, same pixel
    // (the unification); the aria-checked reads below carry membership.
    expect(drawnWidth(h, "b")).toBe(RENDERER_AUTO_WIDTH);

    fireEvent.click(h.reset());

    // "a" declared a width → back to manual at it; "b" declared none →
    // back to auto at the renderer's width.
    expect(drawnWidth(h, "a")).toBe(120);
    expect(drawnWidth(h, "b")).toBe(RENDERER_AUTO_WIDTH);
    openKebab(h.kebabFor("Alpha")!);
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "false");
    fireEvent.keyDown(autoWidthItem(h), { key: "Escape" });
    openKebab(h.kebabFor("Bravo")!);
    expect(autoWidthItem(h)).toHaveAttribute("aria-checked", "true");
  });
});

/* ---- Task 9: drag reorder + keyboard alternative ------------------------ */

/** The row's drag handle, focusable since Task 9. */
function gripFor(
  h: ReturnType<typeof mountColumnsSection>,
  label: string,
): HTMLElement {
  const grip = h
    .rowByLabel(label)
    ?.querySelector("[data-pretable-tool-row-grip]") as HTMLElement | null;
  if (!grip) throw new Error(`No grip rendered for ${label}`);
  return grip;
}

describe("columns section reorder", () => {
  it("makes each grip a focusable button with the chord announced", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Bravo");
    expect(grip).toHaveAttribute("role", "button");
    expect(grip).toHaveAttribute("tabindex", "0");
    expect(grip).toHaveAccessibleName("Reorder Bravo");
    expect(grip).toHaveAttribute(
      "aria-keyshortcuts",
      "Shift+ArrowUp Shift+ArrowDown",
    );
  });

  it("Shift+ArrowDown swaps the row with its in-group neighbor on the ENGINE and refocuses its grip", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Bravo");
    grip.focus();

    fireEvent.keyDown(grip, { key: "ArrowDown", shiftKey: true });

    expect(h.engineLayout().map((e) => e.id)).toEqual(["a", "c", "b", "d"]);
    expect(h.rowLabels()).toEqual(["Alpha", "Charlie", "Bravo", "Delta"]);
    // The drawn grid follows — the feature, not just the panel's list.
    expect(h.drawnHeaderIds()).toEqual(["a", "c", "b", "d"]);
    expect(gripFor(h, "Bravo")).toHaveFocus();
  });

  it("Shift+ArrowUp at a subgroup boundary re-pins into the group above, landing last of it", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Bravo");
    grip.focus();

    fireEvent.keyDown(grip, { key: "ArrowUp", shiftKey: true });

    expect(h.engineLayout()).toContainEqual({
      id: "b",
      pinned: "left",
      hidden: false,
    });
    expect(h.listSequence()).toEqual([
      "Pinned left",
      "Alpha",
      "Bravo",
      "Columns",
      "Charlie",
      "Pinned right",
      "Delta",
    ]);
    expect(gripFor(h, "Bravo")).toHaveFocus();
  });

  it("Shift+ArrowUp on a pinned-right row re-pins it to the unpinned group, landing last of it", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Delta");
    grip.focus();

    fireEvent.keyDown(grip, { key: "ArrowUp", shiftKey: true });

    expect(h.engineLayout()).toContainEqual({
      id: "d",
      pinned: null,
      hidden: false,
    });
    expect(h.listSequence()).toEqual([
      "Pinned left",
      "Alpha",
      "Columns",
      "Bravo",
      "Charlie",
      "Delta",
    ]);
  });

  it("Shift+ArrowDown from the bottom of Pinned-left lands FIRST of the unpinned group", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Alpha");
    grip.focus();

    fireEvent.keyDown(grip, { key: "ArrowDown", shiftKey: true });

    // orderPinnedColumns' stable partition: the unpinned columns all FOLLOW
    // the ex-pinned row in layout order, so unpinning drops it in ahead of
    // them — first of the group below, mirroring ArrowUp's last-of-above.
    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: null, hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
    expect(h.listSequence()).toEqual([
      "Columns",
      "Alpha",
      "Bravo",
      "Charlie",
      "Pinned right",
      "Delta",
    ]);
    expect(gripFor(h, "Alpha")).toHaveFocus();
  });

  it("crosses a boundary while a search filter is active — filtered-out ids keep their places", () => {
    const h = mountColumnsSection();
    // "l" matches Alpha, Charlie, Delta; Bravo is filtered OUT, so the
    // rendered neighbor above Charlie is Alpha, across the pin boundary.
    fireEvent.change(h.search(), { target: { value: "l" } });
    expect(h.rowLabels()).toEqual(["Alpha", "Charlie", "Delta"]);

    const grip = gripFor(h, "Charlie");
    grip.focus();
    fireEvent.keyDown(grip, { key: "ArrowUp", shiftKey: true });

    // Charlie re-pins left and lands LAST of that group; the unrendered
    // Bravo keeps its slot in the unpinned group untouched.
    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "c", pinned: "left", hidden: false },
      { id: "b", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
  });

  it("does not wrap or commit at the list's ends", () => {
    const h = mountColumnsSection();
    const before = h.engineLayout();

    const first = gripFor(h, "Alpha");
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowUp", shiftKey: true });
    const last = gripFor(h, "Delta");
    last.focus();
    fireEvent.keyDown(last, { key: "ArrowDown", shiftKey: true });

    expect(h.engineLayout()).toEqual(before);
  });

  it("moves a HIDDEN row like any other — hidden ids ride the order write", () => {
    const h = mountColumnsSection();
    act(() => h.grid.setColumnVisible("c", false));

    const grip = gripFor(h, "Charlie");
    grip.focus();
    fireEvent.keyDown(grip, { key: "ArrowUp", shiftKey: true });

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "c", pinned: null, hidden: true },
      { id: "b", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
    ]);
  });

  it("ignores arrows without the Shift modifier", () => {
    const h = mountColumnsSection();
    const before = h.engineLayout();
    const grip = gripFor(h, "Bravo");
    grip.focus();

    fireEvent.keyDown(grip, { key: "ArrowDown" });

    expect(h.engineLayout()).toEqual(before);
  });

  it("marks the row while a pointer drag is in flight, draws the indicator, and mutates NOTHING until drop", () => {
    const h = mountColumnsSection();
    const before = h.engineLayout();
    const grip = gripFor(h, "Bravo");
    const row = h.rowByLabel("Bravo")!;

    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    // Under the 5px threshold: still a press, not a drag.
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 12 });
    expect(row.hasAttribute("data-pretable-tool-row-dragging")).toBe(false);

    // Past the threshold. jsdom rects are all 0×0, so the pure function
    // (the tested geometry authority) resolves "after the last row" — the
    // point here is the drag STATE, not the target.
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 60 });
    expect(row.hasAttribute("data-pretable-tool-row-dragging")).toBe(true);
    expect(
      h.view.container.querySelector("[data-pretable-tool-drop-indicator]"),
    ).not.toBeNull();
    // Commit on drop, never mid-drag.
    expect(h.engineLayout()).toEqual(before);

    // A cancel abandons the gesture: state cleared, engine untouched.
    fireEvent.pointerCancel(grip, { pointerId: 1 });
    expect(row.hasAttribute("data-pretable-tool-row-dragging")).toBe(false);
    expect(
      h.view.container.querySelector("[data-pretable-tool-drop-indicator]"),
    ).toBeNull();
    expect(h.engineLayout()).toEqual(before);
  });

  it("commits the move on pointer RELEASE — the drop lands on the engine", () => {
    const h = mountColumnsSection();
    const grip = gripFor(h, "Bravo");

    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 60 });
    // jsdom rects are all 0×0, so the geometry authority resolves "after the
    // last row" of the LAST rendered subgroup: the release re-pins Bravo
    // right and appends it after Delta — a real commit through the shared
    // machine's release path, the half the cancel tests cannot pin.
    fireEvent.pointerUp(grip, { pointerId: 1, clientX: 10, clientY: 60 });

    expect(h.engineLayout()).toEqual([
      { id: "a", pinned: "left", hidden: false },
      { id: "c", pinned: null, hidden: false },
      { id: "d", pinned: "right", hidden: false },
      { id: "b", pinned: "right", hidden: false },
    ]);
  });

  it("captures the pointer AT pointerdown, not after the threshold", () => {
    // Load-bearing on a ~16px handle: engines rAF-coalesce pointermoves, so
    // the first delivered move can already be outside the grip — a capture
    // taken in the move handler never happens and the drag silently dies.
    // jsdom has no setPointerCapture, so the timing is pinned with a spy.
    const h = mountColumnsSection();
    const grip = gripFor(h, "Bravo");
    const capture = vi.fn();
    (
      grip as HTMLElement & { setPointerCapture: typeof capture }
    ).setPointerCapture = capture;

    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 7,
      clientX: 10,
      clientY: 10,
    });

    expect(capture).toHaveBeenCalledWith(7);
  });

  it("Escape mid-drag cancels: state cleared, indicator gone, engine untouched — and the drop never commits", () => {
    const h = mountColumnsSection();
    const before = h.engineLayout();
    const grip = gripFor(h, "Bravo");
    const row = h.rowByLabel("Bravo")!;

    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(grip, { pointerId: 1, clientX: 10, clientY: 60 });
    expect(row.hasAttribute("data-pretable-tool-row-dragging")).toBe(true);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(row.hasAttribute("data-pretable-tool-row-dragging")).toBe(false);
    expect(
      h.view.container.querySelector("[data-pretable-tool-drop-indicator]"),
    ).toBeNull();
    expect(h.engineLayout()).toEqual(before);

    // The release that ends the abandoned gesture must not resurrect it.
    fireEvent.pointerUp(grip, { pointerId: 1, clientX: 10, clientY: 60 });
    expect(h.engineLayout()).toEqual(before);
  });

  it("starting a drag on a grip closes an open pin menu via the outside-pointerdown path", () => {
    const h = mountColumnsSection();
    fireEvent.click(h.kebabFor("Charlie")!);
    expect(h.menu()).not.toBeNull();

    fireEvent.pointerDown(gripFor(h, "Bravo"), {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });

    expect(h.menu()).toBeNull();
  });
});

/* ---- Task 6: the filters section on the rail ---------------------------- */

type FilterSectionRow = { id: string; name: string; amount: number };

const filterSectionRows: FilterSectionRow[] = [
  { id: "r1", name: "Alpha", amount: 1 },
  { id: "r2", name: "Beta", amount: 2 },
];
const filterSectionColumns: PretableColumn<FilterSectionRow>[] = [
  { id: "name", header: "Name" },
  { id: "amount", header: "Amount", type: "number" },
];

function mountFiltersSection(options?: {
  columns?: PretableColumn<FilterSectionRow>[];
}) {
  const captured = {
    current: null as PretableSurfaceGrid<
      FilterSectionRow,
      string,
      readonly PretableColumn<FilterSectionRow>[]
    > | null,
  };
  const queries =
    vi.fn<
      (query: {
        filters: readonly unknown[];
        sort: readonly unknown[];
        rowGroups: readonly unknown[];
      }) => void
    >();
  const surface = (messages?: PretableSurfaceMessages) => (
    <PretableSurface<FilterSectionRow>
      ariaLabel="Filters section grid"
      {...(messages === undefined ? {} : { messages })}
      onQueryChange={queries}
      columns={options?.columns ?? filterSectionColumns}
      rows={filterSectionRows}
      getRowId={(r: FilterSectionRow) => r.id}
      onGridReady={(g: unknown) => {
        captured.current = g as PretableSurfaceGrid<
          FilterSectionRow,
          string,
          readonly PretableColumn<FilterSectionRow>[]
        >;
      }}
      toolPanel={{ defaultActiveSection: "filters" }}
      viewportHeight={300}
    />
  );
  const view = render(surface());
  if (captured.current === null) {
    throw new Error("onGridReady never fired: no grid captured at mount");
  }
  const grid = captured.current;
  const q = <T extends Element>(selector: string) =>
    view.container.querySelector(selector) as T | null;
  return {
    grid,
    queries,
    /**
     * Re-render with a FRESH `messages` object, which is the cheapest way to
     * dirty the descriptor memo from outside: `effectiveMessages` keys on the
     * prop's identity, so the whole descriptor array — and the element the
     * pane renders — is rebuilt.
     */
    dirtyDescriptorMemo: () => view.rerender(surface({})),
    addFilter: () =>
      Array.from(
        view.container.querySelectorAll("[data-pretable-filter-add]"),
      ).find((el) => el.textContent === "+ filter") as HTMLButtonElement,
    rows: () =>
      Array.from(
        view.container.querySelectorAll("[data-pretable-filter-row]"),
      ) as HTMLElement[],
    columnPicker: () => q<HTMLElement>("[data-pretable-filter-row-column]"),
    operator: () => q<HTMLElement>("[data-pretable-filter-row-operator]"),
    value: () => q<HTMLInputElement>("[data-pretable-filter-row-value]"),
    drawnRowCount: () =>
      view.container.querySelectorAll("[data-pretable-row]").length,
  };
}

describe("filters section on the surface", () => {
  it("offers every filterable column by its header label, in column order", () => {
    const h = mountFiltersSection();
    fireEvent.click(h.addFilter());
    const picker = h.columnPicker();
    expect(picker).not.toBeNull();
    const listed = readOptions(picker!);
    expect(
      listed.values.map((value, at) => [value, listed.labels[at]]),
    ).toEqual([
      ["name", "Name"],
      ["amount", "Amount"],
    ]);
  });

  it("carries the column TYPE through, so a number column offers number operators", () => {
    const h = mountFiltersSection();
    fireEvent.click(h.addFilter());
    chooseOption(h.columnPicker()!, "amount");
    const operators = readOptions(h.operator()!).values;
    expect(operators).toContain("gt");
    expect(operators).not.toContain("contains");
  });

  it("commits through the surface's query write: the grid filters", () => {
    vi.useFakeTimers();
    try {
      const h = mountFiltersSection();
      expect(h.drawnRowCount()).toBe(2);

      fireEvent.click(h.addFilter());
      chooseOption(h.operator()!, "equals");
      fireEvent.change(h.value()!, { target: { value: "Alpha" } });
      act(() => {
        vi.advanceTimersByTime(250);
      });

      // The query the surface submitted, tree-shaped, and the grid it drew.
      expect(h.queries.mock.calls.at(-1)?.[0].filters).toEqual([
        { columnId: "name", operator: "equals", value: "Alpha" },
      ]);
      expect(h.drawnRowCount()).toBe(1);
      // The OTHER axes rode through untouched — `queryWith`'s pass-through.
      expect(h.queries.mock.calls.at(-1)?.[0].sort).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads hidden LIVE from the engine layout, not from a memoized snapshot", () => {
    const h = mountFiltersSection();
    fireEvent.click(h.addFilter());
    expect(h.columnPicker()).toHaveAttribute("aria-label", "Filter column");

    // Nothing in the descriptor memo's deps moves when a column is hidden, so
    // a `hidden` baked in there would still say "visible" after this.
    act(() => {
      h.grid.setColumnVisible("name", false);
    });

    expect(h.columnPicker()).toHaveAttribute(
      "aria-label",
      "Filter column, hidden",
    );
  });

  /* ---- SP3b Task 8: the grouped-away marker (spec decision 11) ----------
     A grouped column is marked here ONLY while it is not drawn — grouped AND
     hide-grouped on. The freshness twin of the descriptor-stability test in
     `tool-panel-descriptor-stability.test.tsx`: these read engine state at
     render time, never out of the descriptor memo. */

  /**
   * Seed grouping through the public handle and await the settle — `setQuery`
   * settles cooperatively (async by design), so the write is not readable
   * synchronously. The grouping-controls harness' pattern.
   */
  const groupBy = async (
    h: ReturnType<typeof mountFiltersSection>,
    columnIds: string[],
  ) => {
    act(() => {
      // The CURRENT settled query rides through — this writes the grouping
      // axis, it must not wipe a filter tree an earlier step built.
      h.grid.setQuery({
        ...h.grid.rowModel.getState().snapshot.query,
        rowGroups: columnIds.map((columnId) => ({ columnId })),
      } as never);
    });
    await waitFor(() => {
      const levels = h.grid.rowModel.getState().snapshot.query
        .rowGroups as readonly { columnId: string }[];
      expect(levels.map((level) => level.columnId)).toEqual(columnIds);
    });
  };

  it("marks a grouped-away column 'grouped', and unmarks it once grouped columns draw again", async () => {
    const h = mountFiltersSection();
    // `hideGroupedColumns` ABSENT — the engine default, which HIDES grouped
    // columns. `name` is grouped and therefore absent from the header: the
    // marker's case.
    await groupBy(h, ["name"]);
    fireEvent.click(h.addFilter());
    // A grouped grid settles cooperatively, so the added row is awaited.
    await waitFor(() => {
      expect(h.rows()).toHaveLength(1);
    });

    expect(h.rows()[0]).toHaveAttribute(
      "data-pretable-filter-column-grouped",
      "true",
    );
    expect(h.columnPicker()).toHaveAttribute(
      "aria-label",
      "Filter column, grouped",
    );

    // Explicitly drawn again: the column is back in the header, there is
    // nothing to explain, so the marker goes — grouped alone is NOT marked.
    act(() => {
      h.grid.setHideGroupedColumns(false);
    });
    await waitFor(() => {
      expect(h.columnPicker()).toHaveAttribute("aria-label", "Filter column");
    });
    expect(h.rows()[0]).not.toHaveAttribute(
      "data-pretable-filter-column-grouped",
    );
  });

  it("keeps the two markers distinct, and 'hidden' wins when a column is both", async () => {
    const h = mountFiltersSection();
    await groupBy(h, ["name"]);
    // Sequenced, not rapid-fire: a grouped grid settles cooperatively, and
    // the second add builds on the tree the first one committed.
    fireEvent.click(h.addFilter());
    await waitFor(() => {
      expect(h.rows()).toHaveLength(1);
    });
    fireEvent.click(h.addFilter());
    await waitFor(() => {
      expect(h.rows()).toHaveLength(2);
    });
    const pickers = () =>
      h
        .rows()
        .map(
          (row) =>
            row.querySelector(
              "[data-pretable-filter-row-column]",
            ) as HTMLElement,
        );
    // Row 1 keeps the grouped-away column; row 2 filters a column hidden by
    // VISIBILITY. Both markers on screen at once, and distinct.
    chooseOption(pickers()[1]!, "amount");
    act(() => {
      h.grid.setColumnVisible("amount", false);
    });
    expect(pickers()[0]).toHaveAttribute(
      "aria-label",
      "Filter column, grouped",
    );
    expect(pickers()[1]).toHaveAttribute("aria-label", "Filter column, hidden");
    expect(h.rows()[1]).not.toHaveAttribute(
      "data-pretable-filter-column-grouped",
    );

    // BOTH states on one column — the hidden `amount` is now grouped too.
    // While it is grouped away it has left the drawn vocabulary entirely (its
    // layout entry, hidden flag included, is gone — the same reason the
    // columns section stops listing it), so the picker reports the one
    // absence the engine still states: "grouped", and exactly one marker.
    // The spec's hidden-first precedence lives in `FilterRow`, for any caller
    // that CAN state both; the engine as shipped never states the pair.
    // (That the visibility hide is FORGOTTEN when the column later re-enters
    // the layout is an engine seam predating this marker, flagged
    // separately — not pinned here.)
    await groupBy(h, ["name", "amount"]);
    // Awaited: `groupBy` settles the ENGINE, and the repaint that carries
    // the marker can trail it by a beat under load.
    await waitFor(() => {
      expect(pickers()[1]).toHaveAttribute(
        "aria-label",
        "Filter column, grouped",
      );
    });
    expect(h.rows()[1]).not.toHaveAttribute(
      "data-pretable-filter-column-hidden",
    );
  });

  it("keeps a half-typed draft across a repaint, and across a rebuilt descriptor", () => {
    const h = mountFiltersSection();
    fireEvent.click(h.addFilter());
    fireEvent.change(h.value()!, { target: { value: "Alph" } });

    // A repaint the section did not cause: a pin write, which republishes the
    // layout and re-renders the whole surface. Nothing in the descriptor
    // memo's deps moves, so this pins the ordinary case only.
    act(() => {
      h.grid.setColumnPinned("amount", "left");
    });
    expect(h.value()!.value).toBe("Alph");

    // And now the case the memo's deps rule is usually justified by: a fresh
    // `messages` object rebuilds the descriptor array and the element the
    // pane renders. The draft SURVIVES — React reconciles the pane's child by
    // position and type, so an unstable dep costs work, not state. Anything
    // that genuinely remounts the section (a key, a wrapper of a different
    // type, a section moved to another slot) would lose it, which is what
    // this asserts against.
    act(() => {
      h.dirtyDescriptorMemo();
    });
    expect(h.value()!.value).toBe("Alph");
  });

  it("omits a column the consumer marked unfilterable", () => {
    const h = mountFiltersSection({
      columns: [
        { id: "name", header: "Name" },
        { id: "amount", header: "Amount", type: "number", filterable: false },
      ],
    });
    fireEvent.click(h.addFilter());
    expect(readOptions(h.columnPicker()!).values).toEqual(["name"]);
  });
});

/* ---- Task 7: the panel speaks through the messages layer ---------------- */

/**
 * Every string the panel renders is a surface message, so these tests drive
 * the WHOLE thread — the `messages` prop, `effectiveMessages`, the descriptor
 * that hands them to a section, and the DOM the section produces. A unit test
 * on a section with a hand-built messages object would pass while the surface
 * forgot to pass anything at all.
 *
 * Each assertion is two-sided: the override is present AND the English it
 * replaced is gone. A one-sided check passes on a section that renders both.
 */
describe("tool panel messages", () => {
  /** Every string the panel renders, deduped and in document order. */
  const panelText = (container: HTMLElement) => {
    const panel = container.querySelector("[data-pretable-tool-pane]");
    if (panel === null) throw new Error("the pane is not open");
    const attrs = Array.from(panel.querySelectorAll("[aria-label]")).map(
      (el) => el.getAttribute("aria-label") ?? "",
    );
    const placeholders = Array.from(
      panel.querySelectorAll<HTMLInputElement>("input[placeholder]"),
    ).map((el) => el.placeholder);
    return [panel.textContent ?? "", ...attrs, ...placeholders].join("␟");
  };

  it("threads every columns-section string from the messages prop to the DOM", () => {
    const view = render(
      <PretableSurface
        ariaLabel="Columns messages grid"
        columns={sectionColumns}
        rows={sectionRows}
        getRowId={(r: SectionRow) => r.id}
        messages={{
          toolPanelColumnGroupLabel: ({ pinned }) => `GROUP:${pinned}`,
          toolPanelSearchColumnsLabel: () => "SEARCH-NAME",
          toolPanelSearchColumnsPlaceholder: () => "SEARCH-HINT",
          toolPanelResetColumnsLabel: () => "RESET",
          toolPanelReorderColumnLabel: ({ label }) => `REORDER:${label}`,
          toolPanelShowColumnLabel: ({ label }) => `SHOW:${label}`,
          toolPanelColumnMenuLabel: ({ label }) => `MENU:${label}`,
        }}
        toolPanel={{ defaultActiveSection: "columns" }}
        viewportHeight={300}
      />,
    );

    const text = panelText(view.container);
    for (const expected of [
      "GROUP:left",
      "GROUP:null",
      "GROUP:right",
      "SEARCH-NAME",
      "SEARCH-HINT",
      "RESET",
      "REORDER:Alpha",
      "SHOW:Alpha",
      "MENU:Alpha",
    ]) {
      expect(text).toContain(expected);
    }
    // The English each one replaced. `Columns` is the unpinned subgroup's
    // heading AND the rail tab's label, so it is scoped to the pane above.
    for (const gone of [
      "Pinned left",
      "Pinned right",
      "Columns",
      "Search columns",
      "Search",
      "Reset columns",
      "Reorder Alpha",
      "Show Alpha",
      "Alpha column menu",
    ]) {
      expect(text).not.toContain(gone);
    }
  });

  /* Subgroup fragments are keyed by PIN, not by the heading text the message
     produces. An override is free to give two subgroups the same word, and
     keying by the word would then be a key-uniqueness violation.
     React itself is the oracle: it complains about duplicate sibling keys on
     `console.error`, and it is the ONLY observable — the rendered roster is
     the same either way on a first render, which is exactly why this needs a
     spy and not just a DOM assertion. */
  it("keeps every subgroup keyed by pin when an override gives them all the same heading", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = render(
      <PretableSurface
        ariaLabel="Duplicate heading grid"
        columns={sectionColumns}
        rows={sectionRows}
        getRowId={(r: SectionRow) => r.id}
        messages={{ toolPanelColumnGroupLabel: () => "GROUP" }}
        toolPanel={{ defaultActiveSection: "columns" }}
        viewportHeight={300}
      />,
    );

    const pane = view.container.querySelector(
      "[data-pretable-tool-pane]",
    ) as HTMLElement;
    // Three headings, all reading the same word — one per rendered subgroup.
    expect(
      Array.from(pane.querySelectorAll("[data-pretable-tool-group-label]")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["GROUP", "GROUP", "GROUP"]);
    // And every column still there, in layout order: [left][unpinned][right].
    expect(
      Array.from(
        pane.querySelectorAll("[data-pretable-tool-column-label]"),
      ).map((el) => el.textContent),
    ).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    // The assertion the DOM cannot make.
    expect(
      errors.mock.calls.filter((call) => String(call[0]).includes("same key")),
    ).toEqual([]);
    errors.mockRestore();
  });

  it("threads the row menu's strings, portal and all", () => {
    const view = render(
      <PretableSurface
        ariaLabel="Row menu messages grid"
        columns={sectionColumns}
        rows={sectionRows}
        getRowId={(r: SectionRow) => r.id}
        messages={{
          toolPanelColumnMenuLabel: ({ label }) => `MENU:${label}`,
          toolPanelPinLabel: ({ pinned }) => `PIN:${pinned}`,
          toolPanelAutoWidthLabel: () => "AUTO",
        }}
        toolPanel={{ defaultActiveSection: "columns" }}
        viewportHeight={300}
      />,
    );

    const kebab = Array.from(
      view.container.querySelectorAll("[data-pretable-tool-column-row]"),
    )
      .find(
        (row) =>
          row.querySelector("[data-pretable-tool-column-label]")
            ?.textContent === "Bravo",
      )
      ?.querySelector("button[data-pretable-tool-row-menu-button]");
    fireEvent.click(kebab as HTMLButtonElement);

    const menu = document.querySelector("[data-pretable-column-menu]");
    expect(menu?.getAttribute("aria-label")).toBe("MENU:Bravo");
    expect(
      Array.from(document.querySelectorAll("[data-pretable-menu-item]")).map(
        (item) => item.textContent,
      ),
    ).toEqual(["PIN:left", "PIN:right", "PIN:null", "AUTO"]);
  });

  it("threads every filters-section string, including the join sentence, to the DOM", () => {
    const view = render(
      <PretableSurface<FilterSectionRow>
        ariaLabel="Filter messages grid"
        columns={filterSectionColumns}
        rows={filterSectionRows}
        getRowId={(r: FilterSectionRow) => r.id}
        messages={{
          toolPanelAddFilterLabel: () => "ADD-FILTER",
          toolPanelAddGroupLabel: () => "ADD-GROUP",
          toolPanelNoFiltersMessage: () => "NO-FILTERS",
          toolPanelFilterColumnLabel: ({ hidden }) =>
            hidden ? "COLUMN-HIDDEN" : "COLUMN",
          toolPanelFilterOperatorLabel: () => "OPERATOR",
          toolPanelFilterValueLabel: () => "VALUE",
          toolPanelRemoveFilterLabel: ({ label }) => `REMOVE:${label}`,
          toolPanelFilterWhereLabel: () => "WHERE",
        }}
        toolPanel={{ defaultActiveSection: "filters" }}
        viewportHeight={300}
      />,
    );

    expect(panelText(view.container)).toContain("NO-FILTERS");
    expect(panelText(view.container)).not.toContain(
      "No filters. Every row in the grid is showing.",
    );

    const add = Array.from(
      view.container.querySelectorAll("[data-pretable-filter-add]"),
    ).find((el) => el.textContent === "ADD-FILTER");
    expect(add).toBeDefined();
    fireEvent.click(add as HTMLButtonElement);

    const text = panelText(view.container);
    for (const expected of [
      "ADD-FILTER",
      "ADD-GROUP",
      "COLUMN",
      "OPERATOR",
      "VALUE",
      "REMOVE:Name",
      "WHERE",
    ]) {
      expect(text).toContain(expected);
    }
    for (const gone of [
      "+ filter",
      "+ group",
      "Filter column",
      "Filter operator",
      "Filter value",
      "Remove filter on Name",
      "Where",
    ]) {
      expect(text).not.toContain(gone);
    }
  });

  it("names the join control with ONE message that sees both joins and both rendered words", () => {
    const joinAction =
      vi.fn<
        (args: {
          op: "and" | "or";
          next: "and" | "or";
          opLabel: string;
          nextLabel: string;
        }) => string
      >();
    joinAction.mockImplementation(
      ({ op, next, opLabel, nextLabel }) =>
        `${op}|${next}|${opLabel}|${nextLabel}`,
    );
    const view = render(
      <PretableSurface<FilterSectionRow>
        ariaLabel="Join messages grid"
        columns={filterSectionColumns}
        rows={filterSectionRows}
        getRowId={(r: FilterSectionRow) => r.id}
        messages={{
          // A localizer's words for the joins. The action name must pick
          // THESE up, not the English defaults — that is the SC 2.5.3
          // obligation the default sentence keeps by construction.
          toolPanelFilterJoinLabel: ({ op }) => (op === "and" ? "et" : "ou"),
          toolPanelFilterJoinActionLabel: joinAction,
        }}
        // Controlled and never rewritten: this test only READS the tree the
        // engine holds, so a no-op writer is honest about that.
        onQueryChange={() => {}}
        query={{
          filters: [
            {
              op: "or",
              children: [
                { columnId: "name", operator: "contains", value: "a" },
                { columnId: "name", operator: "contains", value: "b" },
              ],
            },
          ],
          sort: [],
          rowGroups: [],
        }}
        toolPanel={{ defaultActiveSection: "filters" }}
        viewportHeight={300}
      />,
    );

    const joins = Array.from(
      view.container.querySelectorAll("[data-pretable-filter-join]"),
    );
    // The nested group's run: `Where`, then the changeable connective.
    const button = joins.find(
      (el) => el.tagName === "BUTTON",
    ) as HTMLButtonElement;
    expect(button.textContent).toContain("ou");
    expect(button.getAttribute("aria-label")).toBe("or|and|ou|et");
    // The visible word is IN the accessible name — Label in Name, checked on
    // the localized pair rather than on the English one.
    expect(button.getAttribute("aria-label")).toContain(
      button.querySelector("span")?.textContent ?? "",
    );
  });

  // Named for what it checks: the refusal's WORDS come from the messages
  // layer and the disabled button points at them. Whether the section keys
  // that explanation by reason or by text is a different question, asked in
  // `filter-builder.test.tsx`.
  it("refuses the add pair with an overridden message the button points at", () => {
    const view = render(
      <PretableSurface<FilterSectionRow>
        ariaLabel="Refusal messages grid"
        columns={[]}
        rows={filterSectionRows}
        getRowId={(r: FilterSectionRow) => r.id}
        messages={{
          toolPanelNoFilterColumnsRefusal: () => "NO-COLUMNS",
          toolPanelFilterDepthRefusal: ({ maxDepth }) => `DEEP:${maxDepth}`,
        }}
        toolPanel={{ defaultActiveSection: "filters" }}
        viewportHeight={300}
      />,
    );

    const pane = view.container.querySelector(
      "[data-pretable-tool-pane]",
    ) as HTMLElement;
    const addFilter = pane.querySelector(
      "[data-pretable-filter-add]",
    ) as HTMLButtonElement;
    expect(addFilter.disabled).toBe(true);
    expect(addFilter.title).toBe("NO-COLUMNS");
    const describedBy = addFilter.getAttribute("aria-describedby");
    expect(describedBy).not.toBeNull();
    expect(pane.querySelector(`#${describedBy}`)?.textContent).toBe(
      "NO-COLUMNS",
    );
    expect(pane.textContent).not.toContain("There are no columns to filter on");
  });
});
