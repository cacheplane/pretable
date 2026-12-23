import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLiveClock } from "../live-clock";
import { createRemoteScheduler } from "../scheduler";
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

function fixture(update?: (state: NotificationReplay) => void) {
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
      {
        required,
        update: (state) => {
          updates.push(state);
          update?.(state);
        },
      },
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

it.each([
  [edge("wrong", "C"), "updates-reconnecting"],
  [{ kind: "gap" }, "refresh-required"],
  [edge("B", ""), "refresh-required"],
] as const)(
  "invalidates staging before abort can resume a pull after %j",
  async (notice, status) => {
    let replay: NotificationReplay | undefined;
    const scheduler = createRemoteScheduler();
    const pull = vi.fn(
      async () => ({ ok: true, value: "unexpected" }) as const,
    );
    const clock = createLiveClock<string>({
      schedule: scheduler.schedule,
      target: () =>
        replay?.caughtUp ? { generation: 1, cursor: replay.cursor } : undefined,
      begin: () => ({ pull, accept: vi.fn(), discard: vi.fn(), fail: vi.fn() }),
    });
    const changed = vi.fn();
    const resume = vi.fn(() => clock.wake());
    const watcher = createNotificationWatch(
      ({ signal }) => ({
        async *[Symbol.asyncIterator]() {
          signal.addEventListener("abort", resume);
          yield { ok: true, value: marker("A") } as const;
          yield { ok: true, value: edge("A", "B") } as const;
          yield { ok: true, value: notice } as const;
        },
      }),
      changed,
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
          replay = state;
        },
      },
    );
    await tick();
    expect(resume).toHaveBeenCalledOnce();
    expect(pull).not.toHaveBeenCalled();
    expect(changed).toHaveBeenLastCalledWith(status);
    watcher.dispose();
    clock.dispose();
    scheduler.dispose();
  },
);

it("preserves a successor started while a gap invalidates replay", async () => {
  const { start, starts, send, changed, watcher } = fixture((state) => {
    if (!state.caughtUp) start("D");
  });
  const released = start("A");
  await tick();
  await send(marker("A"));
  await send({ kind: "gap" });
  expect(starts).toEqual(["A", "D"]);
  expect(changed).not.toHaveBeenCalledWith("refresh-required");
  expect(released).toHaveBeenCalledOnce();
  await send(marker("D"));
  expect(changed).toHaveBeenLastCalledWith("watching");
  watcher.dispose();
  await send();
});
