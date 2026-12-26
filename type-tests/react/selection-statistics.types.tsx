import {
  createColumnHelper,
  createLocalRowModel,
  type PretableRemoteModel,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableSelectionStatistics,
} from "@pretable/react";
type Order = { id: number; amount: number };
const columns = [
  createColumnHelper<Order>().accessor("amount", { type: "number" }),
] as const;
const rows = [{ id: 1, amount: 0 }];
const model = createLocalRowModel({ columns, rows });
const selectionStatistics = {
  columns: ["amount"],
  coverage: "complete",
  generation: 0,
} as const satisfies PretableSelectionStatistics<"amount">;
const props = { ariaLabel: "Orders", selectionStatistics };
<Pretable {...props} rows={rows} columns={columns} />;
<Pretable {...props} model={model} />;
<PretableSurface {...props} model={model} viewportHeight={320} />;
<PretableSurface
  {...props}
  rows={rows}
  columns={columns}
  viewportHeight={320}
/>;
const invalid = { ...selectionStatistics, columns: ["private"] } as const;
const restricted = { ...props, selectionStatistics: invalid };
// @ts-expect-error invalid schema ID
<Pretable {...restricted} rows={rows} columns={columns} />;
// @ts-expect-error invalid schema ID on a model
<PretableSurface {...restricted} model={model} viewportHeight={320} />;
const partial: PretableSelectionStatistics = {
  ...selectionStatistics,
  // @ts-expect-error complete local coverage is required
  coverage: "partial",
};
// @ts-expect-error generation is required
const noGeneration: PretableSelectionStatistics = {
  columns: ["amount"],
  coverage: "complete",
};
void [partial, noGeneration];
declare const remoteModel: PretableRemoteModel<Order, typeof columns>;
// @ts-expect-error managed remote models cannot opt in even via spread
<Pretable {...props} remoteModel={remoteModel} columns={columns} />;
// @ts-expect-error managed remote surfaces cannot opt in
<PretableSurface
  {...props}
  remoteModel={remoteModel}
  columns={columns}
  viewportHeight={320}
/>;

declare const withHistory: import("@pretable/react").PretableModelProps<
  Order,
  number,
  typeof columns
>;
void withHistory.history.undo();
// @ts-expect-error no-history model grants use the inferred model IDs
<Pretable {...restricted} model={model} />;
<Pretable
  {...props}
  model={model}
  onGridReady={(grid) => {
    const id: number | undefined = grid.rowModel
      .getState()
      .snapshot.dataRowAt(0)?.rowId;
    void id;
  }}
/>;
