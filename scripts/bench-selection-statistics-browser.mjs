import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";
import { createSelectionStatisticsCalculation } from "../packages/react/src/selection-statistics/calculate.ts";
import { scheduleSelectionStatistics } from "../packages/react/src/selection-statistics/schedule.ts";

function range(first, last, endColumn = "amount") {
  return {
    start: { rowId: first, columnId: "amount" },
    end: { rowId: last, columnId: endColumn },
  };
}

function fixture(name) {
  const wide = name === "mixed" || name === "denied";
  const length = wide ? 10_000 : name === "1m" ? 1_000_000 : 100_000;
  const rows = Array.from({ length }, (_, id) => ({ id, amount: id + 1 }));
  const helper = createColumnHelper();
  const reads = { numbers: 0, text: 0, outOfOrder: 0 };
  const columns = Array.from({ length: wide ? 64 : 1 }, (_, i) => {
    const id = i === 0 ? "amount" : "field" + i;
    if (i % 2)
      return helper.accessor(
        id,
        () => {
          reads.text++;
          return "order";
        },
        { type: "text" },
      );
    return helper.accessor(
      id,
      (row) => {
        // A monotone rank check catches skipped and repeated reads in O(1) space.
        if (row.id !== reads.next++ || i !== reads.column) reads.outOfOrder++;
        if (reads.next === length) {
          reads.next = 0;
          reads.column += 2;
        }
        reads.numbers++;
        return wide && row.id % 5 === 4 ? null : row.amount + i;
      },
      { type: "number" },
    );
  });
  const model = createLocalRowModel({ rows, columns });
  const allowedColumns = new Set(columns.map((column) => column.id));
  if (name === "denied") allowedColumns.delete("field62");
  const ranges =
    name === "overlaps"
      ? Array.from({ length: 1000 }, (_, i) => {
          const start = ((i * 613) % 1000) * 100;
          const end = Math.min(start + 499, length - 1);
          return i % 2 ? range(end, start) : range(start, end);
        })
      : [range(0, length - 1, columns.at(-1).id)];
  return { model, columns, ranges, allowedColumns, reads };
}

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

function heap() {
  globalThis.gc();
  return performance.memory.usedJSHeapSize;
}

async function measure(name, input, memory) {
  const { model, columns, ranges, allowedColumns, reads } = input;
  reads.numbers = reads.text = reads.outOfOrder = 0;
  // Drop setup allocations and previous scheduler callbacks before the baseline.
  await nextTurn();
  const commands = [];
  let slices = 0,
    active = 0,
    maxSlice = 0;
  let stale = 0,
    cancelledReads = 0,
    cancellations = 0;
  let cancel,
    result,
    revisionChanged = false;
  const baseline = heap();
  let peak = baseline;
  const mid =
    name === "mixed"
      ? 160_000
      : model.getState().snapshot.visibleDataRowCount / 2;
  let sampledMid = false;
  const finished = Promise.withResolvers();
  let latest;
  const start = performance.now();

  // Measure the synchronous cost of replacing a request as well as starting it.
  // The drag series yields after each launch. Other workloads coalesce a burst
  // of changes before the first task can run.
  function launch() {
    const before = performance.now();
    cancel?.();
    const snapshot = model.getState().snapshot;
    const forward = name === "drag" && commands.length % 2 === 0;
    reads.column = 0;
    reads.next = forward ? 49_999 : 0;
    const calculation = createSelectionStatisticsCalculation({
      snapshot,
      ranges: name === "drag" ? [range(49_999, forward ? 99_999 : 0)] : ranges,
      columns,
      allowedColumns,
    });
    // isCurrent runs at task entry and again before publication. A single
    // microtask measures the whole turn, including all steps and requeueing.
    let inTurn = false;
    const current = () =>
      model.getState().snapshot === snapshot && latest === calculation;
    latest = calculation;
    cancel = scheduleSelectionStatistics(
      calculation,
      () => {
        if (!inTurn) {
          const begin = performance.now();
          inTurn = true;
          queueMicrotask(() => {
            const ms = performance.now() - begin;
            inTurn = false;
            active += ms;
            maxSlice = Math.max(maxSlice, ms);
            slices++;
            if (
              memory &&
              (slices === 1 || (!sampledMid && reads.numbers >= mid) || result)
            ) {
              sampledMid = reads.numbers >= mid;
              peak = Math.max(peak, heap());
            }
            afterTurn();
          });
        }
        return current();
      },
      (answer) => {
        if (!current() || result) stale++;
        result = answer;
      },
    );
    commands.push(performance.now() - before);
  }

  function supersede() {
    // Interrupt after exactly one scheduler turn (at most 128 batches of 64).
    const partial = reads.numbers - cancelledReads;
    if (partial <= 0 || partial > 128 * 64)
      finished.reject(Error("Expected a bounded partial scan"));
    cancelledReads = reads.numbers;
    cancellations++;
  }

  function afterTurn() {
    if (result) {
      finished.resolve();
      return;
    }
    if (name === "drag" && commands.length < 20) {
      supersede();
      launch();
    } else if (name === "revision" && !revisionChanged) {
      supersede();
      const revision = model.getState().snapshot.revision;
      model.applyTransaction({
        update: [{ id: 0, changes: { amount: 100_001 } }],
      });
      revisionChanged = model.getState().snapshot.revision !== revision;
      if (!revisionChanged) finished.reject(Error("Expected a new snapshot"));
    } else if (name === "revision" && commands.length === 20) {
      // Let the old queued task see the changed snapshot and cancel itself.
      if (reads.numbers !== cancelledReads)
        finished.reject(Error("Stale reads"));
      launch();
    }
  }

  const timeout = setTimeout(() => finished.reject(Error("No result")), 30_000);
  try {
    for (let i = 0; i < (name === "drag" ? 1 : 20); i++) launch();
    await finished.promise;
    const elapsed = performance.now() - start;
    if (reads.outOfOrder) throw Error("Duplicate or missing row reads");
    const checks = {
      result,
      reads: reads.numbers - cancelledReads,
      textReads: reads.text,
      stale,
      cancellations,
    };
    if (memory) {
      await nextTurn();
      const retained = heap();
      return {
        ...checks,
        peakRetainedBytes: Math.max(peak, retained) - baseline,
        retainedBytes: retained - baseline,
      };
    }
    return {
      ...checks,
      cancelledReads,
      commands: commands.length,
      slices,
      active,
      elapsed,
      maxSlice,
      p95Command: commands.sort((a, b) => a - b)[
        Math.ceil(commands.length * 0.95) - 1
      ],
    };
  } finally {
    clearTimeout(timeout);
    cancel?.();
  }
}

globalThis.profile = async (name) => {
  const input = fixture(name);
  try {
    const timing = await measure(name, input, false);
    if (name === "revision") {
      input.model.applyTransaction({
        update: [{ id: 0, changes: { amount: 1 } }],
      });
    }
    const { peakRetainedBytes, retainedBytes, ...checks } = await measure(
      name,
      input,
      true,
    );
    for (const key of Object.keys(checks)) {
      if (JSON.stringify(checks[key]) !== JSON.stringify(timing[key]))
        throw Error("Memory replay mismatch: " + key);
    }
    return { ...timing, peakRetainedBytes, retainedBytes };
  } finally {
    input.model.dispose();
  }
};
