import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { afterEach, expect, test, vi } from "vitest";
import { createController, type ExcelOptions } from "../controller";
import type { ExcelScopeSnapshot } from "../types";
import type { Request, Response } from "../transport";
import { workerSession } from "../writer";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// jsdom cannot dispatch trusted input. Simulate the browser's dispatch
// fields separately from the real synthetic event rejection below.
class Key {
  isTrusted = true;
  type = "keydown";
  repeat = false;
  currentTarget = document.body;
  constructor(
    readonly key: string,
    readonly eventPhase = 2,
    readonly timeStamp = performance.now(),
  ) {}
}

function freshActivation() {
  vi.stubGlobal("KeyboardEvent", Key);
  return new Key("Enter") as unknown as KeyboardEvent;
}

function setup(override: Partial<ExcelOptions> = {}) {
  const columns = [
    createColumnHelper<{ id: number }>().accessor("id", { type: "number" }),
  ] as const;
  const model = createLocalRowModel({ rows: [{ id: 1 }], columns });
  const layout = [{ id: "id" }];
  let grant: ExcelScopeSnapshot = {
    sourceId: "orders",
    coverage: "complete",
    fields: ["id"],
    views: ["table"],
    summaries: ["all"],
    measures: [{ kind: "count" }],
    generation: 1,
  };
  const listeners = new Set<() => void>();
  const scope = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: vi.fn(() => {
      expect(listeners.size).toBe(1);
      return grant;
    }),
  };
  function publish(next: Partial<ExcelScopeSnapshot> = {}, notify = true) {
    grant = { ...grant, generation: grant.generation + 1, ...next };
    if (notify) for (const fn of listeners) fn();
  }
  const worker = {
    terminate: vi.fn(),
    onmessage: null as null | ((event: { data: Response }) => void),
    postMessage: (message: Request) => queueMicrotask(() => receive(message)),
  };
  const receive = workerSession((data) => worker.onmessage?.({ data }));
  const deliver = vi.fn();
  const surface = {
    columns,
    model,
    mode: "model",
    view: "table",
    complete: true,
    busy: false,
    grid: {
      subscribe: () => () => {},
      getState: () => ({ columnLayout: layout, editing: null }),
    },
  } as const;
  const controller = createController(
    {
      sourceId: "orders",
      reportName: "orders",
      scope,
      createWorker: () => worker as unknown as Worker,
      deliver,
      ...override,
    },
    () => surface,
  );
  const open = async () => {
    expect(controller.open()).toBe("opened");
    await vi.waitFor(() =>
      expect(controller.getSnapshot().phase).toBe("review"),
    );
  };
  return {
    controller,
    model,
    worker,
    deliver,
    scope,
    publish,
    listeners,
    open,
  };
}

test("subscribes before capture and synchronously clears the sample on equivalent permission publication", async () => {
  const h = setup();
  await h.open();
  expect(h.controller.open()).toBe("already-open");
  h.publish();
  expect(h.controller.getSnapshot()).toEqual({
    phase: "error",
    reason: "stale",
  });
  expect(h.listeners.size).toBe(0);
  h.controller.review();
  await vi.waitFor(() =>
    expect(h.controller.getSnapshot().phase).toBe("review"),
  );
  h.publish({ views: [] });
  expect(h.controller.getSnapshot()).toEqual({
    phase: "error",
    reason: "denied",
  });
});

test("denies a wrong source and a replayed generation", async () => {
  const h = setup();
  await h.open();
  h.publish({ generation: 1 });
  h.controller.close();
  h.controller.open();
  await vi.waitFor(() =>
    expect(h.controller.getSnapshot()).toEqual({
      phase: "error",
      reason: "denied",
    }),
  );
  const other = setup({ sourceId: "elsewhere" });
  other.controller.open();
  await vi.waitFor(() =>
    expect(other.controller.getSnapshot()).toEqual({
      phase: "error",
      reason: "denied",
    }),
  );
});

