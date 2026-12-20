"use client";

import { useState, useSyncExternalStore } from "react";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import { PretableSurface, useDisposeOnUnmount } from "@pretable/react";

type Stop = { id: number; city: string; crates: number };
const column = createColumnHelper<Stop>();
const columns = [
  column.accessor("city", {
    header: "City",
    type: "text",
    editable: true,
    flex: 3,
    minWidthPx: 135,
  }),
  column.accessor("crates", {
    header: "Crates",
    type: "number",
    editable: true,
    flex: 2,
    minWidthPx: 100,
    validate: (value) =>
      (Number.isInteger(value) && value >= 0) || "Use a whole number of crates",
  }),
] as const;

export function DeliveryGrid() {
  const [{ model, history }] = useState(() => {
    const model = createLocalRowModel({
      columns,
      rows: [
        { id: 1, city: "Oakland", crates: 12 },
        { id: 2, city: "Richmond", crates: 8 },
        { id: 3, city: "Concord", crates: 15 },
      ],
    });
    const history = createModelHistory(model, {
      owner: "delivery-run",
      policy: "allow-all",
    });
    return { model, history };
  });
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  const { undoCount, redoCount } = useSyncExternalStore(
    history.subscribe,
    history.getSnapshot,
    history.getSnapshot,
  );

  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          justifyContent: "space-between",
        }}
      >
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          Two stops to paste
          <textarea
            readOnly
            rows={2}
            cols={19}
            value={"Berkeley\t16\nAlameda\t23"}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.currentTarget.select()}
            style={{
              fontFamily: "monospace",
              tabSize: 10,
              border:
                "1px solid color-mix(in srgb, currentColor 35%, transparent)",
              borderRadius: 6,
              padding: "6px 10px",
              lineHeight: 1.5,
              resize: "none",
            }}
          />
        </label>
        <span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
          Undo stack: {undoCount} · Redo stack: {redoCount}
        </span>
      </div>
      <PretableSurface
        ariaLabel="Delivery stops"
        model={model}
        history={history}
        viewportHeight={196}
        toolPanel={false}
      />
    </div>
  );
}
