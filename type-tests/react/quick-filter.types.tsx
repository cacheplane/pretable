import {
  createColumnHelper,
  createLocalRowModel,
  type PretableQueryFor,
  type PretableQuickFilter,
  type PretableRemoteModel,
  type PretableRemoteQuery,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableQuickFilterColumn,
} from "@pretable/react";

type Order = { id: number; amount: number };
const rows = [{ id: 1, amount: 20 }];
const columns = [
  createColumnHelper<Order>().accessor("amount", { type: "number" }),
] as const;
const quickFilter = {
  coverage: "complete",
  generation: 1,
  columns: [{ id: "amount", source: "display" }],
} as const satisfies PretableQuickFilter<Order, number, "amount">;
const local = { rows, columns, ariaLabel: "Orders" };
const query: PretableQueryFor<typeof columns> = {
  filters: [],
  sort: [],
  rowGroups: [],
  quickFilterText: "20",
};
<Pretable {...local} quickFilter={quickFilter} />;
<PretableSurface
  {...local}
  viewportHeight={320}
  query={query}
  onQueryChange={(next) => {
    const text: string | undefined = next.quickFilterText;
    void text;
  }}
  quickFilter={{
    ...quickFilter,
    columns: [
      {
        id: "amount",
        getText: ({ row, rowId, columnId }) => {
          const id: number = rowId;
          const key: "amount" = columnId;
          return id ? String(row[key]) : null;
        },
      },
    ],
  }}
/>;
const model = createLocalRowModel({ rows, columns, query, quickFilter });
<Pretable ariaLabel="Orders" model={model} quickFilter />;
<PretableSurface ariaLabel="Orders" model={model} viewportHeight={300} />;
createLocalRowModel({
  rows,
  columns,
  getRowId: (row) => String(row.id),
  quickFilter: {
    ...quickFilter,
    columns: [
      {
        id: "amount",
        getText: ({ row, rowId, columnId }) => {
          const id: string = rowId;
          const key: "amount" = columnId;
          return id ? String(row[key]) : null;
        },
      },
    ],
  },
});
const duplicate = { ariaLabel: "Orders", model, quickFilter };
// @ts-expect-error the explicit model owns the grant
<PretableSurface {...duplicate} viewportHeight={320} />;
const invalid = {
  ...quickFilter,
  columns: [{ id: "hidden", source: "display" }],
} as const;
// @ts-expect-error grant IDs must belong to the schema
<Pretable {...local} quickFilter={invalid} />;
const partial: PretableQuickFilter<Order> = {
  ...quickFilter,
  // @ts-expect-error complete coverage required
  coverage: "partial",
};
// @ts-expect-error choose exactly one safe source
const both: PretableQuickFilterColumn<Order> = {
  id: "amount",
  source: "display",
  getText: () => "20",
};
const asyncRule: PretableQuickFilterColumn<Order> = {
  id: "amount",
  // @ts-expect-error providers return text or null synchronously
  getText: async () => "20",
};
void [partial, both, asyncRule];
declare const remoteModel: PretableRemoteModel<Order, typeof columns>;
declare const remoteQuery: PretableRemoteQuery<typeof columns>;
// @ts-expect-error managed remote queries never include local filter text
void remoteQuery.quickFilterText;
const remote = { ariaLabel: "Orders", remoteModel, columns, quickFilter };
// @ts-expect-error partial caches cannot supply a local grant
<Pretable {...remote} />;
// @ts-expect-error spread props cannot grant a managed remote surface access
<PretableSurface {...remote} viewportHeight={320} />;
