// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { createRemoteModel } from "@pretable/core";
import * as geometry from "../remote/remote-geometry";
import { useRemoteReadAdapter } from "../remote/remote-read-adapter";
import { fixture } from "./remote-fixture";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Model = ReturnType<typeof fixture>["model"];
function Grid({
  model,
  height = 60,
  overscan = 0,
  width = "wide",
}: {
  model: Model;
  height?: number;
  overscan?: number;
  width?: string;
}) {
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const snapshot = React.useSyncExternalStore(
    model.subscribe,
    model.getSnapshot,
  );
  const { state, rowTop, reveal, capacity, domHeight } = useRemoteReadAdapter({
    model,
    snapshot,
    viewportRef,
    estimate: 20,
    overscan,
    measurementKey: width,
  });
  return (
    <div
      ref={viewportRef}
      style={{ height }}
      tabIndex={0}
      data-testid="viewport"
      data-current={state?.snapshot === snapshot}
      data-logical={state?.scrollTop}
      data-capacity={capacity}
    >
      <button onClick={() => reveal(snapshot.displayCount - 1)}>Jump</button>
      <div style={{ height: domHeight }} data-testid="spacer">
        {state?.rows.map(({ index, value, top, height }) => (
          <div
            key={value.presentationKey}
            data-pretable-remote-index={index}
            data-pretable-row=""
            style={{ top: rowTop(top), height, padding: 0, border: 0 }}
          >
            <span data-pretable-cell="">{value.slot.kind}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

it("owns one logical demand outside render, preserving local input at the physical ceiling", async () => {
  const { model, query, read } = fixture(false, 100_000_000);
  await model.setQuery(query);
  const demand = vi.spyOn(model, "demandViewport");
  const view = render(
    <React.StrictMode>
      <Grid model={model} />
    </React.StrictMode>,
  );
  const viewport = view.getByTestId("viewport");
  await waitFor(() => expect(demand).toHaveBeenCalledTimes(1));
  expect(demand).toHaveBeenCalledWith({ start: 0, end: 4 });
  expect(view.getByTestId("spacer").style.height).toBe("8000000px");
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.wheel(viewport, { deltaY: 7 });
  expect(viewport.dataset.logical).toBe("7");
  fireEvent.scroll(viewport);
  fireEvent.wheel(viewport, { deltaY: 2, ctrlKey: true });
  fireEvent.keyDown(view.getByRole("button"), { key: "End" });
  expect(viewport.dataset.logical).toBe("7");
  fireEvent.keyDown(viewport, { key: "PageDown" });
  expect(viewport.dataset.logical).toBe("67");
  fireEvent.click(view.getByRole("button"));
  await waitFor(() => expect(viewport.dataset.logical).toBe("1999999940"));
  expect(viewport.scrollTop).toBe(7_999_940);
  await waitFor(() => expect(view.getAllByText("loaded")).toHaveLength(3));
  expect(read).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(model.getDiagnostics().listeners).toBe(0);
  model.dispose();
});

it("measures only visible business rows, anchors width changes and releases the old model", async () => {
  const { model, query } = fixture(false, 100);
  await model.setQuery(query);
  let contentHeight = 40;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.parentElement?.dataset.pretableRemoteIndex === "0"
        ? contentHeight
        : 20;
    },
  );
  const view = render(<Grid model={model} overscan={2} />);
  const viewport = view.getByTestId("viewport");
  await waitFor(() => expect(model.getDiagnostics().measurements).toBe(1));
  fireEvent.scroll(viewport, { target: { scrollTop: 47 } });
  expect(viewport.dataset.logical).toBe("47");
  contentHeight = 60;
  view.rerender(<Grid model={model} overscan={2} width="tight" height={80} />);
  expect(viewport.dataset.logical).toBe("67");
  expect(viewport.scrollTop).toBe(67);
  const other = fixture();
  view.rerender(<Grid model={other.model} />);
  expect(view.queryByText("loaded")).toBeNull();
  expect(model.getDiagnostics().measurements).toBe(0);
  model.dispose();
  other.model.dispose();
});

it("measures again when a transition or a font moves layout after the commit", async () => {
  const { model, query } = fixture(false, 100);
  await model.setQuery(query);
  const fonts = Object.assign(new EventTarget(), {
    status: "loaded",
    ready: Promise.resolve(),
  });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: fonts,
  });
  try {
    let contentHeight = 40;
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.parentElement?.dataset.pretableRemoteIndex === "0"
          ? contentHeight
          : 20;
      },
    );
    const view = render(<Grid model={model} />);
    const row = () =>
      view.container.querySelector<HTMLElement>(
        '[data-pretable-remote-index="0"]',
      )!;
    await waitFor(() => expect(row().style.height).toBe("40px"));
    contentHeight = 60;
    row().firstElementChild!.dispatchEvent(
      Object.assign(new Event("transitionend", { bubbles: true }), {
        propertyName: "width",
      }),
    );
    await waitFor(() => expect(row().style.height).toBe("60px"));
    contentHeight = 30;
    await act(async () => {
      fonts.dispatchEvent(new Event("loading"));
      await fonts.ready;
    });
    await waitFor(() => expect(row().style.height).toBe("30px"));
  } finally {
    Reflect.deleteProperty(document, "fonts");
    model.dispose();
  }
});

