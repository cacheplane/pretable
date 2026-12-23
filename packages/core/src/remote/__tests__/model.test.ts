import { describe, expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import { createDeferredProvider } from "./fixtures/provider";
import {
  capabilities,
  groupedQuery,
  query,
  session,
  type Row,
  type Columns,
} from "./fixtures/responses";
import { remoteGroupId } from "../query";
import type { PretableRemoteNode, PretableRemoteQuery } from "../types";

const tick = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
function setup(
  options: Parameters<typeof createRemoteModel<Row, Columns>>[1] = {},
) {
  const f = createDeferredProvider<Row, Columns>(capabilities);
  const model = createRemoteModel(f.provider, { blockSize: 2, ...options });
  async function open(index = 0, rootCount = 4) {
    const request = f.opens[index]!.request;
    f.opens[index]!.resolve({
      ok: true,
      value: {
        ...session,
        queryKey: request.queryKey,
        sessionId: `s${index}`,
        rootCount,
      },
    });
    await tick();
  }
  async function read(
    index: number,
    entries?: readonly PretableRemoteNode<Row>[],
    siblingCount?: number,
  ) {
    const request = f.reads[index]!.request;
    const count = siblingCount ?? request.rootCount;
    f.reads[index]!.resolve({
      ok: true,
      value: {
        ...request,
        siblingCount: count,
        entries:
          entries ??
          Array.from(
            {
              length: Math.max(0, Math.min(request.end, count) - request.start),
            },
            (_, i) => ({
              kind: "leaf",
              id: request.start + i,
              row: { value: request.start + i },
            }),
          ),
      },
    });
    await tick();
  }
  async function ready(
    q: PretableRemoteQuery<Columns> = query,
    rootCount = 4,
    entries?: readonly PretableRemoteNode<Row>[],
  ) {
    const pending = model.setQuery(q);
    await open(0, rootCount);
    await read(0, entries);
    await pending;
  }
  return { ...f, model, open, read, ready };
}

describe("headless remote read model", () => {
  it("publishes an atomic root and pure immutable reads over a huge extent", async () => {
    const f = setup();
    let publications = 0;
    const off = f.model.subscribe(() => publications++);
    expect(f.model.getSnapshot().displayCount).toBe(0);
    await f.ready(query, 1_000_000_000);
    const before = f.model.getSnapshot();
    expect(before.displayCount).toBe(1_000_000_000);
    expect(before.rootCount).toBe(1_000_000_000);
    expect(before.residentCount).toBe(2);
    expect(before.readSlot(999_999_999)).toMatchObject({
      kind: "unloaded",
      ordinal: 999_999_999,
    });
    expect([...before.loadedEntries()]).toHaveLength(2);
    expect(f.reads).toHaveLength(1);
    const demand = f.model.demandViewport({
      start: 999_999_998,
      end: 1_000_000_000,
    });
    expect(f.model.readSlot(999_999_999)?.kind).toBe("loading");
    await f.read(1);
    await demand;
    expect(f.model.readSlot(999_999_999)?.kind).toBe("loaded");
    expect(before.readSlot(999_999_999)?.kind).toBe("unloaded");
    off();
    const seen = publications;
    f.model.dispose();
    expect(publications).toBe(seen);
    expect(f.model.getSnapshot().displayCount).toBe(0);
  });
  it("loads and retries the last root ordinal at the safe integer limit", async () => {
    const f = setup({ blockSize: 100 });
    const end = Number.MAX_SAFE_INTEGER;
    const last = end - 1;
    const viewport = { start: last, end };
    const block = { route: [], start: end - 91, end };
    await f.ready(query, end);
    const before = f.model.getSnapshot();
    const demand = f.model.demandViewport(viewport);
    const same = f.model.demandViewport(viewport);
    expect(f.reads.map((read) => read.request)).toMatchObject([
      { route: [], start: 0, end: 100 },
      block,
    ]);
    const pending = f.model.getSnapshot();
    expect(pending.readSlot(last)).toMatchObject({
      kind: "loading",
      ordinal: last,
    });
    f.reads[1]!.resolve({ ok: false, error: { code: "timeout" } });
    await Promise.all([demand, same]);
    const failed = f.model.getSnapshot();
    expect(failed.readSlot(last)).toMatchObject({
      kind: "error",
      ordinal: last,
      error: { code: "timeout" },
    });
    const retry = f.model.retry();
    expect(f.reads[2]!.request).toMatchObject(block);
    await f.read(2);
    await retry;
    expect(f.model.readSlot(last)).toMatchObject({
      kind: "loaded",
      node: { id: last, row: { value: last } },
    });
    expect(f.model.readSlot(end)).toBeUndefined();
    expect(before.readSlot(last)?.kind).toBe("unloaded");
    expect(pending.readSlot(last)?.kind).toBe("loading");
    expect(failed.readSlot(last)?.kind).toBe("error");
    f.model.dispose();
  });
  it("covers adjacent child blocks by sibling ordinal at the safe integer limit", async () => {
    const f = setup({ blockSize: 4 });
    const end = Number.MAX_SAFE_INTEGER;
    const childCount = end - 1;
    const route = [{ columnId: "value", key: 1 }];
    const id = remoteGroupId(route);
    await f.ready({ ...groupedQuery, aggregates: [] }, 1, [
      { kind: "group", id, route, label: "one", childCount, aggregates: {} },
    ]);
    expect(f.model.setExpanded(id, true)).toBe(true);
    const demand = f.model.demandViewport({ start: end - 3, end });
    expect(f.reads.map((read) => read.request)).toMatchObject([
      { route: [], start: 0, end: 4 },
      { route, start: end - 7, end: end - 3 },
      { route, start: end - 3, end },
    ]);
    expect(f.model.readSlot(end - 1)).toMatchObject({
      kind: "loading",
      route,
      ordinal: end - 2,
    });
    await f.read(1, undefined, childCount);
    await f.read(2, undefined, childCount);
    await demand;
    const loaded = [...f.model.getSnapshot().loadedEntries()];
    expect(loaded.slice(1).map(({ index, node }) => [index, node.id])).toEqual(
      Array.from({ length: 6 }, (_, i) => [end - 6 + i, end - 7 + i]),
    );
    f.model.dispose();
  });
  it("deduplicates demand and cancels obsolete viewport without accepting late data", async () => {
    const f = setup();
    await f.ready(query, 20);
    const a = f.model.demandViewport({ start: 4, end: 6 });
    const same = f.model.demandViewport({ start: 4, end: 6 });
    expect(f.reads).toHaveLength(2);
    const b = f.model.demandViewport({ start: 10, end: 12 });
    expect(f.reads[1]!.signal.aborted).toBe(true);
    await f.read(1);
    await f.read(2);
    await Promise.all([a, same, b]);
    expect(f.model.readSlot(4)?.kind).toBe("unloaded");
    f.model.dispose();
  });
  it("evicts payload and validator evidence together, then refetches the same version", async () => {
    const f = setup({ limits: { payloadEntries: 2 } });
    await f.ready(query, 20);
    let p = f.model.demandViewport({ start: 8, end: 10 });
    await f.read(1);
    await p;
    expect(f.model.readSlot(0)?.kind).toBe("unloaded");
    expect(f.model.getDiagnostics()).toMatchObject({
      payloadEntries: 2,
      evidenceNodes: 2,
    });
    p = f.model.demandViewport({ start: 0, end: 2 });
    await f.read(2);
    await p;
    expect(f.model.readSlot(0)?.kind).toBe("loaded");
    f.model.dispose();
  });
  it("persists capacity refusal without a refetch loop and retries explicitly", async () => {
    const f = setup({ limits: { payloadEntries: 1 } });
    await f.ready();
    expect(f.model.getDiagnostics().capacity).toBeDefined();
    expect(f.model.getDiagnostics().evidenceNodes).toBe(0);
    await f.model.demandViewport({ start: 0, end: 2 });
    await f.model.demandViewport({ start: 0, end: 2 });
    expect(f.reads).toHaveLength(1);
    const retry = f.model.retry();
    await f.open(1);
    await f.read(1);
    await retry;
    expect(f.reads).toHaveLength(2);
    f.model.dispose();
  });
  it("keeps expanded topology after group payload eviction and collapse cancels demand", async () => {
    const f = setup({ limits: { payloadEntries: 2 } });
    const q = {
      ...query,
      rowGroups: [{ columnId: "value" as const }],
      groupSort: [
        {
          level: 0,
          by: "key" as const,
          direction: "asc" as const,
          nulls: "first" as const,
          comparison: "binary@1",
        },
      ],
    };
    const route = [{ columnId: "value", key: 1 }];
    const id = remoteGroupId(route);
    await f.ready(q, 1, [
      {
        kind: "group",
        id,
        route,
        label: "one",
        childCount: 10,
        aggregates: {},
      },
    ]);
    expect(f.model.setExpanded(id, true)).toBe(true);
    const expanded = f.model.getSnapshot();
    expect(expanded.displayCount).toBe(11);
    expect(expanded.getRowPosition?.(6)).toEqual({
      ordinal: 5,
      siblingCount: 10,
      rangeStart: 4,
    });
    expect(expanded.getRowPosition?.(11)).toBeUndefined();
    let p = f.model.demandViewport({ start: 5, end: 7 });
    await f.read(1, undefined, 10);
    await p;
    expect(f.model.readSlot(0)?.kind).toBe("unloaded");
    expect(f.model.getSnapshot().displayCount).toBe(11);
    p = f.model.demandViewport({ start: 9, end: 11 });
    expect(f.reads[2]!.request.route).toEqual(route);
    f.model.setExpanded(id, false);
    expect(f.model.getSnapshot().displayCount).toBe(1);
    expect(f.reads[2]!.signal.aborted).toBe(true);
    expect(f.model.getSnapshot().projectionRevision).not.toBe(
      expanded.projectionRevision,
    );
    expect(expanded.getRowPosition?.(6)?.ordinal).toBe(5);
    await f.read(2, undefined, 10);
    await p;
    expect(f.model.getSnapshot().displayCount).toBe(1);
    f.model.dispose();
  });
  it("holds ingress after cancelled ignored-abort transport and releases late opens on disposal", async () => {
    const f = setup({ limits: { responseBytes: 1024, ingressBytes: 2048 } });
    const a = f.model.setQuery(query);
    const b = f.model.setQuery({ ...query, search: "next" });
    expect(f.opens).toHaveLength(1);
    expect(f.model.getDiagnostics().ingressBytes).toBe(2048);
    await f.open(0);
    await a;
    await tick();
    expect(f.opens).toHaveLength(2);
    f.model.dispose();
    await f.open(1);
    await b;
    await tick();
    expect(f.released).toHaveLength(2);
    expect(f.model.getDiagnostics().ingressBytes).toBe(0);
    expect(f.model.getDiagnostics().payloadEntries).toBe(0);
  });
});

it("purges source/auth data even when replacement query metadata cannot fit", async () => {
  const f = setup({ limits: { metadataBytes: 30_000 } });
  await f.ready();
  const pending = f.model.setQuery({
    ...query,
    authScope: "new",
    search: "x".repeat(30_000),
  });
  expect(f.model.readSlot(0)).toBeUndefined();
  expect(f.model.getSnapshot().displayCount).toBe(0);
  await pending;
  expect(f.model.getDiagnostics().capacity).toBeDefined();
  expect(f.opens).toHaveLength(1);
  f.model.dispose();
});
it.each(["source", "authScope"] as const)(
  "purges stale rows when %s changes after same-scope query admission fails",
  async (field) => {
    const f = setup({ limits: { metadataBytes: 30_000 } });
    await f.ready();
    await f.model.setQuery({ ...query, search: "x".repeat(30_000) });
    expect(f.opens).toHaveLength(1);
    expect(f.model.getDiagnostics().capacity).toBeDefined();
    expect(f.model.getDiagnostics().payloadEntries).toBe(2);
    expect(f.model.getStatus().state).toBe("stale");
    expect(f.model.readSlot(0)?.kind).toBe("loaded");

    const observed: ReturnType<typeof f.model.getSnapshot>[] = [];
    f.model.subscribe(() => observed.push(f.model.getSnapshot()));
    const pending = f.model.setQuery({ ...query, [field]: "new" });
    expect(f.opens).toHaveLength(2);
    expect(f.model.getDiagnostics().payloadEntries).toBe(0);
    expect(observed.length).toBeGreaterThan(0);
    for (const snapshot of [...observed, f.model.getSnapshot()]) {
      expect([...snapshot.loadedEntries()]).toEqual([]);
      expect(snapshot.status.state).toBe("loading");
      expect(snapshot.displayCount).toBe(0);
      expect(snapshot.readSlot(0)).toBeUndefined();
    }

    await f.open(1, 1);
    await f.read(1, [{ kind: "leaf", id: 42, row: { value: 42 } }]);
    await pending;
    expect(f.model.getStatus().state).toBe("ready");
    expect(f.model.readSlot(0)).toMatchObject({ node: { id: 42 } });
    expect(f.model.getDiagnostics().payloadEntries).toBe(1);
    f.model.dispose();
  },
);
it("rejects throwing or reentrant sizing without retaining evidence or reviving disposal", async () => {
  let dispose = () => {};
  const f = setup({
    estimateResponseBytes: () => {
      dispose();
      throw new Error("size");
    },
  });
  dispose = () => f.model.dispose();
  await f.ready();
  expect(f.model.getSnapshot().status.state).toBe("disposed");
  expect(f.model.getDiagnostics()).toMatchObject({
    payloadEntries: 0,
    evidenceNodes: 0,
    ingressBytes: 0,
  });
});
it("keeps no stale body history across repeated query handovers and charges physical old queries", async () => {
  const f = setup({ limits: { payloadEntries: 2 } });
  await f.ready();
  const old = f.model.getSnapshot();
  const p = f.model.setQuery({ ...query, search: "B" });
  expect(f.model.getSnapshot().status.state).toBe("stale");
  expect(f.model.getSnapshot().readSlot(0)?.kind).toBe("loaded");
  await f.open(1);
  await f.read(1);
  await p;
  expect(f.model.getDiagnostics()).toMatchObject({
    scopes: 1,
    payloadEntries: 2,
    evidenceNodes: 2,
  });
  expect(old.readSlot(0)?.kind).toBe("loaded");
  f.model.dispose();
  expect(f.model.getDiagnostics()).toMatchObject({
    scopes: 0,
    metadataBytes: 0,
  });
});
it("publishes empty roots atomically without fake slots", async () => {
  const f = setup();
  await f.ready(query, 0);
  expect(f.model.getSnapshot()).toMatchObject({
    displayCount: 0,
    residentCount: 0,
    rootCount: 0,
  });
  expect(f.model.getSnapshot().status.state).toBe("ready");
  expect(f.model.readSlot(0)).toBeUndefined();
  expect([...f.model.getSnapshot().loadedEntries()]).toEqual([]);
  f.model.dispose();
});
it("bounds failed page history and reports value-free range errors", async () => {
  const f = setup();
  await f.ready(query, 1000);
  for (let i = 1; i < 20; i++) {
    const p = f.model.demandViewport({ start: i * 2, end: i * 2 + 2 });
    f.reads[i]!.resolve({ ok: false, error: { code: "timeout" } });
    await p;
    expect(f.model.readSlot(i * 2)).toMatchObject({
      kind: "error",
      error: { code: "timeout" },
    });
    expect(f.model.getDiagnostics().metadataBytes).toBeLessThan(30_000);
  }
  expect(f.model.readSlot(2)?.kind).toBe("unloaded");
  f.model.dispose();
});

it("drops denied branch topology and expansion after parent payload eviction, preserving other branches", async () => {
  const f = setup({ blockSize: 1, limits: { payloadEntries: 1 } });
  const q = {
    ...query,
    rowGroups: [{ columnId: "value" as const }],
    groupSort: [
      {
        level: 0,
        by: "key" as const,
        direction: "asc" as const,
        nulls: "first" as const,
        comparison: "binary@1",
      },
    ],
  };
  const routes = [1, 2].map((key) => [{ columnId: "value", key }]);
  const ids = routes.map(remoteGroupId);
  const groups = routes.map((route, i) => ({
    kind: "group" as const,
    id: ids[i]!,
    route,
    label: String(i),
    childCount: 3,
    aggregates: {},
  }));
  await f.ready(q, 2, [groups[0]!]);
  f.model.setExpanded(ids[0]!, true);
  let p = f.model.demandViewport({ start: 4, end: 5 });
  await f.read(1, [groups[1]!]);
  await p;
  f.model.setExpanded(ids[1]!, true);
  p = f.model.demandViewport({ start: 1, end: 2 });
  await f.read(2, undefined, 3);
  await p;
  expect(f.model.getSnapshot().displayCount).toBe(8);
  p = f.model.demandViewport({ start: 0, end: 1 });
  f.reads[3]!.resolve({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await p;
  expect(f.model.getSnapshot().displayCount).toBe(5);
  expect(f.model.getDiagnostics().expansions).toBe(1);
  expect(f.model.readSlot(0)).toMatchObject({ kind: "error" });
  f.model.dispose();
});

it("keeps summary scopes coherent through width changes, definition changes and late answers", async () => {
  const f = setup();
  const q = {
    ...query,
    aggregates: [{ columnId: "value" as const, id: "sum" }],
  };
  await f.ready(q);
  const filtered = f.model.requestSummary("filtered");
  const all = f.model.requestSummary("all");
  const definitionKey = (await import("../query")).remoteAggregateDefinitionKey(
    "1",
    "value",
    "sum",
  );
  const answer = (index: number, value: number) => {
    const request = f.summaries[index]!.request;
    f.summaries[index]!.resolve({
      ok: true,
      value: {
        ...request.session,
        scope: request.scope,
        registryVersion: "1",
        aggregateIds: ["sum"],
        authority: "server",
        completeness: "complete",
        values: {
          sum: {
            aggregateDefinitionKey: definitionKey,
            authority: "server",
            state: "ready",
            completeness: "complete",
            value,
          },
        },
      },
    });
  };
  answer(0, 0);
  answer(1, 20);
  await Promise.all([filtered, all]);
  expect(f.model.getSnapshot().getSummary("filtered")).toMatchObject({
    state: "ready",
    summary: { values: { sum: { value: 0 } } },
  });
  // Width is presentation state outside the strict remote query contract.
  await f.model.setQuery({ ...q });
  expect(f.opens).toHaveLength(1);
  expect(f.model.getSnapshot().getSummary("all")).toMatchObject({
    state: "ready",
    summary: { values: { sum: { value: 20 } } },
  });
  const next = f.model.setQuery({ ...q, registryVersion: "2" });
  await f.open(1);
  await f.read(1);
  await next;
  expect(f.model.getSnapshot().getSummary("filtered")).toEqual({
    state: "unavailable",
  });
  f.model.dispose();
});
it("retries summary errors explicitly and never calls an unsupported all scope", async () => {
  const f = setup();
  await f.ready();
  const p = f.model.requestSummary("filtered");
  f.summaries[0]!.resolve({ ok: false, error: { code: "timeout" } });
  await p;
  expect(f.model.getSnapshot().getSummary("filtered")).toEqual({
    state: "error",
    error: { code: "timeout" },
  });
  const retry = f.model.retry();
  expect(f.summaries).toHaveLength(2);
  f.summaries[1]!.resolve({ ok: false, error: { code: "timeout" } });
  await retry;
  f.model.dispose();
  const provider = createDeferredProvider<Row, Columns>({
    ...capabilities,
    summaries: { filtered: "same-version", all: "unavailable" },
  });
  const model = createRemoteModel(provider.provider);
  await model.requestSummary("all");
  expect(provider.summaries).toHaveLength(0);
  expect(model.getSnapshot().getSummary("all")).toEqual({
    state: "unavailable",
  });
  model.dispose();
});
it("charges and releases bounded subscription metadata", async () => {
  const f = setup();
  await f.ready();
  const initial = f.model.getDiagnostics().metadataBytes;
  const off = f.model.subscribe(() => {});
  expect(f.model.getDiagnostics().metadataBytes).toBeGreaterThan(initial);
  off();
  expect(f.model.getDiagnostics().metadataBytes).toBe(initial);
  f.model.dispose();
});
it("refuses impossible ingress immediately without dispatch or timeout wait", async () => {
  const f = setup({ limits: { ingressBytes: 1, responseBytes: 1024 } });
  const pending = f.model.setQuery(query);
  await tick();
  expect(f.model.getDiagnostics().capacity).toBeDefined();
  expect(f.opens).toHaveLength(0);
  f.model.dispose();
  await pending;
});

it("keeps same-scope invalid-query stale data charged and clears invalid scope changes", async () => {
  const f = setup();
  await f.ready();
  await f.model.setQuery({ ...query, locale: "" });
  expect(f.model.getSnapshot().status.state).toBe("stale");
  expect(f.model.getSnapshot().residentCount).toBe(
    f.model.getDiagnostics().payloadEntries,
  );
  await f.model.setQuery({ ...query, authScope: "new", locale: "" });
  expect(f.model.getSnapshot().residentCount).toBe(0);
  expect(f.model.getDiagnostics().payloadEntries).toBe(0);
  f.model.dispose();
});
it("keeps rejected cached replacements coherent after a sizing hook reenters a query change", async () => {
  let change: (() => void) | undefined;
  const f = setup({
    estimateResponseBytes: () => {
      change?.();
      return 100;
    },
  });
  await f.ready();
  let next: Promise<void> | undefined;
  change = () => {
    change = undefined;
    next = f.model.setQuery({ ...query, search: "new" });
  };
  const pending = f.model.demandViewport({ start: 2, end: 4 });
  await f.read(1);
  await pending;
  expect(f.model.getSnapshot().status.state).toBe("stale");
  expect(f.model.getDiagnostics().evidenceNodes).toBe(2);
  await f.open(1);
  await f.read(2);
  await next;
  expect(f.model.getSnapshot().status.state).toBe("ready");
  f.model.dispose();
});

it("bounds aligned demand count even when an offset viewport spans 65 blocks", async () => {
  const f = setup();
  await f.ready(query, 1000);
  const p = f.model.demandViewport({ start: 1, end: 129 });
  expect(f.model.getDiagnostics().capacity).toBe("minimum-visible-too-large");
  expect(f.reads).toHaveLength(1);
  f.model.dispose();
  await p;
});
it("keeps valid query configuration charged after a root protocol failure", async () => {
  const f = setup();
  const p = f.model.setQuery(query);
  await f.open();
  f.reads[0]!.resolve({ ok: false, error: { code: "invalid-response" } });
  await p;
  expect(f.model.getSnapshot().status.state).toBe("error");
  expect(f.model.getDiagnostics().metadataBytes).toBeGreaterThan(0);
  f.model.dispose();
  await tick();
  expect(f.model.getDiagnostics().metadataBytes).toBe(0);
});

it("updates the immutable view when subscription metadata evicts cold payload", async () => {
  const f = setup({ limits: { metadataBytes: 20_000 } });
  await f.ready();
  await f.model.demandViewport({ start: 0, end: 0 });
  for (let i = 0; i < 100; i++) {
    try {
      f.model.subscribe(() => {});
    } catch {
      break;
    }
    expect(f.model.getSnapshot().residentCount).toBe(
      f.model.getDiagnostics().payloadEntries,
    );
  }
  f.model.dispose();
});
it("refuses subscription overflow explicitly and releases listeners on disposal", () => {
  const f = setup();
  const off = Array.from({ length: 256 }, () => f.model.subscribe(() => {}));
  expect(() => f.model.subscribe(() => {})).toThrow(
    "Remote subscription capacity",
  );
  off[0]!();
  expect(() => f.model.subscribe(() => {})).not.toThrow();
  f.model.dispose();
  expect(f.model.getDiagnostics()).toMatchObject({
    listeners: 0,
    metadataBytes: 0,
  });
});

it("never checks expiry or dispatches from synchronous observation", async () => {
  let nowCalls = 0;
  const f = setup({
    now: () => {
      nowCalls++;
      return 0;
    },
  });
  const p = f.model.setQuery(query);
  const request = f.opens[0]!.request;
  f.opens[0]!.resolve({
    ok: true,
    value: { ...session, queryKey: request.queryKey, expiresAt: 100 },
  });
  await tick();
  await f.read(0);
  await p;
  const calls = nowCalls;
  for (let i = 0; i < 20; i++) {
    f.model.getSnapshot();
    f.model.getStatus();
    f.model.getDiagnostics();
    f.model.readSlot(3);
    void [...f.model.getSnapshot().loadedEntries()];
    f.model.getSnapshot().getSummary("all");
  }
  expect(nowCalls).toBe(calls);
  expect(f.reads).toHaveLength(1);
  f.model.checkExpiry();
  expect(nowCalls).toBeGreaterThan(calls);
  f.model.dispose();
});
it("discards late old-session summary answers after a new root is published", async () => {
  const f = setup();
  await f.ready();
  const summary = f.model.requestSummary("filtered");
  const next = f.model.setQuery({ ...query, search: "B" });
  await f.open(1);
  await f.read(1);
  await next;
  const request = f.summaries[0]!.request;
  f.summaries[0]!.resolve({
    ok: true,
    value: {
      ...request.session,
      scope: "filtered",
      registryVersion: "1",
      aggregateIds: [],
      authority: "server",
      completeness: "complete",
      values: {},
    },
  });
  await summary;
  await tick();
  expect(f.model.getSnapshot().getSummary("filtered")).toEqual({
    state: "unavailable",
  });
  expect(f.model.getDiagnostics().ingressBytes).toBe(0);
  f.model.dispose();
});
it("defaults to 100 siblings and rejects blocks above the supported maximum", async () => {
  const f = createDeferredProvider<Row, Columns>({
    ...capabilities,
    maxRangeSize: 10_000,
  });
  const model = createRemoteModel(f.provider);
  const p = model.setQuery(query);
  f.opens[0]!.resolve({
    ok: true,
    value: { ...session, queryKey: f.opens[0]!.request.queryKey },
  });
  await tick();
  expect(f.reads[0]!.request.end).toBe(100);
  model.dispose();
  f.reads[0]!.resolve({ ok: false, error: { code: "cancelled" } });
  await p;
  expect(() => createRemoteModel(f.provider, { blockSize: 1001 })).toThrow(
    RangeError,
  );
});

it("keeps a capacity diagnostic through unrelated subscription changes", async () => {
  const f = setup({ limits: { payloadEntries: 1 } });
  await f.ready();
  const capacity = f.model.getDiagnostics().capacity;
  const off = f.model.subscribe(() => {});
  expect(f.model.getDiagnostics().capacity).toBe(capacity);
  off();
  f.model.dispose();
});

it("restarts when a rejected query is corrected back to the prior valid query", async () => {
  const f = setup();
  await f.ready();
  await f.model.setQuery({ ...query, locale: "" });
  const p = f.model.setQuery(query);
  expect(f.opens).toHaveLength(2);
  await f.open(1);
  await f.read(1);
  await p;
  expect(f.model.getSnapshot().status.state).toBe("ready");
  f.model.dispose();
});

it("retries only locally refused summaries and publishes cleared capacity, including empty roots", async () => {
  let refuse = true;
  const f = setup({
    estimateResponseBytes: (value) => {
      if (
        typeof value === "object" &&
        value !== null &&
        "scope" in value &&
        refuse
      )
        throw new Error("size");
      return 100;
    },
  });
  await f.ready(query, 0);
  const respond = (index: number) => {
    const request = f.summaries[index]!.request;
    f.summaries[index]!.resolve({
      ok: true,
      value: {
        ...request.session,
        scope: request.scope,
        registryVersion: "1",
        aggregateIds: [],
        authority: "server",
        completeness: "complete",
        values: {},
      },
    });
  };
  const first = f.model.requestSummary("filtered");
  respond(0);
  await first;
  expect(f.model.getSnapshot().getSummary("filtered").state).toBe(
    "unavailable",
  );
  expect(f.model.getSnapshot().capacity).toBe("invalid-cost");
  refuse = false;
  const retry = f.model.retry();
  expect(f.summaries).toHaveLength(2);
  expect(f.summaries[1]!.request.scope).toBe("filtered");
  expect(f.model.getSnapshot().capacity).toBeUndefined();
  expect(f.model.getDiagnostics().capacity).toBeUndefined();
  respond(1);
  await retry;
  expect(f.model.getSnapshot().getSummary("filtered").state).toBe("ready");
  expect(f.opens).toHaveLength(1);
  await f.model.retry();
  expect(f.summaries).toHaveLength(2);
  f.model.dispose();
});

it("refuses viewport metadata atomically while retaining prior admitted demand", async () => {
  const f = setup({ limits: { metadataBytes: 20_000 } });
  await f.ready(query, 1000);
  const old = f.model.demandViewport({ start: 2, end: 4 });
  expect(f.reads).toHaveLength(2);
  const metadata = f.model.getDiagnostics().metadataBytes;
  await f.model.demandViewport({ start: 100, end: 228 });
  expect(f.model.getDiagnostics().capacity).toBeDefined();
  expect(f.model.getDiagnostics().metadataBytes).toBe(metadata);
  expect(f.reads[1]!.signal.aborted).toBe(false);
  expect(f.model.readSlot(2)?.kind).toBe("loading");
  await f.model.demandViewport({ start: 100, end: 228 });
  expect(f.reads).toHaveLength(2);
  await f.read(1);
  await old;
  expect(f.model.readSlot(2)?.kind).toBe("loaded");
  f.model.dispose();
});

it.each([false, true])(
  "keeps the bootstrap root through viewport and collapse actions (stale=%s)",
  async (stale) => {
    const f = setup();
    if (stale) await f.ready();
    f.model.setExpanded("pending-group", true);
    const start = f.model.setQuery(
      stale ? { ...query, search: "next" } : query,
    );
    await f.open(stale ? 1 : 0, 6);
    const rootIndex = stale ? 1 : 0;
    await f.model.demandViewport({ start: 2, end: 4 });
    expect(f.reads[rootIndex]!.signal.aborted).toBe(false);
    f.model.setExpanded("pending-group", false);
    expect(f.reads[rootIndex]!.signal.aborted).toBe(false);
    await f.read(rootIndex);
    await start;
    expect(f.model.getSnapshot()).toMatchObject({
      rootCount: 6,
      displayCount: 6,
      status: { state: "ready" },
    });
    f.model.dispose();
  },
);
it("still cancels bootstrap roots on actual query replacement and disposal", async () => {
  const f = setup();
  const a = f.model.setQuery(query);
  await f.open();
  const b = f.model.setQuery({ ...query, search: "next" });
  expect(f.reads[0]!.signal.aborted).toBe(true);
  await f.read(0);
  await a;
  await f.open(1);
  f.model.dispose();
  expect(f.reads[1]!.signal.aborted).toBe(true);
  await f.read(1);
  await b;
  expect(f.model.getSnapshot().status.state).toBe("disposed");
});

it("replays viewport intent declared before open against the accepted root without a second declaration", async () => {
  const f = setup();
  const start = f.model.setQuery(query);
  await f.model.demandViewport({ start: 4, end: 6 });
  expect(f.reads).toHaveLength(0);
  await f.open(0, 10);
  await f.read(0);
  await start;
  expect(f.reads).toHaveLength(2);
  expect(f.reads[1]!.request).toMatchObject({ route: [], start: 4, end: 6 });
  const same = f.model.demandViewport({ start: 4, end: 6 });
  expect(f.reads).toHaveLength(2);
  await f.read(1);
  await same;
  expect(f.model.readSlot(4)?.kind).toBe("loaded");
  f.model.dispose();
});
it("recomputes stale grouped viewport intent against the replacement query projection", async () => {
  const f = setup();
  const grouped = {
    ...query,
    rowGroups: [{ columnId: "value" as const }],
    groupSort: [
      {
        level: 0,
        by: "key" as const,
        direction: "asc" as const,
        nulls: "first" as const,
        comparison: "binary@1",
      },
    ],
  };
  const route = [{ columnId: "value", key: 1 }];
  const id = remoteGroupId(route);
  await f.ready(grouped, 1, [
    { kind: "group", id, route, label: "one", childCount: 6, aggregates: {} },
  ]);
  f.model.setExpanded(id, true);
  const start = f.model.setQuery(query);
  await f.model.demandViewport({ start: 1, end: 3 });
  expect(f.reads).toHaveLength(1);
  await f.open(1, 10);
  f.model.setExpanded(id, false);
  expect(f.reads[1]!.signal.aborted).toBe(false);
  await f.read(1);
  await start;
  expect(f.reads).toHaveLength(3);
  expect(f.reads[2]!.request).toMatchObject({ route: [], start: 2, end: 4 });
  await f.read(2);
  await expect.poll(() => f.model.readSlot(2)?.kind).toBe("loaded");
  f.model.dispose();
});

it("coalesces loading telemetry into one latest viewport replay", async () => {
  const f = setup();
  const start = f.model.setQuery(query);
  for (let i = 1; i <= 50; i++)
    await f.model.demandViewport({ start: i * 2, end: i * 2 + 2 });
  expect(f.reads).toHaveLength(0);
  await f.open(0, 1000);
  await f.read(0);
  await start;
  expect(f.reads).toHaveLength(2);
  expect(f.reads[1]!.request).toMatchObject({ start: 100, end: 102 });
  await f.read(1);
  f.model.dispose();
});
it.each(["dispose", "source"] as const)(
  "invalidates queued viewport replay on %s",
  async (action) => {
    const f = setup();
    let acted = false;
    let replacement: Promise<void> | undefined;
    f.model.subscribe(() => {
      if (!acted && f.model.getStatus().state === "ready") {
        acted = true;
        void Promise.resolve().then(() => {
          if (action === "dispose") f.model.dispose();
          else
            replacement = f.model.setQuery({ ...query, source: "new-source" });
        });
      }
    });
    const start = f.model.setQuery(query);
    await f.model.demandViewport({ start: 4, end: 6 });
    await f.open(0, 10);
    await f.read(0);
    await start;
    expect(f.reads).toHaveLength(1);
    if (action === "source") {
      await f.open(1, 10);
      await f.read(1);
      await replacement;
      expect(f.reads).toHaveLength(2);
      f.model.dispose();
    }
  },
);

it.each(["same-query", "rejected-viewport"] as const)(
  "fulfills admitted loading intent after a queued %s command",
  async (action) => {
    const f = setup();
    let acted = false;
    f.model.subscribe(() => {
      if (!acted && f.model.getStatus().state === "ready") {
        acted = true;
        void Promise.resolve().then(() =>
          action === "same-query"
            ? f.model.setQuery(query)
            : f.model.demandViewport({ start: 0, end: 1000 }),
        );
      }
    });
    const start = f.model.setQuery(query);
    await f.model.demandViewport({ start: 4, end: 6 });
    await f.open(0, 10);
    await f.read(0);
    await start;
    expect(f.reads).toHaveLength(2);
    expect(f.reads[1]!.request).toMatchObject({ start: 4, end: 6 });
    if (action === "rejected-viewport")
      expect(f.model.getSnapshot().capacity).toBe("minimum-visible-too-large");
    await f.read(1);
    await expect.poll(() => f.model.readSlot(4)?.kind).toBe("loaded");
    f.model.dispose();
  },
);
it("lets accepted newer viewport demand supersede queued loading intent", async () => {
  const f = setup();
  let acted = false;
  f.model.subscribe(() => {
    if (!acted && f.model.getStatus().state === "ready") {
      acted = true;
      void Promise.resolve().then(() =>
        f.model.demandViewport({ start: 6, end: 8 }),
      );
    }
  });
  const start = f.model.setQuery(query);
  await f.model.demandViewport({ start: 4, end: 6 });
  await f.open(0, 10);
  await f.read(0);
  await start;
  expect(f.reads).toHaveLength(2);
  expect(f.reads[1]!.request).toMatchObject({ start: 6, end: 8 });
  await f.read(1);
  expect(f.model.readSlot(4)?.kind).toBe("unloaded");
  f.model.dispose();
});

it("refuses ingress that cannot hold a raw response and the serialized owned-copy stage", async () => {
  const f = setup({ limits: { responseBytes: 1024, ingressBytes: 1024 } });
  const pending = f.model.setQuery(query);
  await tick();
  const opens = f.opens.length;
  const diagnostic = f.model.getDiagnostics();
  f.model.dispose();
  await pending;
  expect(opens).toBe(0);
  expect(diagnostic.capacity).toBe("minimum-visible-too-large");
  expect(diagnostic.ingressBytes).toBe(0);
});
it("reserves one owned-copy stage before dispatch so physical responses cannot consume its credit", async () => {
  const f = setup({ limits: { responseBytes: 4096, ingressBytes: 16384 } });
  await f.ready(query, 10);
  const pending = f.model.demandViewport({ start: 0, end: 10 });
  await expect.poll(() => f.model.getDiagnostics().active).toBe(3);
  const active = f.model.getDiagnostics().active;
  const ingress = f.model.getDiagnostics().ingressBytes;
  f.model.dispose();
  for (let i = 1; i < f.reads.length; i++) await f.read(i);
  await pending;
  expect(active).toBe(3);
  expect(ingress).toBe(16384);
  expect(f.model.getDiagnostics().ingressBytes).toBe(0);
});

it("refuses an idle raw-lease metadata failure, releases stage credit, and permits explicit retry", async () => {
  const { RemoteCache } = await import("../cache");
  const f = setup();
  await f.ready();
  const reserve = RemoteCache.prototype.reserveIngress;
  let calls = 0;
  const spy = vi
    .spyOn(RemoteCache.prototype, "reserveIngress")
    .mockImplementation(function (
      this: InstanceType<typeof RemoteCache>,
      bytes,
    ) {
      if (++calls === 2) return undefined; // metadata no longer fits the raw lease
      return reserve.call(this, bytes);
    });
  let settled = false;
  const pending = f.model.demandViewport({ start: 2, end: 4 }).then(() => {
    settled = true;
  });
  await tick();
  const during = f.model.getDiagnostics();
  const settledBeforeDispose = settled;
  spy.mockRestore();
  if (!settled) {
    f.model.dispose();
    await pending;
  }
  expect(settledBeforeDispose).toBe(true);
  expect(during.capacity).toBe("metadata-capacity");
  expect(during.ingressBytes).toBe(0);
  expect(during.payloadEntries).toBe(2);
  const retry = f.model.retry();
  await tick();
  expect(f.reads).toHaveLength(2);
  await f.read(1);
  await retry;
  f.model.dispose();
});

it("handles real near-full lease metadata without stranding an accepted view", async () => {
  const { RemoteCache } = await import("../cache");
  const baseline = setup();
  await baseline.ready();
  const offBaseline = Array.from({ length: 80 }, () =>
    baseline.model.subscribe(() => {}),
  );
  await tick();
  let calls = 0,
    metadataBeforeRaw = 0;
  const reserve = RemoteCache.prototype.reserveIngress;
  const spy = vi
    .spyOn(RemoteCache.prototype, "reserveIngress")
    .mockImplementation(function (
      this: InstanceType<typeof RemoteCache>,
      bytes,
    ) {
      if (++calls === 2) metadataBeforeRaw = this.snapshot().metadataBytes;
      return reserve.call(this, bytes);
    });
  const demand = baseline.model.demandViewport({ start: 2, end: 4 });
  await tick();
  spy.mockRestore();
  await baseline.read(1);
  await demand;
  offBaseline.forEach((off) => off());
  baseline.model.dispose();
  expect(metadataBeforeRaw).toBeGreaterThan(0);

  const f = setup({ limits: { metadataBytes: metadataBeforeRaw + 63 } });
  await f.ready();
  const off = Array.from({ length: 80 }, () => f.model.subscribe(() => {}));
  await tick();
  await f.model.demandViewport({ start: 2, end: 4 });
  expect(f.reads).toHaveLength(1);
  expect(f.model.getDiagnostics()).toMatchObject({
    capacity: "metadata-capacity",
    ingressBytes: 0,
    payloadEntries: 2,
  });
  expect(f.model.getSnapshot().residentCount).toBe(2);
  off.forEach((off) => off());
  const retry = f.model.retry();
  await tick();
  expect(f.reads).toHaveLength(2);
  await f.read(1);
  await retry;
  expect(f.model.getSnapshot().status.state).toBe("ready");
  f.model.dispose();
});

it("refuses oversized retained undefined keys without replacing evidence or repeating demand", async () => {
  const f = setup({ limits: { responseBytes: 2048, ingressBytes: 8192 } });
  await f.ready();
  const prior = f.model.getSnapshot();
  const demand = f.model.demandViewport({ start: 2, end: 4 });
  await f.read(1, [
    {
      kind: "leaf",
      id: 2,
      row: {
        value: 2,
        ...Object.fromEntries(
          Array.from({ length: 100 }, (_, i) => [
            `${i}:${"x".repeat(100)}`,
            undefined,
          ]),
        ),
      },
    },
    { kind: "leaf", id: 3, row: { value: 3 } },
  ]);
  await demand;
  expect(f.model.getSnapshot().capacity).toBe("invalid-cost");
  expect(f.model.getSnapshot().residentCount).toBe(2);
  expect(f.model.getDiagnostics()).toMatchObject({
    evidenceNodes: 2,
    ingressBytes: 0,
  });
  expect(prior.readSlot(0)).toEqual(f.model.getSnapshot().readSlot(0));
  await f.model.demandViewport({ start: 2, end: 4 });
  expect(f.reads).toHaveLength(2);
  f.model.dispose();
});

it("refuses incoming metadata before identity indexes and allows explicit retry without losing old evidence", async () => {
  const { ModelRetention } = await import("../model-retention");
  const { RangeEvidence } = await import("../range-evidence");
  const f = setup();
  await f.ready();
  const reserve = vi
    .spyOn(ModelRetention.prototype, "reserveIncomingSteps")
    .mockImplementation(function* () {
      return undefined;
    });
  const compare = vi.spyOn(RangeEvidence.prototype, "find");
  try {
    const pending = f.model.demandViewport({ start: 2, end: 4 });
    await f.read(1);
    await pending;
    expect(compare).not.toHaveBeenCalled();
    expect(f.model.getSnapshot().capacity).toBe("metadata-capacity");
    expect(f.model.getDiagnostics()).toMatchObject({
      payloadEntries: 2,
      evidenceNodes: 2,
      ingressBytes: 0,
    });
    await f.model.demandViewport({ start: 2, end: 4 });
    expect(f.reads).toHaveLength(2);
    reserve.mockRestore();
    const retry = f.model.retry();
    await f.read(2);
    await retry;
    expect(f.model.getDiagnostics()).toMatchObject({
      payloadEntries: 4,
      evidenceNodes: 4,
      ingressBytes: 0,
    });
  } finally {
    reserve.mockRestore();
    compare.mockRestore();
    f.model.dispose();
  }
});

it.each(["authScope", "source", "invalid", "session", "range"] as const)(
  "invalidates identity costs and speculative work on %s replacement or denial, keeping live buffers",
  async (reason) => {
    const f = setup();
    await f.ready();
    const a = f.model.createViewBudget();
    const b = f.model.createViewBudget();
    const revision = a.identityRevision;
    const projection = a.projectionBudget.reserve(128)!;
    const viewport = b.viewportBudget.reserve(256)!;
    const id = { id: "protected", bytes: 128 };
    expect(a.measurementBudget.prepare([id], [], 0)?.commit()).toBe(true);
    expect(b.setSelection(1, 1, 256)).toBe(true);
    const pending = b.measurementBudget.prepare([id], [], 256)!;
    const sync = a.measurementBudget.prepare([], [], 256)!;
    const idleSync = f.model
      .createViewBudget()
      .measurementBudget.prepare([], [], 0)!;
    if (reason === "session" || reason === "range") {
      const demand = f.model.demandViewport({ start: 2, end: 4 });
      f.reads[1]!.resolve({
        ok: false,
        error: { code: "unauthorized", scope: reason },
      });
      await demand;
      if (reason === "range") expect(f.model.readSlot(0)?.kind).toBe("loaded");
    } else if (reason === "invalid") {
      await f.model.setQuery({ ...query, authScope: "other", locale: "" });
    } else {
      const switching = f.model.setQuery({ ...query, [reason]: "other" });
      expect(pending.commit()).toBe(false);
      await f.open(1);
      await f.read(1);
      await switching;
    }
    expect(a.identityRevision).toBeGreaterThan(revision);
    expect(f.model.getDiagnostics()).toMatchObject({
      measurements: 0,
      selectedIds: 0,
      cellRanges: 0,
    });
    const live = f.model.getDiagnostics().metadataBytes;
    expect(b.measurementBudget.prepare([id], [], 0)?.commit()).toBe(true);
    expect(b.setSelection(1, 1, 64)).toBe(true);
    expect(pending.commit()).toBe(false);
    expect(sync.commit()).toBe(false);
    expect(idleSync.commit()).toBe(false);
    sync.cancel();
    pending.cancel();
    expect(f.model.getDiagnostics()).toMatchObject({
      measurements: 1,
      selectedIds: 1,
      cellRanges: 1,
      metadataBytes: live + 192 + 64,
    });
    projection();
    viewport();
    a.dispose();
    b.dispose();
    projection();
    viewport();
    expect(f.model.getDiagnostics().metadataBytes).toBe(live - 384);
    f.model.dispose();
  },
);

it("dispatches the keyboard target first and promotes a queued target in the same viewport", async () => {
  const f = setup({ limits: { responseBytes: 8192, ingressBytes: 16384 } });
  await f.ready(query, 20);
  const first = f.model.demandViewport({ start: 2, end: 10, focusIndex: 9 });
  expect(f.reads.map((r) => r.request.start)).toEqual([0, 8]);
  expect(f.model.getDiagnostics().queued).toBe(3);
  const promoted = f.model.demandViewport({ start: 2, end: 10, focusIndex: 7 });
  expect(f.reads[1]!.signal.aborted).toBe(false);
  await f.read(1);
  await expect.poll(() => f.reads[2]?.request.start).toBe(6);
  await f.read(2);
  await expect.poll(() => f.reads.length).toBe(4);
  await f.read(3);
  await expect.poll(() => f.reads.length).toBe(5);
  await f.read(4);
  await Promise.all([first, promoted]);
  expect(f.reads.map((r) => r.request.start)).toEqual([0, 8, 6, 2, 4]);
  expect(f.model.getSnapshot().residentCount).toBe(10);
  f.model.dispose();
});

it("retains keyboard priority while replaying intent and avoids implicitly retrying failed ranges", async () => {
  const f = setup({ limits: { responseBytes: 8192, ingressBytes: 16384 } });
  const opening = f.model.setQuery(query);
  await f.model.demandViewport({ start: 2, end: 8, focusIndex: 7 });
  await f.open(0, 20);
  await f.read(0);
  await opening;
  expect(f.reads[1]!.request.start).toBe(6);
  f.reads[1]!.resolve({ ok: false, error: { code: "timeout" } });
  await expect.poll(() => f.model.readSlot(7)?.kind).toBe("error");
  const changed = f.model.demandViewport({ start: 2, end: 8, focusIndex: 5 });
  await f.read(2);
  await expect.poll(() => f.reads.length).toBe(4);
  await f.read(3);
  expect(f.reads).toHaveLength(4);
  await changed;
  expect(f.model.readSlot(7)?.kind).toBe("error");
  f.model.dispose();
});

it("puts a newly requested child target ahead of queued sibling reads", async () => {
  const f = setup({ limits: { responseBytes: 8192, ingressBytes: 16384 } });
  const route = [{ columnId: "value", key: 1 }];
  const id = remoteGroupId(route);
  await f.ready({ ...groupedQuery, aggregates: [] }, 1, [
    { kind: "group", id, route, label: "one", childCount: 8, aggregates: {} },
  ]);
  expect(f.model.setExpanded(id, true)).toBe(true);
  const initial = f.model.demandViewport({ start: 1, end: 7 });
  const expanded = f.model.demandViewport({ start: 1, end: 9, focusIndex: 8 });
  await f.read(1, undefined, 8);
  await expect
    .poll(() => f.reads[2]?.request)
    .toMatchObject({ route, start: 6, end: 8 });
  await f.read(2, undefined, 8);
  await expect.poll(() => f.reads.length).toBe(4);
  await f.read(3, undefined, 8);
  await expect.poll(() => f.reads.length).toBe(5);
  await f.read(4, undefined, 8);
  await Promise.all([initial, expanded]);
  expect(f.reads.slice(1).map((r) => r.request.start)).toEqual([0, 6, 2, 4]);
  f.model.dispose();
});

it("bounds viewport setup per turn and shares staged reads across repeated demand", async () => {
  const f = setup();
  await f.ready(query, 40);
  vi.useFakeTimers();
  try {
    const viewport = { start: 0, end: 26 };
    const first = f.model.demandViewport(viewport);
    let done = false;
    const same = f.model.demandViewport(viewport).then(() => {
      done = true;
    });
    await tick();
    expect(done).toBe(false);
    expect(f.model.readSlot(25)?.kind).toBe("loading");
    expect(f.reads).toHaveLength(1);
    const admitted = () => {
      const { active, queued } = f.model.getDiagnostics();
      return active + queued;
    };
    await vi.advanceTimersToNextTimerAsync();
    expect(admitted()).toBeGreaterThan(0);
    expect(admitted()).toBeLessThanOrEqual(4);
    const nextRead = f.reads.length;
    const promoted = f.model.demandViewport({ ...viewport, focusIndex: 25 });
    await vi.advanceTimersByTimeAsync(20);
    expect(admitted()).toBe(12);
    vi.useRealTimers();
    await f.read(1);
    await expect.poll(() => f.reads[nextRead]?.request.start).toBe(24);
    for (let i = 2; i <= 12; i++) {
      await expect.poll(() => f.reads.length).toBeGreaterThan(i);
      expect(done).toBe(false);
      await f.read(i);
    }
    await Promise.all([first, same, promoted]);
    expect(f.model.getSnapshot().residentCount).toBe(26);
    expect(new Set(f.reads.map((r) => r.request.start)).size).toBe(13);
  } finally {
    f.model.dispose();
    vi.useRealTimers();
  }
});

it("drops superseded staged reads while retaining overlapping completion", async () => {
  const f = setup();
  await f.ready(query, 40);
  const first = f.model.demandViewport({ start: 2, end: 34 });
  const next = f.model.demandViewport({ start: 30, end: 32 });
  let done = false;
  void first.then(() => {
    done = true;
  });
  await tick();
  expect(done).toBe(false);
  expect(f.reads.map((r) => r.request.start)).toEqual([0, 30]);
  expect(f.model.readSlot(2)?.kind).toBe("unloaded");
  await f.read(1);
  await Promise.all([first, next]);
  expect(f.reads).toHaveLength(2);
  f.model.dispose();
});

it("cancels unstarted viewport work on disposal without waiting for a timer", async () => {
  const f = setup();
  await f.ready(query, 40);
  vi.useFakeTimers();
  try {
    const first = f.model.demandViewport({ start: 2, end: 34 });
    f.model.dispose();
    await first;
    expect(f.reads).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(f.model.getDiagnostics().metadataBytes).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["collapse", "denial"] as const)(
  "discards staged descendants on parent %s",
  async (reason) => {
    const f = setup({ blockSize: 1, limits: { payloadEntries: 1 } });
    const route = [{ columnId: "value", key: 1 }];
    const id = remoteGroupId(route);
    await f.ready({ ...groupedQuery, aggregates: [] }, 1, [
      {
        kind: "group",
        id,
        route,
        label: "one",
        childCount: 12,
        aggregates: {},
      },
    ]);
    f.model.setExpanded(id, true);
    const evict = f.model.demandViewport({ start: 1, end: 2 });
    await f.read(1, undefined, 12);
    await evict;
    vi.useFakeTimers();
    try {
      const work = f.model.demandViewport(
        reason === "denial"
          ? { start: 0, end: 13, focusIndex: 0 }
          : { start: 1, end: 13 },
      );
      if (reason === "denial") {
        f.reads[2]!.resolve({
          ok: false,
          error: { code: "unauthorized", scope: "range" },
        });
        await tick();
      } else f.model.setExpanded(id, false);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(20);
      expect(
        f.reads.slice(2).filter((r) => r.request.route.length),
      ).toHaveLength(0);
      await work;
      expect(f.model.getSnapshot().displayCount).toBe(1);
    } finally {
      f.model.dispose();
      vi.useRealTimers();
    }
  },
);

it("purges resident descendants before abort callbacks when their parent is denied", async () => {
  const f = setup({ blockSize: 1, limits: { payloadEntries: 1 } });
  const route = [{ columnId: "value", key: 1 }];
  const id = remoteGroupId(route);
  await f.ready({ ...groupedQuery, aggregates: [] }, 1, [
    { kind: "group", id, route, label: "one", childCount: 1, aggregates: {} },
  ]);
  f.model.setExpanded(id, true);
  const child = f.model.demandViewport({ start: 1, end: 2 });
  await f.read(1, undefined, 1);
  await child;
  expect(f.model.readSlot(1)?.kind).toBe("loaded");
  const all = f.model.requestSummary("all");
  const observed = vi.fn();
  f.summaries[0]!.signal.addEventListener("abort", () => {
    observed(f.model.readSlot(1), f.model.getSnapshot().error);
  });
  const parent = f.model.demandViewport({ start: 0, end: 1 });
  const error = { code: "unauthorized", scope: "range" } as const;
  f.reads[2]!.resolve({ ok: false, error });
  await Promise.all([parent, all]);
  expect(observed).toHaveBeenCalledExactlyOnceWith(undefined, error);
  f.model.dispose();
});
