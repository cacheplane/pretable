import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNotificationWatch } from "../notification-watch";
import type {
  PretableRemoteError,
  PretableRemoteNotice,
  PretableRemoteResult,
  PretableRemoteWatchedSession,
  PretableRemoteWatchRequest,
} from "../types";

type Message = PretableRemoteResult<PretableRemoteNotice>;
const session = (sessionId: string): PretableRemoteWatchedSession => ({
  sessionId,
  queryKey: "query",
  resultToken: "token",
  rootCount: 0,
  changes: { streamId: "stream", cursor: "p" },
});
const edge = (previous: string, cursor: string): Message => ({
  ok: true,
  value: { kind: "changed", previous, cursor },
});
const marker = (cursor = "p"): Message => ({
  ok: true,
  value: { kind: "caught-up", cursor },
});
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function connection(request: PretableRemoteWatchRequest) {
  let resolve: (step: IteratorResult<Message>) => void;
  let reject: () => void;
  let settled: (() => void) | undefined;
  const close = vi.fn(async () => ({ done: true as const, value: undefined }));
  const next = vi.fn(
    () =>
      new Promise<IteratorResult<Message>>((yes, no) => {
        resolve = yes;
        reject = no;
      }),
  );
  return {
    request,
    next,
    close,
    [Symbol.asyncIterator]: () => ({ next, return: close }),
    holdClose() {
      close.mockImplementationOnce(async () => {
        await new Promise<void>((done) => {
          settled = done;
        });
        return { done: true, value: undefined };
      });
    },
    finishClose() {
      settled!();
    },
    async send(value: unknown) {
      resolve({ done: false, value: value as Message });
      await tick();
    },
    async end() {
      resolve({ done: true, value: undefined });
      await tick();
    },
    async disconnect() {
      reject();
      await tick();
    },
  };
}

