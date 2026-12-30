"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createLocalRowModel,
  createModelHistory,
  type PretableQueryFor,
} from "@pretable/core";
import {
  PretableSurface,
  useDisposeOnUnmount,
  type PretableSurfaceGrid,
} from "@pretable/react";

import { columns, orders, type Order } from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
const batchEdit = {
  coverage: "complete",
  owner: "orders",
  generation: 0,
  columnIds: ["status", "priority", "amount"],
  rowLabel: (id: string) => `Order ${id}`,
} as const;

function createOrders() {
  const model = createLocalRowModel({
    rows: orders,
    columns,
    query: query("status"),
  });
  const history = createModelHistory(model, {
    owner: batchEdit.owner,
    policy: "allow-all",
  });
  return { model, history };
}
// [!focus:end]

function query(filter: string): PretableQueryFor<typeof columns> {
  return {
    filters:
      filter === "all"
        ? []
        : [
            filter === "status"
              ? { columnId: "status", operator: "isAnyOf", value: ["Pending"] }
              : {
                  columnId: "priority",
                  operator: "isAnyOf",
                  value: ["Normal"],
                },
          ],
    rowGroups: [],
    sort: [],
  };
}

type Grid = PretableSurfaceGrid<Order, string, typeof columns>;

export function OrdersGrid() {
  const [{ model, history }] = useState(createOrders);
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  const { snapshot } = useSyncExternalStore(
    model.subscribe,
    model.getState,
    model.getState,
  );
  // These controls write to the model directly. Finish or cancel the cell
  // first so a host action cannot hide an editor with unresolved input.
  const [grid, setGrid] = useState<Grid | null>(null);
  const isEditing = () => !!grid?.getState().editing;
  const editing = useSyncExternalStore(
    grid?.subscribe ?? model.subscribe,
    isEditing,
    () => false,
  );
  const [filter] = snapshot.query.filters;
  const [nextAmount, setNextAmount] = useState(32);
  function updateOrder() {
    if (isEditing()) return;
    // An independent writer changes the saved amount, outside grid history.
    model.applyTransaction({
      update: [{ id: "0003", changes: { amount: nextAmount } }],
    });
    setNextAmount(nextAmount === 32 ? 20 : 32);
  }

  // Fit the report to the visible rows and both summary bands.
  const host = useRef<HTMLElement>(null);
  const [viewportHeight, setViewportHeight] = useState(390);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const root = host.current!;
    const bands = root.querySelectorAll<HTMLElement>(
      "[data-pretable-header-row], [data-pretable-scroll-content], [data-pretable-summaries]",
    );
    const observer = new ResizeObserver(() => {
      let height = 0;
      for (const band of bands) height += band.offsetHeight;
      if (height) setViewportHeight(height);
    });
    for (const band of bands) observer.observe(band);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={host} className={styles.orders} aria-label="Orders">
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
            <rect x="2.5" y="3" width="15" height="14" rx="2.5" />
            <path d="M3 8h14M3 12.5h14M8 8v9" />
          </svg>
          <strong>Orders</strong>
          <span>
            {snapshot.visibleDataRowCount} of {snapshot.sourceRowCount} orders
          </span>
        </div>
        <div className={styles.actions}>
          <select
            aria-label="Order filter"
            disabled={editing}
            value={filter && "columnId" in filter ? filter.columnId : "all"}
            onChange={(event) => {
              if (!isEditing())
                model.setQuery(query(event.currentTarget.value));
            }}
          >
            <option value="status">Pending</option>
            <option value="all">All orders</option>
            <option value="priority">Normal priority</option>
          </select>
          <button
            type="button"
            disabled={editing}
            onClick={updateOrder}
            title={`Set the saved amount to $${nextAmount}`}
          >
            Simulate update to 0003
          </button>
        </div>
      </div>
      <PretableSurface
        ariaLabel="Orders"
        model={model}
        history={history}
        batchEdit={batchEdit}
        onGridReady={setGrid}
        getBodyCellClassName={({ columnId, value }) =>
          columnId === "status"
            ? value === "Pending"
              ? styles.pending
              : styles.ready
            : undefined
        }
        locale="en-US"
        toolPanel={false}
        viewportHeight={viewportHeight}
        summaries={{
          filtered: { authority: "engine", label: "Matching orders" },
          all: { authority: "engine", label: "All orders" },
        }}
      />
    </section>
  );
}