it("reduces overscan before refusing the minimum viewport and frees every speculative charge", async () => {
  const { provider, query, model: unused } = fixture(false, 100_000_000);
  unused.dispose();
  const model = createRemoteModel(provider, {
    blockSize: 10,
    limits: { metadataBytes: 100_000 },
  });
  await model.setQuery(query);
  const baseline = model.getDiagnostics().metadataBytes;
  const demand = vi.spyOn(model, "demandViewport");
  const view = render(<Grid model={model} height={500_000} />);
  const viewport = view.getByTestId("viewport");
  expect(viewport.dataset.capacity).toBe("true");
  expect(view.queryByText("loaded")).toBeNull();
  expect(demand).not.toHaveBeenCalled();
  view.rerender(<Grid model={model} overscan={1_000_000} />);
  await waitFor(() =>
    expect(demand).toHaveBeenCalledWith({ start: 0, end: 4 }),
  );
  expect(viewport.dataset.capacity).toBe("false");
  expect(model.getDiagnostics().metadataBytes).toBeGreaterThan(baseline);
  view.unmount();
  expect(model.getDiagnostics().metadataBytes).toBeLessThan(baseline + 1024);
  model.dispose();
});

it("removes old data on auth revocation before a replacement resolves", async () => {
  const { model, query, provider } = fixture();
  await model.setQuery(query);
  const view = render(<Grid model={model} />);
  await view.findAllByText("loaded");
  vi.spyOn(provider, "open").mockImplementation(() => new Promise(() => {}));
  await act(async () => {
    void model.setQuery({ ...query, authScope: "different" });
  });
  expect(view.queryByText("loaded")).toBeNull();
  view.unmount();
  model.dispose();
});

it("retains estimated rows and viewport demand when another view holds the measurement allowance", async () => {
  const { provider, query, model: unused } = fixture(false, 100);
  unused.dispose();
  const model = createRemoteModel(provider, {
    blockSize: 10,
    limits: { measurements: 1 },
  });
  await model.setQuery(query);
  const other = model.createViewBudget();
  expect(
    other.measurementBudget
      .prepare([{ id: "another view", bytes: 128 }], [], 0)
      ?.commit(),
  ).toBe(true);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(42);
  const demand = vi.spyOn(model, "demandViewport");
  const view = render(<Grid model={model} />);
  const viewport = view.getByTestId("viewport");
  expect(viewport.dataset.capacity).toBe("false");
  expect(view.getAllByText("loaded")).toHaveLength(4);
  await waitFor(() =>
    expect(demand).toHaveBeenCalledWith({ start: 0, end: 4 }),
  );
  expect(model.getDiagnostics().measurements).toBe(1);
  other.dispose();
  fireEvent.scroll(viewport, { target: { scrollTop: 20 } });
  await waitFor(() => expect(model.getDiagnostics().measurements).toBe(1));
  view.unmount();
  expect(model.getDiagnostics().measurements).toBe(0);
  model.dispose();
});