test.each([{ summaries: [] }, { measures: [] }])(
  "treats withdrawn summary and measure grants as access loss",
  async (change) => {
    const h = setup();
    await h.open();
    h.publish(change);
    expect(h.controller.getSnapshot()).toEqual({
      phase: "error",
      reason: "denied",
    });
  },
);

test("retires a ready file when a derivation changes without a new row revision", async () => {
  const h = setup();
  await h.open();
  const job = h.controller.prepare("orders")!;
  await job.finished;
  const snapshot = h.model.getState().snapshot;
  const [id] = h.model.getColumns();
  const change = h.model.setDerivations([{ ...id, accessor: () => 42 }]);
  expect(h.model.getState().snapshot).toBe(snapshot);
  expect(h.controller.getSnapshot()).toEqual({
    phase: "error",
    reason: "stale",
  });
  expect(await h.controller.download(freshActivation())).toBe("unavailable");
  await change.finished;
});

test("rechecks authority before sending anything to a newly created worker", async () => {
  const sent = vi.fn();
  const terminate = vi.fn();
  const h = setup({
    createWorker: () => {
      h.publish({ fields: [] }, false);
      return { postMessage: sent, terminate } as unknown as Worker;
    },
  });
  await h.open();
  const job = h.controller.prepare("orders")!;
  expect(await job.finished).toEqual({ status: "stale" });
  expect(terminate).toHaveBeenCalledOnce();
  expect(sent).not.toHaveBeenCalled();
});

test("refuses a missing worker and does not retain the old trigger after closing", () => {
  const h = setup({ createWorker: undefined });
  const button = document.createElement("button");
  h.controller.open(button);
  expect(h.controller.getSnapshot()).toEqual({
    phase: "error",
    reason: "unavailable",
  });
  expect(h.controller.getTrigger()).toBe(button);
  h.controller.close();
  expect(h.controller.getTrigger()).toBeUndefined();
});

test("cancels once, terminates the worker and never delivers a superseded job", async () => {
  const h = setup();
  await h.open();
  const job = h.controller.prepare("orders")!;
  expect(h.controller.prepare("orders")).toBeUndefined();
  await Promise.resolve();
  expect(h.worker.onmessage).toBeTruthy();
  job.cancel();
  job.cancel();
  expect(await job.finished).toEqual({ status: "cancelled" });
  expect(h.worker.terminate).toHaveBeenCalledOnce();
  expect(await h.controller.download(freshActivation())).toBe("unavailable");
  expect(h.deliver).not.toHaveBeenCalled();
});

test.each(["writing", "finishing", "ready", "handoff"] as const)(
  "blocks revocation at %s",
  async (point) => {
    const h = setup();
    await h.open();
    const job = h.controller.prepare("orders")!;
    job.subscribe((progress) => {
      if (progress.phase === point) h.publish({ fields: [] });
    });
    const result = await job.finished;
    if (point === "ready") h.publish({ fields: [] });
    if (point === "handoff") h.publish({ fields: [] }, false);
    expect(await h.controller.download(freshActivation())).toBe("unavailable");
    expect(h.deliver).not.toHaveBeenCalled();
    expect(result.status).toBe(
      point === "ready" || point === "handoff" ? "ready" : "stale",
    );
    expect(h.controller.getSnapshot()).toEqual({
      phase: "error",
      reason: "denied",
    });
  },
);

test("onJob cannot auto-deliver on completion or from a synthetic click", async () => {
  const attempted = vi.fn();
  const h = setup({
    onJob(job) {
      // @ts-expect-error A native user event is required on the public job.
      void job.finished.then(() => job.download()).then(attempted);
    },
  });
  await h.open();
  const job = h.controller.prepare("test")!;
  await job.finished;
  await vi.waitFor(() => expect(attempted).toHaveBeenCalledWith("unavailable"));
  const trigger = document.createElement("button");
  let result: Promise<string> | undefined;
  trigger.onclick = (event) => {
    result = job.download(event);
  };
  trigger.click();
  expect(await h.controller.download(new MouseEvent("click"))).toBe(
    "unavailable",
  );
  expect(await result).toBe("unavailable");
  expect(h.deliver).not.toHaveBeenCalled();
  expect(h.controller.getSnapshot().phase).toBe("ready");
  h.controller.close();
});

