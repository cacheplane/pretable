import {
  createColumnHelper,
  createLocalRowModel,
  type PretablePivotScope,
  type PretableMultiPivotConfig as CoreMultiConfig,
  type PretableMultiPivotReport as CoreMultiReport,
  type PretableMultiPivotResult as CoreMultiResult,
  type PretablePivotMeasureDescriptor as CoreDescriptor,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretablePivotOptions,
  type PretableMultiPivotConfig,
  type PretableMultiPivotReport,
  type PretableMultiPivotResult,
  type PretablePivotMeasureDescriptor,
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
export const missing: PretablePivotOptions = {};
export const invalid: PretablePivotOptions = {
  scope,
  // @ts-expect-error A numeric measure needs a field.
  config: { rows: "region", columns: "quarter", measure: { kind: "sum" } },
};

const compare: PretableMultiPivotConfig = {
  rows: "region",
  columns: "quarter",
  measures: [{ kind: "count" }, { kind: "avg", field: "amount" }],
};
const coreConfig: CoreMultiConfig = compare;
<Pretable
  rows={rows}
  columns={columns}
  ariaLabel="Orders"
  pivot={{ scope, config: coreConfig }}
/>;
<PretableSurface
  ariaLabel="Orders"
  model={model}
  viewportHeight={320}
  pivot={{
    scope,
    config: {
      rows: "region",
      columns: "quarter",
      measures: [{ kind: "count" }, { kind: "avg", field: "amount" }],
    },
  }}
/>;
export async function inspect() {
  const session = model.createPivot!(scope);
  const single = await session.build({
    rows: "region",
    columns: "quarter",
    measure: { kind: "count" },
  }).finished;
  if (single.status === "ready") single.details(null, null, 50);
  const coreResult: CoreMultiResult =
    await session.buildMulti(compare).finished;
  const result: PretableMultiPivotResult = coreResult;
  if (result.status === "ready") {
    const report: PretableMultiPivotReport = result;
    const coreReport: CoreMultiReport = report;
    const descriptor: PretablePivotMeasureDescriptor = coreReport.measures[0]!;
    const coreDescriptor: CoreDescriptor = descriptor;
    report.lookup(null, null, coreDescriptor.key);
    report.details(null, null, descriptor.key, 50);
    // @ts-expect-error A comparison lookup requires a measure key.
    report.lookup(null, null);
    // @ts-expect-error A comparison needs a key before an optional page size.
    report.details(null, null, 50);
  }
}
export const short: PretablePivotOptions = {
  scope,
  // @ts-expect-error Use the single measure config for one measure.
  config: { rows: "region", columns: "quarter", measures: [{ kind: "count" }] },
};
