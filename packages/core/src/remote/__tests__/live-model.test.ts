import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import type {
  PretableRemoteModelOptions,
  PretableRemoteModelSnapshot,
} from "../model-types";
import { remoteGroupId } from "../query";
import type {
  PretableRemoteAggregateValue,
  PretableRemoteExportAdapter,
  PretableRemoteLiveRequest,
  PretableRemoteNotice,
  PretableRemoteProvider,
  PretableRemoteResult,
  PretableRemoteWatchRequest,
} from "../types";
import {
  europe,
  north,
  materializeOrders,
  orderCapabilities,
  orderQuery,
  proveOrders,
  type Order,
  type OrderColumns,
  type Version,
} from "./fixtures/live-orders";
import {
  capabilities,
  query,
  type Row,
  type Columns,
} from "./fixtures/responses";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const tick = (ms = 10) => vi.advanceTimersByTimeAsync(ms);
function hold() {
  let done!: () => void;
  const promise = new Promise<void>((resolve) => {
    done = resolve;
  });
  return { done, promise };
}
function stream() {
  const watches: PretableRemoteWatchRequest[] = [];
  let send!: (
    value: PretableRemoteResult<PretableRemoteNotice> | undefined,
  ) => void;
  return {
    watches,
    async *watch(request: PretableRemoteWatchRequest) {
      watches.push(request);
      const close = () => send(undefined);
      request.signal.addEventListener("abort", close, { once: true });
      while (!request.signal.aborted) {
        const result = await new Promise<Parameters<typeof send>[0]>(
          (resolve) => {
            send = resolve;
          },
        );
        if (!result) return;
        yield result;
      }
    },
    async change(previous = "A", cursor = "B") {
      send({ ok: true, value: { kind: "changed", previous, cursor } });
      await tick(0);
    },
    async checkpoint(cursor = "A") {
      send({ ok: true, value: { kind: "caught-up", cursor } });
      await tick(0);
    },
  };
}
const exportAdapter: PretableRemoteExportAdapter = {
  async create({ session }) {
    return {
      ok: true,
      value: {
        jobId: "job",
        createdAt: 1,
        queryKey: session.queryKey,
        resultToken: session.resultToken,
        state: "queued",
      },
    };
  },
  status: vi.fn(),
  cancel: vi.fn(),
  download: vi.fn(),
};
const exportOptions = {
  columns: ["amount"],
  registryVersion: "1",
  idempotencyKey: "test",
};
function orders(
  options: PretableRemoteModelOptions = {},
  capability: "plain" | "watch" | "live" = "live",
  summaries = orderCapabilities.summaries,
) {
  const feed = stream();
  const pull = vi.fn(
    async (request: PretableRemoteLiveRequest<OrderColumns>) => ({
      ok: true as const,
      value: proveOrders(request),
    }),
  );
  const watched = materializeOrders("A").watched;
  const open = vi.fn(async () => ({ ok: true as const, value: watched }));
  const release = vi.fn(async () => {});
  const provider: PretableRemoteProvider<Order, OrderColumns> = {
    capabilities: { ...orderCapabilities, summaries },
    open: vi.fn(async () => ({ ok: true as const, value: watched })),
    notifications:
      capability === "plain" ? undefined : { open, watch: feed.watch },
    liveValues: capability === "live" ? { pull } : undefined,
    async read(request) {
      return {
        ok: true,
        value: materializeOrders(request.resultToken as Version).read(request),
      };
    },
    async summary(session, scope) {
      return {
        ok: true,
        value: materializeOrders(session.resultToken as Version).summary(scope),
      };
    },
    release,
  };
  const model = createRemoteModel(provider, {
    notifications: true,
    liveValues: true,
    exportAdapter,
    ...options,
  });
  async function start() {
    const pending = model.setQuery(orderQuery);
    await tick();
    await pending;
    if (feed.watches.length) await feed.checkpoint();
  }
  return { model, provider, open, release, pull, start, ...feed };
}
it.each([
  [false, false, "live", false],
  [true, false, "live", true],
  [false, true, "live", false],
  [true, true, "plain", false],
  [true, true, "watch", true],
  [true, true, "live", true],
] as const)(
  "notifications %s, live %s, capability %s",
  async (notifications, liveValues, capability, watched) => {
    const { model, start, open, provider, watches, change, pull } = orders(
      { notifications, liveValues },
      capability,
    );
    await start();
    expect(model.getStatus().state).toBe("ready");
    expect(open).toHaveBeenCalledTimes(Number(watched));
    expect(provider.open).toHaveBeenCalledTimes(Number(!watched));
    expect(watches).toHaveLength(Number(watched));
    const enabled = watched && liveValues && capability === "live";
    expect(model.liveValues?.getSnapshot().available).toBe(
      liveValues ? enabled : undefined,
    );
    if (watched) await change();
    await tick(100);
    expect(pull).toHaveBeenCalledTimes(Number(enabled));
    model.dispose();
  },
);
function frame(snapshot: PretableRemoteModelSnapshot<Order>) {
  if (snapshot.status.state !== "ready") return;
  const amount = (entry?: PretableRemoteAggregateValue) =>
    entry?.state === "ready" && entry.value;
  const sum = (scope: "filtered" | "all") => {
    const result = snapshot.getSummary(scope);
    return result.state === "ready" && amount(result.summary.values.sum);
  };
  const values = [...snapshot.loadedEntries()].map(({ node }) =>
    node.kind === "group" ? amount(node.aggregates.sum) : node.row.amount,
  );
  return [
    snapshot.status.session.resultToken,
    ...values,
    sum("filtered"),
    sum("all"),
  ];
}
it("publishes each complete version once prepared by both roots, including totals-only C and pinned B exports", async () => {
  const { model, start, checkpoint, change, pull, watches, release } = orders();
  await start();
  for (const route of [europe, north]) {
    model.setExpanded(remoteGroupId(route), true);
    const load = model.demandViewport({ start: 0, end: 6 });
    await tick(20);
    await load;
  }
  for (const scope of ["filtered", "all"] as const) {
    const load = model.requestSummary(scope);
    await tick();
    await load;
  }
  const a = model.getSnapshot();
  const frames = [frame(a)];
  const expectedA = ["A", 45, 30, 10, 20, 15, 30, 75, 115];
  const expectedB = ["B", 50, 35, 10, 25, 15, 30, 80, 120];
  const expectedC = ["C", 50, 35, 10, 25, 15, 30, 80, 125];
  expect(frames[0]).toEqual(expectedA);
  const gate = hold();
  const commit = vi.fn();
  const views = (["filtered", "all"] as const).map((scope) => {
    const view = model.registerView!({
      async prepare() {
        if (scope === "all") await gate.promise;
        return { ready: () => true, commit, cancel: vi.fn() };
      },
      revoke: vi.fn(),
    });
    view.setSummaryScopes([scope]);
    return view;
  });
  model.subscribe(() => frames.push(frame(model.getSnapshot())));
  await change();
  await tick(50);
  expect(pull).toHaveBeenCalledTimes(1);
  expect(model.getSnapshot()).toBe(a);
  expect(commit).not.toHaveBeenCalled();
  await change("B", "C");
  gate.done();
  await tick(50);
  const b = model.getSnapshot();
  expect(frame(b)).toEqual(expectedB);
  expect(frame(a)).toEqual(expectedA);
  expect(b.continuityId).toBeDefined();
  expect(b.continuityId).toBe(a.continuityId);
  expect(commit).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledWith(
    expect.objectContaining({ resultToken: "A" }),
  );
  expect(watches.map((w) => w.after.cursor)).toEqual(["A", "B"]);
  expect(model.liveValues?.getSnapshot().pending).toBe(true);
  await model.exportJob!.start(exportOptions);
  await checkpoint("B");
  expect(model.getNotificationStatus()).toBe("updates-reconnecting");
  await tick(1000);
  await change("B", "C");
  await checkpoint("C");
  views[0]!.presented(b.generation);
  await tick(100);
  expect(pull).toHaveBeenCalledTimes(1);
  views[1]!.presented(b.generation);
  await tick(100);
  expect(frame(model.getSnapshot())).toEqual(expectedC);
  expect(model.exportJob!.getSnapshot().request?.session.resultToken).toBe("B");
  for (const seen of frames)
    expect([expectedA, expectedB, expectedC]).toContainEqual(seen);
  views.forEach((v) => v.dispose());
  model.dispose();
});
it.each([false, true])(
  "retries changed coverage once, second change %s",
  async (twice) => {
    const { model, start, pull, change, release } = orders();
    await start();
    const initial = model.registerView!();
    initial.setSummaryScopes(["filtered"]);
    const first = hold(),
      second = hold();
    for (const gate of [first, second])
      pull.mockImplementationOnce(async (request) => {
        await gate.promise;
        return { ok: true, value: proveOrders(request) };
      });
    await change();
    await tick(20);
    expect(pull).toHaveBeenCalledTimes(1);
    const extra = model.registerView!();
    extra.setSummaryScopes(["all"]);
    first.done();
    await tick(979);
    expect(pull).toHaveBeenCalledTimes(1);
    await tick(20);
    expect(pull.mock.calls.map(([r]) => r.scopes)).toEqual([
      ["filtered"],
      ["filtered", "all"],
    ]);
    if (twice) extra.dispose();
    second.done();
    await tick(2000);
    expect(pull).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledWith(
      expect.objectContaining({ resultToken: "B" }),
    );
    expect(model.getStatus()).toMatchObject({
      session: { resultToken: twice ? "A" : "B" },
    });
    expect(model.liveValues?.getSnapshot().recovery).toBe(
      twice ? "unavailable" : undefined,
    );
    model.dispose();
  },
);
it("keeps pause and the physical clock through Refresh, resetting continuity", async () => {
  const { model, start, pull, change, checkpoint } = orders();
  const gate = hold();
  pull.mockImplementationOnce(async (request) => {
    await gate.promise;
    return { ok: true, value: proveOrders(request) };
  });
  await start();
  const a = model.getSnapshot();
  await change();
  await tick(20);
  expect(pull).toHaveBeenCalledTimes(1);
  model.liveValues!.pause();
  gate.done();
  const refresh = model.refresh();
  await tick(50);
  await refresh;
  expect(model.liveValues!.getSnapshot().paused).toBe(true);
  expect(model.getSnapshot().continuityId).not.toBe(a.continuityId);
  await checkpoint();
  await change("A", "C");
  model.liveValues!.resume();
  await tick(929);
  expect(pull).toHaveBeenCalledTimes(1);
  await tick(30);
  expect(pull).toHaveBeenCalledTimes(2);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "C" } });
  model.dispose();
});
it.each(["session", "range"] as const)(
  "cancels staging and purges on %s denial before a late success",
  async (scope) => {
    const { model, provider, start, change, pull, release } = orders();
    await start();
    const gate = hold();
    pull.mockImplementationOnce(async (request) => {
      await gate.promise;
      return { ok: true, value: proveOrders(request) };
    });
    await change();
    await tick(10);
    expect(pull).toHaveBeenCalledTimes(1);
    provider.read = async () => ({
      ok: false,
      error: { code: "unauthorized", scope },
    });
    model.setExpanded(remoteGroupId(europe), true);
    await model.demandViewport({ start: 0, end: 4 });
    gate.done();
    await tick(100);
    expect(release).toHaveBeenCalledWith(
      expect.objectContaining({ resultToken: "B" }),
    );
    expect(model.getSnapshot().residentCount).toBe(scope === "range" ? 2 : 0);
    expect(model.getSnapshot().error).toMatchObject({
      code: "unauthorized",
      scope,
    });
    if (scope === "range")
      expect(model.liveValues?.getSnapshot().recovery).toBe("unavailable");
    model.dispose();
  },
);
it("rejects a successor expiring while a view prepares and releases it", async () => {
  let now = 10;
  const { model, start, change, pull, release } = orders({ now: () => now });
  await start();
  pull.mockImplementationOnce(async (request) => {
    const proof = proveOrders(request);
    if (proof.kind !== "verified") throw Error();
    return {
      ok: true,
      value: {
        ...proof,
        session: { ...proof.session, expiresAt: 20 },
        ranges: proof.ranges.map((entry) =>
          entry.kind === "replace"
            ? { ...entry, range: { ...entry.range, expiresAt: 20 } }
            : entry,
        ),
      },
    };
  });
  const prepare = vi.fn(async () => {
    now = 20;
    return { ready: () => true, commit: vi.fn(), cancel: vi.fn() };
  });
  model.registerView!({ prepare, revoke: vi.fn() });
  await change();
  await tick(100);
  expect(prepare).toHaveBeenCalled();
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "A" } });
  expect(model.liveValues?.getSnapshot().recovery).toBe("unavailable");
  expect(release).toHaveBeenCalledWith(
    expect.objectContaining({ resultToken: "B" }),
  );
  model.dispose();
});
it("revokes an unpresented A at the original deadline", async () => {
  const { model, start, change } = orders();
  await start();
  const previous = model.getSnapshot().generation;
  const revoke = vi.fn();
  model.registerView!({
    prepare: async () => ({
      ready: () => true,
      commit: vi.fn(),
      cancel: vi.fn(),
    }),
    revoke,
  });
  await change();
  await tick(29_999);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  expect(revoke).not.toHaveBeenCalled();
  await tick(1);
  expect(revoke).toHaveBeenCalledWith(previous);
  expect(model.liveValues?.getSnapshot().recovery).toBe("unavailable");
  model.dispose();
});
it.each([true, false])(
  "replaces 100 of 5000 entries only with retirement space %s",
  async (fits) => {
    const feed = stream();
    const rootCount = 5100;
    const provider: PretableRemoteProvider<Row, Columns> = {
      capabilities,
      open: vi.fn(),
      notifications: {
        async open(_, queryKey) {
          return {
            ok: true,
            value: {
              queryKey,
              sessionId: "A",
              resultToken: "A",
              rootCount,
              changes: { streamId: "flat", cursor: "A" },
            },
          };
        },
        watch: feed.watch,
      },
      async read(request) {
        return {
          ok: true,
          value: {
            ...request,
            siblingCount: rootCount,
            entries: Array.from({ length: 100 }, (_, i) => ({
              kind: "leaf",
              id: request.start + i,
              row: { value: i },
            })),
          },
        };
      },
      summary: vi.fn(),
      release: vi.fn(async () => {}),
      liveValues: {
        async pull({ base, target, ranges }) {
          const session = {
            queryKey: base.queryKey,
            sessionId: "B",
            resultToken: "B",
            rootCount,
          };
          return {
            ok: true,
            value: {
              kind: "verified",
              stable: true,
              base,
              session: { ...session, changes: target },
              groups: [],
              summaries: [],
              ranges: ranges.map((range) =>
                range.start !== 0
                  ? { kind: "unchanged", ...range }
                  : {
                      kind: "replace",
                      range: {
                        ...range,
                        ...session,
                        siblingCount: rootCount,
                        entries: Array.from({ length: 100 }, (_, i) => ({
                          kind: "leaf",
                          id: i,
                          row: { value: -100 - i },
                        })),
                      },
                    },
              ),
            },
          };
        },
      },
    };
    const responseBytes = 256 * 1024;
    const model = createRemoteModel(provider, {
      liveValues: true,
      notifications: true,
      limits: {
        responseBytes,
        ingressBytes: fits ? 4 * responseBytes : 2 * responseBytes + 2048,
      },
    });
    const init = model.setQuery(query);
    await tick(200);
    await init;
    await feed.checkpoint();
    const load = model.demandViewport({ start: 0, end: 5000 });
    await tick(4000);
    await load;
    const a = model.getSnapshot();
    expect(a.residentCount).toBe(5000);
    const view = model.registerView!({
      prepare: async () => ({
        ready: () => true,
        commit: vi.fn(),
        cancel: vi.fn(),
      }),
      revoke: vi.fn(),
    });
    const other = model.registerView!({
      prepare: async () => ({
        ready: () => true,
        commit: vi.fn(),
        cancel: vi.fn(),
      }),
      revoke: vi.fn(),
    });
    const before = model.getDiagnostics();
    await feed.change();
    await tick(1000);
    const next = model.getSnapshot();
    expect(model.getStatus()).toMatchObject({
      session: { resultToken: fits ? "B" : "A" },
    });
    expect(next.residentCount).toBe(5000);
    if (fits) {
      expect(next.readSlot(0)).toMatchObject({
        node: { row: { value: -100 } },
      });
      expect(a.readSlot(0)).toMatchObject({ node: { row: { value: 0 } } });
      expect([...next.loadedEntries()][100]!.node).toBe(
        [...a.loadedEntries()][100]!.node,
      );
      expect(model.getDiagnostics().metadataBytes).toBeGreaterThan(
        before.metadataBytes + 5000 * 100,
      );
      expect(model.getDiagnostics().ingressBytes).toBeGreaterThan(
        before.ingressBytes + 100 * 64,
      );
      // The first B block remains reachable both in the staged frame and in
      // the live validator. Its retiring A predecessor owns the extra credit.
      const done = vi.fn();
      const more = model.demandViewport({ start: 5000, end: 5100 }).then(done);
      await tick(200);
      expect(model.readSlot(0)).toMatchObject({
        node: { row: { value: -100 } },
      });
      expect(model.readSlot(5000)?.kind).toBe("loading");
      expect(done).not.toHaveBeenCalled();
      other.presented(next.generation);
      await tick(100);
      expect(done).not.toHaveBeenCalled();
      view.dispose();
      await tick(500);
      await more;
      expect(done).toHaveBeenCalledOnce();
      expect(model.readSlot(5000)).toMatchObject({ node: { id: 5000 } });
      expect(model.getDiagnostics().payloadEntries).toBe(5000);
      expect(model.getDiagnostics().ingressBytes).toBe(before.ingressBytes);
    } else {
      expect(next).toBe(a);
      expect(model.liveValues?.getSnapshot().recovery).toBe("unavailable");
    }
    model.dispose();
  },
);