test("public delivery accepts only a fresh active click or activation key", async () => {
  const h = setup();
  await h.open();
  const job = h.controller.prepare("test")!;
  await job.finished;
  vi.stubGlobal("KeyboardEvent", Key);
  const press = (event: Key) => job.download(event as unknown as KeyboardEvent);
  expect(await press(new Key("Escape"))).toBe("unavailable");
  expect(await press(new Key("Enter", 0))).toBe("unavailable");
  expect(await press(new Key(" ", 2, 0))).toBe("unavailable");
  expect(h.deliver).not.toHaveBeenCalled();
  expect(await press(new Key("Enter"))).toBe("requested");
  expect(await press(new Key(" "))).toBe("unavailable");
  expect(h.deliver).toHaveBeenCalledOnce();
});

test("never exposes bytes on finished and consumes delivery before calling a reentrant host", async () => {
  const h = setup();
  await h.open();
  const job = h.controller.prepare(" test.xlsx ")!;
  const metadata = await job.finished;
  expect(metadata).toMatchObject({
    status: "ready",
    filename: "test.xlsx",
    sheet: "Table",
    size: expect.any(Number),
  });
  expect(metadata).not.toHaveProperty("blob");
  h.deliver.mockImplementation(() => {
    void h.controller.download(freshActivation());
  });
  expect(await h.controller.download(freshActivation())).toBe("requested");
  expect(h.deliver).toHaveBeenCalledExactlyOnceWith(
    expect.any(Blob),
    "test.xlsx",
    metadata,
  );
  expect(await h.controller.download(freshActivation())).toBe("unavailable");
});

test.each([false, true])(
  "consumes a failing delivery, asynchronous=%s",
  async (asyncFailure) => {
    const h = setup({
      deliver: vi.fn(() => {
        if (asyncFailure) return Promise.reject(Error("private"));
        throw Error("private");
      }),
    });
    await h.open();
    const job = h.controller.prepare("test")!;
    await job.finished;
    expect(await h.controller.download(freshActivation())).toBe("failed");
    expect(await h.controller.download(freshActivation())).toBe("unavailable");
    expect(h.controller.getSnapshot()).toEqual({
      phase: "error",
      reason: "delivery",
    });
  },
);

test("checks the monotonic deadline before handing off even with a suspended timer", async () => {
  const h = setup();
  await h.open();
  const job = h.controller.prepare("test")!;
  await job.finished;
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 120001);
  expect(await h.controller.download(freshActivation())).toBe("unavailable");
  expect(h.deliver).not.toHaveBeenCalled();
  expect(h.listeners.size).toBe(0);
});

test("the ready deadline ends when a slow host receives the bytes", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const h = setup({ deliver: () => pending });
  await h.open();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const job = h.controller.prepare("orders")!;
  await job.finished;
  vi.advanceTimersByTime(119000);
  const delivery = h.controller.download(freshActivation());
  vi.advanceTimersByTime(2000);
  h.controller.refresh();
  expect(h.controller.getSnapshot().phase).toBe("delivering");
  finish();
  expect(await delivery).toBe("requested");
  expect(h.controller.getSnapshot().phase).toBe("closed");
});

test("releases the download URL after a browser handoff", async () => {
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:test"),
    revokeObjectURL: vi.fn(),
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  const h = setup({ deliver: undefined });
  await h.open();
  const job = h.controller.prepare("test")!;
  await job.finished;
  expect(await h.controller.download(freshActivation())).toBe("requested");
  expect(click).toHaveBeenCalledOnce();
  await vi.waitFor(() =>
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test"),
  );
});
