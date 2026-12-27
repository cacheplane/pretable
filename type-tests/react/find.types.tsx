import {
  createColumnHelper,
  createLocalRowModel,
  type PretableRemoteModel,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableFind,
  type PretableFindColumn,
} from "@pretable/react";

type Order = { id: number; amount: number };
const rows = [{ id: 1, amount: 20 }];
const columns = [
  createColumnHelper<Order>().accessor("amount", { type: "number" }),
] as const;
const model = createLocalRowModel({ rows, columns });
const find = {
  coverage: "complete",
  generation: 1,
  columns: [{ id: "amount", source: "display" }],
} as const satisfies PretableFind<Order, number, "amount">;
const props = { ariaLabel: "Orders", find };
<Pretable {...props} rows={rows} columns={columns} />;
<PretableSurface
  {...props}
  rows={rows}
  columns={columns}
  viewportHeight={320}
/>;
<Pretable {...props} model={model} />;
declare const allow: boolean;
<Pretable ariaLabel="Orders" model={model} find={allow ? find : undefined} />;
// @ts-expect-error the explicit model preset still needs a local feature
<Pretable ariaLabel="Orders" model={model} />;
<PretableSurface {...props} model={model} viewportHeight={320} />;
<Pretable
  ariaLabel="Orders"
  rows={rows}
  columns={columns}
  find={{
    ...find,
    columns: [
      {
        id: "amount",
        getText: ({ row, rowId, columnId }) => {
          const id: number = rowId;
          const column: "amount" = columnId;
          return id ? String(row[column]) : null;
        },
      },
    ],
  }}
/>;
<PretableSurface
  ariaLabel="Orders"
  model={model}
  viewportHeight={320}
  find={{
    ...find,
    columns: [
      {
        id: "amount",
        getText: ({ row, rowId, columnId }) => {
          const id: number = rowId;
          const column: "amount" = columnId;
          return id ? String(row[column]) : null;
        },
      },
    ],
  }}
/>;
const invalid = {
  ...props,
  find: { ...find, columns: [{ id: "hidden", source: "display" }] },
} as const;
// @ts-expect-error IDs must come from the schema
<Pretable {...invalid} rows={rows} columns={columns} />;
// @ts-expect-error IDs must come from the explicit model
<Pretable {...invalid} model={model} />;
// @ts-expect-error IDs must come from the explicit model
<PretableSurface {...invalid} model={model} viewportHeight={320} />;
// @ts-expect-error choose exactly one safe text source
const both: PretableFindColumn<Order> = {
  id: "amount",
  source: "display",
  getText: () => "",
};
const asyncRule: PretableFindColumn<Order> = {
  id: "amount",
  // @ts-expect-error providers must return text or null synchronously
  getText: async () => "",
};
// @ts-expect-error generation required
const missing: PretableFind<Order> = { columns: [], coverage: "complete" };
// @ts-expect-error complete local coverage required
const partial: PretableFind<Order> = { ...find, coverage: "partial" };
void [both, asyncRule, missing, partial];
declare const remoteModel: PretableRemoteModel<Order, typeof columns>;
// @ts-expect-error managed remote models cannot opt in, including via spread
<Pretable {...props} remoteModel={remoteModel} columns={columns} />;
// @ts-expect-error remote surfaces do not search a partial cache
<PretableSurface
  {...props}
  remoteModel={remoteModel}
  columns={columns}
  viewportHeight={320}
/>;
