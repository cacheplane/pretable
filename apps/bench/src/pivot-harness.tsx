import { useState } from "react";
import {
  PretableSurface,
  type PretablePivotScopeSnapshot,
} from "@pretable/react";

const snapshot: PretablePivotScopeSnapshot = {
  sourceId: "sparse",
  generation: 1,
  coverage: "complete",
  canInspect: true,
  pivotFields: ["region", "quarter"],
  detailFields: ["region", "quarter"],
};
const scope = { getSnapshot: () => snapshot, subscribe: () => () => {} };
const columns = [
  { id: "region", type: "text", header: "Region" },
  { id: "quarter", type: "text", header: "Quarter" },
] as const;

// Each row label contributes to exactly one of the 50 column keys.
export function PivotHarness() {
  const [rows] = useState(() =>
    Array.from({ length: 10_000 }, (_, id) => ({
      id,
      region: "R" + id,
      quarter: "Q" + (id % 50),
    })),
  );
  return (
    <PretableSurface
      ariaLabel="Sparse orders"
      rows={rows}
      columns={columns}
      locale="en-US"
      viewportHeight={480}
      toolPanel={false}
      pivot={{
        scope,
        config: {
          rows: "region",
          columns: "quarter",
          measure: { kind: "count" },
        },
      }}
    />
  );
}
