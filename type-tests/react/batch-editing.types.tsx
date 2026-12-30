import {
  createColumnHelper,
  createLocalRowModel,
  createRowsHistory,
  createModelHistory,
  type PretableRemoteModel,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableBatchEdit,
  type PretableBatchEditState,
  type PretableBatchEditHandle,
} from "@pretable/react";

type Order = { id: number; amount: number };
const columns = [
  createColumnHelper<Order>().accessor("amount", {
    type: "number",
    editable: true,
  }),
] as const;
const rows: Order[] = [{ id: 1, amount: 20 }];
const model = createLocalRowModel({ rows, columns });
const options = { owner: "orders", policy: "allow-all" } as const;
const history = createModelHistory(model, options);
const controlled = createRowsHistory<Order, number>({
  ...options,
  getRowId: (r) => r.id,
  getRow: () => rows[0],
  compareAndSwap: () => false,
  compareAndSwapRange: () => false,
});
const batchEdit = {
  coverage: "complete",
  owner: "orders",
  generation: 0,
  columnIds: ["amount"],
  rowLabel: (id) => "Order " + id,
} as const satisfies PretableBatchEdit<number, "amount">;
const common = { ariaLabel: "Orders", viewportHeight: 280, batchEdit };
const local = { ...common, model, history };
const external = { ...common, rows, columns, history: controlled };
<PretableSurface {...external} />;
<Pretable {...local} />;
<PretableSurface
  {...local}
  onGridReady={(grid) => {
    const handle: PretableBatchEditHandle<number, "amount"> | undefined =
      grid.batchEdit;
    if (!handle) return;
    const unsubscribe = handle.subscribe(() => {
      const snapshot: PretableBatchEditState = handle.getSnapshot();
      // @ts-expect-error The public snapshot contains only counts and phase, never proposed values.
      snapshot.entries;
      // @ts-expect-error A navigation guard cannot clear dirty state.
      snapshot.dirty = false;
    });
    unsubscribe();
    handle.start();
    handle.review();
    handle.revert(1, "amount");
    void handle.save();
    handle.cancel();
    handle.discard();
  }}
/>;
<Pretable
  {...external}
  onGridReady={(grid) => {
    // @ts-expect-error Preserve numeric IDs on the preset handle.
    grid.batchEdit?.revert("1", "amount");
    // @ts-expect-error Preserve column names through the preset.
    grid.batchEdit?.revert(1, "status");
  }}
/>;
// @ts-expect-error Rows require atomic history even through a spread.
<Pretable {...common} rows={rows} columns={columns} />;
// @ts-expect-error Local models require history too.
<PretableSurface {...common} model={model} />;
// @ts-expect-error Manual windows cannot grant complete coverage.
<Pretable {...external} resultMeta={{ window: { start: 0, hasMore: true } }} />;
// @ts-expect-error External processing cannot participate.
<PretableSurface {...local} processing={{ sort: "external" }} />;
declare const remoteModel: PretableRemoteModel<Order, typeof columns>;
// @ts-expect-error Managed remote grids cannot opt into editing local data.
<Pretable {...common} remoteModel={remoteModel} columns={columns} />;
// @ts-expect-error Managed remote surfaces cannot accept a spread batch option.
<PretableSurface {...common} remoteModel={remoteModel} columns={columns} />;
// @ts-expect-error The grant must specify an access generation.
const unversioned: PretableBatchEdit<number> = {
  coverage: "complete",
  owner: 1,
  columnIds: ["amount"],
  rowLabel: String,
};
// @ts-expect-error Each reviewed change needs an authorized row label.
const unnamed: PretableBatchEdit<number> = {
  coverage: "complete",
  owner: 1,
  generation: 0,
  columnIds: ["amount"],
};
void [unversioned, unnamed];
