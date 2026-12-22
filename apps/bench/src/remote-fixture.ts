import {
  createRemoteModel,
  remoteGroupId,
  type PretableRemoteNode,
  type PretableRemoteProvider,
  type PretableRemoteQuery,
} from "@pretable/core";

type Order = { store: number; department: number; order: string };

type ReadRange = {
  sessionId: string;
  depth: number;
  start: number;
  end: number;
};

export function createRemoteScale(leaves: 1_000_000 | 100_000_000) {
  const departmentsPerStore = 25;
  const ordersPerDepartment = 25;
  const stores = leaves / (departmentsPerStore * ordersPerDepartment);
  const blockSize = 16;
  // One aligned block per level. The next distant seek must reclaim space.
  const limits = {
    payloadEntries: 3 * blockSize,
    payloadBytes: 1024 * 1024,
    metadataBytes: 2 * 1024 * 1024,
    responseBytes: 256 * 1024,
    ingressBytes: 1024 * 1024,
    stores: 8,
    expansions: 8,
    topology: 128,
  };
  const columns = [
    {
      id: "store",
      header: "Store",
      type: "number",
      accessor: (row: Order) => row.store,
      widthPx: 240,
    },
    {
      id: "department",
      header: "Department",
      type: "number",
      accessor: (row: Order) => row.department,
      widthPx: 200,
    },
    { id: "order", header: "Order", type: "text", widthPx: 200 },
  ] as const;
  const query: PretableRemoteQuery<typeof columns> = {
    source: "orders",
    authScope: "bench",
    schemaVersion: "1",
    registryVersion: "1",
    comparison: "binary@1",
    locale: "en",
    filters: [],
    sort: [],
    aggregates: [],
    projection: ["store", "department", "order"],
    rowGroups: [{ columnId: "store" }, { columnId: "department" }],
    groupSort: [0, 1].map((level) => ({
      level,
      by: "key",
      direction: "asc",
      nulls: "first",
      comparison: "binary@1",
    })),
  };
  let opens = 0;
  let reads = 0;
  let releases = 0;
  let hold = false;
  let resume: (() => void) | undefined;
  let concurrent: ReadRange | undefined;
  let arrival:
    | {
        held: ReadRange;
        concurrent?: ReadRange;
        aborted: boolean;
        delayMs: number;
        at: number;
      }
    | undefined;
  const provider: PretableRemoteProvider<Order, typeof columns> = {
    capabilities: {
      rangeAccess: "ordinal",
      exactCounts: true,
      consistency: "immutable",
      fields: {
        store: { type: "number", operators: [] },
        department: { type: "number", operators: [] },
        order: { type: "text", operators: [] },
      },
      comparisons: ["binary@1"],
      aggregates: [],
      search: false,
      summaries: { filtered: "unavailable", all: "unavailable" },
      maxGroupDepth: 2,
      maxRangeSize: blockSize,
    },
    async open(_, queryKey) {
      return {
        ok: true,
        value: {
          queryKey,
          sessionId: String(++opens),
          resultToken: "v1",
          rootCount: stores,
        },
      };
    },
    async read(request, signal) {
      reads++;
      const [parent, child] = request.route;
      // Distinguish replacement sessions even when they return the same IDs.
      const prefix =
        request.sessionId === "1" ? "" : "S" + request.sessionId + " ";
      const siblingCount = child
        ? ordersPerDepartment
        : parent
          ? departmentsPerStore
          : stores;
      const entries: PretableRemoteNode<Order>[] = [];
      for (
        let i = request.start;
        i < Math.min(request.end, siblingCount);
        i++
      ) {
        if (parent && child) {
          const store = Number(parent.key);
          const department = Number(child.key);
          const id =
            (store * departmentsPerStore + department) * ordersPerDepartment +
            i;
          entries.push({
            kind: "leaf",
            id,
            row: { store, department, order: "Order " + id },
          });
        } else {
          const columnId = parent ? "department" : "store";
          const route = [...request.route, { columnId, key: i }];
          entries.push({
            kind: "group",
            id: remoteGroupId(route),
            route,
            label: prefix + (parent ? "Department " : "Store ") + i,
            childCount: parent ? ordersPerDepartment : departmentsPerStore,
            leafCount: parent
              ? ordersPerDepartment
              : departmentsPerStore * ordersPerDepartment,
            aggregates: {},
          });
        }
      }
      // Only retain scalar range evidence for controlled, overlapping reads.
      if (hold || resume) {
        const { sessionId, start, end, route } = request;
        const range = { sessionId, depth: route.length, start, end };
        if (resume) concurrent = range;
        else {
          hold = false;
          const startedAt = performance.now();
          // Deliberately finish even after abort to exercise late success.
          await new Promise<void>((resolve) => {
            resume = resolve;
          });
          resume = undefined;
          const at = performance.now();
          arrival = {
            held: range,
            concurrent,
            aborted: signal.aborted,
            delayMs: at - startedAt,
            at,
          };
        }
      }
      return { ok: true, value: { ...request, siblingCount, entries } };
    },
    async release() {
      releases++;
    },
    async summary() {
      return { ok: false, error: { code: "unsupported-query" } };
    },
  };
  const model = createRemoteModel(provider, { blockSize, limits });
  return {
    model,
    query,
    columns,
    stores,
    departmentsPerStore,
    ordersPerDepartment,
    limits,
    blockSize,
    holdNext() {
      if (hold || resume) throw new Error("Read already held");
      hold = true;
      concurrent = undefined;
      arrival = undefined;
    },
    waiting: () => !!resume,
    releaseRead() {
      if (!resume) throw new Error("No read waiting");
      resume();
    },
    arrival: () => arrival,
    inspect: () => ({ ...model.getDiagnostics(), opens, reads, releases }),
  };
}

declare global {
  interface Window {
    __pretableRemoteScale?: ReturnType<typeof createRemoteScale>;
  }
}
