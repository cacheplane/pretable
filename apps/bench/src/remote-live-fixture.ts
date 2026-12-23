import {
  createRemoteModel,
  remoteAggregateDefinitionKey,
  remoteGroupId,
  type PretableRemoteGroup,
  type PretableRemoteLiveInterval,
  type PretableRemoteLiveResponse,
  type PretableRemoteNode,
  type PretableRemoteNotice,
  type PretableRemoteProvider,
  type PretableRemoteQuery,
  type PretableRemoteResult,
  type PretableRemoteSession,
  type PretableRemoteSummary,
  type PretableRemoteWatchRequest,
} from "@pretable/core";

type Order = { store: number; order: string; amount: number };
const columns = [
  {
    id: "store",
    header: "Store",
    type: "number",
    accessor: (row: Order) => row.store,
    widthPx: 240,
  },
  { id: "order", header: "Order", type: "text", widthPx: 180 },
  {
    id: "amount",
    header: "Amount",
    type: "number",
    accessor: (row: Order) => row.amount,
    widthPx: 150,
  },
] as const;
const query: PretableRemoteQuery<typeof columns> = {
  source: "orders",
  authScope: "bench",
  schemaVersion: "1",
  registryVersion: "1",
  comparison: "binary@1",
  locale: "en",
  filters: [{ columnId: "store", operator: "gte", value: 0 }],
  sort: [],
  aggregates: [{ columnId: "amount", id: "sum" }],
  projection: ["store", "order", "amount"],
  rowGroups: [{ columnId: "store" }],
  groupSort: [
    {
      level: 0,
      by: "key",
      direction: "asc",
      nulls: "first",
      comparison: "binary@1",
    },
  ],
};

const ordersPerStore = 1000;
const aggregateDefinitionKey = remoteAggregateDefinitionKey(
  "1",
  "amount",
  "sum",
);
function totals(value: number) {
  return {
    sum: {
      authority: "server",
      state: "ready",
      completeness: "complete",
      aggregateDefinitionKey,
      value,
    },
  } as const;
}

// All orders start at 10 except order 1, which starts at 20. Odd commits
// add 5 to order 1. Even commits add 5 to one excluded order in store -1.
// Membership, sort keys, counts and identities are independent of version.
function extra(version: number) {
  return 10 + 5 * Math.ceil(version / 2);
}

function group(store: number, version: number): PretableRemoteGroup {
  const route = [{ columnId: "store", key: store }];
  return {
    kind: "group",
    id: remoteGroupId(route),
    route,
    label: "Store " + store,
    childCount: ordersPerStore,
    leafCount: ordersPerStore,
    aggregates: totals(
      ordersPerStore * 10 + (store === 0 ? extra(version) : 0),
    ),
  };
}

function range(
  session: PretableRemoteSession,
  interval: PretableRemoteLiveInterval,
) {
  const { route, start, end } = interval;
  const version = Number(session.resultToken);
  const siblingCount = route.length ? ordersPerStore : session.rootCount;
  const entries: PretableRemoteNode<Order>[] = [];
  for (let i = start; i < Math.min(end, siblingCount); i++) {
    if (route.length) {
      const store = Number(route[0]!.key);
      const id = store * ordersPerStore + i;
      entries.push({
        kind: "leaf",
        id,
        row: {
          store,
          order: "Order " + id,
          amount: 10 + (id === 1 ? extra(version) : 0),
        },
      });
    } else entries.push(group(i, version));
  }
  return { ...session, route, start, end, siblingCount, entries };
}

function summary(
  session: PretableRemoteSession,
  scope: PretableRemoteSummary["scope"],
): PretableRemoteSummary {
  const version = Number(session.resultToken);
  const filtered = session.rootCount * ordersPerStore * 10 + extra(version);
  return {
    ...session,
    scope,
    registryVersion: "1",
    authority: "server",
    completeness: "complete",
    aggregateIds: ["sum"],
    values: totals(
      filtered + (scope === "all" ? 40 + 5 * Math.floor(version / 2) : 0),
    ),
  };
}

