import { createController } from "../packages/react/src/excel/controller.ts";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";
import {
  projectSheet,
  previewSheet,
} from "../packages/react/src/excel/projection.ts";

const helper = createColumnHelper();
const measures = [
  { kind: "count" },
  { kind: "sum", field: "amount" },
  { kind: "min", field: "amount" },
  { kind: "max", field: "amount" },
];
const sourceId = "orders";
const grant = {
  sourceId,
  generation: 1,
  coverage: "complete",
  views: ["table", "pivot"],
  measures,
};

async function fixture(name) {
  const dense = name === "dense";
  const pivot = dense || name === "sparse";
  const fields = pivot
    ? ["region", "quarter", "amount"]
    : Array.from({ length: 12 }, (_, i) => "field" + i);
  const authority = {
    ...grant,
    fields,
    pivotFields: fields,
    canInspect: true,
    detailFields: ["amount"],
  };
  const columns = fields.map((id, i) =>
    helper.accessor(id, {
      type: (pivot ? i < 2 : i === 0 || name === "text") ? "text" : "number",
      header: id,
    }),
  );
  const rows = Array.from(
    { length: name === "sparse" ? 10000 : 50000 },
    (_, id) => {
      if (pivot)
        return {
          id,
          region: "R" + (dense ? Math.floor(id / 100) : id),
          quarter: "Q" + (id % (dense ? 100 : 25)),
          amount: id + 1,
        };
      const row = { id };
      for (const [i, field] of fields.entries()) {
        row[field] =
          i === 0 || name === "text"
            ? "order-" + (id * fields.length + i)
            : (id + i) % 1000;
      }
      return row;
    },
  );
  const model = createLocalRowModel({ rows, columns });
  const source = {
    sourceId,
    columns,
    layout: fields.map((id) => ({ id })),
    mode: "rows",
    complete: true,
    busy: false,
    view: pivot ? "pivot" : "table",
    model,
    authority,
  };
  if (pivot) {
    const session = model.createPivot({
      getSnapshot: () => authority,
      subscribe: () => () => {},
    });
    const axes = { rows: "region", columns: "quarter" };
    source.report = await (
      dense
        ? session.build({ ...axes, measure: measures[0] })
        : session.buildMulti({ ...axes, measures })
    ).finished;
    if (source.report.status !== "ready") throw Error(source.report.reason);
  }
  return { source, authority };
}

const heap = () => {
  globalThis.gc();
  return performance.memory.usedJSHeapSize;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createWorker(slow, observe) {
  const worker = new globalThis.Worker("/worker.js", { type: "module" });
  worker.addEventListener("message", observe, { once: true });
  if (slow) {
    // Hold each real transferred buffer before returning it to the producer.
    worker.addEventListener("message", (event) => {
      if (event.data.type !== "ack") return;
      event.stopImmediatePropagation();
      setTimeout(() => worker.onmessage?.(event), 15);
    });
  }
  return worker;
}

globalThis.profile = async (name) => {
  const { source, authority } = await fixture(name);
  const scope = { getSnapshot: () => authority, subscribe: () => () => {} };
  const state = { columnLayout: source.layout };
  const surface = {
    ...source,
    grid: { getState: () => state, subscribe: () => () => {} },
    pivotScope: scope,
    readPivot: () => ({
      authority,
      active: !!source.report,
      report: source.report,
    }),
  };
  const samples = [];
  const commands = [];
  const projections = [];
  let observe, slice, file;
  const baseline = heap();
  let peakHeap = baseline;
  const controller = createController(
    {
      scope,
      sourceId,
      createWorker: () => createWorker(name === "slow", observe),
      deliver: (blob) => {
        file = blob;
      },
    },
    () => surface,
    (ms) => slice(ms),
  );
  async function review() {
    const next = new Promise((resolve, reject) => {
      const unsubscribe = controller.subscribe(() => {
        const view = controller.getSnapshot();
        if (view.phase === "checking") return;
        unsubscribe();
        if (view.phase === "review") resolve();
        else reject(Error(view.reason ?? view.phase));
      });
    });
    const before = performance.now();
    if (controller.open() !== "opened") throw Error("Expected an open review");
    commands.push(performance.now() - before);
    await next;
  }
  let sheet;
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    sheet = projectSheet(source, authority);
    if (!sheet.validate().next().done) throw Error("Unexpected grouped input");
    previewSheet(sheet);
    projections.push(performance.now() - start);
    await review();
    if (i !== 19) controller.close();
  }
  const { rows, columns } = sheet.layout;
  const last = sheet.cell(rows - 1, columns - 1);
  if (
    name === "sparse" &&
    (rows !== 10003 || columns !== 105 || last.value !== 10000)
  )
    throw Error("Unexpected sparse pivot");
  if (
    name === "dense" &&
    (rows !== 502 || columns !== 102 || last.value !== 50000)
  )
    throw Error("Unexpected dense pivot");
  if (
    source.view === "table" &&
    (rows !== 50001 ||
      columns !== 12 ||
      last.value !== (name === "text" ? "order-599999" : 10))
  )
    throw Error("Unexpected last row");
  observe = () => {};
  slice = () => {};
  const pending = controller.prepare("cancel");
  await wait(10);
  const cancelling = performance.now();
  pending.cancel();
  if ((await pending.finished).status !== "cancelled")
    throw Error("Expected cancellation");
  const cancelMs = performance.now() - cancelling;
  for (let round = 0; round < 2; round++) {
    await review();
    const memory = setInterval(() => {
      peakHeap = Math.max(peakHeap, performance.memory.usedJSHeapSize);
    }, 50);
    const start = performance.now();
    let firstReplyMs = 0,
      maxSlice = 0,
      slices = 0;
    observe = () => {
      firstReplyMs = performance.now() - start;
    };
    slice = (ms) => {
      maxSlice = Math.max(maxSlice, ms);
      slices++;
    };
    const job = controller.prepare("profile");
    const prepareMs = performance.now() - start;
    const result = await job.finished;
    if (result.status !== "ready") throw Error(result.reason ?? result.status);
    const elapsed = performance.now() - start;
    clearInterval(memory);
    const button = globalThis.document.createElement("button");
    button.textContent = "Download";
    globalThis.document.body.append(button);
    let handoffMs;
    button.onclick = async (event) => {
      const begin = performance.now();
      await job.download(event);
      handoffMs = performance.now() - begin;
    };
    await globalThis.downloadWorkbook();
    button.remove();
    const blob = file;
    file = undefined;
    if (!blob || !Number.isFinite(handoffMs)) throw Error("No trusted handoff");
    const signature = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (
      !slices ||
      !firstReplyMs ||
      signature[0] !== 80 ||
      signature[1] !== 75 ||
      blob.size > 16 * 1024 * 1024
    )
      throw Error("Invalid workbook");
    const delivering = performance.now();
    const url = URL.createObjectURL(blob);
    URL.revokeObjectURL(url);
    samples.push({
      handoffMs,
      slices,
      prepareMs,
      maxSlice,
      firstReplyMs,
      elapsed,
      bytes: blob.size,
      urlMs: performance.now() - delivering,
    });
  }
  await wait(30);
  const retained = heap() - baseline;
  source.model.dispose();
  return {
    rows,
    columns,
    cancelMs,
    maxSlice: Math.max(...samples.flatMap((s) => [s.maxSlice, s.prepareMs])),
    p95Command: commands.sort((a, b) => a - b)[
      Math.ceil(0.95 * commands.length) - 1
    ],
    p95Projection: projections.sort((a, b) => a - b)[18],
    peakHeapIncrease: peakHeap - baseline,
    retained,
    samples,
  };
};
