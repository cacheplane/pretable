import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

import { useRemoteModel } from "../remote/use-remote-model";
import { fixture } from "./remote-fixture";

function managedFixture() {
  const { provider, query, model } = fixture(false, 1);
  model.dispose();
  vi.spyOn(provider, "open");
  vi.spyOn(provider, "release");
  return { provider, query };
}

afterEach(cleanup);

test("opens one managed session after commit and disposes only on real unmount", async () => {
  const { provider: remoteProvider, query } = managedFixture();
  const input = { remoteProvider, remoteQuery: query };
  function Probe() {
    useRemoteModel(input);
    return null;
  }
  renderToString(<Probe />);
  expect(remoteProvider.open).not.toHaveBeenCalled();

  const { result, unmount } = renderHook(() => useRemoteModel(input), {
    wrapper: StrictMode,
  });
  const model = result.current;
  await waitFor(() => expect(model?.getStatus().state).toBe("ready"));
  expect(remoteProvider.open).toHaveBeenCalledTimes(1);
  expect(remoteProvider.read).toHaveBeenCalledTimes(1);
  expect(remoteProvider.release).not.toHaveBeenCalled();
  unmount();
  await waitFor(() => expect(remoteProvider.release).toHaveBeenCalledTimes(1));
  expect(model?.getStatus().state).toBe("disposed");
  expect(model?.getDiagnostics().listeners).toBe(0);
});

test("borrows an external model without owning its query or lifetime", async () => {
  const { provider, model: remoteModel, query } = fixture();
  vi.spyOn(provider, "open");
  vi.spyOn(provider, "release");
  const { result, unmount } = renderHook(
    () => useRemoteModel({ remoteModel }),
    { wrapper: StrictMode },
  );
  expect(result.current).toBe(remoteModel);
  expect(provider.open).not.toHaveBeenCalled();
  await remoteModel.setQuery(query);
  unmount();
  await Promise.resolve();
  expect(remoteModel.getStatus().state).toBe("ready");
  expect(provider.release).not.toHaveBeenCalled();
  remoteModel.dispose();
});

test("keeps inline options stable through query handover but replaces changed options and providers", async () => {
  const { provider: first, query } = managedFixture();
  const { provider: second } = managedFixture();
  const { result, rerender } = renderHook(
    ({ provider, locale, limit }) =>
      useRemoteModel({
        remoteProvider: provider,
        remoteQuery: { ...query, locale },
        remoteOptions: { blockSize: 1, limits: { payloadEntries: limit } },
      }),
    { initialProps: { provider: first, locale: "en", limit: 2 } },
  );
  const model = result.current!;
  await waitFor(() => expect(model.getStatus().state).toBe("ready"));
  rerender({ provider: first, locale: "en", limit: 2 });
  expect(result.current).toBe(model);
  expect(first.open).toHaveBeenCalledTimes(1);
  rerender({ provider: first, locale: "fr", limit: 2 });
  expect(result.current).toBe(model);
  expect(model.getStatus().state).toBe("stale");
  expect(model.readSlot(0)?.kind).toBe("loaded");
  await waitFor(() => expect(model.getStatus().state).toBe("ready"));
  expect(first.open).toHaveBeenCalledTimes(2);
  rerender({ provider: first, locale: "fr", limit: 3 });
  const resized = result.current!;
  expect(resized).not.toBe(model);
  await waitFor(() => expect(resized.getStatus().state).toBe("ready"));
  expect(model.getStatus().state).toBe("disposed");
  rerender({ provider: second, locale: "fr", limit: 3 });
  expect(result.current).not.toBe(resized);
  await waitFor(() => expect(result.current?.getStatus().state).toBe("ready"));
  expect(resized.getStatus().state).toBe("disposed");
  expect(second.open).toHaveBeenCalledTimes(1);
});

function renderScopedModel() {
  const { provider, query } = managedFixture();
  const hook = renderHook(
    (remoteQuery) => {
      const model = useRemoteModel({ remoteProvider: provider, remoteQuery });
      return { model, duringRender: model?.readSlot(0) };
    },
    { initialProps: query },
  );
  return { provider, query, ...hook };
}

test.each(["source", "authScope"] as const)(
  "never exposes protected rows while rendering a new %s",
  async (field) => {
    const { provider, query, result, rerender } = renderScopedModel();
    const previous = result.current.model!;
    await waitFor(() => expect(previous.getStatus().state).toBe("ready"));
    expect(previous.readSlot(0)?.kind).toBe("loaded");
    rerender({ ...query, [field]: "other" });
    expect(result.current.duringRender).toBeUndefined();
    expect(result.current.model).not.toBe(previous);
    await waitFor(() => expect(previous.getStatus().state).toBe("disposed"));
    expect(provider.release).toHaveBeenCalledTimes(1);
  },
);

test("does not invoke an untrusted scope getter or reuse the authorized view", async () => {
  const { provider, query, result, rerender } = renderScopedModel();
  await waitFor(() =>
    expect(result.current.model?.getStatus().state).toBe("ready"),
  );
  const getter = vi.fn(() => query.authScope);
  rerender(Object.defineProperty({ ...query }, "authScope", { get: getter }));
  expect(getter).not.toHaveBeenCalled();
  expect(result.current.duringRender).toBeUndefined();
  expect(provider.open).toHaveBeenCalledTimes(1);
});

test("expires an idle managed view without automatically opening a replacement", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    const { provider, query } = managedFixture();
    let id = 0;
    vi.mocked(provider.open).mockImplementation(async (_, queryKey) => ({
      ok: true,
      value: {
        queryKey,
        sessionId: String(++id),
        resultToken: "version",
        rootCount: 1,
        expiresAt: Date.now() + 1000,
      },
    }));
    const { result, unmount } = renderHook(() =>
      useRemoteModel({ remoteProvider: provider, remoteQuery: query }),
    );
    const model = result.current!;
    await vi.advanceTimersByTimeAsync(999);
    expect(model.getStatus().state).toBe("ready");
    await vi.advanceTimersByTimeAsync(1);
    expect(model.getSnapshot()).toMatchObject({
      status: { state: "stale" },
      error: { code: "expired" },
    });
    expect(model.readSlot(0)?.kind).toBe("loaded");
    expect(provider.open).toHaveBeenCalledTimes(1);
    const refresh = model.refresh();
    await vi.advanceTimersByTimeAsync(100);
    await refresh;
    expect(model.getStatus().state).toBe("ready");
    expect(provider.open).toHaveBeenCalledTimes(2);
    unmount();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
