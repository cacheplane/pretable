// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createExportAdapter } from "../provider";

const exportAdapter = createExportAdapter("download-frame");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("preserves rejection codes and skips attachment delivery on a denied download", async () => {
  const result = { ok: false, error: { code: "unauthorized", scope: "range" } };
  vi.stubGlobal("fetch", async () => Response.json(result, { status: 403 }));
  const submit = vi.spyOn(HTMLFormElement.prototype, "submit");
  const signal = new AbortController().signal;
  expect(await exportAdapter.download("denied", signal)).toEqual(result);
  expect(submit).not.toHaveBeenCalled();
});

it("checks delivery once and posts the receipt in a form body without reading the file", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true, value: null }));
  vi.stubGlobal("fetch", fetch);
  const submit = vi
    .spyOn(HTMLFormElement.prototype, "submit")
    .mockImplementation(function (this: HTMLFormElement) {
      expect(this.isConnected).toBe(true);
      expect(this.method).toBe("post");
      expect(this.target).toBe("download-frame");
      expect(this.getAttribute("action")).toBe("/api/docs/remote-export");
      expect(Object.fromEntries(new FormData(this))).toEqual({
        action: "download",
        jobId: "receipt",
      });
    });
  const signal = new AbortController().signal;
  expect(await exportAdapter.download("receipt", signal)).toEqual({
    ok: true,
    value: undefined,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/api/docs/remote-export",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ action: "check-download", jobId: "receipt" }),
    }),
  );
  expect(submit).toHaveBeenCalledOnce();
  expect(document.querySelector("form")).toBeNull();
});

it("bridges a structural signal to fetch and releases the listener", async () => {
  const controller = new AbortController();
  const signal = {
    get aborted() {
      return controller.signal.aborted;
    },
    addEventListener: controller.signal.addEventListener.bind(
      controller.signal,
    ),
    removeEventListener: vi.fn(
      controller.signal.removeEventListener.bind(controller.signal),
    ),
  };
  const fetch = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal!.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      }),
  );
  vi.stubGlobal("fetch", fetch);
  const status = exportAdapter.status("job", signal);
  controller.abort();
  expect(await status).toEqual({ ok: false, error: { code: "cancelled" } });
  expect(signal.removeEventListener).toHaveBeenCalledOnce();
  await exportAdapter.cancel("job", signal);
  expect(fetch).toHaveBeenCalledOnce();
});

it("refuses oversized decoded JSON responses", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ ok: true, value: "x".repeat(256 * 1024) }),
  );
  const signal = new AbortController().signal;
  expect(await exportAdapter.status("job", signal)).toEqual({
    ok: false,
    error: { code: "invalid-response" },
  });
});
