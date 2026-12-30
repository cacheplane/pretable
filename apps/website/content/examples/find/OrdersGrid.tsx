"use client";

import { useEffect, useRef, useState } from "react";
import { PretableSurface, type PretableSelectionFor } from "@pretable/react";

import { columnsForWidth, getRowId, orders, type columns } from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
// Approve each field explicitly, independently of selection statistics.
const searchable = ["id", "date", "region", "quarter", "amount"] as const;

function findOrders(displayed: typeof columns) {
  return {
    coverage: "complete",
    columns: searchable
      .filter((id) => displayed.some((column) => column.id === id))
      .map((id) => ({ id, source: "display" as const })),
    generation: 0,
  } as const;
}
// [!focus:end]

const fiveAmounts: PretableSelectionFor<typeof columns> = {
  anchor: { rowId: "0001", columnId: "amount" },
  ranges: [
    {
      startRowId: "0001",
      endRowId: "0005",
      startColumnId: "amount",
      endColumnId: "amount",
    },
  ],
};

export function OrdersGrid() {
  const [selection, setSelection] = useState(fiveAmounts);
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [viewportHeight, setViewportHeight] = useState(414);

  useEffect(() => {
    const root = host.current!;
    // Keep all five compact rows visible when the controls wrap.
    const bands = root.querySelectorAll<HTMLElement>(
      "[data-pretable-find], [data-pretable-summaries], [data-pretable-selection-statistics]",
    );
    const observer = new ResizeObserver(() => {
      setWidth(root.clientWidth);
      let height = 44 + orders.length * 40 + 2;
      for (const band of bands) height += band.offsetHeight;
      setViewportHeight(height);
    });
    observer.observe(root);
    for (const band of bands) observer.observe(band);
    return () => observer.disconnect();
  }, []);

  const displayed = columnsForWidth(width);

  return (
    <div ref={host} className={styles.orders} data-density="compact">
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
      <PretableSurface
        ariaLabel="Orders"
        columns={displayed}
        rows={orders}
        getRowId={getRowId}
        locale="en-US"
        toolPanel={false}
        find={findOrders(displayed)}
        state={{ selection }}
        onSelectionChange={setSelection}
        summaries={{ filtered: { authority: "engine" } }}
        selectionStatistics={{
          coverage: "complete",
          columns: ["amount"],
          generation: 0,
        }}
        viewportHeight={viewportHeight}
      />
    </div>
  );
}
