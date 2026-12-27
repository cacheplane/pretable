"use client";

import { useEffect, useRef, useState } from "react";
import { isPretableFilterGroup, PretableSurface } from "@pretable/react";

import { columnsForWidth, orders } from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
// These three fields are available at every width.
const quickFilter = {
  coverage: "complete",
  generation: 0,
  columns: [
    { id: "id", source: "display" },
    { id: "quarter", source: "display" },
    { id: "amount", source: "display" },
  ],
} as const;
// [!focus:end]

export function OrdersGrid() {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [viewportHeight, setViewportHeight] = useState(424);
  const [quarter, setQuarter] = useState("");

  useEffect(() => {
    const root = host.current!;
    const body = root.querySelector<HTMLElement>(
      "[data-pretable-scroll-content]",
    )!;
    const bands = root.querySelectorAll<HTMLElement>(
      "[data-pretable-find], [data-pretable-header-row], [data-pretable-summaries]",
    );
    // Fit the committed rows, with room for an empty state and wrapped controls.
    const observer = new ResizeObserver(() => {
      setWidth(root.clientWidth);
      let height = Math.max(120, body.offsetHeight);
      for (const band of bands) height += band.offsetHeight;
      setViewportHeight(height);
    });
    observer.observe(root);
    observer.observe(body);
    for (const band of bands) observer.observe(band);
    return () => observer.disconnect();
  }, []);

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
        columns={columnsForWidth(width)}
        rows={orders}
        locale="en-US"
        toolPanel={false}
        viewportHeight={viewportHeight}
        quickFilter={quickFilter}
        find={{
          coverage: "complete",
          generation: 0,
          columns: [
            { id: "quarter", source: "display" },
            { id: "amount", source: "display" },
          ],
        }}
        summaries={{
          filtered: { authority: "engine" },
          all: { authority: "engine", label: "All rows" },
        }}
        onQueryChange={({ filters }) => {
          const rule = filters.find(
            (item) =>
              !isPretableFilterGroup(item) && item.columnId === "quarter",
          );
          setQuarter(
            rule && "value" in rule && typeof rule.value === "string"
              ? rule.value
              : "",
          );
        }}
        renderHeaderCell={({ columnId, label }) => (
          <span>
            {label}
            {columnId === "quarter" && quarter && width >= 540
              ? ` · ${quarter}`
              : ""}
          </span>
        )}
      />
    </div>
  );
}
