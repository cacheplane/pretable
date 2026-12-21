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

export function PivotHarness() {
  return new URLSearchParams(window.location.search).get("layout") === "rtl" ? (
    <RtlPivot />
  ) : (
    <SparsePivot />
  );
}

function RtlPivot() {
  const excluded = "North  East " + "Region".repeat(12);
  return (
    <div dir="rtl" lang="ar">
      <PretableSurface
        ariaLabel="Orders"
        rows={[
          { id: 1, region: "East", quarter: "Q1" },
          { id: 2, region: "West", quarter: "Q1" },
          { id: 3, region: "West", quarter: "Q2" },
          { id: 4, region: excluded, quarter: "Q2" },
        ]}
        columns={columns}
        query={{
          sort: [],
          rowGroups: [],
          filters: [
            {
              columnId: "region",
              operator: "notEquals",
              value: excluded,
            },
          ],
        }}
        onQueryChange={() => {}}
        viewportHeight={360}
        pivot={{
          scope,
          config: {
            rows: "region",
            columns: "quarter",
            measure: { kind: "count" },
          },
          messages: {
            pivot: "الجدول المحوري",
            settings: "إعدادات تخطيط الجدول المحوري",
            rows: "الحقول المعروضة في الصفوف",
            columns: "الحقول المعروضة في الأعمدة",
            swap: "تبديل الصفوف والأعمدة",
            apply: "تطبيق التغييرات على الجدول المحوري",
            cancel: "إلغاء التغييرات",
            filters: "عوامل تصفية السجلات المصدر",
          },
        }}
      />
    </div>
  );
}

// Each row label contributes to exactly one of the 50 column keys.
function SparsePivot() {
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