it("does not reset a distant viewport when overscan no longer fits", async () => {
  const { model, query } = fixture(false, 100_000_000);
  await model.setQuery(query);
  const view = render(<Grid model={model} />);
  const viewport = view.getByTestId("viewport");
  fireEvent.wheel(viewport, { deltaY: 87 });
  expect(viewport.dataset.logical).toBe("87");
  view.rerender(<Grid model={model} overscan={100_000} />);
  expect(viewport.dataset.logical).toBe("87");
  expect(viewport.dataset.capacity).toBe("false");
  view.unmount();
  model.dispose();
});

it("restores the pending offset when the minimum viewport can fit after resize", async () => {
  const { model, query } = fixture(false, 100_000_000);
  await model.setQuery(query);
  const view = render(<Grid model={model} />);
  const viewport = view.getByTestId("viewport");
  fireEvent.wheel(viewport, { deltaY: 4_000_007 });
  view.rerender(<Grid model={model} height={1_000_000} />);
  expect(viewport.dataset.capacity).toBe("true");
  view.rerender(<Grid model={model} />);
  expect(viewport.dataset.logical).toBe("4000007");
  view.unmount();
  model.dispose();
});

it("drops retained measurements on a range revocation within the same session", async () => {
  const { model, query, read } = fixture(false, 100, 10);
  await model.setQuery(query);
  // Exercise the gap between the first measurement and the publication
  // of the viewport it requested, even on a fast machine.
  const advance = geometry.advanceLayout;
  let yielded = false;
  vi.spyOn(geometry, "advanceLayout").mockImplementation((candidate) => {
    if (!yielded && model.getDiagnostics().measurements > 0) {
      yielded = true;
      return false;
    }
    return advance(candidate);
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(40);
  const view = render(<Grid model={model} height={30} />);
  const viewport = view.getByTestId("viewport");
  // During preparation the adapter ignores native scroll echoes from
  // the old mapping. Send the user scroll only once the new one is live.
  await waitFor(() => {
    expect(yielded).toBe(true);
    expect(viewport.dataset.current).toBe("true");
    expect(model.getDiagnostics().measurements).toBeGreaterThan(0);
  });
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  fireEvent.scroll(viewport, { target: { scrollTop: 300 } });
  await waitFor(() =>
    expect(view.getAllByText("error").length).toBeGreaterThan(0),
  );
  expect(view.getByTestId("spacer").style.height).toBe("2000px");
  expect(viewport.dataset.logical).toBe("300");
  expect(model.getDiagnostics().measurements).toBe(0);
  view.unmount();
  model.dispose();
});

it("keeps spacer and offset through a cooperative publication while retaining unchanged rows", async () => {
  const { model, query } = fixture(false, 100_000_000, 100);
  await model.setQuery(query);
  await model.demandViewport({ start: 0, end: 800 });
  expect(model.getSnapshot().residentCount).toBeGreaterThan(512);
  const view = render(<Grid model={model} />);
  const viewport = view.getByTestId("viewport");
  await waitFor(() => expect(viewport.dataset.logical).toBe("0"));
  fireEvent.wheel(viewport, { deltaY: 87 });
  act(() => {
    void model.demandViewport({ start: 1, end: 19 });
  });
  expect(view.getAllByText("loaded").length).toBeGreaterThan(0);
  expect(view.getByTestId("spacer").style.height).toBe("8000000px");
  fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
  await waitFor(() => expect(viewport.dataset.logical).toBe("87"));
  view.unmount();
  model.dispose();
});
