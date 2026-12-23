import { afterEach, expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import { SparseIndex } from "../sparse-index";
import {
  capabilities,
  groupedQuery,
  range,
  session,
  type Row,
  type Columns,
} from "./fixtures/responses";
import { remoteGroupId } from "../query";

afterEach(() => vi.restoreAllMocks());
async function ready(rootCount = 1) {
  const route = [{ columnId: "value", key: 1 }];
  const id = remoteGroupId(route);
  const model = createRemoteModel<Row, Columns>(
    {
      capabilities,
      async open(_query, queryKey) {
        return {
          ok: true as const,
          value: { ...session, queryKey, rootCount },
        };
      },
      async read(request) {
        return {
          ok: true as const,
          value: {
            ...request,
            siblingCount: rootCount,
            entries: Array.from(
              { length: Math.min(request.end, rootCount) - request.start },
              (_, offset) => {
                const nodeRoute = [
                  { columnId: "value", key: request.start + offset + 1 },
                ];
                return {
                  kind: "group" as const,
                  id: remoteGroupId(nodeRoute),
                  route: nodeRoute,
                  label: "1",
                  childCount: 2,
                  aggregates: {},
                };
              },
            ),
          },
        };
      },
      async release() {},
      async summary(accepted, scope) {
        if (scope === "filtered")
          return {
            ok: true as const,
            value: {
              ...accepted,
              scope,
              registryVersion: "1",
              aggregateIds: [],
              authority: "server" as const,
              completeness: "complete" as const,
              values: {},
            },
          };
        return {
          ok: false as const,
          error: { code: "invalid-response" as const },
        };
      },
    },
    { blockSize: 1 },
  );
  await model.setQuery({ ...groupedQuery, aggregates: [] });
  return { model, id };
}
it("projects residents once per admitted block while publishing loading and completion", async () => {
  const { model } = await ready(2);
  const before = model.getSnapshot();
  const publications: (typeof before)[] = [];
  model.subscribe(() => publications.push(model.getSnapshot()));
  const rank = vi.spyOn(SparseIndex.prototype, "rank");
  await model.demandViewport({ start: 0, end: 2 });
  expect(publications.map((view) => view.readSlot(1)?.kind)).toEqual([
    "loading",
    "loaded",
    "loaded",
  ]);
  expect(before.readSlot(1)?.kind).toBe("unloaded");
  expect(rank.mock.calls).toEqual([
    [null, 0],
    [null, 1],
  ]);
  expect(publications[0]!.readSlot(0)).toBe(before.readSlot(0));
  expect(publications[2]!.readSlot(1)).toBe(publications[1]!.readSlot(1));
  expect([...publications[2]!.loadedEntries()][1]).toBe(
    [...publications[1]!.loadedEntries()][1],
  );
  model.dispose();
});

it("stages live residents one at a time with the same projection as direct publication", async () => {
  const { ModelViewCache } = await import("../model-view");
  const groups = new Map();
  const index = new SparseIndex(session.rootCount);
  const state = {
    state: "ready" as const,
    generation: 1,
    view: { session, ranges: [range(2, 4), range(0, 2)], summaries: [] },
  };
  const direct = new ModelViewCache<Row>().project(state, groups, index);
  const cache = new ModelViewCache<Row>();
  const rank = vi.spyOn(index, "rank");
  const steps = cache.stage(state, groups, index);
  for (let count = 0; count < 4; count++) {
    expect(steps.next().done).toBe(false);
    expect(rank).toHaveBeenCalledTimes(count);
  }
  expect(steps.next().done).toBe(true);
  expect(cache.project(state, groups, index)).toEqual(direct);
  expect(rank).toHaveBeenCalledTimes(4);
});

it("updates summary status and provenance without reprojecting residents", async () => {
  const { model } = await ready();
  const before = model.getSnapshot();
  const rank = vi.spyOn(SparseIndex.prototype, "rank");
  const filtered = model.requestSummary("filtered");
  const loading = model.getSnapshot();
  await filtered;
  await model.requestSummary("all");
  const after = model.getSnapshot();
  expect(before.getSummary("filtered").state).toBe("unavailable");
  expect(loading.getSummary("filtered").state).toBe("loading");
  expect(after.getSummary("filtered")).toMatchObject({
    state: "ready",
    summary: { scope: "filtered", resultToken: session.resultToken },
  });
  expect(after.getSummary("all").state).toBe("error");
  expect(rank).not.toHaveBeenCalled();
  expect(after.readSlot(0)).toBe(before.readSlot(0));
  model.dispose();
});

it("invalidates reused slots on equal-size range replacement, generation and session changes", async () => {
  const { ModelViewCache } = await import("../model-view");
  const cache = new ModelViewCache<Row>();
  const index = new SparseIndex(session.rootCount);
  const groups = new Map();
  const first = range(0, 1);
  const second = range(1, 2);
  function project(resident = first, generation = 1, accepted = session) {
    return cache.project(
      {
        state: "ready",
        generation,
        view: { session: accepted, ranges: [resident], summaries: [] },
      },
      groups,
      index,
    );
  }
  const before = project();
  expect(project()).toBe(before);
  const replaced = project(second);
  expect(replaced.loaded.map((entry) => entry.index)).toEqual([1]);
  expect(before.loaded.map((entry) => entry.index)).toEqual([0]);
  const next = project(second, 2);
  expect(next).not.toBe(replaced);
  expect(project(second, 2, { ...session, sessionId: "new" })).not.toBe(next);
});

it("publishes resident expansion and collapse without rebuilding accepted topology", async () => {
  const { model, id } = await ready(2);
  await model.demandViewport({ start: 0, end: 2 });
  const before = model.getSnapshot();
  const builds = vi.spyOn(SparseIndex.prototype, "resolveBatchSteps");
  const updates = vi.spyOn(SparseIndex.prototype, "withExpansion");
  expect(model.setExpanded(id, true)).toBe(true);
  const expanded = model.getSnapshot();
  expect(expanded.displayCount).toBe(4);
  expect([...expanded.loadedEntries()].map((entry) => entry.index)).toEqual([
    0, 3,
  ]);
  expect(expanded.readSlot(3)).toEqual(before.readSlot(1));
  expect(before.displayCount).toBe(2);
  expect(before.readSlot(2)).toBeUndefined();
  expect(model.setExpanded(id, false)).toBe(true);
  expect(model.getSnapshot().displayCount).toBe(2);
  expect(model.getSnapshot().readSlot(1)).toEqual(before.readSlot(1));
  expect(expanded.readSlot(1)?.kind).toBe("unloaded");
  expect(expanded.readSlot(3)).toEqual(before.readSlot(1));
  expect(builds).not.toHaveBeenCalled();
  expect(updates.mock.calls).toEqual([
    [id, true],
    [id, false],
  ]);
  model.dispose();
});

it("applies unresolved intent when a later range first supplies the descriptor", async () => {
  const { model } = await ready(2);
  const route = [{ columnId: "value", key: 2 }];
  expect(model.setExpanded(remoteGroupId(route), true)).toBe(true);
  const before = model.getSnapshot();
  expect(before.displayCount).toBe(2);
  await model.demandViewport({ start: 0, end: 2 });
  expect(model.getSnapshot().displayCount).toBe(4);
  expect(model.getSnapshot().readSlot(3)).toEqual({
    kind: "unloaded",
    route,
    ordinal: 1,
  });
  expect(before.readSlot(3)).toBeUndefined();
  model.dispose();
});

it("metadata-only preparation does not resubmit resident payload or topology", async () => {
  const { model, id } = await ready();
  const { RemoteCache } = await import("../cache");
  const prepare = vi.spyOn(RemoteCache.prototype, "prepare");
  const before = model.getSnapshot();
  const unsubscribe = model.subscribe(() => {});
  expect(
    prepare.mock.calls
      .flatMap(([input]) => input.records)
      .every((record) => record.kind === "external"),
  ).toBe(true);
  expect(model.getSnapshot()).toBe(before);
  prepare.mockClear();
  expect(model.setExpanded(id, true)).toBe(true);
  expect(
    prepare.mock.calls
      .flatMap(([input]) => input.records)
      .map((record) => record.kind),
  ).toEqual(["expansion"]);
  unsubscribe();
  model.dispose();
});

it("admits a response without revalidating already accepted topology records", async () => {
  const { model } = await ready(2);
  const { RemoteCache } = await import("../cache");
  const prepare = vi.spyOn(RemoteCache.prototype, "prepare");
  await model.demandViewport({ start: 0, end: 2 });
  expect(model.getDiagnostics().payloadEntries).toBe(2);
  const topology = prepare.mock.calls
    .flatMap(([input]) => input.records)
    .filter((record) => record.kind === "topology");
  expect(topology).toHaveLength(1);
  model.dispose();
});

it("keeps previously published geometry readable after disposal and source replacement", async () => {
  const { model, id } = await ready();
  model.setExpanded(id, true);
  const before = model.getSnapshot();
  const child = before.readSlot(1);
  const replacing = model.setQuery({
    ...groupedQuery,
    source: "replacement",
    aggregates: [],
  });
  expect(before.readSlot(1)).toEqual(child);
  await replacing;
  model.dispose();
  expect(before.readSlot(1)).toEqual(child);
  expect(before.displayCount).toBe(3);
});

it("failed preparation supersedes the previous candidate without retaining commit authority", async () => {
  const { RemoteCache } = await import("../cache");
  const cache = new RemoteCache();
  cache.openScope(1);
  const first = cache.prepare({
    records: [{ scope: 1, key: "first", kind: "external", value: {} }],
  });
  expect(first.ok).toBe(true);
  const refused = cache.prepare({
    records: [
      {
        scope: 1,
        key: "oversize",
        kind: "external",
        value: {},
        metadataBytes: 9 * 1024 * 1024,
      },
    ],
  });
  expect(refused.ok).toBe(false);
  expect(first.ok && cache.commit(first.plan)).toBe(false);
  expect(cache.snapshot().records).toBe(0);
});

it("stages geometry atomically and rejects superseded or closed-scope candidates", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const route = [{ columnId: "value", key: 1 }];
  const id = remoteGroupId(route);
  const range = {
    ...session,
    route: [],
    start: 0,
    end: 1,
    siblingCount: 1,
    entries: [
      {
        kind: "group" as const,
        id,
        route,
        label: "1",
        childCount: 2,
        aggregates: {},
      },
    ],
  };
  const root = retention.prepare({
    root: true,
    additions: [retention.responseRecord(1, range, true)],
  });
  expect(root).toBeDefined();
  root!.index(1);
  expect(retention.visible).toBe(0);
  expect(root!.commit()).toBe(true);
  const before = retention.index(1);
  const expanded = retention.prepare({
    expanded: new Set([id]),
    additions: [
      { scope: -1, key: `expanded:${id}`, kind: "expansion", value: id },
    ],
  });
  expect(expanded!.index(1).rowCount).toBe(3);
  expect(retention.index(1)).toBe(before);
  const replacement = retention.prepare({
    additions: [{ scope: -1, key: "metadata", kind: "external", value: null }],
  });
  expect(expanded!.commit()).toBe(false);
  expect(replacement!.commit()).toBe(true);
  expect(retention.index(1).rowCount).toBe(1);
  const closing = retention.prepare({ expanded: new Set([id]) });
  closing!.index(1);
  retention.close(1);
  expect(closing!.commit()).toBe(false);
  expect(retention.groups.size).toBe(0);
  expect(before.rowCount).toBe(1);
  expect(before.at(0)).toEqual({ parent: null, ordinal: 0 });
});

