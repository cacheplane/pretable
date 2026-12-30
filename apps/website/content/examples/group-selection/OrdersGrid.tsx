"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  createLocalRowModel,
  GROUP_COLUMN_ID,
  type PretableQueryFor,
} from "@pretable/core";
import {
  PretableSurface,
  serializeCsv,
  useDisposeOnUnmount,
  type PretableSurfaceGrid,
} from "@pretable/react";

import { columns, csvColumns, orders, usd, type Order } from "./orders";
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
} as const;
// [!focus:end]

type Status = "All statuses" | Order["status"];
type Grid = PretableSurfaceGrid<Order, string, typeof columns>;

function query(status: Status): PretableQueryFor<typeof columns> {
  return {
    filters:
      status === "All statuses"
        ? []
        : [{ columnId: "status", operator: "equals", value: status }],
    rowGroups: [
      { columnId: "region", direction: "desc" },
      { columnId: "city", direction: "desc" },
    ],
    sort: [],
  };
}

function createOrders() {
  const model = createLocalRowModel({
    rows: orders,
    columns,
    query: query("Pending"),
    initialExpansion: { kind: "collapsed" },
  });
  // Open just the path to Boston, using the model's own group IDs.
  const { snapshot } = model.getState();
  let parent = snapshot.parentGroupOf({ kind: "data", rowId: "0017" });
  while (parent) {
    model.setGroupExpanded(parent.groupId, true);
    parent = snapshot.parentGroupOf({ kind: "group", groupId: parent.groupId });
  }
  return model;
}

export function OrdersGrid() {
  const [model] = useState(createOrders);
  useDisposeOnUnmount(model);
  const [grid, setGrid] = useState<Grid | null>(null);
  const host = useRef<HTMLElement>(null);
  const [treeWidth, setTreeWidth] = useState(208);
  const groupColumn = useMemo(
    () => ({
      header: "Region / City, Checked",
      widthPx: treeWidth,
    }),
    [treeWidth],
  );

  useEffect(() => {
    if (!grid || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      // Below 48 + 208 + 134px the native tree preview replaces the
      // partially visible Order column. The checkbox column stays pinned.
      setTreeWidth(width < 390 ? Math.max(208, Math.floor(width) - 48) : 208);
      grid.setColumnVisible("status", width >= 588);
      grid.setColumnVisible("amount", width >= 484);
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, [grid]);

  const { snapshot } = useSyncExternalStore(
    model.subscribe,
    model.getState,
    model.getState,
  );
  const [filter] = snapshot.query.filters;
  const status =
    filter && "operator" in filter && filter.operator === "equals"
      ? filter.value
      : "All statuses";
  const matching = orders.filter(
    (row) => status === "All statuses" || row.status === status,
  );
  const amount = matching.reduce((sum, row) => sum + row.amount, 0);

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
            {matching.length} orders · {usd.format(amount)}
          </span>
        </div>
        <div className={styles.actions}>
          <div
            className={styles.filters}
            role="group"
            aria-label="Order status"
          >
            {(["All statuses", "Pending", "Fulfilled"] as const).map(
              (option) => (
                <button
                  type="button"
                  key={option}
                  aria-pressed={option === status}
                  onClick={() => model.setQuery(query(option))}
                >
                  {option}
                </button>
              ),
            )}
          </div>
          <button
            type="button"
            disabled={!grid}
            title="Export Order, Status and Amount for checked orders"
            onClick={() =>
              grid?.exportCsv({
                onlySelected: true,
                columnIds: csvColumns.map((column) => column.id),
              })
            }
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 2v10m-4-4 4 4 4-4M3 12v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" />
            </svg>
            Selected CSV
          </button>
        </div>
      </div>
      <PretableSurface
        ariaLabel="Orders by region and city"
        model={model}
        onGridReady={setGrid}
        toolPanel={false}
        groupColumn={groupColumn}
        renderHeaderCell={({ columnId, label }) =>
          columnId === GROUP_COLUMN_ID ? (
            <>
              Region / City
              <span className={styles.checked}>Checked</span>
            </>
          ) : (
            label
          )
        }
        // The same three fields are approved for export at every width.
        onExport={(args) => serializeCsv({ ...args, columns: csvColumns })}
        rowSelectionColumn={rowSelectionColumn}
        getBodyCellClassName={({ columnId, value }) =>
          columnId === "status"
            ? value === "Pending"
              ? styles.pending
              : styles.fulfilled
            : undefined
        }
        viewportHeight={420}
      />
    </section>
  );
}
