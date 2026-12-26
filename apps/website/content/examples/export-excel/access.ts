import type { ExcelScopeSnapshot } from "@pretable/react/excel";

export const config = {
  rows: "region",
  columns: "quarter",
  measures: [{ kind: "count" }, { kind: "avg", field: "amount" }],
} as const;

const fields = ["id", "date", "region", "quarter", "amount"] as const;
const authority = {
  sourceId: "orders",
  generation: 1,
  coverage: "complete",
  canInspect: true,
  pivotFields: ["region", "quarter", "amount"],
  detailFields: fields,
} as const;

// This sample has fixed inspection rights and separate export permissions.
export const pivot = {
  config,
  scope: { getSnapshot: () => authority, subscribe: () => () => {} },
};

export function createExportScope() {
  let snapshot: ExcelScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    views: ["table", "pivot"],
    fields,
    measures: config.measures,
    formats: { amount: { kind: "currency", currency: "USD", digits: 0 } },
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    revoke() {
      snapshot = {
        ...snapshot,
        generation: snapshot.generation + 1,
        views: [],
      };
      for (const notify of listeners) notify();
    },
  };
}
