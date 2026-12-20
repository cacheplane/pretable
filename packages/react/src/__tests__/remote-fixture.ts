import {
  createRemoteModel,
  remoteGroupId,
  remoteAggregateDefinitionKey,
  type PretableRemoteProvider,
  type PretableRemoteAggregateValue,
  type PretableRemoteQuery,
} from "@pretable/core";
import { vi } from "vitest";
export type RemoteRow = { amount: number };
export const remoteColumns = [
  {
    id: "amount",
    header: "Amount",
    type: "number",
    accessor: (row: RemoteRow) => row.amount,
    widthPx: 150,
  },
] as const;
export function fixture(
  grouped = false,
  total = 3,
  blockSize = 10,
  totals = false,
) {
  const query: PretableRemoteQuery<typeof remoteColumns> = {
    source: "sample",
    authScope: "team",
    schemaVersion: "1",
    registryVersion: "1",
    comparison: "binary@1",
    locale: "en",
    filters: [],
    sort: [],
    aggregates: totals ? [{ columnId: "amount", id: "sum" }] : [],
    projection: ["amount"],
    rowGroups: grouped ? [{ columnId: "amount" }] : [],
    groupSort: grouped
      ? [
          {
            level: 0,
            by: "key",
            direction: "asc",
            nulls: "first",
            comparison: "binary@1",
          },
        ]
      : [],
  };
  let opens = 0;
  const provider: PretableRemoteProvider<RemoteRow, typeof remoteColumns> = {
    capabilities: {
      rangeAccess: "ordinal",
      exactCounts: true,
      consistency: "immutable",
      fields: { amount: { type: "number", operators: [] } },
      comparisons: ["binary@1"],
      aggregates: ["sum"],
      search: false,
      summaries: { filtered: "unavailable", all: "unavailable" },
      maxGroupDepth: 1,
      maxRangeSize: 100,
    },
    async open(_, queryKey) {
      return {
        ok: true,
        value: {
          queryKey,
          sessionId: String(++opens),
          resultToken: "v1",
          rootCount: total,
        },
      };
    },
    async read(request) {
      const siblingCount = request.route.length ? 2 : total;
      return {
        ok: true,
        value: {
          ...request,
          siblingCount,
          entries: Array.from(
            {
              length: Math.max(
                0,
                Math.min(request.end, siblingCount) - request.start,
              ),
            },
            (_, i) => {
              const ordinal = request.start + i;
              if (grouped && !request.route.length) {
                const route = [{ columnId: "amount", key: ordinal }];
                return {
                  kind: "group" as const,
                  id: remoteGroupId(route),
                  route,
                  label: "Team " + ordinal,
                  childCount: 2,
                  aggregates: totals
                    ? {
                        sum: {
                          aggregateDefinitionKey: remoteAggregateDefinitionKey(
                            "1",
                            "amount",
                            "sum",
                          ),
                          authority: "server" as const,
                          state: "ready" as const,
                          completeness: "complete" as const,
                          value: 85,
                        },
                      }
                    : ({} as Record<string, PretableRemoteAggregateValue>),
                };
              }
              const id = Number(request.route[0]?.key ?? 0) * 2 + ordinal;
              return { kind: "leaf" as const, id, row: { amount: id + 42 } };
            },
          ),
        },
      };
    },
    async release() {},
    async summary() {
      return { ok: false, error: { code: "invalid-response" } };
    },
  };
  const read = vi.spyOn(provider, "read");
  const model = createRemoteModel(provider, { blockSize });
  return { model, provider, read, query };
}
