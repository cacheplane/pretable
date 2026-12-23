import { remoteGroupId } from "../query";
import { createViewportReads } from "../viewport-reads";
import { createViewportOwners } from "../viewport-owners";
import { afterEach, expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import { ModelRetention } from "../model-retention";
import { createDeferredProvider } from "./fixtures/provider";
import {
  capabilities,
  query,
  session,
  summary,
  type Columns,
  type Row,
} from "./fixtures/responses";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const tick = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

async function ready(input = query) {
  const f = createDeferredProvider<Row, Columns>(capabilities);
  const model = createRemoteModel(f.provider, {
    blockSize: 1,
    liveValues: true,
    limits: { responseBytes: 8192, ingressBytes: 40960 },
  });
  const start = model.setQuery(input);
  f.opens[0]!.resolve({
    ok: true,
    value: {
      ...session,
      queryKey: f.opens[0]!.request.queryKey,
      rootCount: 5000,
    },
  });
  await tick();
  function fill(i: number) {
    const read = f.reads[i]!;
    const { start } = read.request;
    read.resolve({
      ok: true,
      value: {
        ...read.request,
        siblingCount: 5000,
        entries: [{ kind: "leaf", id: start, row: { value: start } }],
      },
    });
  }
  fill(0);
  await start;
  return {
    ...f,
    model,
    fill,
    starts: () => f.reads.slice(1).map((r) => r.request.start),
  };
}

it("settles disjoint headless and view waiters independently, sharing overlapping reads until last detach", async () => {
  const f = await ready();
  const a = f.model.registerView!(),
    b = f.model.registerView!();
  const root = f.model.demandViewport({ start: 1, end: 2 });
  const one = a.demandViewport({ start: 2, end: 4 });
  const again = a.demandViewport({ start: 2, end: 4 });
  const done = vi.fn();
  const two = b.demandViewport({ start: 3, end: 4 }).then(done);
  expect(f.starts()).toEqual([1, 2, 3]);
  f.fill(1);
  await root;
  a.dispose();
  await Promise.all([one, again]);
  expect(f.reads[2]!.signal.aborted).toBe(true);
  expect(f.reads[3]!.signal.aborted).toBe(false);
  expect(done).not.toHaveBeenCalled();
  f.fill(3);
  await two;
  expect(f.model.readSlot(3)?.kind).toBe("loaded");
  b.dispose();
  f.model.dispose();
  f.fill(2);
  await tick();
  expect(f.model.getDiagnostics().metadataBytes).toBe(0);
});

it("bounds and releases owner records and repeatedly shared waiters", async () => {
  const f = await ready();
  const baseline = f.model.getDiagnostics().metadataBytes;
  const owners = Array.from({ length: 256 }, () => f.model.registerView!());
  expect(f.model.getDiagnostics().metadataBytes).toBeGreaterThan(baseline);
  expect(() => f.model.registerView!()).toThrow(RangeError);
  for (const owner of owners) owner.dispose();
  expect(f.model.getDiagnostics().metadataBytes).toBe(baseline);
  const owner = f.model.registerView!();
  const demand = () => owner.demandViewport({ start: 1, end: 2 });
  const first = demand();
  const charged = f.model.getDiagnostics().metadataBytes;
  const work = Array.from({ length: 1000 }, demand);
  expect(f.model.getDiagnostics().metadataBytes).toBe(charged);
  owner.dispose();
  await Promise.all([first, ...work]);
  f.fill(1);
  await tick();
  expect(f.model.getDiagnostics().metadataBytes).toBe(baseline);
  f.model.dispose();
});

it("refuses only the 65th distinct key, retains prior demand and retries only its owner", async () => {
  const f = await ready();
  vi.useFakeTimers();
  const a = f.model.registerView!(),
    b = f.model.registerView!();
  const first = a.demandViewport({ start: 1, end: 64 });
  const old = b.demandViewport({ start: 64, end: 65, focusIndex: 64 });
  const notify = vi.fn();
  f.model.subscribe(notify);
  await b.demandViewport({ start: 64, end: 66, focusIndex: 65 });
  expect(notify).toHaveBeenCalled();
  expect(b.capacity).toBe("minimum-visible-too-large");
  expect(a.capacity).toBeUndefined();
  expect(f.model.getSnapshot().capacity).toBeUndefined();
  expect(f.starts()).toEqual([64]);
  expect(f.reads[1]!.signal.aborted).toBe(false);
  a.dispose();
  await first;
  const retry = b.retry();
  expect(b.capacity).toBeUndefined();
  expect(f.starts()).toEqual([64, 65]);
  b.dispose();
  await Promise.all([old, retry]);
  f.model.dispose();
});

it.each([4, 5, 50, 64, 65])(
  "shares one bounded dispatch slice for %i blocks",
  async (count) => {
    const f = await ready();
    vi.useFakeTimers();
    const a = f.model.registerView!(),
      b = f.model.registerView!();
    const viewport = { start: 1, end: count + 1, focusIndex: count };
    const first = a.demandViewport(viewport);
    const same = b.demandViewport(viewport);
    expect(f.starts()).toEqual(
      count === 65 ? [] : count === 4 ? [4, 1, 2, 3] : [count],
    );
    if (count > 4 && count <= 64) {
      await vi.advanceTimersToNextTimerAsync();
      const { active, queued } = f.model.getDiagnostics();
      expect(active + queued).toBe(5);
      await vi.advanceTimersByTimeAsync(100);
      const state = f.model.getDiagnostics();
      expect(state.active + state.queued).toBe(count);
      expect(state.active).toBeLessThanOrEqual(4);
    }
    f.model.dispose();
    await Promise.all([first, same]);
  },
);

it("drops every owner's accepted and queued intent on manual refresh", async () => {
  const f = await ready();
  const a = f.model.registerView!(),
    b = f.model.registerView!();
  const old = a.demandViewport({ start: 1, end: 2 });
  const refresh = f.model.refresh();
  await old;
  await b.demandViewport({ start: 2, end: 3 });
  const next = f.model.refresh();
  f.opens.at(-1)!.resolve({
    ok: true,
    value: {
      ...session,
      queryKey: f.opens.at(-1)!.request.queryKey,
      rootCount: 5000,
    },
  });
  await tick();
  f.fill(2);
  await Promise.all([refresh, next]);
  expect(f.starts()).toEqual([1, 0]);
  f.model.dispose();
});

// Simulate the model's atomic rotation without a transport or a second scheduler.
async function registry() {
  const { model } = await ready();
  let snapshot = model.getSnapshot();
  const retention = new ModelRetention<Row>({});
  const starts: { generation: number; start: number; finish(): void }[] = [];
  const publish = vi.fn();
  const owners = createViewportOwners<Row>({
    retention,
    snapshot: () => snapshot,
    blockSize: 100,
    publish,
    read: (block) =>
      new Promise<void>((finish) =>
        starts.push({
          generation: snapshot.generation,
          start: block.start,
          finish,
        }),
      ),
    apply: (plan) => plan?.commit() ?? false,
    prioritize: () => {},
    cancel: () => {},
    retry: async (run) => run(),
  });
  const candidate = { ...snapshot, generation: snapshot.generation + 1 };
  model.dispose();
  return {
    owners,
    retention,
    publish,
    starts,
    candidate,
    defer() {
      snapshot = { ...snapshot, status: { state: "loading" } };
    },
    swap() {
      const transfer = owners.prepareTransfer();
      owners.retire();
      snapshot = candidate;
      transfer.install();
      owners.replay();
    },
  };
}

it("retires staged A work and fences delayed timer and completion against the same key on B", async () => {
  const f = await registry();
  vi.useFakeTimers();
  const timers = vi.spyOn(globalThis, "setTimeout");
  const view = f.owners.registerView();
  const all = { start: 0, end: 5000 };
  const first = view.demandViewport(all);
  const same = view.demandViewport(all);
  const focused = view.demandViewport({ ...all, focusIndex: 4999 });
  const late = timers.mock.calls[0]![0] as () => void;
  expect(f.starts.map((r) => r.start)).toEqual([4900]);
  f.swap();
  await Promise.all([first, same, focused]);
  expect(f.starts.map((r) => r.start)).toEqual([4900, 4900]);
  f.publish.mockClear();
  late();
  f.starts[0]!.finish();
  await tick();
  expect(f.starts).toHaveLength(2);
  expect(f.publish).not.toHaveBeenCalled();
  expect(f.owners.pending.size).toBe(50);
  await vi.advanceTimersByTimeAsync(100);
  expect(
    f.starts.filter((r) => r.generation === f.candidate.generation),
  ).toHaveLength(50);
  f.owners.dispose();
});

it("unions explicit scopes and waits for acknowledged presentation, detach or targeted revocation", async () => {
  const { owners, candidate } = await registry();
  const frame = () => ({ ready: () => true, commit: vi.fn(), cancel: vi.fn() });
  const prepared = frame(),
    revoke = vi.fn();
  const headless = owners.registerView();
  headless.setSummaryScopes(["filtered"]);
  const a = owners.registerView({
    prepare: async () => prepared,
    revoke: vi.fn(),
  });
  const b = owners.registerView({ prepare: async () => frame(), revoke });
  b.setSummaryScopes(["filtered", "all"]);
  expect(owners.summaryScopes()).toEqual(new Set(["filtered", "all"]));
  const staged = await owners.prepare(candidate, new AbortController().signal);
  expect(staged.ready()).toBe(true);
  const done = vi.fn();
  const presented = staged.commit().then(done);
  expect(prepared.commit).toHaveBeenCalledOnce();
  a.presented(candidate.generation);
  b.presented(candidate.generation - 1);
  await tick();
  expect(done).not.toHaveBeenCalled();
  owners.revoke(candidate.generation - 1);
  await presented;
  expect(revoke).toHaveBeenCalledWith(candidate.generation - 1);
  b.dispose();
  expect(owners.summaryScopes()).toEqual(new Set(["filtered"]));
  owners.dispose();
});

it("aborts an unresponsive preparation on detach or cancellation and discards late frames", async () => {
  const { owners, candidate } = await registry();
  const abandoned = { ready: () => true, commit: vi.fn(), cancel: vi.fn() };
  const starts: (() => void)[] = [];
  const prepare = () =>
    new Promise<typeof abandoned>((resolve) =>
      starts.push(() => resolve(abandoned)),
    );
  const view = owners.registerView({ prepare, revoke: vi.fn() });
  const controller = new AbortController();
  const staged = owners.prepare(candidate, controller.signal);
  await tick();
  view.dispose();
  expect((await staged).ready()).toBe(true);
  (await staged).cancel();
  owners.registerView({ prepare, revoke: vi.fn() });
  const pending = owners.prepare(candidate, controller.signal);
  await tick();
  controller.abort();
  await expect(pending).rejects.toThrow();
  starts.forEach((finish) => finish());
  await tick();
  expect(abandoned.cancel).toHaveBeenCalledTimes(2);
  owners.dispose();
});

it("carries the latest deferred viewport to B before dispatching superseded accepted demand", async () => {
  const f = await registry();
  const owner = f.owners.registerView();
  const old = owner.demandViewport({ start: 0, end: 100 });
  f.defer();
  await owner.demandViewport({ start: 100, end: 200 });
  await owner.demandViewport({ start: 200, end: 300 });
  await owner.demandViewport({ start: 0, end: 6500 });
  f.swap();
  await old;
  expect(f.starts.map((r) => r.start)).toEqual([0, 200]);
  expect(owner.capacity).toBe("minimum-visible-too-large");
  f.owners.dispose();
});

it("retains unaffected demand after pruning other owners", async () => {
  const f = await registry();
  const a = f.owners.registerView(),
    b = f.owners.registerView();
  const first = a.demandViewport({ start: 0, end: 100 });
  const second = b.demandViewport({ start: 100, end: 200 });
  f.owners.prune((block) => block.start === 100);
  f.swap();
  await Promise.all([first, second]);
  expect(f.starts.map((r) => r.start)).toEqual([0, 100, 100]);
  f.owners.dispose();
});

it("rechecks view readiness and releases a stalled presentation through the attempt signal", async () => {
  const { owners, candidate } = await registry();
  let ready = true;
  const frame = { ready: () => ready, commit: vi.fn(), cancel: vi.fn() };
  const revoke = vi.fn();
  const controller = new AbortController();
  owners.registerView({ prepare: async () => frame, revoke });
  const first = await owners.prepare(candidate, controller.signal);
  ready = false;
  expect(first.ready()).toBe(false);
  first.cancel();
  expect(frame.cancel).toHaveBeenCalledOnce();
  ready = true;
  const second = await owners.prepare(candidate, controller.signal);
  const other = owners.registerView({ prepare: async () => frame, revoke });
  expect(second.ready()).toBe(false);
  second.cancel();
  const final = await owners.prepare(candidate, controller.signal);
  expect(final.ready()).toBe(true);
  const done = final.commit();
  other.dispose();
  controller.abort();
  await done;
  expect(revoke).toHaveBeenCalledExactlyOnceWith(candidate.generation - 1);
  owners.dispose();
});

it("rechecks membership after readiness and does not call ready inside commit", async () => {
  const { owners, candidate } = await registry();
  const controller = new AbortController();
  const supplier = {
    prepare: async () => ({
      ready: () => true,
      commit: vi.fn(),
      cancel: vi.fn(),
    }),
    revoke: vi.fn(),
  };
  const check = vi.fn(() => {
    owners.registerView(supplier);
    return true;
  });
  const a = owners.registerView({
    prepare: async () => ({ ready: check, commit: vi.fn(), cancel: vi.fn() }),
    revoke: vi.fn(),
  });
  const stale = await owners.prepare(candidate, controller.signal);
  expect(stale.ready()).toBe(false);
  stale.cancel();
  a.dispose();
  const ready = vi.fn(() => true);
  owners.registerView({
    prepare: async () => ({ ready, commit: vi.fn(), cancel: vi.fn() }),
    revoke: vi.fn(),
  });
  const fresh = await owners.prepare(candidate, controller.signal);
  expect(fresh.ready()).toBe(true);
  const pending = fresh.commit();
  expect(ready).toHaveBeenCalledOnce();
  controller.abort();
  await pending;
  owners.dispose();
});

it("isolates throwing frame hooks while cancelling and revoking a failed commit", async () => {
  const { owners, candidate } = await registry();
  const controller = new AbortController();
  const fail = () => {
    throw new Error("layout error");
  };
  const cancel = vi.fn(),
    revoke = vi.fn();
  owners.registerView({
    prepare: async () => ({ ready: () => true, commit: fail, cancel: fail }),
    revoke,
  });
  owners.registerView({
    prepare: async () => ({ ready: () => true, commit: vi.fn(), cancel }),
    revoke,
  });
  const first = await owners.prepare(candidate, controller.signal);
  first.cancel();
  expect(cancel).toHaveBeenCalledOnce();
  const second = await owners.prepare(candidate, controller.signal);
  expect(second.ready()).toBe(true);
  await expect(second.commit()).rejects.toThrow();
  expect(revoke).toHaveBeenCalledTimes(2);
  owners.dispose();
});

it("stops an executing batch at a reentrant swap and yields after a single costly start", async () => {
  vi.useFakeTimers();
  const calls: string[] = [];
  let version = "A",
    now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const reads = createViewportReads((key) => {
    calls.push(version + key);
    if (version === "A") {
      reads.retain();
      version = "B";
      stage();
    } else now += 2;
    return Promise.resolve();
  }, vi.fn());
  function stage() {
    for (let i = 0; i < 5; i++) reads.stage(String(i));
    reads.dispatch(5, new Set());
  }
  stage();
  await vi.advanceTimersToNextTimerAsync();
  expect(calls).toEqual(["A0"]);
  await vi.advanceTimersToNextTimerAsync();
  expect(calls).toEqual(["A0", "B0"]);
  await vi.advanceTimersByTimeAsync(10);
  expect(calls).toEqual(["A0", "B0", "B1", "B2", "B3", "B4"]);
});

it("does not lend a fifth physical permit after the owner of all four active reads detaches", async () => {
  const f = await ready();
  const first = f.model.registerView!();
  const pending = first.demandViewport({ start: 1, end: 5 });
  first.dispose();
  await pending;
  const second = f.model.registerView!();
  const next = second.demandViewport({ start: 5, end: 6, focusIndex: 5 });
  expect(f.starts()).toEqual([1, 2, 3, 4]);
  expect(f.model.getDiagnostics()).toMatchObject({ active: 4, queued: 1 });
  f.fill(1);
  await tick();
  expect(f.starts()).toEqual([1, 2, 3, 4, 5]);
  f.fill(5);
  await next;
  f.model.dispose();
});

it("orders queued blocks by focus demand when all four slots are occupied", async () => {
  const f = await ready();
  vi.useFakeTimers();
  const a = f.model.registerView!();
  const b = f.model.registerView!();
  const work = [
    f.model.demandViewport({ start: 1, end: 5 }),
    a.demandViewport({ start: 5, end: 6 }),
    b.demandViewport({ start: 6, end: 7 }),
  ];
  await vi.advanceTimersByTimeAsync(20);
  expect(f.model.getDiagnostics()).toMatchObject({ active: 4, queued: 2 });
  work.push(
    b.demandViewport({ start: 6, end: 7, focusIndex: 6 }),
    a.demandViewport({ start: 5, end: 6, focusIndex: 5 }),
  );
  f.fill(1);
  await vi.advanceTimersByTimeAsync(20);
  expect(f.starts()).toEqual([1, 2, 3, 4, 6]);
  f.fill(2);
  await vi.advanceTimersByTimeAsync(20);
  expect(f.starts()).toEqual([1, 2, 3, 4, 6, 5]);
  f.model.dispose();
  await Promise.all(work);
});

it("retries only the invoking view's continuing summary scopes", async () => {
  const f = await ready();
  const a = f.model.registerView!(),
    b = f.model.registerView!();
  a.setSummaryScopes(["all"]);
  b.setSummaryScopes(["filtered"]);
  const fail = (index: number) =>
    f.summaries[index]!.resolve({
      ok: false,
      error: { code: "invalid-query" },
    });
  const all = f.model.requestSummary("all");
  fail(0);
  await all;
  a.dispose();
  const filtered = f.model.requestSummary("filtered");
  fail(1);
  await filtered;
  const retry = b.retry();
  expect(f.summaries.map((s) => s.request.scope)).toEqual([
    "all",
    "filtered",
    "filtered",
  ]);
  fail(2);
  await retry;
  f.model.dispose();
});

it("preserves headless viewport capacity when a separate view retries", async () => {
  const f = await ready();
  const a = f.model.registerView!(),
    b = f.model.registerView!();
  const work = [
    a.demandViewport({ start: 1, end: 64 }),
    f.model.demandViewport({ start: 64, end: 65 }),
  ];
  await f.model.demandViewport({ start: 64, end: 66 });
  expect(f.model.getSnapshot().capacity).toBe("minimum-visible-too-large");
  await b.retry();
  expect(f.model.getSnapshot().capacity).toBe("minimum-visible-too-large");
  f.model.dispose();
  await Promise.all(work);
});

it.each(["together", "separate", "reentrant"])(
  "yields after a costly eager focus start across owners (%s)",
  async (mode) => {
    vi.useFakeTimers();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const calls: string[] = [];
    const targets = new Set(["1", "2", "3", "4"]);
    const reads = createViewportReads(async (key) => {
      calls.push(key);
      if (mode === "reentrant" && key === "1") reads.dispatch(5, targets);
      now += 2;
    }, vi.fn());
    for (let i = 0; i < 5; i++) reads.stage(String(i));
    if (mode === "together") reads.dispatch(5, targets);
    else {
      reads.dispatch(5, new Set(["1"]));
      if (mode === "separate") reads.dispatch(5, targets);
    }
    expect(calls).toEqual(["1"]);
    await vi.advanceTimersToNextTimerAsync();
    expect(calls).toEqual(["1", "2"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toEqual(["1", "2", "3", "4", "0"]);
  },
);

it("publishes a range denial and purges totals before an aborted summary can reenter", async () => {
  const f = await ready({
    ...query,
    aggregates: [{ id: "sum", columnId: "value" }],
  });
  const filtered = f.model.requestSummary("filtered");
  const request = f.summaries[0]!;
  request.resolve({
    ok: true,
    value: { ...summary(), ...request.request.session },
  });
  await filtered;
  expect(f.model.getSnapshot().getSummary("filtered").state).toBe("ready");

  const all = f.model.requestSummary("all");
  const observed = vi.fn();
  f.summaries[1]!.signal.addEventListener("abort", () => {
    const snapshot = f.model.getSnapshot();
    observed(snapshot.getSummary("filtered").state, snapshot.error);
  });
  const read = f.model.registerView!().demandViewport({ start: 1, end: 2 });
  const error = { code: "unauthorized", scope: "range" } as const;
  f.reads[1]!.resolve({ ok: false, error });
  await Promise.all([read, all]);
  expect(observed).toHaveBeenCalledExactlyOnceWith("unavailable", error);
  f.model.dispose();
});

it("returns retry ownership to accepted bounds after a refused replacement", async () => {
  const f = await ready();
  const view = f.model.registerView!();
  const request = { start: 1, end: 2 };
  const first = view.demandViewport(request);
  await view.demandViewport({ start: 0, end: 65 });
  expect(view.capacity).toBe("minimum-visible-too-large");
  const changes = vi.fn();
  f.model.subscribe(() => changes(view.capacity));
  const same = view.demandViewport(request);
  expect(view.capacity).toBeUndefined();
  expect(changes).toHaveBeenCalledExactlyOnceWith(undefined);
  f.reads[1]!.resolve({ ok: false, error: { code: "timeout" } });
  await Promise.all([first, same]);
  await view.demandViewport({ ...request, focusIndex: 1 });
  expect(f.starts()).toEqual([1]);
  const retry = view.retry();
  expect(f.starts()).toEqual([1, 1]);
  f.fill(2);
  await retry;
  expect(f.model.readSlot(1)?.kind).toBe("loaded");
  f.model.dispose();
});

it.each(["expand", "resolve"])(
  "keeps the previous block for a displaced owner and permits its own Retry after handover (%s)",
  async (reason) => {
    const f = await registry();
    vi.useFakeTimers();
    const a = f.owners.registerView();
    const b = f.owners.registerView();
    const one = a.demandViewport({ start: 0, end: 4900 });
    const two = b.demandViewport({ start: 4900, end: 6500 });
    // Expanding the last group adds 15 new child blocks to the second view.
    const route = [{ columnId: "value", key: 1 }];
    const id = remoteGroupId(route);
    f.retention.groups = new Map([
      [id, { id, route, ordinal: 4999, parent: null, childCount: 1500 }],
    ]);
    f.retention.expanded = new Set([id]);
    // A previously expanded group can also resolve via a late range read.
    if (reason === "expand") f.owners.prune(() => true);
    f.swap();
    await Promise.all([one, two]);
    expect(a.capacity).toBeUndefined();
    expect(b.capacity).toBe("minimum-visible-too-large");
    expect(f.owners.pending.size).toBe(50);
    a.dispose();
    expect(f.owners.pending.size).toBe(1);
    const retry = b.retry();
    expect(b.capacity).toBeUndefined();
    expect(f.owners.pending.size).toBe(16);
    f.owners.dispose();
    await retry;
  },
);

it("keeps deferred revocations outstanding until presentation or detach", async () => {
  const { owners, candidate } = await registry();
  const hooks = {
    deferRevocationRelease: true,
    revoke: vi.fn(),
    prepare: async () => ({
      ready: () => true,
      commit: vi.fn(),
      cancel: vi.fn(),
    }),
  };
  const first = owners.registerView(hooks),
    second = owners.registerView(hooks);
  const controller = new AbortController();
  const barrier = await owners.prepare(candidate, controller.signal);
  expect(barrier.ready()).toBe(true);
  const done = vi.fn();
  const presented = barrier.commit().then(done);
  controller.abort();
  await tick();
  expect(hooks.revoke).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  first.presented(candidate.generation);
  await tick();
  expect(done).not.toHaveBeenCalled();
  second.dispose();
  await presented;
  expect(done).toHaveBeenCalledOnce();
  owners.dispose();
});