it("stages again after local navigation, without refetching or retaining one-shot summaries", async () => {
  const { model, pull, start, change } = orders();
  await start();
  const summary = model.requestSummary("all");
  await tick();
  await summary;
  const view = model.registerView!();
  view.setSummaryScopes(["filtered"]);
  const cancel = vi.fn();
  const prepare = vi.fn(async () => {
    if (!cancel.mock.calls.length)
      model.setExpanded(remoteGroupId(europe), true);
    await view.demandViewport({ start: 0, end: 1, focusIndex: 0 });
    return { ready: () => true, commit: vi.fn(), cancel };
  });
  model.registerView!({ prepare, revoke: vi.fn() });
  await change();
  await tick(100);
  expect(pull).toHaveBeenCalledTimes(1);
  expect(pull.mock.calls[0]![0].scopes).toEqual(["filtered"]);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(cancel).toHaveBeenCalledOnce();
  expect(model.getSnapshot().displayCount).toBe(4);
  expect(model.getSnapshot().getSummary("all").state).toBe("unavailable");
  expect(model.getSnapshot().getSummary("filtered")).toMatchObject({
    state: "ready",
    summary: { resultToken: "B" },
  });
  model.dispose();
});
it.each(["session", "range"] as const)(
  "a late %s denial for A cannot clear B or its shared viewport",
  async (scope) => {
    const { model, provider, start, change } = orders();
    const gate = hold();
    await start();
    await model.exportJob!.start(exportOptions);
    const successor = hold();
    const read = provider.read;
    const issued: string[] = [];
    provider.read = async (request, signal) => {
      issued.push(request.resultToken);
      if (request.resultToken === "A") {
        await gate.promise;
        return { ok: false, error: { code: "unauthorized", scope } };
      }
      await successor.promise;
      return read(request, signal);
    };
    const old = model.getSnapshot().generation;
    const revoke = vi.fn(() => model.exportJob!.getSnapshot().state);
    const first = model.registerView!({
      prepare: async () => ({
        ready: () => true,
        commit: vi.fn(),
        cancel: vi.fn(),
      }),
      revoke,
    });
    const second = model.registerView!();
    model.setExpanded(remoteGroupId(europe), true);
    const a = first.demandViewport({ start: 0, end: 4 });
    const b = second.demandViewport({ start: 0, end: 4 });
    await change();
    await tick(200);
    expect(issued).toEqual(["A", "B"]);
    await Promise.all([a, b]);
    expect(model.readSlot(1)?.kind).toBe("loading");
    successor.done();
    await tick(100);
    expect(model.getSnapshot().residentCount).toBe(4);
    gate.done();
    await tick(100);
    expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
    expect(model.getSnapshot().residentCount).toBe(4);
    if (scope === "session") {
      expect(revoke).toHaveBeenCalledWith(old);
      expect(revoke).toHaveReturnedWith("idle");
      expect(model.exportJob!.getSnapshot().state).toBe("idle");
    } else {
      expect(revoke).not.toHaveBeenCalled();
      expect(model.exportJob!.getSnapshot().request?.session.resultToken).toBe(
        "A",
      );
    }
    model.dispose();
  },
);
it("refuses structural movement and ignores later notices until Refresh", async () => {
  const { model, start, change, pull } = orders();
  await start();
  const a = model.getSnapshot();
  await change("A", "D");
  await tick(100);
  expect(model.liveValues?.getSnapshot().recovery).toBe("structural");
  await change("D", "C");
  await tick(2000);
  expect(pull).toHaveBeenCalledTimes(1);
  expect(model.getSnapshot()).toBe(a);
  model.dispose();
});
it("gives a cancelled pull's denial precedence over pause and clears the pinned export", async () => {
  const { model, start, change, provider } = orders();
  const gate = hold();
  await start();
  await model.exportJob!.start(exportOptions);
  provider.liveValues!.pull = async () => {
    await gate.promise;
    return { ok: false, error: { code: "unauthorized", scope: "range" } };
  };
  await change();
  await tick(10);
  model.liveValues!.pause();
  gate.done();
  await tick(100);
  expect(model.getStatus()).toMatchObject({
    state: "error",
    error: { code: "unauthorized", scope: "session" },
  });
  expect(model.getSnapshot().residentCount).toBe(0);
  expect(model.exportJob!.getSnapshot().state).toBe("idle");
  model.dispose();
});
it.each(["denial", "logout"])(
  "does not expose revoked A to cancellation hooks during %s",
  async (reason) => {
    const { model, start, change, provider } = orders();
    await start();
    await model.exportJob!.start(exportOptions);
    const seen: unknown[] = [];
    model.registerView!({
      prepare: async (_, signal) => {
        signal.addEventListener("abort", () =>
          seen.push([
            model.getSnapshot().residentCount,
            model.exportJob!.getSnapshot().state,
          ]),
        );
        return new Promise(() => {});
      },
      revoke: vi.fn(),
    });
    await change();
    await tick(50);
    if (reason === "logout") {
      await model.setQuery({ ...orderQuery, authScope: "" });
    } else {
      provider.read = async () => ({
        ok: false,
        error: { code: "unauthorized", scope: "session" },
      });
      model.setExpanded(remoteGroupId(europe), true);
      await model.demandViewport({ start: 0, end: 4 });
    }
    await tick(50);
    expect(seen).toEqual([[0, "idle"]]);
    model.dispose();
  },
);
it("cancels stalled view preparation when a new resident block needs fresh evidence", async () => {
  const { model, start, change, pull, release } = orders();
  await start();
  model.setExpanded(remoteGroupId(europe), true);
  let calls = 0;
  const cancelled = vi.fn();
  model.registerView!({
    async prepare(_, signal) {
      if (!calls++) {
        signal.addEventListener("abort", cancelled);
        return new Promise(() => {});
      }
      return { ready: () => true, commit: vi.fn(), cancel: vi.fn() };
    },
    revoke: vi.fn(),
  });
  await change();
  await tick(50);
  const pending = model.demandViewport({ start: 0, end: 4 });
  await tick(100);
  await pending;
  expect(cancelled).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledWith(
    expect.objectContaining({ resultToken: "B" }),
  );
  await tick(1000);
  expect(pull.mock.calls.map(([r]) => r.ranges.length)).toEqual([1, 2]);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  expect(model.readSlot(1)).toMatchObject({
    node: { aggregates: { sum: { value: 35 } } },
  });
  model.dispose();
});
it("retries when the only All view detaches while Filtered is stalled", async () => {
  const { model, start, change, pull } = orders();
  await start();
  let calls = 0;
  const filtered = model.registerView!({
    async prepare() {
      if (!calls++) return new Promise(() => {});
      return { ready: () => true, commit: vi.fn(), cancel: vi.fn() };
    },
    revoke: vi.fn(),
  });
  filtered.setSummaryScopes(["filtered"]);
  const all = model.registerView!();
  all.setSummaryScopes(["all"]);
  await change();
  await tick(100);
  all.dispose();
  await tick(1000);
  expect(pull.mock.calls.map(([r]) => r.scopes)).toEqual([
    ["filtered", "all"],
    ["filtered"],
  ]);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  model.dispose();
});
it("revalidates view ownership after the final expiry callback", async () => {
  let attach = false;
  const second = vi.fn();
  const { model, start, change, pull } = orders({
    now: () => {
      if (attach) {
        attach = false;
        model.registerView!({
          prepare: async () => ({
            ready: () => true,
            commit: second,
            cancel: vi.fn(),
          }),
          revoke: vi.fn(),
        });
      }
      return 10;
    },
  });
  await start();
  pull.mockImplementationOnce(async (request) => {
    const proof = proveOrders(request);
    if (proof.kind !== "verified") throw Error();
    return {
      ok: true,
      value: {
        ...proof,
        session: { ...proof.session, expiresAt: 20 },
        ranges: proof.ranges.map((entry) =>
          entry.kind === "replace"
            ? { ...entry, range: { ...entry.range, expiresAt: 20 } }
            : entry,
        ),
      },
    };
  });
  let first = true;
  model.registerView!({
    prepare: async () => ({
      ready: () => {
        if (first) {
          first = false;
          attach = true;
        }
        return true;
      },
      commit: vi.fn(),
      cancel: vi.fn(),
    }),
    revoke: vi.fn(),
  });
  await change();
  await tick(100);
  expect(second).toHaveBeenCalledOnce();
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  expect(model.liveValues!.getSnapshot().recovery).toBeUndefined();
  model.dispose();
});
it("retains certified aggregate evidence when an evicted parent is read again", async () => {
  const { model, start, change, pull } = orders({
    blockSize: 2,
    limits: { payloadEntries: 4 },
  });
  await start();
  for (const [index, route] of [europe, north].entries()) {
    model.setExpanded(remoteGroupId(route), true);
    const load = model.demandViewport({ start: index + 1, end: index + 3 });
    await tick(100);
    await load;
  }
  expect(model.readSlot(0)?.kind).toBe("unloaded");
  await change();
  await tick(100);
  expect(pull.mock.calls[0]![0].groups.map((g) => g.id)).toContain(
    remoteGroupId(europe),
  );
  expect(model.readSlot(3)).toMatchObject({ node: { row: { amount: 25 } } });
  const load = model.demandViewport({ start: 0, end: 1 });
  await tick(100);
  await load;
  expect(model.readSlot(0)).toMatchObject({
    node: { aggregates: { sum: { value: 50 } } },
  });
  model.dispose();
});

