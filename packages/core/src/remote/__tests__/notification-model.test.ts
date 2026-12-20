import { describe, expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import type { PretableRemoteModelOptions } from "../model-types";
import { remoteGroupId } from "../query";
import {
  aggregate,
  capabilities,
  groupedQuery,
  session,
  summary,
  type Row,
  type Columns,
} from "./fixtures/responses";
import type {
  PretableRemoteExportAdapter,
  PretableRemoteProvider,
  PretableRemoteNotice,
  PretableRemoteResult,
  PretableRemotePosition,
  PretableRemoteWatchRequest,
} from "../types";

const flush = async () => {
  for (let i = 0; i < 64; i++) await Promise.resolve();
};
const europe = [{ columnId: "value", key: 2 }];
const asia = [{ columnId: "value", key: 1 }];
const query = {
  ...groupedQuery,
  groupSort: [{ ...groupedQuery.groupSort[0]!, direction: "desc" as const }],
};
function setup(
  position?: PretableRemotePosition,
  ignoreAbort = false,
  rootCount = 2,
  limits?: PretableRemoteModelOptions["limits"],
  blockSize = 100,
  exportAdapter?: PretableRemoteExportAdapter,
) {
  let opens = 0;
  const watched: PretableRemoteWatchRequest[] = [];
  const sends: ((
    result: PretableRemoteResult<PretableRemoteNotice>,
  ) => void)[] = [];
  const reads = vi.fn();
  const released = vi.fn();
  const provider: PretableRemoteProvider<Row, Columns> = {
    capabilities,
    open: vi.fn(),
    notifications: {
      async open(_, queryKey) {
        const version = opens++ === 0 ? "A" : "B";
        return {
          ok: true,
          value: {
            ...session,
            queryKey,
            rootCount,
            sessionId: "s" + opens,
            resultToken: version,
            changes: position ?? { streamId: "feed", cursor: version },
          },
        };
      },
      async *watch(request) {
        watched.push(request);
        while (!request.signal.aborted) {
          const result = await new Promise<
            PretableRemoteResult<PretableRemoteNotice> | undefined
          >((resolve) => {
            sends[watched.length - 1] = resolve;
            if (!ignoreAbort)
              request.signal.addEventListener(
                "abort",
                () => resolve(undefined),
                { once: true },
              );
          });
          if (!result) return;
          yield result;
        }
      },
    },
    async read(request) {
      reads(request);
      const first = request.resultToken === "A";
      const groups = [europe, asia].map((route, i) => ({
        kind: "group" as const,
        id: remoteGroupId(route),
        route,
        label: i ? "Asia" : "Europe",
        childCount: (first ? !i : i) ? 2 : 1,
        aggregates: { sum: aggregate(first ? 30 : i ? 40 : 25) },
      }));
      const leaves = (
        first
          ? [
              ["a", 10],
              ["b", 20],
            ]
          : [["b", 25]]
      ).map(([id, value]) => ({
        kind: "leaf" as const,
        id: String(id),
        row: { value: Number(value) },
      }));
      const entries = request.route.length
        ? leaves
        : groups.slice(0, rootCount);
      return {
        ok: true,
        value: {
          ...request,
          entries: entries.slice(request.start, request.end),
          siblingCount: entries.length,
        },
      };
    },
    async summary(s, scope) {
      return {
        ok: true,
        value: {
          ...summary(
            (s.resultToken === "A" ? 60 : 65) + (scope === "all" ? 40 : 0),
          ),
          ...s,
          scope,
        },
      };
    },
    release: async (s) => {
      released(s);
    },
  };
  const model = createRemoteModel(provider, {
    notifications: true,
    exportAdapter,
    blockSize,
    limits,
  });
  return { model, provider, watched, reads, released, sends };
}

describe("watched remote model", () => {
  it("requires explicit opt-in and a matching adapter", () => {
    const { provider, model } = setup();
    expect(() =>
      createRemoteModel(
        { ...provider, notifications: undefined },
        { notifications: true },
      ),
    ).toThrow();
    const plain = createRemoteModel(provider);
    expect(plain.getNotificationStatus()).toBe("off");
    plain.dispose();
    model.dispose();
  });
  it("leaves the accepted grouped view intact until explicit Refresh and watches from the new cut", async () => {
    const { model, reads, provider, watched, sends, released } = setup();
    const frames: string[] = [];
    model.subscribe(() => {
      const s = model.getSnapshot();
      if (s.status.state === "ready")
        frames.push(
          s.status.session.resultToken + " " + model.getNotificationStatus(),
        );
    });
    await model.setQuery(query);
    await flush();
    expect(provider.open).not.toHaveBeenCalled();
    expect(watched[0]?.after.cursor).toBe("A");
    expect(reads.mock.calls[0]![0]).not.toHaveProperty("changes");
    expect(model.getStatus()).not.toHaveProperty("session.changes");
    model.setExpanded(remoteGroupId(europe), true);
    await model.demandViewport({ start: 0, end: 4 });
    await model.requestSummary("filtered");
    await model.requestSummary("all");
    const view = model.getSnapshot();
    expect(view.displayCount).toBe(4);
    expect(view.getAncestorIds?.(1)).toEqual([remoteGroupId(europe)]);
    expect(view.readSlot(1)).toMatchObject({ node: { id: "a" } });
    expect(view.getSummary("all")).toMatchObject({
      summary: { values: { sum: { value: 100 } } },
    });
    const before = reads.mock.calls.length;
    sends[0]!({
      ok: true,
      value: { kind: "changed", previous: "A", cursor: "B" },
    });
    await flush();
    expect(model.getNotificationStatus()).toBe("updates-available");
    expect(model.getSnapshot()).toBe(view);
    expect(reads).toHaveBeenCalledTimes(before);
    await model.refresh();
    await flush();
    expect(watched[1]?.after.cursor).toBe("B");
    expect(released.mock.calls[0]![0]).not.toHaveProperty("changes");
    expect(model.getSnapshot().displayCount).toBe(3);
    expect(model.getSnapshot().getSummary("all").state).not.toBe("ready");
    expect(frames).not.toContain("B updates-available");
    expect(frames).toContain("B checking");
    await model.requestSummary("filtered");
    await model.requestSummary("all");
    expect(model.getSnapshot().getSummary("filtered")).toMatchObject({
      summary: { values: { sum: { value: 65 } } },
    });
    expect(model.getSnapshot().getSummary("all")).toMatchObject({
      summary: { values: { sum: { value: 105 } } },
    });
    sends[1]!({
      ok: true,
      value: { kind: "changed", previous: "B", cursor: "C" },
    });
    await flush();
    expect(model.getNotificationStatus()).toBe("updates-available");
    model.dispose();
    await flush();
    expect(model.getDiagnostics()).toMatchObject({
      metadataBytes: 0,
      ingressBytes: 0,
    });
  });
  it("rejects invalid positions before root reads and releases the base session", async () => {
    const { model, reads, released } = setup({
      streamId: "feed",
      cursor: "é".repeat(129),
    });
    await model.setQuery(query);
    expect(reads).not.toHaveBeenCalled();
    expect(model.getStatus()).toMatchObject({
      state: "error",
      error: { code: "invalid-response" },
    });
    expect(released).toHaveBeenCalledTimes(1);
    model.dispose();
  });
  it("watches an empty root, purges on denial and stops the session", async () => {
    const { model, sends } = setup(undefined, false, 0);
    await model.setQuery(query);
    await flush();
    expect(model.getStatus().state).toBe("ready");
    sends[0]!({ ok: false, error: { code: "unauthorized", scope: "session" } });
    await flush();
    expect(model.getStatus()).toMatchObject({
      state: "error",
      error: { code: "unauthorized" },
    });
    expect(model.getNotificationStatus()).toBe("off");
    model.dispose();
  });
  it("rejects a watch that would starve range reads", async () => {
    const { model, watched } = setup(undefined, false, 2, {
      ingressBytes: 16 * 1024 * 1024,
    });
    await model.setQuery(query);
    expect(model.getStatus().state).toBe("ready");
    expect(model.getNotificationStatus()).toBe("refresh-required");
    expect(watched).toHaveLength(0);
    model.dispose();
  });
});

it("retiring denial purges only the exact old view while a replacement opens", async () => {
  const { model, sends, provider, reads } = setup(
    undefined,
    true,
    2,
    undefined,
    1,
  );
  await model.setQuery(query);
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const open = provider.notifications!.open;
  provider.notifications!.open = async (...args) => {
    await paused;
    return open(...args);
  };
  const refreshing = model.refresh();
  expect(model.getStatus().state).toBe("stale");
  await model.demandViewport({ start: 1, end: 2 });
  sends[0]!({ ok: false, error: { code: "unauthorized", scope: "session" } });
  await flush();
  expect(model.getSnapshot().residentCount).toBe(0);
  resume();
  await refreshing;
  await flush();
  expect(reads.mock.calls.at(-1)?.[0]).toMatchObject({
    start: 1,
    resultToken: "B",
  });
  expect(model.getStatus()).toMatchObject({
    state: "ready",
    session: { resultToken: "B" },
  });
  model.dispose();
  sends[1]?.({ ok: true, value: { kind: "gap" } });
});
it("a denial after handover cannot erase a new accepted root", async () => {
  const { model, sends, watched } = setup(undefined, true);
  await model.setQuery(query);
  await model.refresh();
  expect(watched).toHaveLength(1);
  sends[0]!({ ok: false, error: { code: "unauthorized", scope: "session" } });
  await flush();
  expect(model.getStatus()).toMatchObject({
    state: "ready",
    session: { resultToken: "B" },
  });
  expect(watched[1]?.after.cursor).toBe("B");
  model.dispose();
  sends[1]!({ ok: true, value: { kind: "gap" } });
});
it("keeps a gap readable, then shows the stale view on failed Refresh", async () => {
  const { model, sends, provider } = setup();
  await model.setQuery(query);
  sends[0]!({ ok: true, value: { kind: "gap" } });
  await flush();
  expect(model.getNotificationStatus()).toBe("refresh-required");
  expect(model.getStatus().state).toBe("ready");
  provider.notifications!.open = async () => ({
    ok: false,
    error: { code: "expired" },
  });
  await model.refresh();
  expect(model.getStatus().state).toBe("stale");
  expect(model.getNotificationStatus()).toBe("refresh-required");
  model.dispose();
});
it("drops protected content and notices on an invalid auth replacement", async () => {
  const { model, sends } = setup();
  await model.setQuery(query);
  sends[0]!({
    ok: true,
    value: { kind: "changed", previous: "A", cursor: "B" },
  });
  await flush();
  await model.setQuery({ ...query, authScope: "another", registryVersion: "" });
  expect(model.getSnapshot().residentCount).toBe(0);
  expect(model.getNotificationStatus()).toBe("off");
  model.dispose();
});

it("purges protected data before revocation abort or release can reenter", async () => {
  const { model, watched, sends, provider } = setup();
  const observed: number[] = [];
  provider.release = async () => {
    observed.push(model.getSnapshot().residentCount);
  };
  await model.setQuery(query);
  watched[0]!.signal.addEventListener("abort", () =>
    observed.push(model.getSnapshot().residentCount),
  );
  sends[0]!({ ok: false, error: { code: "unauthorized", scope: "session" } });
  await flush();
  expect(observed).toEqual([0, 0]);
  model.dispose();
});
it("exposes the accepted generation while Refresh still displays a retiring view", async () => {
  const { model } = setup();
  await model.setQuery(query);
  const generation = model.getSnapshot().generation;
  const request = model.refresh();
  expect(model.getSnapshot().acceptedGeneration).toBe(generation);
  await request;
  expect(model.getSnapshot().acceptedGeneration).toBe(generation + 1);
  model.dispose();
});

it("clears a rejected cross-scope view before releasing the prior session", async () => {
  const { model, provider } = setup();
  let observed = -1;
  provider.release = async () => {
    observed = model.getSnapshot().residentCount;
  };
  await model.setQuery(query);
  await model.setQuery({ ...query, authScope: "other", registryVersion: "" });
  expect(observed).toBe(0);
  model.dispose();
});
it("retains authorized A if replacement B fails consistency before publication", async () => {
  const { model, provider } = setup();
  await model.setQuery(query);
  provider.read = async () => ({ ok: false, error: { code: "consistency" } });
  await model.refresh();
  expect(model.getStatus()).toMatchObject({
    state: "stale",
    session: { resultToken: "A" },
  });
  expect(model.getNotificationStatus()).toBe("refresh-required");
  model.dispose();
});

it.each(["checkpoint", "retry"])(
  "checks expiry before %s with an injected clock",
  async (phase) => {
    let now = 0;
    const { provider, watched, sends } = setup();
    const open = provider.notifications!.open;
    provider.notifications!.open = async (...args) => {
      const result = await open(...args);
      return result.ok
        ? { ok: true, value: { ...result.value, expiresAt: 10 } }
        : result;
    };
    const model = createRemoteModel(provider, {
      notifications: true,
      now: () => now,
    });
    await model.setQuery(query);
    vi.useFakeTimers();
    try {
      if (phase === "retry") {
        sends[0]!({ ok: false, error: { code: "transient" } });
        await vi.advanceTimersByTimeAsync(0);
        now = 11;
        await vi.advanceTimersByTimeAsync(1000);
      } else {
        now = 11;
        sends[0]!({ ok: true, value: { kind: "caught-up", cursor: "A" } });
        await flush();
      }
      expect(model.getStatus().state).toBe("stale");
      expect(watched).toHaveLength(1);
      expect(model.getNotificationStatus()).toBe("refresh-required");
    } finally {
      model.dispose();
      vi.useRealTimers();
    }
  },
);

it("releases a valid session without executing a malformed cursor accessor", async () => {
  const get = vi.fn(() => "header");
  const position = Object.defineProperty({ streamId: "ok" }, "cursor", {
    enumerable: true,
    get,
  }) as PretableRemotePosition;
  const { model, released } = setup(position);
  await model.setQuery(query);
  expect(model.getStatus()).toMatchObject({ state: "error" });
  expect(get).not.toHaveBeenCalled();
  expect(released).toHaveBeenCalledOnce();
  model.dispose();
});

it("replays a commit made during root admission without retargeting a captured result", async () => {
  const { model, provider, watched, reads } = setup();
  await model.setQuery(query);
  const captured = model.getStatus();
  if (captured.state !== "ready") throw Error("Expected version A");
  const open = provider.notifications!.open;
  const read = provider.read;
  const watch = provider.notifications!.watch;
  const trace: string[] = [];
  provider.notifications!.open = async (...args) => {
    const result = await open(...args);
    trace.push("open B");
    return result;
  };
  provider.read = async (...args) => {
    trace.push("commit C");
    return read(...args);
  };
  provider.notifications!.watch = async function* (request) {
    trace.push("watch " + request.after.cursor);
    yield { ok: true, value: { kind: "changed", previous: "B", cursor: "C" } };
    yield { ok: true, value: { kind: "caught-up", cursor: "C" } };
    yield* watch(request);
  };
  await model.refresh();
  await flush();
  expect(trace).toEqual(["open B", "commit C", "watch B"]);
  expect(model.getNotificationStatus()).toBe("updates-available");
  expect(model.getStatus()).toMatchObject({
    state: "ready",
    session: { resultToken: "B" },
  });
  expect(captured.session.resultToken).toBe("A");
  expect(watched).toHaveLength(2);
  expect(reads).toHaveBeenCalledTimes(2);
  model.dispose();
});
it("charges constant subscription metadata and publishes one status per burst", async () => {
  const { model, sends, reads } = setup();
  await model.setQuery(query);
  await flush();
  const snapshot = model.getSnapshot();
  const initial = model.getDiagnostics();
  const observed = vi.fn();
  const off = model.subscribe(observed);
  const baseline = model.getDiagnostics();
  for (let i = 0; i < 100; i++) {
    sends[0]!({
      ok: true,
      value: {
        kind: "changed",
        previous: i === 0 ? "A" : String(i),
        cursor: String(i + 1),
      },
    });
    await flush();
  }
  expect(observed).toHaveBeenCalledOnce();
  expect(model.getSnapshot()).toBe(snapshot);
  expect(reads).toHaveBeenCalledOnce();
  expect(model.getDiagnostics()).toEqual(baseline);
  off();
  expect(model.getDiagnostics()).toEqual(initial);
  model.dispose();
  await flush();
  expect(model.getDiagnostics()).toMatchObject({
    metadataBytes: 0,
    ingressBytes: 0,
  });
});

describe("export from a watched result", () => {
  const options = {
    columns: ["value"],
    registryVersion: "1",
    idempotencyKey: "csv",
  };
  async function exporting(
    ignoreAbort = false,
    limits?: PretableRemoteModelOptions["limits"],
  ) {
    const create = vi.fn<PretableRemoteExportAdapter["create"]>(
      async ({ session }) => ({
        ok: true as const,
        value: {
          state: "ready" as const,
          jobId: "job-" + session.resultToken,
          createdAt: Date.now(),
          queryKey: session.queryKey,
          resultToken: session.resultToken,
          filename: session.resultToken + ".csv",
          format: "csv" as const,
          recordCount: 3,
          expiresAt: Date.now() + 60_000,
        },
      }),
    );
    const download = vi
      .fn<PretableRemoteExportAdapter["download"]>()
      .mockResolvedValue({ ok: true, value: undefined });
    const f = setup(undefined, ignoreAbort, 2, limits, 100, {
      create,
      download,
      status: vi.fn(),
      cancel: vi.fn(),
    });
    await f.model.setQuery(query);
    await flush();
    const job = f.model.exportJob!;
    await job.start(options);
    return { ...f, job, create, download };
  }

  it("keeps the original CSV through a notice and Refresh without exposing a feed cursor", async () => {
    const { model, job, sends, create, download, reads } = await exporting();
    try {
      const original = job.getSnapshot();
      expect(create.mock.calls[0]![0].session).not.toHaveProperty("changes");
      sends[0]!({
        ok: true,
        value: { kind: "changed", previous: "A", cursor: "B" },
      });
      await flush();
      expect(model.getNotificationStatus()).toBe("updates-available");
      await model.refresh();
      await flush();
      expect(model.getStatus()).toMatchObject({
        session: { resultToken: "B" },
      });
      expect(job.getSnapshot()).toBe(original);
      expect(original.job).toMatchObject({ state: "ready", resultToken: "A" });
      await job.download();
      expect(download).toHaveBeenCalledWith("job-A", expect.anything());
      expect(create).toHaveBeenCalledTimes(1);
      expect(reads).toHaveBeenCalledTimes(2);
    } finally {
      model.dispose();
    }
  });
  it.each(["denial", "scope change"] as const)(
    "clears download controls before feed abort on %s",
    async (reason) => {
      const { model, job, watched, sends, download } = await exporting();
      try {
        const observed: string[] = [];
        const feeds: string[] = [];
        job.subscribe(() => feeds.push(model.getNotificationStatus()));
        watched[0]!.signal.addEventListener("abort", () => {
          observed.push(job.getSnapshot().state);
          void job.download();
        });
        if (reason === "denial") {
          sends[0]!({
            ok: false,
            error: { code: "unauthorized", scope: "session" },
          });
        } else await model.setQuery({ ...query, authScope: "other" });
        await flush();
        expect(observed).toEqual(["idle"]);
        expect(feeds).toEqual(["off"]);
        expect(download).not.toHaveBeenCalled();
        expect(job.getSnapshot()).toEqual({ state: "idle" });
      } finally {
        model.dispose();
      }
    },
  );
  it.each(["source", "authScope"] as const)(
    "hides the old rows from CSV observers when %s changes after a refused query",
    async (field) => {
      const { model, job, download } = await exporting(false, {
        metadataBytes: 60_000,
      });
      try {
        await model.setQuery({ ...query, search: "x".repeat(60_000) });
        expect(model.getDiagnostics().capacity).toBeDefined();
        expect(model.getStatus().state).toBe("stale");
        expect(model.getSnapshot().residentCount).toBe(2);
        expect(job.getSnapshot().job?.state).toBe("ready");

        const observed: ReturnType<typeof model.getSnapshot>[] = [];
        const unsubscribe = job.subscribe(() => {
          observed.push(model.getSnapshot());
          void job.download();
        });
        const replacement = model.setQuery({ ...query, [field]: "other" });
        unsubscribe();
        expect(observed).toHaveLength(1);
        expect(job.getSnapshot().state).toBe("idle");
        expect([...observed[0]!.loadedEntries()]).toEqual([]);
        expect(observed[0]!.status.state).toBe("loading");
        expect(observed[0]!.readSlot(0)).toBeUndefined();
        await replacement;
        expect(download).not.toHaveBeenCalled();
        expect(model.getStatus()).toMatchObject({
          state: "ready",
          session: { resultToken: "B" },
        });
      } finally {
        model.dispose();
      }
    },
  );
  it("stops the matching watch on export denial but preserves a newer watch", async () => {
    const { model, job, watched, download } = await exporting();
    try {
      await model.refresh();
      await flush();
      download.mockResolvedValue({
        ok: false,
        error: { code: "unauthorized", scope: "session" },
      });
      await job.download();
      expect(watched[1]!.signal.aborted).toBe(false);
      expect(model.getStatus()).toMatchObject({
        session: { resultToken: "B" },
      });
      await job.start({ ...options, idempotencyKey: "second" });
      await job.download();
      expect(watched[1]!.signal.aborted).toBe(true);
      expect(model.getStatus().state).toBe("error");
      expect(model.getNotificationStatus()).toBe("off");
      expect(job.getSnapshot().job).toBeUndefined();
    } finally {
      model.dispose();
    }
  });

  it.each(["A", "B"] as const)(
    "applies a late feed denial for A only to its own export while tracking %s",
    async (retained) => {
      const { model, job, sends, watched, download } = await exporting(true);
      try {
        await model.refresh();
        if (retained === "B")
          await job.start({ ...options, idempotencyKey: "new" });
        sends[0]!({
          ok: false,
          error: { code: "unauthorized", scope: "session" },
        });
        await flush();
        expect(model.getStatus()).toMatchObject({
          state: "ready",
          session: { resultToken: "B" },
        });
        expect(watched[1]?.signal.aborted).toBe(false);
        expect(job.getSnapshot().job?.resultToken).toBe(
          retained === "A" ? undefined : "B",
        );
        await job.download();
        expect(download).toHaveBeenCalledTimes(retained === "A" ? 0 : 1);
      } finally {
        model.dispose();
        sends[1]?.({ ok: true, value: { kind: "gap" } });
      }
    },
  );
  it("removes an old export on late session denial from a summary read", async () => {
    const { model, job, provider, watched } = await exporting();
    try {
      let deny!: () => void;
      provider.summary = () =>
        new Promise((resolve) => {
          deny = () =>
            resolve({
              ok: false,
              error: { code: "unauthorized", scope: "session" },
            });
        });
      const reading = model.requestSummary("filtered");
      await flush();
      await model.refresh();
      deny();
      await reading;
      await flush();
      expect(model.getStatus()).toMatchObject({
        state: "ready",
        session: { resultToken: "B" },
      });
      expect(watched[1]?.signal.aborted).toBe(false);
      expect(job.getSnapshot().request).toBeUndefined();
    } finally {
      model.dispose();
    }
  });
});
