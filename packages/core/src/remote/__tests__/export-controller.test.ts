import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createExportController } from "../export-controller";
import type {
  PretableRemoteExportAdapter as Adapter,
  PretableRemoteExportJob as Job,
  PretableRemoteSession,
  PretableRemoteResult,
} from "../types";
import { session } from "./fixtures/responses";

const options = {
  idempotencyKey: "request-1",
  registryVersion: "1",
  columns: ["b", "a"],
  bom: true,
  delimiter: ";",
} as const;
const queued = {
  jobId: "job-1",
  queryKey: session.queryKey,
  resultToken: session.resultToken,
  createdAt: 0,
  state: "queued",
} as const;
const ready = {
  ...queued,
  state: "ready",
  filename: "matching.csv",
  format: "csv",
  recordCount: 0,
  expiresAt: 60_000,
} as const;
const ok = (value: Job) => ({ ok: true, value }) as const;
const denied = {
  ok: false,
  error: { code: "unauthorized", scope: "session" },
} as const;
function deferred() {
  let resolve!: (answer: PretableRemoteResult<Job>) => void;
  const promise = new Promise<PretableRemoteResult<Job>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture(
  current: () => PretableRemoteSession | undefined = () => session,
) {
  const adapter = {
    create: vi.fn<Adapter["create"]>().mockResolvedValue(ok(queued)),
    status: vi.fn<Adapter["status"]>().mockResolvedValue(ok(ready)),
    cancel: vi
      .fn<Adapter["cancel"]>()
      .mockResolvedValue(ok({ ...queued, state: "cancelled" })),
    download: vi
      .fn<Adapter["download"]>()
      .mockResolvedValue({ ok: true, value: undefined }),
  };
  const revoke = vi.fn();
  const controller = createExportController(adapter, current, Date.now, revoke);
  return {
    ...controller,
    ...adapter,
    read: controller.handle.getSnapshot,
    revoke,
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

describe("version-bound export controller", () => {
  it("coalesces matching starts and freezes the accepted request across a Refresh", async () => {
    let current = session;
    const { handle, create, read } = fixture(() => current);
    const columns = [...options.columns];
    const first = handle.start({ ...options, columns });
    const second = handle.start(options);
    expect(read().state).toBe("starting");
    columns.reverse();
    current = { ...session, resultToken: "next" };
    await Promise.all([first, second]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toEqual({ ...options, session });
    expect(Object.isFrozen(read().request?.columns)).toBe(true);
    expect(Object.isFrozen(read().request?.session)).toBe(true);
    expect(read()).toMatchObject({ state: "tracking", job: queued });
    await expect(
      handle.start({ ...options, idempotencyKey: "other" }),
    ).rejects.toThrow();
    await expect(handle.start({ ...options, columns })).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(read().job).toEqual(ready);
  });
  it("bounds polling to one request at a time and pauses for explicit retry", async () => {
    const { handle, status, read } = fixture();
    const pending = deferred();
    status
      .mockResolvedValue(ok({ ...queued, state: "running" }))
      .mockReturnValueOnce(pending.promise);
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(status).toHaveBeenCalledTimes(1);
    pending.resolve(ok({ ...queued, state: "running" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(read().job?.state).toBe("running");
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(read().error?.code).toBe("timeout");
    expect(status).toHaveBeenCalledTimes(300);
    expect(vi.getTimerCount()).toBe(0);
    status.mockResolvedValue(
      ok({ ...queued, state: "failed", error: { code: "unsupported-query" } }),
    );
    await handle.retry();
    expect(read().job?.state).toBe("failed");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("retries transient starts with one immutable key and caps automatic recovery", async () => {
    const { handle, create, read } = fixture();
    create.mockRejectedValue(new Error("sensitive"));
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(create).toHaveBeenCalledTimes(3);
    expect(read().error).toEqual({ code: "transient" });
    expect(vi.getTimerCount()).toBe(0);
    create.mockResolvedValue(ok(queued));
    await handle.retry();
    expect(read().job).toEqual(queued);
    expect(create).toHaveBeenCalledTimes(4);
    for (const [request] of create.mock.calls)
      expect(request).toBe(read().request);
  });
  it("honors retry-after when polling and never infers a progress total from rootCount", async () => {
    const { handle, status, read } = fixture();
    status.mockResolvedValueOnce({
      ok: false,
      error: { code: "transient", retryAfterMs: 3000 },
    });
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(3999);
    expect(status).toHaveBeenCalledTimes(1);
    expect(read().job).toEqual(queued);
    await vi.advanceTimersByTimeAsync(1);
    expect(read().job).toEqual(ready);
    expect(vi.getTimerCount()).toBe(1);
  });
  it("waits for the job ID to cancel a pending start and waits for server acknowledgement", async () => {
    const { handle, create, cancel, read } = fixture();
    const started = deferred(),
      cancelled = deferred();
    create.mockReturnValue(started.promise);
    cancel.mockReturnValue(cancelled.promise);
    const start = handle.start(options);
    const stop = handle.cancel();
    started.resolve(ok(queued));
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledWith(queued.jobId, expect.anything());
    expect(read().job).toEqual(queued);
    cancelled.resolve(ok({ ...queued, state: "cancelled" }));
    await Promise.all([start, stop]);
    expect(read().job?.state).toBe("cancelled");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("accepts completion winning cancellation and ignores a superseded status", async () => {
    const { handle, status, cancel, read } = fixture();
    const poll = deferred();
    status.mockReturnValue(poll.promise);
    cancel.mockResolvedValue(ok(ready));
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(1000);
    await handle.cancel();
    expect(status.mock.calls[0]![1].aborted).toBe(true);
    poll.resolve(ok(queued));
    await vi.advanceTimersByTimeAsync(0);
    expect(read().job).toEqual(ready);
  });
  it("uses an explicit application download and removes the ready metadata on expiry", async () => {
    const { handle, create, download, read } = fixture();
    create.mockResolvedValue(ok(ready));
    await handle.start(options);
    expect(download).not.toHaveBeenCalled();
    await handle.download();
    expect(download).toHaveBeenCalledWith(queued.jobId, expect.anything());
    await vi.advanceTimersByTimeAsync(ready.expiresAt);
    expect(read().job).toEqual({ ...queued, state: "expired" });
    await handle.download();
    expect(download).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["create", "status", "cancel", "download"] as const)(
    "purges protected data on %s denial",
    async (action) => {
      const f = fixture();
      if (action === "download") f.create.mockResolvedValue(ok(ready));
      f[action].mockResolvedValue(denied);
      await f.handle.start(options);
      if (action === "status") await vi.advanceTimersByTimeAsync(1000);
      if (action === "download" || action === "cancel")
        await f.handle[action]();
      expect(f.read()).toEqual({ state: "error", error: denied.error });
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it.each(["clear", "dispose"] as const)(
    "detaches in-flight work on %s without cancelling the server job",
    async (action) => {
      const f = fixture();
      const poll = deferred();
      f.status.mockReturnValue(poll.promise);
      await f.handle.start(options);
      await vi.advanceTimersByTimeAsync(1000);
      const signal = f.status.mock.calls[0]![1];
      let observed;
      signal.addEventListener("abort", () => {
        observed = f.read();
      });
      f[action]();
      expect(observed).toEqual({ state: "idle" });
      poll.resolve(ok(ready));
      await vi.advanceTimersByTimeAsync(0);
      expect(f.read()).toEqual({ state: "idle" });
      expect(f.cancel).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      await f.handle.start(options);
      expect(f.create).toHaveBeenCalledTimes(action === "dispose" ? 1 : 2);
    },
  );
  it("isolates listener errors and permits synchronous invalidation during notification", async () => {
    const { handle, clear, create, read } = fixture();
    handle.subscribe(() => {
      throw Error();
    });
    const unsubscribe = handle.subscribe(() => {
      if (read().state === "starting") clear();
    });
    await handle.start(options);
    expect(create).not.toHaveBeenCalled();
    unsubscribe();
    await handle.start(options);
    expect(read().job).toEqual(queued);
  });
  it("rejects malformed options and executable extensions before dispatch", async () => {
    const { handle, create, read } = fixture();
    for (const patch of [
      { columns: [] },
      { columns: ["a", "a"] },
      { delimiter: "|" },
      { format: () => "unsafe" },
      { extra: "value" },
    ]) {
      await handle.start(Object.assign({}, options, patch));
      expect(read().error?.code).toBe("invalid-query");
    }
    expect(create).not.toHaveBeenCalled();
  });
  it("never starts from an unavailable or expired view", async () => {
    for (const current of [undefined, { ...session, expiresAt: 0 }]) {
      const { handle, create, read } = fixture(() => current);
      await handle.start(options);
      expect(create).not.toHaveBeenCalled();
      expect(read().state).toBe("error");
    }
  });
  it.each([
    { queryKey: "foreign" },
    { jobId: "foreign" },
    { createdAt: 1 },
    { resultToken: "new" },
    { recordCount: -1 },
    { bytes: [1, 2] },
  ])("rejects invalid or mismatched job payloads %j", async (patch) => {
    const { handle, status, read } = fixture();
    status.mockResolvedValue(ok({ ...ready, ...patch }));
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(1000);
    expect(read().error?.code).toBe("invalid-response");
    expect(read().job?.state).not.toBe("ready");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("reserves the slot and honors cancellation while retrying an uncertain create", async () => {
    const { handle, create, cancel, read } = fixture();
    create.mockResolvedValueOnce({ ok: false, error: { code: "timeout" } });
    await handle.start(options);
    const retried = deferred();
    create.mockReturnValueOnce(retried.promise);
    const pending = handle.retry();
    expect(read().state).toBe("starting");
    await expect(
      handle.start({ ...options, idempotencyKey: "other" }),
    ).rejects.toThrow();
    const stop = handle.cancel();
    retried.resolve(ok(queued));
    await Promise.all([pending, stop]);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(read().job?.state).toBe("cancelled");
  });
  it("does not accept a reused key for a different session", async () => {
    let current = session;
    const { handle, create } = fixture(() => current);
    await handle.start(options);
    current = { ...session, sessionId: "new", resultToken: "next" };
    await expect(handle.start(options)).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("expires even when the ready notification starts an immediate download", async () => {
    const { handle, create, download, read } = fixture();
    create.mockResolvedValue(ok(ready));
    download.mockImplementation(() => new Promise(() => {}));
    handle.subscribe(() => {
      if (read().job?.state === "ready") void handle.download();
    });
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(ready.expiresAt);
    expect(read().job?.state).toBe("expired");
    expect(download.mock.calls[0]![1].aborted).toBe(true);
  });
  it("rejects expired results until Refresh and never replays them via retry", async () => {
    let current = session;
    const { handle, create, read } = fixture(() => current);
    create.mockResolvedValueOnce({ ok: false, error: { code: "expired" } });
    await handle.start(options);
    await handle.retry();
    const next = { ...options, idempotencyKey: "another" };
    await handle.start(next);
    expect(create).toHaveBeenCalledTimes(1);
    expect(read().error?.code).toBe("expired");
    current = { ...session, sessionId: "fresh", resultToken: "new" };
    create.mockResolvedValueOnce(ok({ ...queued, resultToken: "new" }));
    await handle.start(next);
    expect(read().job?.resultToken).toBe("new");
  });
  it("discards provider diagnostic extensions on both transport and job errors", async () => {
    const { handle, create, read } = fixture();
    const error = { ...denied.error, secret: "credential" };
    create.mockResolvedValueOnce({ ok: false, error });
    await handle.start(options);
    expect(read()).toEqual({ state: "error", error: denied.error });
    create.mockResolvedValueOnce(ok({ ...queued, state: "failed", error }));
    await handle.start(options);
    expect(read()).toEqual({ state: "error", error: denied.error });
  });
  it("prevents a status request that ignores cancellation from overwriting or overlapping the replacement poll", async () => {
    const { handle, status, cancel, read } = fixture();
    const poll = deferred();
    status.mockReturnValueOnce(poll.promise);
    cancel.mockResolvedValue(ok({ ...queued, state: "running" }));
    await handle.start(options);
    await vi.advanceTimersByTimeAsync(1000);
    await handle.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenCalledTimes(1);
    poll.resolve(ok(queued));
    await vi.advanceTimersByTimeAsync(0);
    expect(read().job?.state).toBe("running");
    await vi.advanceTimersByTimeAsync(1000);
    expect(status).toHaveBeenCalledTimes(2);
    expect(read().job).toEqual(ready);
  });
  it("does not republish an unchanged ready snapshot on successful delivery", async () => {
    const { handle, create, read } = fixture();
    create.mockResolvedValue(ok(ready));
    await handle.start(options);
    const before = read();
    await handle.download();
    expect(read()).toBe(before);
  });
  it("checks expiry before retrying a download even if the browser paused timers", async () => {
    const { handle, create, read, download } = fixture();
    create.mockResolvedValue(ok(ready));
    download.mockRejectedValueOnce(Error());
    await handle.start(options);
    await handle.download();
    expect(read().error?.code).toBe("transient");
    vi.setSystemTime(ready.expiresAt);
    await handle.retry();
    expect(download).toHaveBeenCalledTimes(1);
    expect(read().job?.state).toBe("expired");
  });
  it("requires Refresh when the server cannot pin the requested version", async () => {
    const { handle, create, read } = fixture();
    create.mockResolvedValue(
      ok({ ...queued, state: "failed", error: { code: "expired" } }),
    );
    await handle.start(options);
    expect(read().job?.state).toBe("failed");
    await handle.start({ ...options, idempotencyKey: "another" });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("bounds options, session identity and job metadata before retention", async () => {
    const id = "a".repeat(257);
    const columns = Array.from({ length: 1025 }, (_, i) => String(i));
    for (const patch of [
      { idempotencyKey: id },
      { registryVersion: id },
      { columns: [id] },
      { columns },
    ]) {
      const { handle, create, read } = fixture();
      await handle.start({ ...options, ...patch });
      expect(read()).toEqual({
        state: "error",
        error: { code: "invalid-query" },
      });
      expect(create).not.toHaveBeenCalled();
    }
    for (const patch of [
      { sessionId: "s".repeat(4097) },
      { resultToken: "v".repeat(4097) },
      { queryKey: "q".repeat(65537) },
    ]) {
      const { handle, create, read } = fixture(() => ({
        ...session,
        ...patch,
      }));
      await handle.start(options);
      expect(read()).toEqual({
        state: "error",
        error: { code: "invalid-query" },
      });
      expect(create).not.toHaveBeenCalled();
    }
    for (const patch of [{ filename: id }, { jobId: id }]) {
      const { handle, create, read } = fixture();
      create.mockResolvedValue(ok({ ...ready, ...patch }));
      await handle.start(options);
      expect(read().error?.code).toBe("invalid-response");
      expect(read().job).toBeUndefined();
    }
    const { handle, read } = fixture();
    await handle.start({
      ...options,
      columns: columns.slice(1),
      idempotencyKey: id.slice(1),
    });
    expect(read().job).toEqual(queued);
  });
  it("limits distinct subscriptions and reclaims capacity on unsubscribe", () => {
    const { handle } = fixture();
    const listeners = Array.from({ length: 256 }, () => () => {});
    const releases = listeners.map(handle.subscribe);
    expect(() => handle.subscribe(listeners[0]!)).not.toThrow();
    expect(() => handle.subscribe(() => {})).toThrow(RangeError);
    releases[0]!();
    expect(() => handle.subscribe(() => {})).not.toThrow();
  });
  it("times out create without releasing its physical slot, then retries with the same key", async () => {
    const { handle, create, read } = fixture();
    const call = deferred();
    create.mockReturnValueOnce(call.promise);
    const start = handle.start(options);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(read().error?.code).toBe("timeout");
    expect(create.mock.calls[0]![1].aborted).toBe(true);
    await start;
    await handle.retry();
    expect(create).toHaveBeenCalledTimes(1);
    call.resolve(ok(ready));
    await vi.advanceTimersByTimeAsync(0);
    expect(read().error?.code).toBe("timeout");
    await handle.retry();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![0]).toBe(create.mock.calls[0]![0]);
    expect(read().job).toEqual(queued);
  });
  it("does not accumulate create calls when a transport ignores repeated source changes", async () => {
    const { handle, create, clear } = fixture();
    const call = deferred();
    create.mockReturnValue(call.promise);
    for (let i = 0; i < 20; i++) {
      void handle.start({ ...options, idempotencyKey: String(i) });
      clear();
    }
    expect(create).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    call.resolve(ok(ready));
  });
  it.each(["status", "cancel", "download"] as const)(
    "times out stalled %s calls without accepting late completion",
    async (action) => {
      const f = fixture();
      const stalled = deferred();
      if (action === "download") {
        f.create.mockResolvedValue(ok(ready));
        f.download.mockImplementationOnce(async () => {
          await stalled.promise;
          return { ok: true, value: undefined };
        });
      } else f[action].mockReturnValueOnce(stalled.promise);
      await f.handle.start(options);
      if (action === "status") await vi.advanceTimersByTimeAsync(1000);
      else void f.handle[action]();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(f.read().error?.code).toBe("timeout");
      expect(f[action].mock.calls[0]![1].aborted).toBe(true);
      await f.handle.retry();
      expect(f[action]).toHaveBeenCalledTimes(1);
      stalled.resolve(ok(ready));
      await vi.advanceTimersByTimeAsync(0);
      expect(f.read().error?.code).toBe("timeout");
      await f.handle.retry();
      expect(f[action]).toHaveBeenCalledTimes(2);
      expect(f.read().error).toBeUndefined();
    },
  );
  it.each(["create", "status"] as const)(
    "includes backoff in the shared %s deadline",
    async (action) => {
      const f = fixture();
      const stalled = deferred();
      f[action]
        .mockResolvedValueOnce({
          ok: false,
          error: { code: "transient", retryAfterMs: 25000 },
        })
        .mockReturnValueOnce(stalled.promise);
      await f.handle.start(options);
      if (action === "status") await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(29999);
      expect(f[action]).toHaveBeenCalledTimes(2);
      expect(f.read().error).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(f.read().error?.code).toBe("timeout");
      expect(vi.getTimerCount()).toBe(0);
      stalled.resolve(ok(ready));
    },
  );
  it("never dispatches a retry after its deadline or accepts success after a clock jump", async () => {
    const f = fixture();
    f.create.mockResolvedValueOnce({
      ok: false,
      error: { code: "transient", retryAfterMs: 45000 },
    });
    await f.handle.start(options);
    await vi.advanceTimersByTimeAsync(30000);
    expect(f.read().error?.code).toBe("timeout");
    expect(f.create).toHaveBeenCalledTimes(1);
    const stalled = deferred();
    f.create.mockReturnValueOnce(stalled.promise);
    const retry = f.handle.retry();
    vi.setSystemTime(60001);
    stalled.resolve(ok(queued));
    await retry;
    expect(f.read().error?.code).toBe("timeout");
    expect(f.read().job).toBeUndefined();
  });
  it("revokes the originating session on a late authoritative denial after timeout and replacement", async () => {
    let current = session;
    const f = fixture(() => current);
    const poll = deferred();
    f.status.mockReturnValueOnce(poll.promise);
    await f.handle.start(options);
    await vi.advanceTimersByTimeAsync(31000);
    f.clear();
    current = { ...session, sessionId: "another" };
    await f.handle.start({ ...options, idempotencyKey: "another" });
    poll.resolve(denied);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.revoke).toHaveBeenCalledWith(session);
    expect(f.read().request?.session).toEqual(current);
  });
  it("revokes the session after purging controls and before notifying listeners, except for range denials", async () => {
    const f = fixture();
    const events: string[] = [];
    f.revoke.mockImplementation(() => events.push("revoke:" + f.read().state));
    f.handle.subscribe(() => events.push(f.read().state));
    f.create.mockResolvedValueOnce(denied).mockResolvedValueOnce({
      ok: false,
      error: { code: "unauthorized", scope: "range" },
    });
    await f.handle.start(options);
    await f.handle.start(options);
    expect(events).toEqual([
      "starting",
      "revoke:error",
      "error",
      "starting",
      "error",
    ]);
    expect(f.revoke).toHaveBeenCalledTimes(1);
  });
  it.each(["status", "cancel"] as const)(
    "handles %s expiry as a missing artifact and permits explicit regeneration",
    async (action) => {
      const f = fixture();
      f[action].mockResolvedValueOnce({
        ok: false,
        error: { code: "expired" },
      });
      await f.handle.start(options);
      if (action === "status") await vi.advanceTimersByTimeAsync(1000);
      else await f.handle.cancel();
      expect(f.read().job).toEqual({ ...queued, state: "expired" });
      await f.handle.start({ ...options, idempotencyKey: "new" });
      expect(f.create).toHaveBeenCalledTimes(2);
    },
  );
  it("skips redundant idle notifications and releases observers before disposal", async () => {
    const { handle, clear, dispose, read } = fixture();
    const listener = vi.fn();
    handle.subscribe(listener);
    const idle = read();
    clear();
    expect(read()).toBe(idle);
    expect(listener).not.toHaveBeenCalled();
    await handle.start(options);
    listener.mockClear();
    dispose();
    expect(listener).not.toHaveBeenCalled();
    expect(read()).toEqual({ state: "idle" });
  });
  it("reserves status capacity before synchronous adapter reentry can cancel", async () => {
    const f = fixture();
    const poll = deferred();
    f.status.mockImplementationOnce(() => {
      void f.handle.cancel();
      return poll.promise;
    });
    f.cancel.mockResolvedValue(ok({ ...queued, state: "running" }));
    await f.handle.start(options);
    await vi.advanceTimersByTimeAsync(3000);
    expect(f.status).toHaveBeenCalledTimes(1);
    expect(f.read().job?.state).toBe("running");
    poll.resolve(ok(queued));
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.status).toHaveBeenCalledTimes(2);
    expect(f.read().job).toEqual(ready);
  });
  it("permits retry again if a manual status retry exhausts its deadline in backoff", async () => {
    const f = fixture();
    f.status
      .mockResolvedValueOnce({ ok: false, error: { code: "timeout" } })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "transient", retryAfterMs: 40_000 },
      });
    await f.handle.start(options);
    await vi.advanceTimersByTimeAsync(1000);
    await f.handle.retry();
    await vi.advanceTimersByTimeAsync(30_000);
    await f.handle.retry();
    expect(f.read().job).toEqual(ready);
  });
});
