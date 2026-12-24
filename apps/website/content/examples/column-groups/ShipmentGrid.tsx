"use client";

import {
  PretableSurface,
  type PretableColumn,
  type PretableColumnGroup,
} from "@pretable/react";

const rows = [
  {
    id: "Boston",
    inPlan: 1240,
    inActual: 1286,
    outPlan: 1100,
    outActual: 1084,
  },
  {
    id: "Chicago",
    inPlan: 2180,
    inActual: 2212,
    outPlan: 1980,
    outActual: 2048,
  },
  { id: "Denver", inPlan: 960, inActual: 915, outPlan: 850, outActual: 872 },
  {
    id: "Oakland",
    inPlan: 1750,
    inActual: 1728,
    outPlan: 1520,
    outActual: 1559,
  },
  {
    id: "Portland",
    inPlan: 1340,
    inActual: 1375,
    outPlan: 1120,
    outActual: 1104,
  },
  {
    id: "Seattle",
    inPlan: 1500,
    inActual: 1560,
    outPlan: 1200,
    outActual: 1280,
  },
  { id: "Tacoma", inPlan: 820, inActual: 865, outPlan: 760, outActual: 743 },
];
type Shipment = (typeof rows)[number];
const units = {
  type: "number",
  flex: 1,
  minWidthPx: 112,
  aggregate: "sum",
  numberFormat: { maximumFractionDigits: 0 },
} as const;
const columns: PretableColumn<Shipment>[] = [
  { id: "id", header: "Hub", pinned: "left", widthPx: 120 },
  { id: "inPlan", header: "Planned", ...units },
  { id: "inActual", header: "Actual", ...units },
  { id: "outPlan", header: "Planned", ...units },
  { id: "outActual", header: "Actual", ...units },
];

// [!focus:start]
const groups: readonly PretableColumnGroup<keyof Shipment>[] = [
  { id: "network", header: "Network", children: ["id"] },
  {
    id: "in",
    header: "Inbound",
    children: ["inPlan", "inActual"],
    collapsedColumns: ["inActual"],
  },
  {
    id: "out",
    header: "Outbound",
    children: ["outPlan", "outActual"],
    collapsedColumns: ["outActual"],
  },
];
// [!focus:end]

export function ShipmentGrid() {
  return (
    <PretableSurface<Shipment>
      ariaLabel="Weekly shipments by hub"
      toolPanel={false}
      columns={columns}
      columnGroups={groups}
      rows={rows}
      viewportHeight={408}
      summaries={{ filtered: { authority: "engine" } }}
    />
  );
}
