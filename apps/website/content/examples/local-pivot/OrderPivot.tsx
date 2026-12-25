"use client";

import { useState, useSyncExternalStore, type ComponentProps } from "react";
import { PretableButton, PretableSurface } from "@pretable/react";

import {
  columns,
  comparison,
  comparisonWithMissing,
  currencyColumns,
  many,
  orders,
  ordersWithMissing,
  type Order,
} from "./orders";
import { createOrderScope } from "./scope";

// [!focus:start]
const compare = {
  rows: "region",
  columns: "quarter",
  measures: [{ kind: "count" }, { kind: "avg", field: "amount" }],
} as const;
// [!focus:end]

const average = {
  rows: "region",
  columns: "quarter",
  measure: { kind: "avg", field: "amount" },
} as const;

export function OrderPivot() {
  const [rows, setRows] = useState(orders);
  const comparing = rows === comparison || rows === comparisonWithMissing;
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
          disabled={rows === comparison}
          onClick={() => setRows(comparison)}
        >
          Compare measures
        </PretableButton>
        <PretableButton
          disabled={rows !== orders && rows !== comparison}
          onClick={() =>
            setRows(comparing ? comparisonWithMissing : ordersWithMissing)
          }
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
        columns={comparing ? currencyColumns : columns}
        locale="en-US"
        rows={rows}
        query={query}
        onQueryChange={setQuery}
        pivot={{ scope, config: comparing ? compare : average }}
        viewportHeight={488}
      />
    </div>
  );
}