function fixture() {
  const connections: ReturnType<typeof connection>[] = [];
  const watch = vi.fn((request: PretableRemoteWatchRequest) => {
    const attempt = connection(request);
    connections.push(attempt);
    return attempt;
  });
  const changed = vi.fn();
  const controller = createNotificationWatch(watch, changed);
  function start(id = "A") {
    const release = vi.fn();
    const fail = vi.fn();
    controller.start(session(id), fail, release);
    return { release, fail };
  }
  return { controller, start, changed, watch, connections };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("replays from the last contiguous edge, ignoring only its exact duplicate", async () => {
  const { start, watch, connections, changed } = fixture();
  start();
  expect(watch).not.toHaveBeenCalled();
  await tick();
  const [first] = connections;
  expect(first.request).toMatchObject({
    session: session("A"),
    after: session("A").changes,
  });
  await first.send(edge("p", "q"));
  await first.send(edge("p", "q"));
  await first.send(edge("r", "s"));
  expect(first.request.signal.aborted).toBe(true);
  expect(first.close).toHaveBeenCalledOnce();
  await tick(999);
  expect(watch).toHaveBeenCalledOnce();
  await tick(1);
  const second = connections[1];
  expect(second.request.after).toEqual({ streamId: "stream", cursor: "q" });
  expect(second.request.session).toEqual(session("A"));
  await second.send(edge("p", "q"));
  await second.send(edge("q", "r"));
  await second.send(edge("r", "s"));
  await second.send(marker("s"));
  await second.send(marker("s"));
  await second.send(edge("s", "t"));
  expect(changed.mock.calls.flat()).toEqual([
    "updates-available",
    "updates-reconnecting",
    "updates-available",
  ]);
  expect(vi.getTimerCount()).toBe(1);
});

it("uses the same 1/2/4 second budget for startup, checkpoint mismatch, rejection and EOF", async () => {
  const { start, watch, connections, changed } = fixture();
  watch.mockImplementationOnce(() => {
    throw new Error("disconnected");
  });
  const { release, fail } = start();
  await tick(999);
  expect(changed).toHaveBeenCalledWith("reconnecting");
  expect(watch).toHaveBeenCalledOnce();
  await tick(1);
  await connections[0].send(marker("wrong"));
  await tick(1999);
  expect(watch).toHaveBeenCalledTimes(2);
  await tick(1);
  await connections[1].disconnect();
  await tick(3999);
  expect(watch).toHaveBeenCalledTimes(3);
  await tick(1);
  await connections[2].end();
  expect(changed.mock.calls.flat()).toEqual([
    "reconnecting",
    "refresh-required",
  ]);
  expect(release).toHaveBeenCalledOnce();
  expect(fail).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("resets recovery on a checkpoint, keeps a separate replay deadline, and ignores duplicates for liveness", async () => {
  const { start, connections, changed } = fixture();
  start();
  await tick(44_999);
  await connections[0].send(edge("p", "q"));
  await tick(1);
  expect(connections[0].request.signal.aborted).toBe(true);
  await connections[0].send(marker("q")); // A late marker cannot validate replay.
  await tick(1000);
  const live = connections[1];
  await live.send(marker("q"));
  await tick(44_999);
  await live.send(edge("q", "r"));
  await tick(44_999);
  await live.send(edge("q", "r"));
  expect(live.request.signal.aborted).toBe(false);
  await tick(1);
  expect(live.request.signal.aborted).toBe(true);
  await live.end();
  await tick(1000);
  expect(connections[2].request.after.cursor).toBe("r");
  expect(changed.mock.calls.flat()).toEqual([
    "updates-available",
    "updates-reconnecting",
    "updates-available",
    "updates-reconnecting",
  ]);
});

it("treats typed cancellation, transient and timeout as recoverable and cancels retries on stop", async () => {
  const { start, connections, changed, controller } = fixture();
  const { release } = start();
  await tick();
  await connections[0].send(marker());
  await tick(44_999);
  await connections[0].send(marker());
  await tick(44_999);
  for (const [i, code] of ["cancelled", "transient", "timeout"].entries()) {
    await connections[i].send({ ok: false, error: { code } });
    if (i < 2) await tick(1000 * 2 ** i);
  }
  expect(changed.mock.calls.flat()).toEqual(["watching", "reconnecting"]);
  controller.stop();
  await tick(10_000);
  expect(release).toHaveBeenCalledOnce();
  expect(connections).toHaveLength(3);
  expect(vi.getTimerCount()).toBe(0);
});

it.each<PretableRemoteError>([
  { code: "consistency" },
  { code: "expired" },
  { code: "unauthorized", scope: "session" },
  { code: "unauthorized", scope: "range" },
])("routes active $code errors to the session owner", async (error) => {
  const { start, connections, changed } = fixture();
  const { fail, release } = start();
  await tick();
  await connections[0].send({ ok: false, error });
  expect(fail).toHaveBeenCalledExactlyOnceWith(
    error.code === "unauthorized"
      ? { code: "unauthorized", scope: "session" }
      : error,
  );
  expect(changed).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("retains the permit through both return and the last read, routing a retiring denial to its original owner", async () => {
  const { start, connections, changed, controller } = fixture();
  const first = start();
  await tick();
  const [retiring] = connections;
  retiring.holdClose();
  controller.stop();
  const skipped = start("B");
  start("C");
  await tick();
  expect(skipped.release).toHaveBeenCalledOnce();
  expect(retiring.close).toHaveBeenCalledOnce();
  await retiring.send({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  expect(first.fail).toHaveBeenCalledExactlyOnceWith({
    code: "unauthorized",
    scope: "session",
  });
  expect(first.release).not.toHaveBeenCalled();
  expect(connections).toHaveLength(1);
  retiring.finishClose();
  await tick();
  expect(first.release).toHaveBeenCalledOnce();
  expect(connections[1].request.session.sessionId).toBe("C");
  expect(changed).not.toHaveBeenCalled();
});

it("drops pending starts after 45 seconds of stuck close even across replacements", async () => {
  const { start, connections, changed } = fixture();
  const first = start();
  await tick();
  const skipped = start("B");
  await tick(44_999);
  const pending = start("C");
  expect(changed).not.toHaveBeenCalled();
  await tick(1);
  expect(changed).toHaveBeenCalledExactlyOnceWith("refresh-required");
  expect(first.release).not.toHaveBeenCalled();
  expect(skipped.release).toHaveBeenCalledOnce();
  expect(pending.release).toHaveBeenCalledOnce();
  await connections[0].send({ ok: false, error: { code: "expired" } });
  expect(first.fail).not.toHaveBeenCalled();
  expect(first.release).toHaveBeenCalledOnce();
  expect(connections).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("retains a stalled read after timeout without multiplying attempts, then releases on settlement", async () => {
  const { start, connections, changed } = fixture();
  const { release } = start();
  await tick(90_000);
  expect(changed.mock.calls.flat()).toEqual([
    "reconnecting",
    "refresh-required",
  ]);
  expect(connections[0].next).toHaveBeenCalledOnce();
  expect(connections).toHaveLength(1);
  expect(release).not.toHaveBeenCalled();
  await connections[0].send(edge("p", "q"));
  expect(release).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledTimes(2);
});

it("disposes during a callback and never reads or publishes again", async () => {
  const { start, connections, controller, changed } = fixture();
  changed.mockImplementationOnce(() => controller.dispose());
  const { release } = start();
  await tick();
  await connections[0].send(marker());
  expect(vi.getTimerCount()).toBe(0);
  expect(connections[0].next).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
  expect(start("B").release).toHaveBeenCalledOnce();
  await tick(90_000);
  expect(changed).toHaveBeenCalledExactlyOnceWith("watching");
});

it("aborts a pending read on disposal, suppresses late denial, and holds charges until settlement", async () => {
  const { start, connections, controller, changed } = fixture();
  const { release, fail } = start();
  await tick();
  controller.dispose();
  expect(vi.getTimerCount()).toBe(0);
  expect(connections[0].request.signal.aborted).toBe(true);
  expect(release).not.toHaveBeenCalled();
  await connections[0].send({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  expect(fail).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledOnce();
});

it("allows a viewport task to run after at most 64 messages during sustained replay", async () => {
  let reads = 0;
  const changed = vi.fn();
  const controller = createNotificationWatch(
    () => ({
      async *[Symbol.asyncIterator]() {
        while (true) {
          const previous = reads ? String(reads) : "p";
          yield edge(previous, String(++reads));
        }
      },
    }),
    changed,
  );
  controller.start(session("A"), vi.fn(), vi.fn());
  setTimeout(() => controller.dispose(), 0);
  await tick();
  expect(reads).toBe(64);
  expect(changed).toHaveBeenCalledExactlyOnceWith("updates-available");
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  { ok: true, value: { kind: "gap" } },
  { ok: true, value: { kind: "unknown" } },
  { ok: true, value: { kind: "caught-up", cursor: "p", rows: [] } },
  { ok: true, value: Object.create({ kind: "gap" }) },
  { ok: false, error: { code: "invalid-response" } },
  { ok: false, error: { code: "expired", extra: "secret" } },
  { ok: false, error: { code: "unauthorized" } },
  { ...marker(), extra: 0 },
  edge("p", ""),
  edge("p", "p"),
  edge("p", "é".repeat(128) + "x"),
])(
  "requires explicit refresh after gap or malformed input %#",
  async (input) => {
    const { start, connections, changed } = fixture();
    const { release, fail } = start();
    await tick();
    await connections[0].send(input);
    expect(fail).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledExactlyOnceWith("refresh-required");
    expect(release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("never executes notice accessors", async () => {
  const { start, connections, changed } = fixture();
  const get = vi.fn(() => "p");
  start();
  await tick();
  await connections[0].send({
    ok: true,
    value: Object.defineProperty({ kind: "caught-up" }, "cursor", {
      get,
      enumerable: true,
    }),
  });
  expect(get).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledExactlyOnceWith("refresh-required");
});

it("admits a 256-byte identifier and a 1024-byte JSON message, rejecting a one-byte overflow", async () => {
  const { start, connections, changed } = fixture();
  const max = "é".repeat(128);
  const remaining =
    1024 - new TextEncoder().encode(JSON.stringify(edge(max, ""))).length;
  const cursor =
    "\0".repeat(Math.floor(remaining / 6)) + "x".repeat(remaining % 6);
  start();
  await tick();
  await connections[0].send(edge("p", max));
  await connections[0].send(edge(max, cursor));
  await connections[0].send(marker(cursor));
  expect(changed).toHaveBeenCalledExactlyOnceWith("updates-available");
  await connections[0].send(edge(cursor, max));
  await connections[0].send(edge(max, cursor + "x"));
  expect(changed).toHaveBeenLastCalledWith("refresh-required");
});

it("rejects an oversized escaped checkpoint before cursor mismatch recovery", async () => {
  const { start, connections, changed } = fixture();
  start();
  await tick();
  await connections[0].send(marker("\0".repeat(256)));
  expect(changed).toHaveBeenCalledExactlyOnceWith("refresh-required");
});

it("routes a late denial during timeout recovery before starting a retry", async () => {
  const { start, connections, changed } = fixture();
  const { fail, release } = start();
  await tick(45_000);
  await connections[0].send({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  await tick(45_000);
  expect(fail).toHaveBeenCalledExactlyOnceWith({
    code: "unauthorized",
    scope: "session",
  });
  expect(release).toHaveBeenCalledOnce();
  expect(connections).toHaveLength(1);
  expect(changed).toHaveBeenCalledExactlyOnceWith("reconnecting");
  expect(vi.getTimerCount()).toBe(0);
});

it.each([1, 1000, 100_000])(
  "publishes one change for %i fixed-width notices and releases everything on a gap",
  { timeout: 20_000 },
  async (size) => {
    const changed = vi.fn();
    const release = vi.fn();
    let reads = 0;
    let maxTimers = 0;
    const watch = vi.fn(() => ({
      async *[Symbol.asyncIterator](): AsyncGenerator<Message> {
        let previous = "000000";
        while (reads < size) {
          const cursor = String(++reads).padStart(6, "0");
          maxTimers = Math.max(maxTimers, vi.getTimerCount());
          yield edge(previous, cursor);
          previous = cursor;
        }
        yield marker(previous);
        yield { ok: true, value: { kind: "gap" } };
      },
    }));
    const controller = createNotificationWatch(watch, changed);
    controller.start(
      { ...session("A"), changes: { streamId: "stream", cursor: "000000" } },
      vi.fn(),
      release,
    );
    await vi.runAllTimersAsync();
    expect(watch).toHaveBeenCalledOnce();
    expect(reads).toBe(size);
    expect(maxTimers).toBe(1);
    expect(changed.mock.calls.flat()).toEqual([
      "updates-available",
      "refresh-required",
    ]);
    expect(release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it.each<PretableRemoteError>([
  { code: "unauthorized", scope: "session" },
  { code: "expired" },
  { code: "consistency" },
])(
  "handles $code before abort listeners and preserves reentrant replacement",
  async (error) => {
    const { controller, start, connections } = fixture();
    const events: string[] = [];
    const release = vi.fn();
    controller.start(
      session("A"),
      () => {
        events.push("failed");
        start("B");
      },
      release,
    );
    await tick();
    connections[0].request.signal.addEventListener("abort", () =>
      events.push("aborted"),
    );
    await connections[0].send({ ok: false, error });
    expect(events).toEqual(["failed", "aborted"]);
    expect(release).toHaveBeenCalledOnce();
    expect(connections[1].request.session.sessionId).toBe("B");
    expect(connections[1].request.signal.aborted).toBe(false);
  },
);

it("checks the close deadline even if the final read beats a delayed timer callback", async () => {
  const { start, connections, changed } = fixture();
  const first = start();
  await tick();
  const pending = start("B");
  // Simulate a suspended event loop resuming with a settled promise before
  // the queued timer runs. The monotonic deadline has already elapsed.
  const now = vi
    .spyOn(performance, "now")
    .mockReturnValue(performance.now() + 45_001);
  try {
    await connections[0].end();
  } finally {
    now.mockRestore();
  }
  expect(changed).toHaveBeenCalledExactlyOnceWith("refresh-required");
  expect(connections).toHaveLength(1);
  expect(first.release).toHaveBeenCalledOnce();
  expect(pending.release).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
