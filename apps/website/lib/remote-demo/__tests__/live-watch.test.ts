// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { provider } from "../../../content/examples/remote-live/provider";

function watch(value: unknown) {
  const fetcher = vi.fn(async () => Response.json({ ok: true, value }));
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  const after = { streamId: "stations-v1", cursor: "12" };
  const iterator = provider
    .notifications!.watch({
      after,
      signal: controller.signal,
      session: {
        sessionId: "test",
        queryKey: "public",
        rootCount: 3,
        resultToken: "12",
        changes: after,
      },
    })
    [Symbol.asyncIterator]();
  return { iterator, controller, fetcher };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const checkpoint = { kind: "caught-up", cursor: "12" };
it("rejects a missing poll delay without starting a tight loop", async () => {
  const { iterator, fetcher } = watch({ notices: [checkpoint] });
  expect((await iterator.next()).value).toEqual({
    ok: false,
    error: { code: "invalid-response" },
  });
  expect((await iterator.next()).done).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("checks for missed notices in a hidden tab and cancels an idle wait", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const { iterator, controller, fetcher } = watch({
    notices: [checkpoint],
    delay: 3000,
  });
  expect((await iterator.next()).value).toEqual({
    ok: true,
    value: checkpoint,
  });
  for (let i = 0; i < 20; i++) {
    const next = iterator.next();
    await vi.advanceTimersByTimeAsync(12000);
    expect((await next).value).toEqual({ ok: true, value: checkpoint });
  }
  const pending = iterator.next();
  controller.abort();
  expect((await pending).done).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(21);
  expect(vi.getTimerCount()).toBe(0);
});
