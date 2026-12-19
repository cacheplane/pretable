import {
  createColumnHelper,
  createLocalRowModel,
  type PretablePivotScope,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretablePivotOptions,
  type PretablePivotMessages,
} from "@pretable/react";
declare const scope: PretablePivotScope;
const rows = [{ id: 1, region: "West", quarter: "Q1", amount: 0 }];
const col = createColumnHelper<(typeof rows)[number]>();
const columns = [
  col.accessor("region", { type: "text" }),
  col.accessor("quarter", { type: "text" }),
  col.accessor("amount", { type: "number" }),
] as const;
const model = createLocalRowModel({ rows, columns });
const messages: Partial<PretablePivotMessages> = {
  counts: (matches, contributors) => matches + " / " + contributors,
};
const pivot: PretablePivotOptions = {
  scope,
  messages,
  config: {
    rows: "region",
    columns: "quarter",
    measure: { kind: "avg", field: "amount" },
  },
};
<Pretable
  ariaLabel="Orders"
  rows={rows}
  columns={columns}
  pivot={pivot}
  toolPanel={{ sections: ["filters", "pivot"] }}
/>;
<PretableSurface
  ariaLabel="Orders"
  model={model}
  viewportHeight={320}
  pivot={{ scope }}
/>;
// @ts-expect-error Pivot requires explicit authorization.
const missing: PretablePivotOptions = {};
const invalid: PretablePivotOptions = {
  scope,
  // @ts-expect-error A numeric measure needs a field.
  config: { rows: "region", columns: "quarter", measure: { kind: "sum" } },
};
