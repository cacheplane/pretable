"use client";

import { useState } from "react";
import { createColumnHelper, createRowsHistory } from "@pretable/core";
import {
  PretableButton,
  PretableSurface,
  useDisposeOnUnmount,
} from "@pretable/react";

type Route = { id: string; driver: string };
const initial: Route[] = [
  { id: "Route A", driver: "Maya" },
  { id: "Route B", driver: "Ellis" },
];
const column = createColumnHelper<Route>();
const columns = [
  column.accessor("id", {
    header: "Route",
    type: "text",
    flex: 2,
    minWidthPx: 100,
  }),
  column.accessor("driver", {
    header: "Driver",
    type: "text",
    editable: true,
    flex: 3,
    minWidthPx: 135,
  }),
] as const;

function createDispatchStore(publish: (rows: Route[]) => void) {
  const records = new Map(initial.map((row) => [row.id, row]));
  const history = createRowsHistory<Route, string>({
    owner: "dispatch",
    policy: "allow-all",
    getRowId: (row) => row.id,
    getRow: (id) => records.get(id),
    compareAndSwap({ rows }) {
      // Check the whole batch before replacing even one record.
      if (
        rows.some(
          ({ rowId, previousRow }) => records.get(rowId) !== previousRow,
        )
      )
        return false;
      for (const { rowId, row } of rows) records.set(rowId, row);
      return true;
    },
    write(_proposal, confirm) {
      if (confirm()) publish([...records.values()]);
    },
  });

  function assignJo() {
    const route = records.get("Route A")!;
    records.set(route.id, { ...route, driver: "Jo" });
    history.externalChange([{ rowId: route.id, key: "driver" }]);
    publish([...records.values()]);
  }
  return { history, assignJo };
}

export function DispatchGrid() {
  const [rows, setRows] = useState(initial);
  const [{ history, assignJo }] = useState(() => createDispatchStore(setRows));
  useDisposeOnUnmount(history);
  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <div>
        <PretableButton onClick={assignJo} disabled={rows[0]?.driver === "Jo"}>
          Assign Jo to Route A
        </PretableButton>
      </div>
      <PretableSurface
        ariaLabel="Driver assignments"
        rows={rows}
        columns={columns}
        history={history}
        viewportHeight={148}
        toolPanel={false}
      />
    </div>
  );
}
