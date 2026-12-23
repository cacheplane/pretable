import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLiveClock, type LiveAttempt } from "../live-clock";
import { createRemoteScheduler } from "../scheduler";
import type { PretableRemoteResult, PretableRemoteSignal } from "../types";

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const ok = { ok: true, value: "success" } as const;
const transient = { ok: false, error: { code: "transient" } } as const;
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture(scheduler = createRemoteScheduler()) {
  let target: { generation: number; cursor: string } | undefined;
  const starts: string[] = [];
  const pull = vi.fn(
    async (
      cursor: string,
      _signal: PretableRemoteSignal,
    ): Promise<PretableRemoteResult<string>> => {
      starts.push(cursor);
      return ok;
    },
  );
  const prepare = vi.fn(async () => {});
  const accept = vi.fn(async (attempt: LiveAttempt, cursor: string) => {
    if (attempt.commit() && target?.cursor === cursor) target = undefined;
  });
  const fail = vi.fn();
  const discard = vi.fn();
  const release = vi.fn();
  const clock = createLiveClock<string>({
    schedule: scheduler.schedule,
    target: () => target,
    begin(generation, attempt) {
      return {
        prepare,
        pull,
        accept: (_, cursor) => accept(attempt, cursor),
        discard,
        release,
        fail: (error) => fail(generation, error, attempt.committed),
      };
    },
  });
  const request = (cursor: string, generation = 1) => {
    target = { cursor, generation };
    clock.wake();
  };
  return {
    scheduler,
    starts,
    request,
    clock,
    pull,
    prepare,
    accept,
    fail,
    discard,
    release,
    pause() {
      target = undefined;
      clock.cancel();
    },
    change(cursor?: string) {
      target = cursor ? { cursor, generation: 1 } : undefined;
    },
  };
}
function occupy(
  scheduler: ReturnType<typeof createRemoteScheduler>,
  key: string,
) {
  const pending = deferred<typeof ok>();
  const owner = new AbortController();
  void scheduler.schedule(
    { kind: "read", key, generation: 1, signal: owner.signal },
    () => pending.promise,
  );
  return { abort: () => owner.abort(), settle: () => pending.resolve(ok) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("coalesces a burst during B, without extending the start interval or polling", async () => {
  const { request, starts, accept } = fixture();
  const wait = deferred();
  accept.mockImplementationOnce(async (attempt) => {
    await wait.promise;
    attempt.commit();
  });
  request("B");
  await tick(150);
  request("C");
  await tick(250);
  wait.resolve();
  await tick(200);
  request("D", 2);
  await tick(399);
  expect(starts).toEqual(["B"]);
  await tick(1);
  expect(starts).toEqual(["B", "D"]);
  expect(vi.getTimerCount()).toBe(0);
  await tick(120_000);
  expect(starts).toEqual(["B", "D"]);
});

it("samples the last of 100,000 linked changes and rechecks after preparation", async () => {
  const { request, prepare, starts, scheduler } = fixture();
  const wait = deferred();
  prepare.mockImplementationOnce(() => wait.promise);
  for (let i = 1; i <= 100_000; i++) request(String(i));
  expect(scheduler.getSnapshot()).toMatchObject({
    active: 1,
    queued: 0,
    subscribers: 1,
  });
  wait.resolve();
  await tick();
  expect(starts).toEqual(["100000"]);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["pause", "refresh", "coverage"] as const)(
  "counts actual starts across %s",
  async (action) => {
    const { request, pull, accept, pause, discard } = fixture();
    const response = deferred<typeof ok>();
    pull.mockImplementationOnce(() => response.promise);
    if (action === "coverage")
      accept.mockImplementationOnce(async () => {
        request("C");
      });
    request("B");
    await tick(20);
    if (action !== "coverage") {
      pause();
      request("C", action === "refresh" ? 2 : 1);
    }
    response.resolve(ok);
    await tick(979);
    expect(pull).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledExactlyOnceWith("success");
    await tick(1);
    expect(pull.mock.calls.map(([cursor]) => cursor)).toEqual(["B", "C"]);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("does not overlap a cancelled pull that ignores abort and routes its late denial", async () => {
  const { request, pull, pause, fail, scheduler } = fixture();
  const response = deferred<PretableRemoteResult<string>>();
  pull.mockImplementationOnce(() => response.promise);
  request("B");
  await tick();
  pause();
  request("D", 2);
  await tick(2000);
  expect(pull).toHaveBeenCalledOnce();
  expect(scheduler.getSnapshot()).toMatchObject({ active: 1, stalled: 1 });
  response.resolve({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await tick();
  expect(fail).toHaveBeenCalledExactlyOnceWith(
    1,
    { code: "unauthorized", scope: "session" },
    false,
  );
  expect(pull).toHaveBeenCalledTimes(2);
});

it("holds four ignored aborts, cancels queued work for free and defers to viewport reads", async () => {
  const { scheduler, request, pause, starts, change } = fixture();
  const blocks = Array.from({ length: 4 }, (_, i) =>
    occupy(scheduler, String(i)),
  );
  for (const block of blocks) block.abort();
  request("B");
  expect(scheduler.getSnapshot()).toMatchObject({ stalled: 4, queued: 1 });
  pause();
  expect(scheduler.getSnapshot().queued).toBe(0);
  await tick();
  request("C");
  const viewport = occupy(scheduler, "viewport");
  blocks[0].settle();
  await tick();
  expect(starts).toEqual([]);
  change("D");
  viewport.settle();
  await tick();
  expect(starts).toEqual(["D"]);
  for (const block of blocks) block.settle();
  await tick();
  expect(scheduler.getSnapshot()).toMatchObject({
    active: 0,
    queued: 0,
    subscribers: 0,
  });
});

it("skips a target that became ineligible while queued", async () => {
  const { scheduler, request, change, starts, fail, prepare } = fixture(
    createRemoteScheduler({ maxActive: 1 }),
  );
  const block = occupy(scheduler, "read");
  request("B");
  change();
  block.settle();
  await tick();
  expect(starts).toEqual([]);
  expect(fail).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
  request("C");
  await tick();
  expect(starts).toEqual(["C"]);
});

it("never lets the scheduler retry a transient live response", async () => {
  const { request, pull, fail } = fixture();
  pull.mockResolvedValueOnce(transient);
  request("B");
  await tick(5000);
  expect(pull).toHaveBeenCalledOnce();
  expect(fail).toHaveBeenCalledExactlyOnceWith(1, transient.error, false);
  expect(vi.getTimerCount()).toBe(0);
});

it("waits for presentation after a committed Pause and measures the next second from the delayed start", async () => {
  const { request, pause, starts, accept } = fixture();
  const presented = deferred();
  accept.mockImplementationOnce(async (attempt) => {
    expect(attempt.commit()).toBe(true);
    await presented.promise;
    expect(attempt.current()).toBe(true);
  });
  request("B");
  await tick(200);
  pause();
  request("C", 2);
  await tick(1200);
  expect(starts).toEqual(["B"]);
  presented.resolve();
  await tick();
  expect(starts).toEqual(["B", "C"]);
  request("D", 3);
  await tick(999);
  expect(starts).toHaveLength(2);
  await tick(1);
  expect(starts).toEqual(["B", "C", "D"]);
});

it.each([false, true])(
  "keeps the enqueue deadline through preparation and presentation (committed %s)",
  async (committed) => {
    const { request, scheduler, accept, fail, discard } = fixture(
      createRemoteScheduler({ maxActive: 1 }),
    );
    const wait = deferred();
    const block = occupy(scheduler, "read");
    accept.mockImplementationOnce(async (attempt) => {
      if (committed) attempt.commit();
      await wait.promise;
      expect(attempt.current()).toBe(false);
    });
    request("B");
    await tick(20_000);
    block.settle();
    await tick(9999);
    expect(accept).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
    await tick(1);
    expect(fail).toHaveBeenCalledExactlyOnceWith(
      1,
      { code: "timeout" },
      committed,
    );
    wait.resolve();
    await tick();
    expect(discard).toHaveBeenCalledTimes(committed ? 0 : 1);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("checks the monotonic deadline before commit even when timers run late", async () => {
  const { request, accept, fail, discard } = fixture();
  let committed: boolean | undefined;
  accept.mockImplementationOnce(async (attempt) => {
    vi.spyOn(performance, "now").mockReturnValue(30_001);
    committed = attempt.commit();
  });
  request("B");
  await tick();
  expect(committed).toBe(false);
  expect(fail).toHaveBeenCalledExactlyOnceWith(1, { code: "timeout" }, false);
  expect(discard).toHaveBeenCalledOnce();
});

it("schedules live pulls behind ordinary reads without a transport retry", async () => {
  const scheduler = createRemoteScheduler({ maxActive: 1 });
  const block = occupy(scheduler, "read");
  const order: string[] = [];
  const demand = {
    generation: 1,
    key: "test",
    signal: new AbortController().signal,
  };
  void scheduler.schedule({ ...demand, kind: "live" }, async () => {
    order.push("live");
    return transient;
  });
  void scheduler.schedule({ ...demand, kind: "read" }, async () => {
    order.push("read");
    return ok;
  });
  block.settle();
  await tick(5000);
  expect(order).toEqual(["read", "live"]);
});

it("does not start another pending pull after current authorization is denied", async () => {
  const { request, pull, fail } = fixture();
  const pending = deferred<PretableRemoteResult<string>>();
  pull.mockImplementationOnce(() => pending.promise);
  request("B");
  await tick();
  request("C");
  pending.resolve({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await tick(2000);
  expect(fail).toHaveBeenCalledExactlyOnceWith(
    1,
    { code: "unauthorized", scope: "session" },
    false,
  );
  expect(pull).toHaveBeenCalledOnce();
});

it("retains ingress and releases a late success once after model disposal", async () => {
  const free = vi.fn();
  const { request, pull, discard, release, clock, scheduler, accept } = fixture(
    createRemoteScheduler({ acquire: () => free }),
  );
  const pending = deferred<typeof ok>();
  pull.mockImplementationOnce(() => pending.promise);
  request("B");
  await tick();
  clock.dispose();
  scheduler.dispose();
  await tick(35_000);
  expect(free).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  pending.resolve(ok);
  await tick();
  expect(free).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
  expect(accept).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledExactlyOnceWith("success");
  expect(vi.getTimerCount()).toBe(0);
});

it("charges the next interval from the actual wake after a suspended timer", async () => {
  const { request, starts } = fixture();
  request("B");
  await tick();
  request("C");
  let now = 6000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  await tick(1000);
  expect(starts).toEqual(["B", "C"]);
  request("D");
  now += 999;
  await tick(999);
  expect(starts).toHaveLength(2);
  now++;
  await tick(1);
  expect(starts).toEqual(["B", "C", "D"]);
});

it("does not acquire twice when checking eligibility reenters wake", async () => {
  const scheduler = createRemoteScheduler();
  let first = true;
  const accept = vi.fn(async () => {});
  const clock = createLiveClock<string>({
    schedule: scheduler.schedule,
    target() {
      if (first) {
        first = false;
        clock.wake();
      }
      return { generation: 1, cursor: "B" };
    },
    begin() {
      return { pull: async () => ok, accept, fail: vi.fn(), discard: vi.fn() };
    },
  });
  clock.wake();
  await tick();
  expect(accept).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  clock.dispose();
});
