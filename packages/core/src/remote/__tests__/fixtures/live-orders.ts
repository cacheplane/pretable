import type { ModelGroup } from "../../model-retention";
import {
  prepareRemoteQuery,
  remoteAggregateDefinitionKey,
  remoteGroupId,
} from "../../query";
import type {
  PretableRemoteGroup,
  PretableRemoteLiveRequest,
  PretableRemoteLiveResponse,
  PretableRemoteNode,
  PretableRemoteQuery,
  PretableRemoteRange,
  PretableRemoteRoute,
  PretableRemoteSummary,
  PretableRemoteWatchedSession,
} from "../../types";
import { snapshotWire } from "../../validate-response";
import { capabilities, query } from "./responses";

export type OrderColumns = readonly [
  { id: "id"; accessor: () => string; type: "text" },
  { id: "region"; accessor: () => string; type: "text" },
  { id: "desk"; accessor: () => string; type: "text" },
  { id: "status"; accessor: () => string; type: "text" },
  { id: "amount"; accessor: () => number; type: "number" },
];
export type Order = {
  id: string;
  region: string;
  desk: string;
  status: string;
  amount: number;
};
const text = { type: "text", operators: ["equals"] } as const;
export const orderCapabilities = {
  ...capabilities,
  fields: {
    id: text,
    region: text,
    desk: text,
    status: text,
    amount: capabilities.fields.value!,
  },
};
const order = { comparison: query.comparison, nulls: "last" } as const;
export const orderQuery: PretableRemoteQuery<OrderColumns> = {
  ...query,
  source: "orders",
  filters: [{ columnId: "status", operator: "equals", value: "open" }],
  rowGroups: [{ columnId: "region" }, { columnId: "desk" }],
  groupSort: [
    { ...order, level: 0, by: "key", direction: "desc" },
    {
      ...order,
      level: 1,
      by: "aggregate",
      aggregateId: "sum",
      direction: "desc",
    },
  ],
  sort: [{ ...order, columnId: "id", direction: "asc" }],
  projection: ["id", "region", "desk", "status", "amount"],
  aggregates: [{ columnId: "amount", id: "sum" }],
};
const sum = (rows: Order[]) =>
  rows.reduce((total, row) => total + row.amount, 0);
const totals = (rows: Order[]) => ({
  sum: {
    aggregateDefinitionKey: remoteAggregateDefinitionKey(
      orderQuery.registryVersion,
      "amount",
      "sum",
    ),
    authority: "server",
    state: "ready",
    completeness: "complete",
    value: sum(rows),
  } as const,
});
export const europe = [{ columnId: "region", key: "Europe" }];
export const north = [...europe, { columnId: "desk", key: "North" }];
export type Version = "A" | "B" | "C" | "D";

/** Reference provider for the fixed grouped query. D moves North behind South. */
export function materializeOrders(version: Version) {
  const rows = [
    { id: "a", region: "Europe", desk: "North", status: "open", amount: 10 },
    {
      id: "b",
      region: "Europe",
      desk: "North",
      status: "open",
      amount: { A: 20, B: 25, C: 25, D: 1 }[version],
    },
    { id: "c", region: "Europe", desk: "South", status: "open", amount: 15 },
    { id: "d", region: "Asia", desk: "East", status: "open", amount: 30 },
    {
      id: "e",
      region: "Asia",
      desk: "East",
      status: "closed",
      amount: version === "A" || version === "B" ? 40 : 45,
    },
  ];
  const filtered = rows.filter((row) => row.status === "open");
  const branches = new Map<string, PretableRemoteNode<Order>[]>();
  const groups = new Map<string, ModelGroup>();
  const records = new Map<string, PretableRemoteGroup>();
  function build(route: PretableRemoteRoute, matches: Order[]) {
    const key = remoteGroupId(route);
    const entries: PretableRemoteNode<Order>[] = [];
    branches.set(key, entries);
    const columnId = route.length === 0 ? "region" : "desk";
    if (route.length === 2) {
      for (const row of matches.sort((a, b) => a.id.localeCompare(b.id)))
        entries.push({ kind: "leaf", id: row.id, row });
    } else {
      const keys = [...new Set(matches.map((row) => row[columnId]))];
      const subset = (label: string) =>
        matches.filter((row) => row[columnId] === label);
      keys.sort((a, b) =>
        columnId === "region"
          ? b.localeCompare(a)
          : sum(subset(b)) - sum(subset(a)) || a.localeCompare(b),
      );
      for (const label of keys) {
        const children = subset(label);
        const path = [...route, { columnId, key: label }];
        const id = remoteGroupId(path);
        const childCount = build(path, children);
        const group: PretableRemoteGroup = {
          kind: "group",
          id,
          route: path,
          label,
          childCount,
          leafCount: children.length,
          aggregates: totals(children),
        };
        groups.set(id, {
          id,
          route: path,
          ordinal: entries.length,
          leafCount: group.leafCount,
          childCount,
          parent: route.length ? key : null,
        });
        records.set(id, group);
        entries.push(group);
      }
    }
    return entries.length;
  }
  const prepared = prepareRemoteQuery(orderQuery, orderCapabilities);
  if (!prepared.ok) throw Error("invalid order query");
  const session = {
    sessionId: "session-" + version,
    queryKey: prepared.queryKey,
    resultToken: version,
    rootCount: build([], filtered),
  };
  const watched: PretableRemoteWatchedSession = {
    ...session,
    changes: { streamId: "orders", cursor: version },
  };
  const shape = [...branches].map(([path, entries]) => [
    path,
    entries.map((node) =>
      node.kind === "group"
        ? [node.kind, node.id, node.childCount, node.leafCount]
        : [node.kind, node.id],
    ),
  ]);
  function read({
    route,
    start,
    end,
  }: {
    route: PretableRemoteRoute;
    start: number;
    end: number;
  }): PretableRemoteRange<Order> {
    const nodes = branches.get(remoteGroupId(route))!;
    return snapshotWire({
      ...session,
      route,
      start,
      end,
      siblingCount: nodes.length,
      entries: nodes.slice(start, end),
    });
  }
  function summary(
    scope: PretableRemoteSummary["scope"],
  ): PretableRemoteSummary {
    return {
      ...session,
      scope,
      registryVersion: orderQuery.registryVersion,
      aggregateIds: ["sum"],
      authority: "server",
      completeness: "complete",
      values: totals(scope === "filtered" ? filtered : rows),
    };
  }
  return { watched, groups, records, shape, read, summary };
}

export function proveOrders(
  request: PretableRemoteLiveRequest<OrderColumns>,
): PretableRemoteLiveResponse<Order> {
  const a = materializeOrders(request.base.changes.cursor as Version);
  const b = materializeOrders(request.target.cursor as Version);
  if (JSON.stringify(a.shape) !== JSON.stringify(b.shape))
    return { kind: "refused", reason: "structural" };
  return {
    kind: "verified",
    stable: true,
    base: request.base,
    session: b.watched,
    ranges: request.ranges.map((interval) => {
      const range = b.read(interval);
      return JSON.stringify(a.read(interval).entries) ===
        JSON.stringify(range.entries)
        ? { kind: "unchanged", ...interval }
        : { kind: "replace", range };
    }),
    groups: request.groups.map(({ id }) => ({
      ordinal: b.groups.get(id)!.ordinal,
      group: b.records.get(id)!,
    })),
    summaries: request.scopes.map(b.summary),
  };
}