it("recaptures narrower summary authority before the first physical pull without spending the coverage retry", async () => {
  const { model, start, pull, change } = orders();
  await start();
  const view = model.registerView!();
  view.setSummaryScopes(["all"]);
  let first = true;
  model.subscribe(() => {
    if (!first || !model.liveValues!.getSnapshot().pending) return;
    first = false;
    queueMicrotask(() => view.setSummaryScopes(["filtered"]));
  });
  const gate = hold();
  pull.mockImplementationOnce(async (request) => {
    await gate.promise;
    return { ok: true, value: proveOrders(request) };
  });
  await change();
  await tick(10);
  expect(pull.mock.calls.map(([r]) => r.scopes)).toEqual([["filtered"]]);
  view.setSummaryScopes([]);
  gate.done();
  await tick(989);
  expect(pull).toHaveBeenCalledOnce();
  await tick(50);
  expect(pull.mock.calls.map(([r]) => r.scopes)).toEqual([["filtered"], []]);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  model.dispose();
});
it("reprojects a previously accepted viewport when a view expands during preparation", async () => {
  const { model, provider, start, pull, change } = orders();
  await start();
  const reads = vi.spyOn(provider, "read");
  let first = true;
  const displayed: string[] = [];
  const view = model.registerView!({
    async prepare(candidate) {
      return {
        ready() {
          if (first) {
            first = false;
            model.setExpanded(remoteGroupId(europe), true);
          }
          return true;
        },
        commit() {
          displayed.push(candidate.readSlot(1)!.kind);
        },
        cancel: vi.fn(),
      };
    },
    revoke: vi.fn(),
  });
  await view.demandViewport({ start: 0, end: 2, focusIndex: 1 });
  await change();
  await tick(100);
  expect(displayed).toEqual(["loading"]);
  expect(pull).toHaveBeenCalledOnce();
  expect(reads.mock.calls.map(([r]) => [r.resultToken, r.route])).toEqual([
    ["B", europe],
  ]);
  expect(model.readSlot(1)).toMatchObject({
    node: { aggregates: { sum: { value: 35 } } },
  });
  model.dispose();
});