type Notice = PretableRemoteResult<PretableRemoteNotice>;
function feed() {
  let latest = 0;
  let delivered = -1;
  let watches = 0;
  let notices = 0;
  let wake: (() => void) | undefined;
  let interrupt: Notice | undefined;
  let holdCheckpoint = false;

  async function* watch({
    after,
    signal,
  }: PretableRemoteWatchRequest): AsyncGenerator<Notice> {
    watches++;
    let cursor = Number(after.cursor);
    const resume = () => wake?.();
    signal.addEventListener("abort", resume, { once: true });
    try {
      while (!signal.aborted) {
        if (interrupt) {
          const value = interrupt;
          interrupt = undefined;
          yield value;
          return;
        }
        // Generate edges lazily so a 100k burst uses constant fixture space.
        while (cursor < latest && !signal.aborted) {
          const previous = String(cursor++);
          notices++;
          yield {
            ok: true,
            value: { kind: "changed", previous, cursor: String(cursor) },
          };
        }
        if (signal.aborted) return;
        if (!holdCheckpoint) {
          yield {
            ok: true,
            value: { kind: "caught-up", cursor: String(cursor) },
          };
          delivered = cursor;
        }
        if (cursor < latest || interrupt || signal.aborted) continue;
        // Keep idle watches alive through long runs without polling for values.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 15_000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = undefined;
      }
    } finally {
      signal.removeEventListener("abort", resume);
    }
  }

  return {
    watch,
    latest: () => latest,
    inspect: () => ({ watches, notices, delivered }),
    change(count = 1) {
      latest += count;
      wake?.();
    },
    disconnect() {
      holdCheckpoint = true;
      interrupt = { ok: false, error: { code: "transient" } };
      wake?.();
    },
    gap() {
      holdCheckpoint = false;
      interrupt = { ok: true, value: { kind: "gap" } };
      wake?.();
    },
    deny() {
      interrupt = {
        ok: false,
        error: { code: "unauthorized", scope: "session" },
      };
      wake?.();
    },
  };
}

export function createRemoteLive(params: URLSearchParams) {
  const leaves = params.get("leaves") === "100000000" ? 100_000_000 : 1_000_000;
  const blockSize = params.get("blockSize") === "1000" ? 1000 : 100;
  const responseBytes = 4 * 1024 * 1024;
  const limits = {
    payloadEntries: 2 * blockSize,
    payloadBytes: 16 * 1024 * 1024,
    metadataBytes: 8 * 1024 * 1024,
    responseBytes,
    ingressBytes: params.has("tight")
      ? 2 * responseBytes + 2048
      : 4 * responseBytes,
    stores: 8,
    expansions: 8,
    topology: 4096,
  };
  const stream = feed();
  let opens = 0,
    reads = 0,
    summaries = 0,
    releases = 0,
    pulls = 0,
    sessions = 0;
  let target = 0,
    started = 0,
    arrived = 0;
  function session(queryKey: string, cursor: string) {
    return {
      queryKey,
      sessionId: String(++sessions),
      resultToken: cursor,
      rootCount: leaves / ordersPerStore,
      changes: { streamId: "orders", cursor },
    };
  }
  async function open(_: typeof query, queryKey: string) {
    opens++;
    return {
      ok: true as const,
      value: session(queryKey, String(stream.latest())),
    };
  }
  const provider: PretableRemoteProvider<Order, typeof columns> = {
    capabilities: {
      rangeAccess: "ordinal",
      exactCounts: true,
      consistency: "versioned",
      fields: {
        store: { type: "number", operators: ["gte"] },
        order: { type: "text", operators: [] },
        amount: { type: "number", operators: [] },
      },
      comparisons: ["binary@1"],
      aggregates: ["sum"],
      search: false,
      summaries: { filtered: "same-version", all: "same-version" },
      maxGroupDepth: 1,
      maxRangeSize: blockSize,
    },
    open,
    notifications: { open, watch: stream.watch },
    liveValues: {
      async pull(request) {
        pulls++;
        started = performance.now();
        const { base, groups, ranges, scopes } = request;
        target = Number(request.target.cursor);
        const next = session(base.queryKey, request.target.cursor);
        const changed = extra(target) !== extra(Number(base.resultToken));
        const value: PretableRemoteLiveResponse<Order> = {
          kind: "verified",
          stable: true,
          base,
          session: next,
          ranges: ranges.map((interval) =>
            changed &&
            interval.start === 0 &&
            (!interval.route.length || interval.route[0]?.key === 0)
              ? { kind: "replace", range: range(next, interval) }
              : { kind: "unchanged", ...interval },
          ),
          groups: groups.map(({ ordinal }) => ({
            ordinal,
            group: group(ordinal, target),
          })),
          summaries: scopes.map((scope) => summary(next, scope)),
        };
        arrived = performance.now();
        return { ok: true, value };
      },
    },
    async read(request) {
      reads++;
      return { ok: true, value: range(request, request) };
    },
    async summary(session, scope) {
      summaries++;
      return { ok: true, value: summary(session, scope) };
    },
    async release() {
      releases++;
    },
  };
  const model = createRemoteModel(provider, {
    liveValues: true,
    notifications: true,
    blockSize,
    limits,
  });
  return {
    model,
    columns,
    query,
    leaves,
    blockSize,
    limits,
    change: stream.change,
    disconnect: stream.disconnect,
    gap: stream.gap,
    deny: stream.deny,
    inspect: () => ({
      ...model.getDiagnostics(),
      ...stream.inspect(),
      opens,
      reads,
      summaries,
      releases,
      pulls,
      target,
      started,
      arrived,
    }),
  };
}

declare global {
  interface Window {
    __pretableRemoteLive?: ReturnType<typeof createRemoteLive>;
  }
}
