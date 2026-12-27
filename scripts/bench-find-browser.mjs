import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";
import { scheduleFind } from "../packages/react/src/find/schedule.ts";
import {
  formatCellValue,
  resolveCellValue,
} from "../packages/react/src/rendering.ts";
import {
  compileValueFormatters,
  formatDataCellValue,
} from "../packages/react/src/value-formatting.ts";

function fixture({ cells, kind }) {
  const rows = Array.from({ length: cells / 10 }, (_, id) => ({
    id,
    removed: false,
  }));
  const reads = { count: 0, denied: 0, outOfOrder: 0 };
  const long = "A".repeat(2048) + "Needle";
  const helper = createColumnHelper();
  const columns = Array.from({ length: 11 }, (_, i) => {
    const id = "c" + i;
    const native =
      kind !== "format"
        ? { type: "text" }
        : i % 2
          ? {
              type: "number",
              numberFormat: {
                style: "currency",
                currency: "USD",
                currencySign: "accounting",
              },
            }
          : { type: "date", dateFormat: { dateStyle: "full" } };
    function value(row) {
      if (i === 10) reads.denied++;
      const index = row.id * 10 + i;
      if (reads.count < cells && index !== reads.count) reads.outOfOrder++;
      reads.count++;
      if (kind === "format") return i % 2 ? -index / 100 : "2026-12-27";
      if (kind === "long") return long;
      if (
        kind === "miss" ||
        row.removed ||
        (kind === "last" && index !== cells - 1)
      )
        return "other";
      return "Needle";
    }
    return { id, ...native, value, accessor: value };
  });
  const model = createLocalRowModel({
    rows,
    columns: columns.map(({ id, value, type }) =>
      helper.accessor(id, value, { type }),
    ),
  });
  return {
    model,
    reads,
    query: kind === "format" ? "December" : "needle",
    request: {
      columns,
      schema: columns,
      phase: "ready",
      locale: "en-US",
      valueFormatters: compileValueFormatters(columns, "en-US"),
      grant: {
        coverage: "complete",
        generation: 1,
        columns: columns
          .slice(0, 10)
          .map(({ id }) => ({ id, source: "display" })),
      },
    },
  };
}

function heap() {
  globalThis.gc();
  return performance.memory.usedJSHeapSize;
}

function p95(values) {
  return (
    values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? null
  );
}

// Measure native span reconstruction and DOM work for a synthetic 20x10
// viewport separately from waiting for a rendering opportunity.
async function paint({ columns, valueFormatters, snapshot }, answer) {
  const start = performance.now();
  const frame = answer.beginPaint?.();
  const first = Math.min(
    answer.current?.rank ?? 0,
    snapshot.visibleDataRowCount - 20,
  );
  const document = globalThis.document;
  const table = document.createElement("table");
  for (let rank = first; rank < first + 20; rank++) {
    const { row, rowId } = snapshot.dataRowAt(rank);
    const tr = table.insertRow();
    for (const column of columns.slice(0, 10)) {
      const value = resolveCellValue(row, column);
      const text = formatDataCellValue({
        value,
        row,
        column,
        valueFormatters,
        fallback: formatCellValue,
      });
      const spans = frame?.paint(row, rowId, column.id, text);
      const td = tr.insertCell();
      let at = 0;
      if (spans)
        for (const { start, end } of spans) {
          const mark = document.createElement("mark");
          mark.textContent = text.slice(start, end);
          td.append(text.slice(at, start), mark);
          at = end;
        }
      td.append(text.slice(at));
    }
  }
  document.body.replaceChildren(table);
  frame?.commit();
  const end = performance.now();
  await new Promise((resolve) =>
    globalThis.requestAnimationFrame(() =>
      globalThis.requestAnimationFrame(resolve),
    ),
  );
  const frameMs = performance.now() - end;
  const marks = table.querySelectorAll("mark").length;
  table.remove();
  return { paintMs: end - start, frameMs, marks };
}