it("coalesces reentrant Pause until every prepared frame has committed", async () => {
  const { model, start, change } = orders();
  await start();
  let second = false;
  const seen: unknown[] = [];
  model.subscribe(() => {
    const state = model.getStatus();
    if (state.state === "ready" && state.session.resultToken === "B")
      seen.push([second, model.liveValues!.getSnapshot().paused]);
  });
  for (const commit of [
    () => model.liveValues!.pause(),
    () => {
      second = true;
    },
  ])
    model.registerView!({
      prepare: async () => ({ ready: () => true, cancel: vi.fn(), commit }),
      revoke: vi.fn(),
    });
  await change();
  await tick(100);
  expect(seen).toEqual([[true, true]]);
  model.dispose();
});
it("drops a superseded miss requested reentrantly while every prepared block is pinned", async () => {
  const { model, provider, start, change } = orders({
    limits: { payloadEntries: 2 },
    blockSize: 2,
  });
  await start();
  model.setExpanded(remoteGroupId(europe), true);
  const reads = vi.spyOn(provider, "read");
  const done = vi.fn();
  const view = model.registerView!({
    prepare: async () => ({
      ready: () => true,
      cancel: vi.fn(),
      commit: () => {
        void model.demandViewport({ start: 1, end: 3 }).then(done);
      },
    }),
    revoke: vi.fn(),
  });
  await change();
  await tick(100);
  expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
  expect(reads).not.toHaveBeenCalled();
  await model.demandViewport({ start: 0, end: 1 });
  await tick(10);
  expect(done).toHaveBeenCalledOnce();
  view.presented(model.getSnapshot().generation);
  await tick(100);
  expect(reads).not.toHaveBeenCalled();
  expect(model.getDiagnostics().queued).toBe(0);
  model.dispose();
});
it("retains a response that only exceeds payload bytes while the prepared view is pinned", async () => {
  const { model, provider, start, change } = orders({
    limits: { payloadBytes: 300 },
    blockSize: 2,
    estimateResponseBytes: () => 100,
  });
  await start();
  model.setExpanded(remoteGroupId(europe), true);
  const reads = vi.spyOn(provider, "read");
  const view = model.registerView!({
    prepare: async () => ({
      ready: () => true,
      cancel: vi.fn(),
      commit: vi.fn(),
    }),
    revoke: vi.fn(),
  });
  await change();
  await tick(100);
  const demand = model.demandViewport({ start: 1, end: 3 });
  await tick(100);
  expect(model.readSlot(0)?.kind).toBe("loaded");
  expect(model.readSlot(1)?.kind).toBe("loading");
  view.presented(model.getSnapshot().generation);
  await tick(100);
  await demand;
  expect(model.readSlot(1)?.kind).toBe("loaded");
  expect(reads).toHaveBeenCalledOnce();
  model.dispose();
});

