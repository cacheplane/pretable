import {
  createColumnHelper,
  createModelHistory,
  createRowsHistory,
  type PretableRowModel,
  type PretableRowsHistoryOptions,
} from "@pretable/core";
import { Pretable, PretableSurface } from "@pretable/react";
import { createBatcher } from "@pretable/stream-adapter";
import { getDensityHeights } from "@pretable/ui";

interface Person {
  id: string;
  name: string;
}

const column = createColumnHelper<Person>();
const columns = [
  column.accessor("name", { header: "Name", type: "text" }),
] as const;
const rows = [{ id: "1", name: "Ada" }] as const satisfies readonly Person[];

declare const model: PretableRowModel<Person, string, typeof columns>;
const batcher = createBatcher(model);
batcher.dispose();

export const compactDensity = getDensityHeights();

export function ConsumerGrid() {
  return (
    <Pretable
      ariaLabel="People"
      columns={columns}
      getRowId={(row) => row.id}
      rows={rows}
    />
  );
}

// A single controller from the packed core must fit either packed React grid.
const local = {
  ariaLabel: "People",
  model,
  history: createModelHistory(model, { owner: 1, policy: "allow-all" }),
};
declare const options: PretableRowsHistoryOptions<Person, string>;
const store = {
  ariaLabel: "People",
  columns,
  rows,
  history: createRowsHistory(options),
};
export function HistoryGrids() {
  // @ts-expect-error A controlled history writer excludes a second writer.
  <Pretable {...store} onRowChange={() => {}} />;
  // @ts-expect-error A model cannot use an application controller.
  <PretableSurface {...local} viewportHeight={200} history={store.history} />;
  return (
    <>
      <Pretable {...local} />
      <PretableSurface {...local} viewportHeight={200} />
      <Pretable {...store} />
      <PretableSurface {...store} viewportHeight={200} />
    </>
  );
}
