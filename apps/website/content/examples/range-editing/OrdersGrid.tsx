"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createLocalRowModel, createModelHistory } from "@pretable/core";
import {
  PretableSurface,
  useDisposeOnUnmount,
  type PretableSelectionFor,
  type PretableSurfaceGrid,
} from "@pretable/react";

import { columns, orders, type Order } from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
const rangeEdit = {
  coverage: "complete",
  columnIds: ["status"],
  generation: 0,
} as const;

function createOrders(locked: boolean) {
  const model = createLocalRowModel({
    rows: orders.map((order) =>
      locked && order.id === "0003" ? { ...order, locked: true } : order,
    ),
    columns,
    query: {
      filters: [
        { columnId: "status", operator: "isAnyOf", value: ["Pending"] },
      ],
      rowGroups: [],
      sort: [],
    },
  });
  const history = createModelHistory(model, {
    owner: "west-orders",
    policy: "allow-all",
  });
  return { model, history };
}
// [!focus:end]

const initialSelection: PretableSelectionFor<typeof columns> = {
  anchor: { rowId: "0002", columnId: "status" },
  ranges: [
    {
      startRowId: "0002",
      startColumnId: "status",
      endRowId: "0004",
      endColumnId: "status",
    },
  ],
};

type Grid = PretableSurfaceGrid<Order, string, typeof columns>;

export function OrdersGrid() {
  const [locked, setLocked] = useState(false);
  const [run, setRun] = useState(0);
  function restart(lock: boolean) {
    setLocked(lock);
    setRun((n) => n + 1);
  }

  return (
    <div className={styles.orders} data-density="compact">
      <div className={styles.toolbar}>
        <div className={styles.title}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="16" height="16" rx="3" />
            <path d="M2 7h16M2 12.5h16M8 7v11" />
          </svg>
          <strong>Orders</strong>
          <span>West · Q1–Q2</span>
        </div>
        <div className={styles.actions}>
          <label>
            <input
              type="checkbox"
              checked={locked}
              onChange={(event) => restart(event.currentTarget.checked)}
            />
            Lock 0003
          </label>
          <button type="button" onClick={() => restart(false)}>
            Reset
          </button>
        </div>
      </div>
      <Report key={run} locked={locked} />
    </div>
  );
}

function Report({ locked }: { locked: boolean }) {
  const [{ model, history }] = useState(() => createOrders(locked));
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  const [selection, setSelection] = useState(initialSelection);
  const [grid, setGrid] = useState<Grid | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [viewportHeight, setViewportHeight] = useState(380);

  const { snapshot } = useSyncExternalStore(
    model.subscribe,
    model.getState,
    model.getState,
  );
  const [filter] = snapshot.query.filters;
  const pendingOnly =
    filter &&
    "operator" in filter &&
    filter.operator === "isAnyOf" &&
    filter.value.length === 1 &&
    filter.value[0] === "Pending";

  useEffect(() => {
    if (!grid || typeof ResizeObserver === "undefined") return;
    const root = host.current!;
    const body = root.querySelector<HTMLElement>(
      "[data-pretable-scroll-content]",
    )!;
    const bands = root.querySelectorAll<HTMLElement>(
      "[data-pretable-header-row], [data-pretable-summaries]",
    );
    // Keep the same model and history when the example resizes.
    const observer = new ResizeObserver(() => {
      grid.setColumnVisible("region", root.clientWidth >= 560);
      grid.setColumnVisible("date", root.clientWidth >= 430);
      let height = Math.max(96, body.offsetHeight);
      for (const band of bands) height += band.offsetHeight;
      setViewportHeight(height);
    });
    observer.observe(root);
    observer.observe(body);
    for (const band of bands) observer.observe(band);
    return () => observer.disconnect();
  }, [grid]);

  return (
    <div ref={host}>
      <PretableSurface
        ariaLabel="Orders"
        model={model}
        history={history}
        rangeEdit={rangeEdit}
        state={{ selection }}
        onSelectionChange={setSelection}
        onGridReady={setGrid}
        getBodyCellClassName={({ columnId, value }) =>
          columnId === "status" && value === "Pending"
            ? styles.pending
            : undefined
        }
        messages={{
          rangeEditLabel: ({
            part,
            draft,
            rowId,
            count,
            column,
            firstId,
            lastId,
            defaultLabel,
          }) => {
            if (part === "locked")
              return `Order ${rowId} is locked. No orders changed.`;
            if (
              part === "targets" &&
              snapshot.visibleDataRowCount === orders.length
            )
              return `${count} ${column} cells · Orders ${firstId}–${lastId}`;
            if (part === "hint" && pendingOnly && draft === "Ready")
              return `These ${count} orders will leave this view. You can undo the change.`;
            return defaultLabel!;
          },
        }}
        locale="en-US"
        toolPanel={false}
        viewportHeight={viewportHeight}
        summaries={{
          filtered: { authority: "engine" },
          all: { authority: "engine", label: "All rows" },
        }}
      />
      <div className={styles.hint}>
        <span dir="auto">
          {snapshot.visibleDataRowCount} of {orders.length} orders
        </span>
        {pendingOnly && <span>Status is Pending</span>}
      </div>
    </div>
  );
}
