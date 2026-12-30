import {
  createColumnHelper,
  createLocalRowModel,
  type PretableRemoteModel,
  type PretableGroupId,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type RowSelectionColumnConfig,
  type PretableSurfaceSharedProps,
  type PretableCheckedRowsValue,
  type PretableCheckedRowsChange,
  type PretableGroupSelection,
} from "@pretable/react";

type Order = { id: number; region: string };
const rows: Order[] = [{ id: 7, region: "West" }];
const columns = [
  createColumnHelper<Order>().accessor("region", { type: "text" }),
] as const;
const model = createLocalRowModel({ rows, columns });
const grant = {
  scope: "matching",
  coverage: "complete",
  owner: "orders",
  generation: 0,
} as const;
const validGrant: PretableGroupSelection = grant;
void validGrant;
const rowSelectionColumn = {
  enabled: true,
  groupSelection: grant,
} as const satisfies RowSelectionColumnConfig;
const common = { ariaLabel: "Orders", rowSelectionColumn, viewportHeight: 300 };
<PretableSurface {...common} rows={rows} columns={columns} />;
<Pretable {...common} model={model} />;
<Pretable
  {...common}
  rows={rows}
  columns={columns}
  onGridReady={(grid) => {
    const ids: ReadonlySet<number> | undefined = grid.checkedRows?.ids;
    // @ts-expect-error Matching checks are immutable and cannot be extended outside a command.
    grid.checkedRows?.ids.add(7);
    // @ts-expect-error Typed IDs are preserved.
    grid.checkedRows?.ids.has("7");
    void ids;
  }}
/>;
<PretableSurface
  {...common}
  model={model}
  onGridReady={(grid) => {
    const ids: ReadonlySet<number> | undefined = grid.checkedRows?.ids;
    void ids;
  }}
/>;
declare const token: PretableCheckedRowsValue | null;
<PretableSurface
  {...common}
  model={model}
  state={{ checkedRows: token }}
  onCheckedRowsChange={(proposal) => {
    const typed: PretableCheckedRowsChange<number> = proposal;
    const next: PretableCheckedRowsValue = typed.value;
    if (typed.action.kind === "leaf") {
      const row: number = typed.action.rowId;
      void row;
    }
    void next;
  }}
  onGridReady={(grid) => {
    grid.toggleAllMatching();
    grid.clearChecks();
    // @ts-expect-error A label is not a group identity.
    grid.toggleMatchingGroup("West");
  }}
/>;
<Pretable
  {...common}
  rows={rows}
  columns={columns}
  state={{ checkedRows: null }}
  onCheckedRowsChange={(proposal) => {
    const typed: PretableCheckedRowsChange<number> = proposal;
    void typed;
  }}
/>;
type Grant = NonNullable<RowSelectionColumnConfig["groupSelection"]>;
// @ts-expect-error Only matching descendants can be selected.
const unfiltered: Grant = { ...grant, scope: "all" };
// @ts-expect-error Partial data cannot supply authoritative membership.
const partial: Grant = { ...grant, coverage: "window" };
// @ts-expect-error An owner is required even for an uncontrolled selection.
const anonymous: Grant = {
  scope: "matching",
  coverage: "complete",
  generation: 0,
};
// @ts-expect-error A grant is incomplete without an access generation.
const unversioned: Grant = {
  scope: "matching",
  coverage: "complete",
  owner: "orders",
};
void [unfiltered, partial, anonymous, unversioned];
declare const remoteModel: PretableRemoteModel<Order, typeof columns>;
// @ts-expect-error Managed remote selection does not support local descendant checks.
<Pretable {...common} remoteModel={remoteModel} columns={columns} />;
// @ts-expect-error Managed remote surfaces cannot enable matching local data.
<PretableSurface {...common} remoteModel={remoteModel} columns={columns} />;

declare const branchId: PretableGroupId;
<Pretable
  {...common}
  rows={rows}
  columns={columns}
  rowSelectionColumn={{
    ...rowSelectionColumn,
    eligibility: ({ row, rowId }) => {
      const typed: number = rowId;
      // @ts-expect-error The rule sees a read-only saved record.
      row.region = "East";
      return row.id === typed ? true : { eligible: false, reason: "On hold" };
    },
  }}
  onGridReady={(grid) => {
    const count: number | undefined = grid.checkedRows?.eligible;
    const branch: number | undefined =
      grid.checkedRows?.group(branchId).eligible;
    void [count, branch];
  }}
/>;
<PretableSurface
  {...common}
  model={model}
  rowSelectionColumn={{
    ...rowSelectionColumn,
    eligibility: ({ row, rowId }) => row.id === rowId && row.region === "West",
  }}
/>;
interface ExtendedSelectionColumn extends RowSelectionColumnConfig {
  label: string;
}
const extended: ExtendedSelectionColumn = {
  ...rowSelectionColumn,
  label: "Orders",
};
<PretableSurface
  {...common}
  rows={rows}
  columns={columns}
  rowSelectionColumn={extended}
/>;
type SelectionColumn = NonNullable<
  PretableSurfaceSharedProps<Order>["rowSelectionColumn"]
>;
// @ts-expect-error Eligibility requires matching checks.
const missingGrant: SelectionColumn = {
  enabled: true,
  eligibility: () => true,
};
const asyncRule: SelectionColumn = {
  ...rowSelectionColumn,
  // @ts-expect-error An eligibility decision must be synchronous.
  eligibility: async () => true,
};
const invalidDecision: SelectionColumn = {
  ...rowSelectionColumn,
  // @ts-expect-error Only true can admit a record.
  eligibility: () => ({ eligible: true }),
};
void [missingGrant, asyncRule, invalidDecision];

const keyedRows = [{ key: "ORD", onHold: false }];
<PretableSurface
  ariaLabel="Orders"
  viewportHeight={320}
  rows={keyedRows}
  columns={[{ id: "onHold", type: "boolean" }]}
  getRowId={(row) => row.key}
  rowSelectionColumn={{
    ...rowSelectionColumn,
    eligibility: ({ row, rowId }) => {
      const key: string = rowId;
      return row.onHold || key !== row.key
        ? { eligible: false, reason: "On hold" }
        : true;
    },
  }}
/>;
<Pretable
  {...common}
  model={model}
  rowSelectionColumn={{
    ...rowSelectionColumn,
    eligibility: ({ row, rowId }) => {
      const id: number = rowId;
      return row.id === id;
    },
  }}
/>;
