import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createNotificationWatch,
  type NotificationReplay,
} from "../notification-watch";
import type {
  PretableRemoteNotice,
  PretableRemoteResult,
  PretableRemoteWatchRequest,
} from "../types";

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const edge = (previous: string, cursor: string) =>
  ({ kind: "changed", previous, cursor }) as const;
const marker = (cursor: string) => ({ kind: "caught-up", cursor }) as const;

function fixture() {
  const starts: string[] = [];
  const changed = vi.fn();
  const updates: NotificationReplay[] = [];
  let next!: (
    step: IteratorResult<PretableRemoteResult<PretableRemoteNotice>>,
  ) => void;
  const watcher = createNotificationWatch(
    (request: PretableRemoteWatchRequest) => {
      starts.push(request.after.cursor);
      return {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise((resolve) => {
              next = resolve;
            }),
        }),
      };
    },
    changed,
  );
  function start(cursor: string, required?: string) {
    const release = vi.fn();
    watcher.start(
      {
        sessionId: cursor,
        resultToken: cursor,
        queryKey: "query",
        rootCount: 0,
        changes: { streamId: "stream", cursor },
      },
      vi.fn(),
      release,
      { required, update: (state) => updates.push(state) },
    );
    return release;
  }
  async function send(notice?: PretableRemoteNotice) {
    next(
      notice
        ? { done: false, value: { ok: true, value: notice } }
        : { done: true, value: undefined },
    );
    await tick();
  }
  return { start, starts, changed, updates, send, watcher };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("remembers C during a pull to B and rejects a provisional checkpoint at D", async () => {
  const { start, starts, updates, send, changed, watcher } = fixture();
  const release = start("A");
  await tick();
  await send(marker("A"));
  await send(edge("A", "B"));
  expect(updates.at(-1)).toMatchObject({ cursor: "B", caughtUp: true });
  await send(edge("B", "C"));
  await send(edge("B", "C"));
  expect(updates.map((state) => state.cursor)).toEqual(["A", "B", "C"]);
  start("B", updates.at(-1)!.cursor);
  await tick();
  expect(starts).toEqual(["A"]);
  await send();
  expect(release).toHaveBeenCalledOnce();
  expect(starts).toEqual(["A", "B"]);
  await send(edge("B", "D"));
  await send(marker("D"));
  expect(updates.at(-1)).toMatchObject({
    cursor: "B",
    required: "C",
    caughtUp: false,
    reconnecting: true,
  });
  expect(changed).toHaveBeenLastCalledWith("updates-reconnecting");
  await tick(999);
  expect(starts).toHaveLength(2);
  await tick(1);
  expect(starts).toEqual(["A", "B", "B"]);
  await send(edge("B", "C"));
  await send(edge("C", "D"));
  expect(updates.at(-1)).toMatchObject({ cursor: "D", caughtUp: false });
  await send(marker("D"));
  expect(
    updates.filter((state) => state.caughtUp).map((state) => state.cursor),
  ).toEqual(["A", "B", "C", "D"]);
  await send(edge("wrong", "E"));
  expect(updates.at(-1)).toMatchObject({
    cursor: "D",
    caughtUp: false,
    reconnecting: true,
  });
  await tick(1000);
  expect(starts.at(-1)).toBe("D");
  await send({ kind: "gap" });
  expect(changed).toHaveBeenLastCalledWith("refresh-required");
  watcher.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("discards provisional progress across EOF, early checkpoints and exhaustion", async () => {
  const { start, starts, changed, send, updates } = fixture();
  const release = start("B", "C");
  await tick();
  await send(marker("B"));
  await tick(1000);
  await send(edge("B", "D"));
  await send();
  await tick(2000);
  await send(edge("B", "D"));
  await send(marker("D"));
  await tick(4000);
  await send(edge("B", "D"));
  await send(marker("D"));
  expect(starts).toEqual(["B", "B", "B", "B"]);
  expect(updates.some((state) => state.caughtUp || state.cursor !== "B")).toBe(
    false,
  );
  expect(changed).toHaveBeenLastCalledWith("refresh-required");
  expect(release).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("advances the recovery cursor only after crossing the required boundary", async () => {
  const { start, starts, send, updates, watcher } = fixture();
  start("B", "z");
  await tick();
  await send(edge("B", "D"));
  await send(edge("D", "z"));
  await send(edge("z", "0"));
  await send();
  await tick(1000);
  expect(starts).toEqual(["B", "0"]);
  await send(marker("0"));
  expect(updates.at(-1)).toMatchObject({ cursor: "0", caughtUp: true });
  watcher.dispose();
  await send();
});

it("retains the old physical watch through the successor's close deadline", async () => {
  const { start, starts, send, changed } = fixture();
  const release = start("A");
  await tick();
  const pending = start("B", "C");
  await tick(45_000);
  expect(changed).toHaveBeenLastCalledWith("refresh-required");
  expect(pending).toHaveBeenCalledOnce();
  expect(release).not.toHaveBeenCalled();
  await send();
  expect(release).toHaveBeenCalledOnce();
  expect(starts).toEqual(["A"]);
});

it("invalidates staging before a disconnect can reenter the model through abort", async () => {
  const caughtUpAtAbort: boolean[] = [];
  let caughtUp = false;
  const watcher = createNotificationWatch(
    ({ signal }) => ({
      async *[Symbol.asyncIterator]() {
        signal.addEventListener("abort", () => caughtUpAtAbort.push(caughtUp));
        yield { ok: true, value: marker("A") } as const;
        yield { ok: true, value: edge("wrong", "B") } as const;
      },
    }),
    vi.fn(),
  );
  watcher.start(
    {
      sessionId: "A",
      resultToken: "A",
      queryKey: "query",
      rootCount: 0,
      changes: { streamId: "stream", cursor: "A" },
    },
    vi.fn(),
    vi.fn(),
    {
      update: (state) => {
        caughtUp = state.caughtUp;
      },
    },
  );
  await tick();
  expect(caughtUpAtAbort).toEqual([false]);
  watcher.dispose();
});