it("only reuses compatible geometry for an isolated resident intent change", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const entries = [1, 2, 3].map((key) => {
    const route = [{ columnId: "value", key }];
    return {
      kind: "group" as const,
      id: remoteGroupId(route),
      route,
      label: String(key),
      childCount: key,
      aggregates: {},
    };
  });
  const a = entries[0]!.id,
    b = entries[1]!.id,
    c = entries[2]!.id;
  const range = {
    ...session,
    route: [],
    start: 0,
    end: 3,
    siblingCount: 3,
    entries,
  };
  const root = retention.prepare({
    root: true,
    additions: [retention.responseRecord(1, range, true)],
    expanded: new Set([a]),
  })!;
  const before = root.index(3);
  expect(root.commit()).toBe(true);
  const both = new Set([a, b]);
  const candidate = retention.prepare({ expanded: both })!;
  const step = candidate.indexSteps(3).next();
  expect(step.done && step.value?.rowCount).toBe(6);
  candidate.discard();
  expect(retention.index(3)).toBe(before);
  expect(retention.preparationOwnership).toEqual({
    builders: 0,
    candidates: 0,
    credits: 0,
  });

  // A net increase by one may still contain a removal and two additions.
  const replaced = retention.index(3, retention.groups, new Set([b, c]));
  expect(replaced.rowCount).toBe(8);
  expect(replaced.rank(a, 0)).toBeUndefined();
  expect(retention.index(4, retention.groups, both).rowCount).toBe(7);
  const changed = new Map(retention.groups);
  changed.set(b, { ...changed.get(b)!, childCount: 8 });
  expect(retention.index(3, changed, both).rowCount).toBe(12);
  expect(before.rowCount).toBe(4);
});

