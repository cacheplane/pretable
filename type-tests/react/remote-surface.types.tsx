import {
  Pretable,
  PretableSurface,
  type PretableRemoteSurfaceProps,
} from "@pretable/react";
import type {
  PretableRemoteModel,
  PretableRemoteProvider,
  PretableRemoteQuery,
} from "@pretable/core";
type RecordRow = { price: number };
const columns = [
  {
    id: "price",
    type: "number",
    header: "Price",
    accessor: (row: RecordRow) => row.price,
  },
] as const;
declare const remoteModel: PretableRemoteModel<RecordRow, typeof columns>;
declare const remoteProvider: PretableRemoteProvider<RecordRow, typeof columns>;
declare const remoteQuery: PretableRemoteQuery<typeof columns>;
const remote = { columns, ariaLabel: "Results", remoteModel };
const managed = { columns, ariaLabel: "Results", remoteProvider, remoteQuery };
<Pretable {...managed} />;
<Pretable {...remote} />;
const bound: PretableRemoteSurfaceProps<RecordRow, typeof columns> = {
  ...remote,
  viewportHeight: 340,
};
<PretableSurface {...bound} />;
<PretableSurface {...managed} viewportHeight={340} />;
// @ts-expect-error The local writer does not apply to a remote view.
<Pretable {...managed} onRowChange={() => {}} />;
// @ts-expect-error Remote grids cannot own local rows, even via spread.
<Pretable {...remote} rows={[]} getRowId={() => 1} />;
// @ts-expect-error Remote data cannot be re-windowed.
<PretableSurface {...bound} resultMeta={{ datasetKey: "x" }} />;
// @ts-expect-error Two request owners cannot share one surface.
<PretableSurface
  {...bound}
  remoteProvider={remoteProvider}
  remoteQuery={remoteQuery}
/>;
// @ts-expect-error A managed provider needs a query.
<Pretable
  ariaLabel="Incomplete"
  columns={columns}
  remoteProvider={remoteProvider}
/>;
// @ts-expect-error The managed model cannot expose editing commands.
<PretableSurface {...bound} onPaste={() => {}} />;
// @ts-expect-error Telemetry for manually supplied windows stays on local grids.
<Pretable {...remote} onTelemetryChange={() => {}} />;
// @ts-expect-error Remote input and local state are exclusive under spreading.
<PretableSurface {...bound} state={{}} />;
<PretableSurface
  {...bound}
  remoteLoadedCsv
  remoteSummaries={["filtered", "all"]}
  remoteAggregateIds={{ price: "total" }}
  remoteExport={{ registryVersion: "1", columns: ["price"] }}
  saveFile={(file) => {
    void file.omissions;
  }}
/>;
// @ts-expect-error Only server-provided summary scopes are supported.
<Pretable {...remote} remoteSummaries={["loaded"]} />;
// @ts-expect-error Server exports need a registry version.
<Pretable {...remote} remoteExport={{ columns: ["price"] }} />;