globalThis.profile = async (workload) => {
  const { model, reads, query, request } = fixture(workload);
  reads.count = reads.denied = reads.outOfOrder = 0;
  const launches = [],
    lookups = [],
    steps = [],
    visits = [];
  let slices = 0,
    activeMs = 0,
    maxSlice = 0,
    stale = 0,
    cancelledReads = 0;
  let inTurn = false,
    inCommand = false;
  let retired,
    run,
    first = null,
    firstMs = null,
    start;
  const speech = Promise.withResolvers();
  let result = Promise.withResolvers();
  // scheduleFind checks ownership on entry to each timer and MessageChannel
  // task. Time through the end of that task including publication and requeue.
  request.model = {
    ɵcolumnSources: (...args) => model.ɵcolumnSources(...args),
    getState() {
      if (!inCommand && !inTurn) {
        const begin = performance.now();
        inTurn = true;
        queueMicrotask(() => {
          const ms = performance.now() - begin;
          inTurn = false;
          activeMs += ms;
          maxSlice = Math.max(maxSlice, ms);
          slices++;
        });
      }
      const state = model.getState();
      if (retired && state.snapshot !== request.snapshot) retired.resolve();
      return state;
    },
  };
  function command(samples, action) {
    inCommand = true;
    start = performance.now();
    action();
    samples.push(performance.now() - start);
    inCommand = false;
  }
  function launch(text, interrupt = false) {
    command(launches, () => {
      run?.cancel();
      const snapshot = model.getState().snapshot;
      request.snapshot = snapshot;
      const session = {
        request: { ...request },
        query: text,
        preferred: null,
        automatic: true,
        composing: false,
      };
      const owner = scheduleFind(session, (answer) => {
        if (owner !== run || snapshot !== model.getState().snapshot) {
          stale++;
          return;
        }
        const ms = performance.now() - start;
        if (answer.status === "first") {
          if (interrupt) result.resolve();
          else {
            first = answer.current;
            firstMs = ms;
          }
        } else if (answer.status === "ready") {
          if (answer.announcement) speech.resolve(answer.announcement);
          else result.resolve({ answer, ms });
        } else if (answer.status !== "searching")
          result.reject(Error(answer.status));
      });
      run = owner;
    });
  }

  const timeout = Promise.withResolvers();
  const timer = setTimeout(
    () => timeout.reject(Error("Find timed out")),
    60_000,
  );
  const wait = (promise) => Promise.race([promise, timeout.promise]);
  try {
    if (workload.kind === "revision") {
      launch(query, true);
      await wait(result.promise);
      cancelledReads = reads.count;
      retired = Promise.withResolvers();
      model.applyTransaction({
        update: [{ id: 0, changes: { removed: true } }],
      });
      if (model.getState().snapshot.revision === request.snapshot.revision)
        throw Error("Revision unchanged");
      // Let the queued continuation detect the stale snapshot before explicit cleanup.
      await wait(retired.promise);
      retired = undefined;
      if (reads.count !== cancelledReads)
        throw Error("Read from a retired snapshot");
      run.cancel();
      run = undefined;
      request.snapshot = undefined;
      result = Promise.withResolvers();
    }
    reads.count = 0;
    const baseline = heap();
    // Include cancellation and replacement of a burst of debounced edits.
    for (let i = 0; i < 19; i++) launch(query + i);
    launch(query);
    const { answer, ms: countMs } = await wait(result.promise);
    const scanReads = reads.count;
    const { current, total } = answer;
    if (total > 1) {
      for (let i = 0; i < 24; i++) {
        result = Promise.withResolvers();
        command(lookups, () => run.step(i % 4 < 2 ? -1 : 1));
        const next = await wait(result.promise);
        steps.push(next.ms);
        visits.push(next.answer.current);
      }
    }
    const announcement = await wait(speech.promise);
    const stepReads = reads.count - scanReads;
    const retainedBytes = heap() - baseline;
    const painting = await paint(request, answer);
    return {
      first,
      current,
      total,
      visits,
      wrapped: announcement.wrapped,
      reads: scanReads,
      stepReads,
      paintReads: reads.count - scanReads - stepReads,
      cancelledReads,
      denied: reads.denied,
      outOfOrder: reads.outOfOrder,
      stale,
      commands: launches.length + lookups.length,
      p95Command: p95([...launches, ...lookups]),
      p95LaunchCommand: p95(launches),
      p95StepCommand: p95(lookups),
      slices,
      activeMs,
      maxSlice,
      firstMs,
      countMs,
      p95Step: p95(steps),
      retainedBytes,
      ...painting,
    };
  } finally {
    clearTimeout(timer);
    run?.cancel();
    model.dispose();
  }
};