it("validates a root request without rebuilding retained row evidence", async () => {
  const { createResponseValidator } = await import("../validate-response");
  const { query } = await import("./fixtures/responses");
  const acceptedSession = { ...session, rootCount: 1000 };
  const validator = createResponseValidator<Row, Columns>(
    query,
    acceptedSession,
  );
  const request = { ...acceptedSession, route: [], start: 0, end: 1000 };
  expect(
    validator.acceptRange(request, {
      ...request,
      siblingCount: 1000,
      entries: Array.from({ length: 1000 }, (_, id) => ({
        kind: "leaf" as const,
        id,
        row: { value: id },
      })),
    }).ok,
  ).toBe(true);
  const writes = vi.spyOn(Map.prototype, "set");
  expect(validator.validateRequest(request).ok).toBe(true);
  expect(writes.mock.calls.length).toBeLessThanOrEqual(4);
});

it("new range validation does not recreate maps for every retained row", async () => {
  const { createResponseValidator } = await import("../validate-response");
  const { query } = await import("./fixtures/responses");
  const acceptedSession = { ...session, rootCount: 2000 };
  const validator = createResponseValidator<Row, Columns>(
    query,
    acceptedSession,
  );
  const request = { ...acceptedSession, route: [], start: 0, end: 1000 };
  expect(
    validator.acceptRange(request, {
      ...request,
      siblingCount: 2000,
      entries: Array.from({ length: 1000 }, (_, id) => ({
        kind: "leaf" as const,
        id,
        row: { value: id },
      })),
    }).ok,
  ).toBe(true);
  const next = { ...request, start: 1000, end: 1001 };
  const writes = vi.spyOn(Map.prototype, "set");
  expect(
    validator.acceptRange(next, {
      ...next,
      siblingCount: 2000,
      entries: [{ kind: "leaf", id: 1000, row: { value: 1000 } }],
    }).ok,
  ).toBe(true);
  expect(writes.mock.calls.length).toBeLessThanOrEqual(8);
});

