"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { GROUP_COLUMN_ID } from "@pretable/core";
import {
  PretableSurface,
  serializeCsv,
  useDisposeOnUnmount,
  type PretableSurfaceGrid,
  type PretableSurfaceMessages,
} from "@pretable/react";
import {
  type columns,
  createOrders,
  csvColumns,
  query,
  type Order,
} from "./data";
import styles from "./orders.module.css";

// [!focus:start]
const rowSelectionColumn = {
  enabled: true,
  groupSelection: {
    scope: "matching",
    coverage: "complete",
    owner: "orders",
    generation: 0,
  },
  eligibility: ({ row }: { row: Readonly<Order> }) =>
    row.onHold ? ({ eligible: false, reason: "On hold" } as const) : true,
} as const;
// [!focus:end]

type Grid = PretableSurfaceGrid<Order, string, typeof columns>;

const messages: PretableSurfaceMessages = {
  eligibilityLabel({
    part,
    defaultLabel,
    unavailable,
    eligible,
    checked = 0,
    matching = 0,
    collapsed,
  }) {
    if (part === "unavailable") return unavailable + " on hold";
    if (part === "none" || (part === "count" && !eligible))
      return "No eligible orders";
    if (part === "status") {
      return [
        checked + " checked",
        checked > matching && checked - matching + " filtered out",
        collapsed && collapsed + " in closed groups",
      ]
        .filter(Boolean)
        .join(" · ");
    }
    return defaultLabel;
  },
};

export function Orders() {
  const [model] = useState(createOrders);
  useDisposeOnUnmount(model);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [held, setHeld] = useState(false);
  const { snapshot } = useSyncExternalStore(
    model.subscribe,
    model.getState,
    model.getState,
  );
  const checks = useSyncExternalStore(
    grid?.subscribe ?? model.subscribe,
    () => grid?.checkedRows,
    () => undefined,
  );
  const filtered = snapshot.query.filters.length > 0;
  const host = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(560);
  const [height, setHeight] = useState(450);
  const groupColumn = useMemo(
    () => ({
      header: "Region / Order",
      pinned: "left" as const,
      widthPx: Math.max(134, width - 48 - (width < 420 ? 72 : 112)),
    }),
    [width],
  );

  const initialized = useRef(false);
  useEffect(() => {
    if (!grid || initialized.current) return;
    initialized.current = true;
    // The tree displays the order and the grid supplies the hold reason.
    grid.setColumnVisible("order", false);
    grid.setColumnVisible("onHold", false);
    grid.setRowSelection({ kind: "all" });
  }, [grid]);

  useEffect(() => {
    if (!grid || typeof ResizeObserver === "undefined") return;
    const root = host.current!;
    // Fit every row, including any that wrap when the tree narrows.
    const bands = root.querySelectorAll<HTMLElement>(
      "[data-pretable-header-row], [data-pretable-scroll-content], [data-pretable-summaries], [data-pretable-checks]",
    );
    const observer = new ResizeObserver(() => {
      if (!root.clientWidth) return;
      setWidth(root.clientWidth);
      let total = 0;
      for (const band of bands) total += band.getBoundingClientRect().height;
      if (total) setHeight(Math.ceil(total) + 1);
    });
    observer.observe(root);
    for (const band of bands) observer.observe(band);
    return () => observer.disconnect();
  }, [grid]);

  function toggleHold() {
    const result = model.applyTransaction({
      update: [{ id: "0003", changes: { onHold: !held } }],
    });
    if (result.updated) setHeld(!held);
  }

  return (
    <section ref={host} className={styles.orders} aria-label="West orders">
      <div className={styles.toolbar}>
        <div className={styles.title}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <rect x="2" y="3" width="16" height="14" rx="2.5" />
            <path d="M2 8h16M2 12.5h16M7.5 8v9" />
          </svg>
          <strong>Orders</strong>
          {checks && <span>{checks.total} pending</span>}
        </div>
        <div
          className={styles.filters}
          role="group"
          aria-label="Filter pending orders"
        >
          <button
            type="button"
            aria-pressed={!filtered}
            onClick={() => model.setQuery(query(false))}
          >
            All pending
          </button>
          <button
            type="button"
            aria-pressed={filtered}
            onClick={() => model.setQuery(query(true))}
          >
            On hold
          </button>
        </div>
        <button
          type="button"
          disabled={!grid}
          onClick={() =>
            grid?.exportCsv({
              onlySelected: true,
              columnIds: csvColumns.map((column) => column.id),
            })
          }
        >
          Selected CSV
        </button>
      </div>
      <PretableSurface
        ariaLabel="Pending orders by region and city"
        model={model}
        onGridReady={setGrid}
        // The Order field is drawn in the tree. Keep it in Selected CSV.
        onExport={(args) => serializeCsv({ ...args, columns: csvColumns })}
        toolPanel={false}
        viewportHeight={height}
        groupColumn={groupColumn}
        messages={messages}
        summaries={{
          filtered: { authority: "engine", label: "Matching orders" },
        }}
        rowSelectionColumn={rowSelectionColumn}
        renderHeaderCell={({ columnId, label }) =>
          columnId === GROUP_COLUMN_ID ? (
            <>
              {label}
              <span className={styles.selection}>Selection</span>
            </>
          ) : (
            label
          )
        }
        renderBodyCell={({ columnId, row, formattedValue }) =>
          columnId === GROUP_COLUMN_ID ? (
            <span className={styles.name}>
              <span>{row.id}</span>
              {row.name}
            </span>
          ) : (
            formattedValue
          )
        }
      />
      <div className={styles.hold}>
        <div className={styles.name}>
          <span>0003</span> Meridian
          <span>
            {held
              ? "On hold"
              : checks
                ? checks.ids.has("0003")
                  ? "Checked"
                  : "Unchecked"
                : ""}
          </span>
        </div>
        <button
          type="button"
          aria-label={
            (held ? "Release hold" : "Put on hold") + " for 0003 Meridian"
          }
          onClick={toggleHold}
        >
          {held ? "Release hold" : "Put on hold"}
        </button>
      </div>
    </section>
  );
}
