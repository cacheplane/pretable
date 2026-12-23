import { useEffect, useState } from "react";
import {
  createRemoteModel,
  remoteGroupId,
  remoteAggregateDefinitionKey,
  type PretableRemoteNode,
  type PretableRemoteProvider,
  type PretableRemoteQuery,
  type PretableRemoteSignal,
} from "@pretable/core";
import { PretableSurface, useDisposeOnUnmount } from "@pretable/react";
import { createRemoteLive } from "./remote-live-fixture";
import { createRemoteScale } from "./remote-fixture";

type Order = { store: number; order: string };
const columns = [
  {
    id: "store",
    header: "Store",
    type: "number",
    accessor: (row: Order) => row.store,
    widthPx: 240,
  },
  { id: "order", header: "Order", type: "text", widthPx: 200 },
] as const;
const stores = 1_000_000;
const ordersPerStore = 4;
const query: PretableRemoteQuery<typeof columns> = {
  source: "orders",
  authScope: "bench",
  schemaVersion: "1",
  registryVersion: "1",
  comparison: "binary@1",
  locale: "en",
  filters: [],
  sort: [],
  aggregates: [{ columnId: "order", id: "count" }],
  projection: ["store", "order"],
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

function count(value: number) {
  return {
    authority: "server",
    state: "ready",
    completeness: "complete",
    aggregateDefinitionKey: remoteAggregateDefinitionKey("1", "order", "count"),
    value,
  } as const;
}

function storeRoute(key: number) {
  return [{ columnId: "store", key }];
}

// Only the first chosen request waits. The next attempt (including Retry)
// always resolves, and cancellation settles even if the test never releases it.
function createFixture(params: URLSearchParams) {
  const reader = params.has("hold") ? null : params.get("reader");
  const hold =
    reader === "root-failure"
      ? "root"
      : reader === "branch-failure" || reader === "branch-success"
        ? "branch"
        : params.get("hold");
  let finish: ((success: boolean) => void) | undefined;
  let opens = 0;
  let branchReads = 0;
  function waitForResponse(signal: PretableRemoteSignal) {
    return new Promise<boolean>((resolve) => {
      const abort = () => finish?.(false);
      finish = (success) => {
        signal.removeEventListener("abort", abort);
        finish = undefined;
        resolve(success);
      };
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  }
  const provider: PretableRemoteProvider<Order, typeof columns> = {
    capabilities: {
      rangeAccess: "ordinal",
      exactCounts: true,
      consistency: "immutable",
      fields: {
        store: { type: "number", operators: [] },
        order: { type: "text", operators: [] },
      },
      comparisons: ["binary@1"],
      aggregates: ["count"],
      search: false,
      summaries: { filtered: "same-version", all: "same-version" },
      maxGroupDepth: 1,
      maxRangeSize: 32,
    },
    async open(_, queryKey, signal) {
      const sessionId = String(++opens);
      if (hold === "root" && opens === 1 && !(await waitForResponse(signal)))
        return { ok: false, error: { code: "timeout" } };
      return {
        ok: true,
        value: { queryKey, sessionId, resultToken: "v1", rootCount: stores },
      };
    },
    async read(request, signal) {
      const parent = request.route[0];
      if (parent) {
        branchReads++;
        if (
          hold === "branch" &&
          branchReads === 1 &&
          !(await waitForResponse(signal))
        )
          return { ok: false, error: { code: "timeout" } };
      }
      const siblingCount = parent ? ordersPerStore : stores;
      const entries: PretableRemoteNode<Order>[] = [];
      for (
        let i = request.start;
        i < Math.min(request.end, siblingCount);
        i++
      ) {
        if (parent) {
          const store = Number(parent.key);
          const id = store * ordersPerStore + i;
          entries.push({
            kind: "leaf",
            id,
            row: { store, order: "Order " + id },
          });
        } else {
          const route = storeRoute(i);
          entries.push({
            kind: "group",
            id: remoteGroupId(route),
            route,
            label: "Store " + i,
            childCount: ordersPerStore,
            aggregates: { count: count(ordersPerStore) },
          });
        }
      }
      return { ok: true, value: { ...request, siblingCount, entries } };
    },
    async release() {},
    async summary(session, scope) {
      return {
        ok: true,
        value: {
          ...session,
          scope,
          registryVersion: "1",
          authority: "server",
          completeness: "complete",
          aggregateIds: ["count"],
          values: { count: count(stores * ordersPerStore) },
        },
      };
    },
  };
  const model = createRemoteModel(provider, { blockSize: 32 });
  return {
    model,
    reader,
    controls: {
      complete: (success: boolean) => finish?.(success),
      collapse: () => model.setExpanded(remoteGroupId(storeRoute(0)), false),
      inspect: () => ({
        ...model.getDiagnostics(),
        opens,
        branchReads,
        waiting: !!finish,
        state: model.getStatus().state,
      }),
    },
  };
}

declare global {
  interface Window {
    __pretableRemoteHarness?: ReturnType<typeof createFixture>["controls"];
  }
}

export function RemoteHarness() {
  const params = new URLSearchParams(location.search);
  if (params.get("live") === "1") return <LiveHarness params={params} />;
  const leaves = Number(params.get("leaves"));
  if (leaves === 1_000_000 || leaves === 100_000_000)
    return (
      <RemoteScaleHarness
        leaves={leaves}
        headless={params.get("headless") === "1"}
      />
    );
  return <InteractiveHarness params={params} />;
}

function LiveHarness({ params }: { params: URLSearchParams }) {
  const [fixture] = useState(() => createRemoteLive(params));
  useDisposeOnUnmount(fixture.model);
  useEffect(() => {
    window.__pretableRemoteLive = fixture;
    if (fixture.model.getStatus().state === "idle")
      void fixture.model.setQuery(fixture.query);
    return () => {
      delete window.__pretableRemoteLive;
    };
  }, [fixture]);
  return params.get("headless") === "1" ? null : (
    <>
      <PretableSurface
        ariaLabel="Store orders"
        columns={fixture.columns}
        remoteModel={fixture.model}
        remoteAggregateIds={{ amount: "sum" }}
        remoteSummaries={["filtered", "all"]}
        viewportHeight={360}
        overscan={0}
      />
      <input aria-label="Outside grid" />
    </>
  );
}

function RemoteScaleHarness({
  leaves,
  headless,
}: {
  leaves: 1_000_000 | 100_000_000;
  headless: boolean;
}) {
  const [fixture] = useState(() => createRemoteScale(leaves));
  useDisposeOnUnmount(fixture.model);
  useEffect(() => {
    window.__pretableRemoteScale = fixture;
    if (fixture.model.getStatus().state === "idle")
      void fixture.model.setQuery(fixture.query);
    return () => {
      delete window.__pretableRemoteScale;
    };
  }, [fixture]);
  return headless ? null : (
    <PretableSurface
      ariaLabel="Store orders"
      columns={fixture.columns}
      remoteModel={fixture.model}
      overscan={0}
      viewportHeight={360}
    />
  );
}

function InteractiveHarness({ params }: { params: URLSearchParams }) {
  const [fixture] = useState(() => createFixture(params));
  const [mounted, setMounted] = useState(true);
  useDisposeOnUnmount(fixture.model);
  useEffect(() => {
    window.__pretableRemoteHarness = fixture.controls;
    if (fixture.model.getStatus().state === "idle")
      void fixture.model.setQuery(query);
    const timer =
      fixture.reader === "root-failure"
        ? window.setTimeout(() => fixture.controls.complete(false), 5_000)
        : undefined;
    return () => {
      window.clearTimeout(timer);
      delete window.__pretableRemoteHarness;
    };
  }, [fixture]);
  useEffect(() => {
    const { reader, controls, model } = fixture;
    if (
      !mounted ||
      (reader !== "branch-failure" && reader !== "branch-success")
    )
      return;

    // Start the demonstration on Down. The read still has the model's
    // 30-second deadline from expansion.
    const viewport = document.querySelector<HTMLElement>(
      "[data-pretable-scroll-viewport]",
    );
    let timer: number | undefined;
    function onDown(event: KeyboardEvent) {
      if (
        event.key !== "ArrowDown" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !(event.target instanceof Element) ||
        !event.target.hasAttribute("data-pretable-remote-column")
      )
        return;
      const row = event.target.closest<HTMLElement>(
        "[data-pretable-remote-index]",
      );
      const next = Number(row?.dataset.pretableRemoteIndex) + 1;
      if (!row || model.readSlot(next)?.kind !== "loading") return;
      viewport?.removeEventListener("keydown", onDown);
      timer = window.setTimeout(() => {
        if (!controls.inspect().waiting) return;
        const success = reader === "branch-success";
        controls.complete(success);
        if (success) timer = window.setTimeout(controls.collapse, 10_000);
      }, 5_000);
    }
    viewport?.addEventListener("keydown", onDown);
    return () => {
      viewport?.removeEventListener("keydown", onDown);
      window.clearTimeout(timer);
    };
  }, [fixture, mounted]);
  return (
    <>
      {mounted && (
        <PretableSurface
          ariaLabel="Store orders"
          columns={columns}
          remoteModel={fixture.model}
          remoteLoadedCsv
          remoteAggregateIds={{ order: "count" }}
          remoteSummaries={["filtered", "all"]}
          viewportHeight={360}
        />
      )}
      <button type="button" onClick={() => setMounted(!mounted)}>
        {mounted ? "Detach grid" : "Attach grid"}
      </button>
    </>
  );
}