it("keeps typed and signed-zero evidence distinct through overlap replacement and eviction", async () => {
  const { createResponseValidator } = await import("../validate-response");
  const { query } = await import("./fixtures/responses");
  const acceptedSession = { ...session, rootCount: 7 };
  const validator = createResponseValidator<Row, Columns>(
    query,
    acceptedSession,
  );
  const request = { ...acceptedSession, route: [], start: 0, end: 6 };
  const entries = [0, -0, "0", 1, "1", -1].map((id, value) => ({
    kind: "leaf" as const,
    id,
    row: { value },
  }));
  const full = { ...request, siblingCount: 7, entries };
  expect(validator.acceptRange(request, full).ok).toBe(true);
  expect(validator.acceptRange(request, full).ok).toBe(true);
  const overlap = { ...full, end: 3, entries: entries.slice(0, 3) };
  expect(validator.acceptRange(overlap, overlap).ok).toBe(true);
  validator.releaseRange([], 0, 6);
  const moved = { ...full, start: 6, end: 7, entries: [entries[0]!] };
  expect(validator.acceptRange(moved, moved)).toEqual({
    ok: false,
    error: { code: "consistency" },
  });
  validator.releaseRange([], 0, 3);
  expect(validator.acceptRange(moved, moved).ok).toBe(true);
  validator.dispose();
  expect(validator.retention()).toEqual({ nodes: 0, counts: 0, summaries: 0 });
});

