import {
  createColumnHelper,
  createLocalRowModel,
  createRowsHistory,
  createModelHistory,
} from "@pretable/core";
import { Pretable, PretableSurface } from "@pretable/react";
type Row = { id: number; name: string };
const rows: Row[] = [{ id: 1, name: "Ada" }];
const column = createColumnHelper<Row>();
const columns = [
  column.accessor("name", { type: "text", editable: true }),
] as const;
const config = { owner: 1, policy: "allow-all" } as const;
const model = createLocalRowModel({ rows, columns });
const bound = createModelHistory(model, config);
const history = createRowsHistory<Row, number>({
  ...config,
  getRowId: (row) => row.id,
  getRow: () => rows[0],
  compareAndSwap: () => false,
});
const common = { ariaLabel: "People", viewportHeight: 160 };
const local = { ...common, model, history: bound };
const controlled = { ...common, rows, columns, history };
<PretableSurface {...local} onPaste={() => {}} />;
<Pretable {...local} />;
<PretableSurface {...controlled} />;
<Pretable {...controlled} />;
const edit = { ...controlled, onRowChange: () => {} };
const paste = { ...controlled, onPaste: () => {} };
// @ts-expect-error Multiple writers, even through typed spreads.
<PretableSurface {...edit} />;
// @ts-expect-error History owns all application edits.
<Pretable {...edit} />;
// @ts-expect-error History owns all application pastes.
<PretableSurface {...paste} />;
// @ts-expect-error Also reject spreads carrying a paste callback on the preset.
<Pretable {...paste} />;
// @ts-expect-error An explicit model must use a model controller.
<PretableSurface {...local} history={history} />;
// @ts-expect-error Rows can't use an explicit model's history.
<Pretable {...controlled} history={bound} />;
// @ts-expect-error Manual windows aren't local datasets.
<PretableSurface
  {...controlled}
  resultMeta={{ window: { start: 0, hasMore: true } }}
/>;
// @ts-expect-error Remote processing isn't supported by history.
<Pretable {...local} processing={{ sort: "external" }} />;
const veto = { ...controlled, beforeRowChange: () => {} };
// @ts-expect-error An app-owned writer cannot use a model-only veto.
<Pretable {...veto} />;
const withModel = { ...controlled, model };
// @ts-expect-error A duplicate authority must be rejected even in a spread.
<Pretable {...withModel} />;

const rangeEdit = {
  coverage: "complete",
  columnIds: ["name"],
  generation: 1,
} as const satisfies import("@pretable/react").PretableRangeEdit;
const guarded = createRowsHistory<Row, number>({
  ...config,
  getRowId: (row) => row.id,
  getRow: () => rows[0],
  compareAndSwap: () => false,
  compareAndSwapRange: () => false,
});
const rangeRows = { ...controlled, history: guarded, rangeEdit };
<PretableSurface {...rangeRows} />;
<Pretable {...rangeRows} />;
<PretableSurface {...local} rangeEdit={rangeEdit} />;
<Pretable {...local} rangeEdit={rangeEdit} />;
const noWriter = { ...common, columns, rows, rangeEdit };
// @ts-expect-error Range edits require an atomic history writer.
<Pretable {...noWriter} />;
// @ts-expect-error A model alone cannot provide range history.
<PretableSurface {...common} model={model} rangeEdit={rangeEdit} />;
const missingGeneration = {
  coverage: "complete",
  columnIds: ["name"],
} as const;
// @ts-expect-error The host must report an access generation.
<Pretable {...local} rangeEdit={missingGeneration} />;

const fill = {
  ...rangeEdit,
  fillDown: true,
} satisfies import("@pretable/react").PretableRangeEdit;
<PretableSurface {...rangeRows} rangeEdit={fill} />;
<Pretable {...local} rangeEdit={fill} />;
// @ts-expect-error Fill Down remains an explicit boolean opt-in.
<Pretable {...local} rangeEdit={{ ...rangeEdit, fillDown: "true" }} />;
// @ts-expect-error A window cannot grant complete local coverage.
<PretableSurface
  {...rangeRows}
  rangeEdit={fill}
  resultMeta={{ window: { start: 0, hasMore: true } }}
/>;
<PretableSurface
  {...local}
  rangeEdit={fill}
  messages={{
    fillDownLabel: ({ part, ordinal, defaultLabel }) =>
      part === "row" ? `Record ${ordinal}` : (defaultLabel ?? ""),
  }}
/>;

const handle = {
  ...fill,
  fillHandle: true,
} satisfies import("@pretable/react").PretableRangeEdit;
<PretableSurface {...rangeRows} rangeEdit={handle} />;
<Pretable {...local} rangeEdit={handle} />;
// @ts-expect-error The fill handle requires a boolean.
<Pretable {...local} rangeEdit={{ ...fill, fillHandle: "true" }} />;