it("keeps the second miss when the first fills all unpinned space", async () => {
  const { model, provider, start, change } = orders({
    limits: { payloadEntries: 2 },
    blockSize: 1,
  });
  await start();
  model.setExpanded(remoteGroupId(europe), true);
  const reads = vi.spyOn(provider, "read");
  const view = model.registerView!({
    prepare: async () => ({
      ready: () => true,
      cancel: vi.fn(),
      commit: vi.fn(),
    }),
    revoke: vi.fn(),
  });
  await change();
  await tick(100);
  const demand = model.demandViewport({ start: 1, end: 3 });
  await tick(100);
  expect(model.readSlot(0)?.kind).toBe("loaded");
  expect(model.readSlot(1)?.kind).toBe("loaded");
  expect(model.readSlot(2)?.kind).toBe("loading");
  view.presented(model.getSnapshot().generation);
  await tick(100);
  await demand;
  expect(model.readSlot(1)?.kind).toBe("loaded");
  expect(model.readSlot(2)?.kind).toBe("loaded");
  expect(reads).toHaveBeenCalledTimes(2);
  model.dispose();
});
it("publishes logout immediately if access changes in the first frame commit", async () => {
  const { model, start, change } = orders();
  await start();
  let cleared = false;
  const seen: unknown[] = [];
  model.subscribe(() => {
    if (model.getSnapshot().residentCount === 0) cleared = true;
  });
  for (const commit of [
    () => {
      void model.setQuery({ ...orderQuery, authScope: "" });
      seen.push(cleared);
    },
    () => seen.push("obsolete"),
  ])
    model.registerView!({
      prepare: async () => ({ ready: () => true, cancel: vi.fn(), commit }),
      revoke: vi.fn(),
    });
  await change();
  await tick(100);
  expect(seen).toEqual([true]);
  model.dispose();
});

