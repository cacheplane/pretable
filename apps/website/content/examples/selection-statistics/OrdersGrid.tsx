"use client";

import { useEffect, useRef, useState } from "react";
import { PretableSurface } from "@pretable/react";

import { columnsForWidth, getRowId, orders, withZero } from "./orders";
import { presets, type Selection } from "./presets";
import styles from "./orders.module.css";

// Keep the decision about access separate from the responsive column layout.
const approved = ["id", "date", "region", "quarter", "amount"] as const;

export function OrdersGrid() {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [preset, setPreset] = useState(presets[0]!);
  const [selection, setSelection] = useState<Selection>(preset.selection);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  const columns = columnsForWidth(width);
  const compact = width < 430;
  // Reserve enough room for all five rows, the report total and the strip.
  const viewportHeight = compact ? 438 : width < 680 ? 454 : 422;
  const allowed = preset.restricted
    ? (["id"] as const)
    : approved.filter((id) => columns.some((column) => column.id === id));

  return (
    <div ref={host} data-density={compact ? "compact" : "standard"}>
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
        <label>
          Example
          <select
            value={
              selection === preset.selection ? preset.label : "Custom range"
            }
            onChange={(event) => {
              const next = presets.find(
                ({ label }) => label === event.target.value,
              );
              if (!next) return;
              setPreset(next);
              setSelection(next.selection);
              if (preset.restricted !== next.restricted) {
                setGeneration((current) => current + 1);
              }
            }}
          >
            {presets.map(({ label }) => (
              <option key={label}>{label}</option>
            ))}
            <option disabled>Custom range</option>
          </select>
        </label>
      </div>
      <PretableSurface
        ariaLabel="West orders"
        columns={columns}
        rows={preset.zero ? withZero : orders}
        locale="en-US"
        getRowId={getRowId}
        toolPanel={false}
        state={{ selection }}
        onSelectionChange={setSelection}
        summaries={{ filtered: { authority: "engine" } }}
        selectionStatistics={{
          coverage: "complete",
          columns: allowed,
          generation,
        }}
        viewportHeight={viewportHeight}
      />
    </div>
  );
}
