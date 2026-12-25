import type {
  PretableRemoteCapabilities,
  PretableRemoteQuery,
} from "@pretable/core";

export type Station = { region: string; name: string; rate: number };
export const columns = [
  { id: "name", header: "Region / station", minWidthPx: 132 },
  {
    id: "rate",
    header: "Parcels / min",
    type: "number",
    widthPx: 116,
    accessor: (row: Station) => row.rate,
  },
] as const;
export const blockSize = 4;
export type Fields = {
  [Key in keyof Station]: { id: Key; accessor: () => Station[Key] };
}[keyof Station][];
export const query: PretableRemoteQuery<Fields> = {
  source: "stations",
  authScope: "public",
  schemaVersion: "1",
  registryVersion: "1",
  comparison: "binary@1",
  locale: "en",
  filters: [],
  sort: [],
  rowGroups: [{ columnId: "region" }],
  groupSort: [
    {
      level: 0,
      by: "key",
      direction: "asc",
      nulls: "first",
      comparison: "binary@1",
    },
  ],
  aggregates: [{ columnId: "rate", id: "sum" }],
  projection: ["region", "name", "rate"],
};
export const capabilities: PretableRemoteCapabilities = {
  rangeAccess: "ordinal",
  exactCounts: true,
  consistency: "versioned",
  fields: {
    region: { type: "text", operators: [] },
    name: { type: "text", operators: [] },
    rate: { type: "number", operators: [] },
  },
  comparisons: ["binary@1"],
  aggregates: ["sum"],
  search: false,
  summaries: { filtered: "unavailable", all: "same-version" },
  maxGroupDepth: 1,
  maxRangeSize: blockSize,
};
