// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextRequest } from "next/server";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as browse } from "../../../../app/api/docs/remote/route";
import Demo from "../demo";

// Both handlers and the model's cooperative admission run in this worker.
const server = { timeout: 5000 };
function group(name: RegExp) {
  return screen.findByText(name, { selector: "button" }, server);
}

beforeEach(() => {
  vi.stubEnv("PRETABLE_DEMO_KEY", "a".repeat(64));
  const origin = "https://docs.example";
  let cookie = "";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const request = new NextRequest(origin + url, {
      method: init.method,
      body: init.body,
      signal: init.signal ?? undefined,
      headers: { ...init.headers, origin, cookie },
    });
    const response = await browse(request);
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return response;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it(
  "loads branches on demand, reuses them and restarts the query for filters and sort",
  { timeout: 15000 },
  async () => {
    render(
      <StrictMode>
        <Demo />
      </StrictMode>,
    );
    expect(screen.getByRole("treegrid")).toHaveAttribute(
      "aria-readonly",
      "true",
    );
    const east = await group(/East/);
    expect(screen.getByText(/Range requests/)).toHaveTextContent(
      "Range requests 1",
    );
    expect(screen.getByText(/Cached groups/)).toHaveTextContent(
      "Cached groups 4",
    );
    expect(screen.getByText(/Cached orders/)).toHaveTextContent(
      "Cached orders 0",
    );
    fireEvent.click(east);
    fireEvent.click(await group(/Alder Studio/));
    await screen.findByText("ORD-1010", {}, server);
    expect(screen.getByText(/Cached orders/)).toHaveTextContent(
      "Cached orders 10",
    );
    fireEvent.click(east);
    fireEvent.click(east);
    await group(/Alder Studio/);
    expect(screen.getByText(/Range requests/)).toHaveTextContent(
      "Range requests 3",
    );

    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: "East" },
    });
    const [filtered, all] = screen.getAllByRole("table");
    await waitFor(() => {
      expect(filtered).toHaveAttribute("data-pretable-summary-state", "ready");
      expect(all).toHaveAttribute("data-pretable-summary-state", "ready");
      expect(filtered).toHaveTextContent("$66,090");
      expect(all).toHaveTextContent("$284,160");
    }, server);
    expect(screen.queryByRole("button", { name: /West/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Order amount"), {
      target: { value: "asc" },
    });
    await waitFor(
      () =>
        expect(screen.getByText(/Range requests/)).toHaveTextContent(
          "Range requests 5",
        ),
      server,
    );
    for (const name of [/East/, /Alder Studio/]) {
      const button = await group(name);
      if (button.getAttribute("aria-expanded") === "false")
        fireEvent.click(button);
    }
    await screen.findByText("ORD-1001", {}, server);
    expect(screen.getAllByText(/^ORD-/)[0]).toHaveTextContent("ORD-1001");
  },
);

it(
  "fails one new child load, retries it, then recovers an expired result with Refresh",
  { timeout: 15000 },
  async () => {
    render(<Demo />);
    const east = await group(/East/);
    const fail = screen.getByRole("button", { name: "Fail next load" });
    fireEvent.click(fail);
    expect(fail).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(east);
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry" }, server),
    );
    expect(fail).toHaveAttribute("aria-pressed", "false");
    const customer = await group(/Alder Studio/);
    fireEvent.click(screen.getByRole("button", { name: "Expire next load" }));
    fireEvent.click(customer);
    await screen.findByText(/Data expired/, {}, server);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(
      () => expect(screen.getByRole("button", { name: /East/ })).toBeEnabled(),
      server,
    );
    expect(screen.queryByText(/Data expired/)).toBeNull();
  },
);

it("reschedules idle expiry when the clock moves back before the deadline", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  render(<Demo />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByRole("button", { name: /East/ })).toBeEnabled();
  // Move wall time back while the original monotonic timer keeps ticking.
  vi.setSystemTime(Date.now() - 60_000);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(600_000);
  });
  expect(screen.queryByText(/Data expired/)).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(screen.getByText(/Data expired/)).toBeVisible();
});

it("aborts an in-flight session when the grid unmounts", async () => {
  const aborted = vi.fn();
  const start = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal!.addEventListener("abort", () => {
          aborted();
          reject(new Error("aborted"));
        });
      }),
  );
  vi.stubGlobal("fetch", start);
  const grid = render(<Demo />);
  const frame = screen.getByTitle("Order CSV download");
  expect(frame).toHaveAttribute("hidden");
  expect(frame.getAttribute("name")).toBeTruthy();
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  grid.unmount();
  expect(frame.isConnected).toBe(false);
  await waitFor(() => expect(aborted).toHaveBeenCalledOnce());
});