it("plans a viewport by sibling spans rather than visiting every loaded row", async () => {
  const { model } = await ready(2);
  // At this fixture's block size1 there are2 demanded spans. Geometry lookup
  // has one bounded span result per block and no render-time provider work.
  const spans = vi.spyOn(SparseIndex.prototype, "spanAt");
  await model.demandViewport({ start: 0, end: 2 });
  expect(spans).toHaveBeenCalledTimes(2);
  model.dispose();
});

it("sibling spans stop at expanded child boundaries and preserve safe integer ranks", () => {
  const index = new SparseIndex(Number.MAX_SAFE_INTEGER - 3);
  index.resolveBatch(
    [{ id: "group", parent: null, ordinal: 1, childCount: 3 }],
    ["group"],
  );
  expect(index.spanAt(0)).toEqual({ parent: null, ordinal: 0, end: 2 });
  expect(index.spanAt(2)).toEqual({ parent: "group", ordinal: 0, end: 5 });
  expect(index.spanAt(5)).toEqual({
    parent: null,
    ordinal: 2,
    end: Number.MAX_SAFE_INTEGER,
  });
  expect(index.spanAt(Number.MAX_SAFE_INTEGER)).toBeUndefined();
});

it("keeps response preparation unpublished and releases its stage on disposal", async () => {
  vi.useFakeTimers();
  try {
    const { createDeferredProvider } = await import("./fixtures/provider");
    const { query } = await import("./fixtures/responses");
    const f = createDeferredProvider<Row, Columns>({
      ...capabilities,
      maxRangeSize: 1000,
    });
    const model = createRemoteModel(f.provider, { blockSize: 1000 });
    const pending = model.setQuery(query);
    f.opens[0]!.resolve({
      ok: true,
      value: {
        ...session,
        queryKey: f.opens[0]!.request.queryKey,
        rootCount: 1000,
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    const request = f.reads[0]!.request;
    f.reads[0]!.resolve({
      ok: true,
      value: {
        ...request,
        siblingCount: 1000,
        entries: Array.from({ length: 1000 }, (_, id) => ({
          kind: "leaf",
          id,
          row: { value: id },
        })),
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    const during = model.getSnapshot();
    const ingress = model.getDiagnostics().ingressBytes;
    model.dispose();
    await pending;
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(during.residentCount).toBe(0);
    expect(during.status.state).toBe("loading");
    expect(ingress).toBe(16 * 1024 * 1024);
    expect(model.getDiagnostics().ingressBytes).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("invalidated retention candidates release geometry preparation authority immediately", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const plan = retention.prepare({
    additions: [{ scope: 1, key: "metadata", kind: "external", value: null }],
  })!;
  plan.discard();
  const build = vi.spyOn(SparseIndex.prototype, "resolveBatch");
  expect(() => plan.index(1)).toThrow("Invalidated remote candidate");
  expect(build).not.toHaveBeenCalled();
});

it("drops cooperative retention candidates on a newer metadata transaction without publishing them", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const range = {
    ...session,
    route: [],
    start: 0,
    end: 2000,
    siblingCount: 2000,
    entries: Array.from({ length: 2000 }, (_, id) => ({
      kind: "leaf" as const,
      id,
      row: { value: id },
    })),
  };
  const steps = retention.prepareSteps({
    root: true,
    additions: [retention.responseRecord(1, range, true)],
  });
  expect(steps.next().done).toBe(false);
  expect(retention.cache.snapshot().payloadEntries).toBe(0);
  retention.dropGlobal("unrelated");
  expect(steps.next()).toEqual({ done: true, value: undefined });
  expect(retention.visible).toBe(0);
  expect(retention.cache.snapshot().payloadEntries).toBe(0);
});

it("rejects a response whose cooperative acceptance crosses the transport's monotonic deadline", async () => {
  vi.useFakeTimers();
  try {
    const { createDeferredProvider } = await import("./fixtures/provider");
    const { query } = await import("./fixtures/responses");
    const f = createDeferredProvider<Row, Columns>({
      ...capabilities,
      maxRangeSize: 1000,
    });
    const model = createRemoteModel(f.provider, { blockSize: 1000 });
    const pending = model.setQuery(query);
    f.opens[0]!.resolve({
      ok: true,
      value: {
        ...session,
        queryKey: f.opens[0]!.request.queryKey,
        rootCount: 1000,
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(29999);
    const request = f.reads[0]!.request;
    f.reads[0]!.resolve({
      ok: true,
      value: {
        ...request,
        siblingCount: 1000,
        entries: Array.from({ length: 1000 }, (_, id) => ({
          kind: "leaf",
          id,
          row: { value: id },
        })),
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    await vi.runAllTimersAsync();
    await pending;
    expect(model.getSnapshot().residentCount).toBe(0);
    expect(model.getSnapshot().error?.code).toBe("timeout");
    expect(model.getDiagnostics().ingressBytes).toBe(0);
    model.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it("builds candidate sparse geometry cooperatively without mutating the accepted index", () => {
  const index = new SparseIndex(2000);
  const groups = Array.from({ length: 2000 }, (_, ordinal) => ({
    id: String(ordinal),
    parent: null,
    ordinal,
    childCount: 2,
  }));
  const steps = index.resolveBatchSteps(groups, ["0"]);
  expect(steps.next().done).toBe(false);
  expect(index.rowCount).toBe(2000);
  expect(index.allocatedNodes).toBe(1);
  steps.return();
  expect(index.rowCount).toBe(2000);
  expect(index.allocatedNodes).toBe(1);
  const accepted = index.resolveBatchSteps(groups, ["0"]);
  while (!accepted.next().done) {
    /* Bounded primitive work can be scheduled. */
  }
  expect(index.rowCount).toBe(2002);
  expect(index.at(1)).toEqual({ parent: "0", ordinal: 0 });
});

it("closes a suspended geometry builder when its candidate is superseded", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const route = [{ columnId: "value", key: 1 }];
  const range = {
    ...session,
    route: [],
    start: 0,
    end: 1,
    siblingCount: 1,
    entries: [
      {
        kind: "group" as const,
        id: remoteGroupId(route),
        route,
        label: "1",
        childCount: 2,
        aggregates: {},
      },
    ],
  };
  const plan = retention.prepare({
    root: true,
    additions: [retention.responseRecord(1, range, true)],
  })!;
  const steps = plan.indexSteps(1);
  expect(steps.next().done).toBe(false);
  retention.dropGlobal("unrelated");
  expect(steps.next()).toEqual({ done: true, value: undefined });
  expect(plan.commit()).toBe(false);
  expect(retention.visible).toBe(0);
});

it("rebases an owned response after metadata changes and an identical query during retention preparation", async () => {
  vi.useFakeTimers();
  try {
    const { createDeferredProvider } = await import("./fixtures/provider");
    const { query } = await import("./fixtures/responses");
    const { ModelRetention } = await import("../model-retention");
    const f = createDeferredProvider<Row, Columns>({
      ...capabilities,
      maxRangeSize: 1000,
    });
    const model = createRemoteModel(f.provider, { blockSize: 1000 });
    const pending = model.setQuery(query);
    f.opens[0]!.resolve({
      ok: true,
      value: {
        ...session,
        queryKey: f.opens[0]!.request.queryKey,
        rootCount: 1000,
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    let preparing = false;
    const sort = vi.spyOn(Uint32Array.prototype, "sort");
    const original = ModelRetention.prototype.prepareSteps;
    vi.spyOn(ModelRetention.prototype, "prepareSteps").mockImplementation(
      function (this: InstanceType<typeof ModelRetention>, input) {
        if (input.additions?.some((record) => record.kind === "payload"))
          preparing = true;
        return original.call(this, input);
      },
    );
    const request = f.reads[0]!.request;
    f.reads[0]!.resolve({
      ok: true,
      value: {
        ...request,
        siblingCount: 1000,
        entries: Array.from({ length: 1000 }, (_, id) => ({
          kind: "leaf",
          id,
          row: { value: id },
        })),
      },
    });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    for (let i = 0; i < 100 && !preparing; i++)
      await vi.advanceTimersToNextTimerAsync();
    const during = model.getSnapshot();
    // The incoming block already owns its sorted offsets, but no evidence
    // is visible until the rebased admission commits.
    expect(preparing).toBe(true);
    expect(sort).toHaveBeenCalledTimes(1);
    expect(model.getDiagnostics().evidenceNodes).toBe(0);
    const off = model.subscribe(() => {});
    await model.setQuery(query);
    off();
    await vi.runAllTimersAsync();
    await pending;
    expect(during.residentCount).toBe(0);
    expect(model.getSnapshot().residentCount).toBe(1000);
    expect(sort).toHaveBeenCalledTimes(1);
    expect(model.getDiagnostics().evidenceNodes).toBe(1000);
    expect(model.getSnapshot().status.state).toBe("ready");
    expect(f.reads).toHaveLength(1);
    expect(model.getDiagnostics().ingressBytes).toBe(0);
    model.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it("reuses accepted geometry when viewport changes only payload protection", async () => {
  const { model } = await ready(2);
  await model.demandViewport({ start: 0, end: 2 });
  const before = model.getSnapshot();
  const builds = vi.spyOn(SparseIndex.prototype, "resolveBatch");
  await model.demandViewport({ start: 1, end: 2 });
  expect(builds).not.toHaveBeenCalled();
  expect(model.getSnapshot().residentCount).toBe(2);
  expect(before.readSlot(0)).toEqual(model.getSnapshot().readSlot(0));
  model.dispose();
});

it("discards completed retention when session ownership guard throws before the next continuation", async () => {
  const { ModelRetention } = await import("../model-retention");
  const { query } = await import("./fixtures/responses");
  let expired = false;
  let discard: ReturnType<typeof vi.fn> | undefined;
  const original = ModelRetention.prototype.prepareSteps;
  vi.spyOn(ModelRetention.prototype, "prepareSteps").mockImplementation(
    function* (this: InstanceType<typeof ModelRetention>, input) {
      const plan = yield* original.call(this, input);
      if (
        plan &&
        input.additions?.some((record) => record.kind === "payload")
      ) {
        discard = vi.spyOn(plan, "discard");
        expired = true;
      }
      return plan;
    },
  );
  const model = createRemoteModel<Row, Columns>(
    {
      capabilities,
      async open(_q, queryKey) {
        return {
          ok: true,
          value: { ...session, queryKey, rootCount: 1, expiresAt: 100 },
        };
      },
      async read(request) {
        return {
          ok: true,
          value: {
            ...request,
            siblingCount: 1,
            entries: [{ kind: "leaf", id: 0, row: { value: 0 } }],
          },
        };
      },
      async summary() {
        return { ok: false, error: { code: "unsupported-query" } };
      },
      async release() {},
    },
    {
      now: () => {
        if (expired) throw new Error("clock");
        return 0;
      },
    },
  );
  await model.setQuery(query);
  expect(discard).toHaveBeenCalled();
  expect(model.getDiagnostics()).toMatchObject({
    payloadEntries: 0,
    ingressBytes: 0,
  });
  model.dispose();
});

it("starts the atomic response commit in a fresh task after preparation", async () => {
  vi.useFakeTimers();
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  const { ModelRetention } = await import("../model-retention");
  const original = ModelRetention.prototype.prepareSteps;
  const commits = vi.fn();
  vi.spyOn(ModelRetention.prototype, "prepareSteps").mockImplementation(
    function* (this: InstanceType<typeof ModelRetention>, input) {
      const plan = yield* original.call(this, input);
      if (
        plan &&
        input.additions?.some((record) => record.kind === "payload")
      ) {
        const commit = plan.commit;
        plan.commit = () => {
          commits();
          return commit();
        };
      }
      return plan;
    },
  );
  try {
    const pending = ready();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(commits).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    const { model } = await pending;
    expect(commits).toHaveBeenCalledTimes(1);
    model.dispose();
  } finally {
    now.mockRestore();
    vi.useRealTimers();
  }
});

it("checks metadata admission epochs without scanning resident diagnostics", async () => {
  const { ModelRetention } = await import("../model-retention");
  const retention = new ModelRetention<Row>({});
  retention.begin(1);
  const before = retention.cache.snapshot().epoch;
  const snapshot = vi.spyOn(retention.cache, "snapshot");
  const input = {
    additions: [
      {
        scope: -1,
        key: "request",
        kind: "external" as const,
        value: undefined,
      },
    ],
  };
  expect(retention.prepare(input)?.commit()).toBe(true);
  expect(
    retention.prepare({ ...input, expectedEpoch: before }),
  ).toBeUndefined();
  expect(retention.capacity).toBe("stale-plan");
  expect(snapshot).not.toHaveBeenCalled();
});