it.each(["refresh", "logout"] as const)(
  "charges all unchanged payloads displaced by %s until the stalled view releases",
  async (reason) => {
    const feed = stream();
    const rootCount = 4;
    let opens = 0;
    const provider: PretableRemoteProvider<Row, Columns> = {
      capabilities,
      open: vi.fn(),
      summary: vi.fn(),
      release: vi.fn(async () => {}),
      notifications: {
        async open(_, queryKey) {
          const version = opens++ ? "C" : "A";
          return {
            ok: true,
            value: {
              queryKey,
              rootCount,
              sessionId: version,
              resultToken: version,
              changes: { streamId: "flat", cursor: version },
            },
          };
        },
        watch: feed.watch,
      },
      async read(request) {
        return {
          ok: true,
          value: {
            ...request,
            siblingCount: rootCount,
            entries: Array.from({ length: rootCount }, (_, id) => ({
              kind: "leaf",
              id,
              row: { value: id },
            })),
          },
        };
      },
      liveValues: {
        async pull({ base, target, ranges }) {
          return {
            ok: true,
            value: {
              kind: "verified",
              base,
              session: {
                ...base,
                sessionId: "B",
                resultToken: "B",
                changes: target,
              },
              stable: true,
              groups: [],
              summaries: [],
              ranges: ranges.map((range) => ({ kind: "unchanged", ...range })),
            },
          };
        },
      },
    };
    const model = createRemoteModel(provider, {
      notifications: true,
      liveValues: true,
      limits: { payloadEntries: rootCount },
    });
    const initial = model.setQuery(query);
    await tick(50);
    await initial;
    await feed.checkpoint();
    const revoke = vi.fn();
    const view = model.registerView!({
      deferRevocationRelease: true,
      prepare: async () => ({
        ready: () => true,
        commit: vi.fn(),
        cancel: vi.fn(),
      }),
      revoke,
    });
    await feed.change();
    await tick(100);
    const b = model.getSnapshot().generation;
    expect(model.getStatus()).toMatchObject({ session: { resultToken: "B" } });
    const before = model.getDiagnostics();
    const replacement =
      reason === "refresh"
        ? model.refresh()
        : model.setQuery({ ...query, authScope: "" });
    await tick(100);
    await replacement;
    expect(revoke).toHaveBeenCalledOnce();
    const held = model.getDiagnostics();
    if (reason === "refresh") {
      expect(model.getStatus()).toMatchObject({
        state: "ready",
        session: { resultToken: "C" },
      });
      expect(held.payloadEntries).toBe(rootCount);
      expect(held.ingressBytes).toBe(before.ingressBytes + before.payloadBytes);
      view.dispose();
    } else {
      expect(model.readSlot(0)).toBeUndefined();
      expect(held.scopes).toBe(0);
      expect(held.ingressBytes + held.payloadBytes).toBe(before.payloadBytes);
      view.presented(b);
    }
    await tick(10);
    expect(model.getDiagnostics().ingressBytes).toBe(
      reason === "refresh" ? before.ingressBytes : 0,
    );
    expect(model.getDiagnostics().payloadEntries).toBe(
      reason === "refresh" ? rootCount : 0,
    );
    model.dispose();
  },
);

