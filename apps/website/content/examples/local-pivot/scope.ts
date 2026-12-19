import type { PretablePivotScopeSnapshot } from "@pretable/core";

export function createOrderScope() {
  let snapshot: PretablePivotScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "quarter", "amount"],
    detailFields: ["id", "region", "quarter", "amount"],
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setInspection(canInspect: boolean) {
      snapshot = {
        ...snapshot,
        generation: snapshot.generation + 1,
        canInspect,
      };
      for (const notify of listeners) notify();
    },
  };
}
