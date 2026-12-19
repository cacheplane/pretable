"use client";

import { useState, useSyncExternalStore, type ComponentProps } from "react";
import { PretableButton, PretableSurface } from "@pretable/react";

import { columns, orders, missing, many, type Order } from "./orders";
import { createOrderScope } from "./scope";

const config = {
  rows: "region",
  columns: "quarter",
  measure: { kind: "avg", field: "amount" },
} as const;

export function OrderPivot() {
  const [rows, setRows] = useState(orders);
  const [scope] = useState(createOrderScope);
  const { canInspect } = useSyncExternalStore(
    scope.subscribe,
    scope.getSnapshot,
    scope.getSnapshot,
  );
  const [query, setQuery] = useState<
    NonNullable<ComponentProps<typeof PretableSurface<Order>>["query"]>
  >({
    filters: [{ columnId: "status", operator: "equals", value: "Fulfilled" }],
    sort: [],
    rowGroups: [],
  });
  return (
    <div>
      <div
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}
      >
        <PretableButton
          disabled={rows === orders}
          onClick={() => setRows(orders)}
        >
          Six orders
        </PretableButton>
        <PretableButton
          disabled={rows !== orders}
          onClick={() => setRows(missing)}
        >
          Add missing amount
        </PretableButton>
        <PretableButton disabled={rows === many} onClick={() => setRows(many)}>
          Load 201 orders
        </PretableButton>
        <PretableButton onClick={() => scope.setInspection(!canInspect)}>
          {canInspect ? "Revoke inspection" : "Allow inspection"}
        </PretableButton>
      </div>
      <PretableSurface
        ariaLabel="Orders"
        columns={columns}
        rows={rows}
        query={query}
        onQueryChange={setQuery}
        pivot={{ scope, config }}
        viewportHeight={400}
      />
    </div>
  );
}