it.each([true, false])(
  "omits unavailable All from live requests and coverage changes (Filtered requested %s)",
  async (filtered) => {
    const { model, start, provider, change } = orders({}, "live", {
      filtered: "same-version",
      all: "unavailable",
    });
    const view = model.registerView!();
    const supported = filtered ? (["filtered"] as const) : [];
    view.setSummaryScopes(["all", ...supported]);
    const gate = hold();
    const scopes: unknown[] = [];
    provider.liveValues!.pull = async (request) => {
      scopes.push(request.scopes);
      if (request.scopes.includes("all"))
        return { ok: false, error: { code: "unauthorized", scope: "session" } };
      await gate.promise;
      return { ok: true, value: proveOrders(request) };
    };
    await start();
    await change();
    await tick(50);
    view.setSummaryScopes(supported);
    gate.done();
    await tick(1200);
    expect(scopes).toEqual([supported]);
    expect(model.getStatus()).toMatchObject({
      state: "ready",
      session: { resultToken: "B" },
    });
    expect(model.getSnapshot().getSummary("all").state).toBe("unavailable");
    if (filtered)
      expect(model.getSnapshot().getSummary("filtered")).toMatchObject({
        state: "ready",
        summary: { resultToken: "B" },
      });
    model.dispose();
  },
);
