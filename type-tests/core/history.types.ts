import {
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type PretableHistoryBatch,
  type PretableHistoryController,
  type PretableHistoryField,
  type PretableHistoryProposal,
  type PretableHistorySnapshot,
  type PretableModelHistoryController,
  type PretableModelHistoryOptions,
  type PretableRowsHistoryOptions,
} from "@pretable/core";
import type { Equal, Expect } from "../shared/assert";
import { holdingColumns, type Holding } from "./columns.types";

const model = createLocalRowModel({ columns: holdingColumns, rows: [] });
const options: PretableModelHistoryOptions<number> = {
  owner: "portfolio",
  policy: {
    generation: () => 1,
    authorize(proposal) {
      const check: PretableHistoryProposal<number> = proposal;
      // @ts-expect-error authorization cannot modify a proposal
      check.fields[0].key = "other";
      return check.direction !== "paste";
    },
  },
};
const history = createModelHistory(model, options);
type _Model = Expect<
  Equal<typeof history, PretableModelHistoryController<Holding, number>>
>;
const snapshot: PretableHistorySnapshot = history.getSnapshot();
history.isForModel(model);
// @ts-expect-error snapshots never expose stored field values
snapshot.nextUndo?.fields;
const lease = history.begin("edit")!;
lease.capture(1);
// @ts-expect-error IDs come from model inference
lease.capture("1");
lease.submit([{ rowId: 1, columnId: "quantity", changes: { quantity: 2 } }]);
// @ts-expect-error changes retain model property types
lease.submit([{ rowId: 1, columnId: "quantity", changes: { quantity: "2" } }]);
// @ts-expect-error every owner must choose an authorization policy
createModelHistory(model, { owner: "portfolio" });
createModelHistory(model, {
  ...options,
  // @ts-expect-error the model owns the only write path
  compareAndSwap: () => true,
});
const custom = createLocalRowModel({
  columns: holdingColumns,
  rows: [],
  getRowId: (row) => row.symbol,
});
const customHistory = createModelHistory(custom, {
  owner: 2,
  policy: "allow-all",
});
type _CustomId = Expect<
  Equal<typeof customHistory, PretableModelHistoryController<Holding, string>>
>;

const rows = new Map<number, Holding>();
const writer: PretableRowsHistoryOptions<Holding, number> = {
  ...options,
  getRow: (id) => rows.get(id),
  getRowId: (row) => row.id,
  normalize({ fields }) {
    const all: readonly PretableHistoryField<number>[] = fields;
    return all;
  },
  compareAndSwap(batch) {
    const check: PretableHistoryBatch<Holding, number> = batch;
    return check.rows.every((r) => rows.get(r.rowId) === r.previousRow);
  },
};
const controlled = createRowsHistory(writer);
type _Rows = Expect<
  Equal<typeof controlled, PretableHistoryController<Holding, number, "rows">>
>;
createRowsHistory({
  ...writer,
  // @ts-expect-error confirmation must be synchronous
  compareAndSwap: async () => true,
});

// @ts-expect-error an application writer cannot be passed through a variable
createModelHistory(model, writer);
const mixed = { ...options, write: () => undefined };
// @ts-expect-error the synchronous app confirmation hook also conflicts
createModelHistory(model, mixed);

const guard: import("@pretable/core").PretableHistoryRangeEdit<number> = {
  columnId: "amount",
  key: "amount",
  isCurrent: () => true,
  validate: ({ fields }) => fields.length === 2,
};
history.begin("edit", guard);
createRowsHistory<Holding, number>({
  ...writer,
  compareAndSwapRange(batch) {
    const all: import("@pretable/core").PretableHistoryRangeBatch<
      Holding,
      number
    > = batch;
    // @ts-expect-error Captured versions and IDs cannot be changed.
    all.targets[0].rowId = 3;
    return (
      all.isCurrent() &&
      all.targets.every((t) => rows.get(t.rowId) === t.version) &&
      this.compareAndSwap(batch)
    );
  },
});
createRowsHistory({
  ...writer,
  // @ts-expect-error The range swap must be synchronous.
  compareAndSwapRange: async () => true,
});

if (history.supportsFillDown) {
  const lease = history.begin("edit", { ...guard, mode: "fillDown" });
  const current: boolean | undefined = lease?.isCurrent?.();
  if (current) lease?.cancel();
}
// @ts-expect-error Only the downward copy mode is supported.
history.begin("edit", { ...guard, mode: "fillUp" });
