import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "../packages/core/dist/index.mjs";
import {
  assertRangeEdit,
  beginRangeEdit,
  resolveRangeEdit,
} from "../packages/react/src/range-edit/index.ts";

function check(ok, detail) {
  if (!ok) throw Error(detail);
}

const p95 = (values) =>
  values.slice().sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const heap = () => {
  globalThis.gc();
  return performance.memory.usedJSHeapSize;
};

// Capture complete turns, including microtask continuations. This isolated page
// has no other timers during a command. The session yields via setTimeout.
async function time(action) {
  const original = globalThis.setTimeout;
  const turns = [];
  let start = performance.now();
  globalThis.setTimeout = (callback, delay, ...args) => {
    const handle = original(() => {
      start = performance.now();
      callback(...args);
    }, delay);
    turns.push(performance.now() - start);
    return handle;
  };
  try {
    const result = await action();
    turns.push(performance.now() - start);
    return { result, command: turns[0], worst: Math.max(...turns) };
  } finally {
    globalThis.setTimeout = original;
  }
}

function fixture({ grouped, owner, size }) {
  const c = createColumnHelper();
  const columns = [
    c.accessor("team", { type: "text" }),
    c.accessor("status", { type: "text" }),
    c.accessor("amount", { type: "number", aggregate: "sum" }),
  ];
  let rows = Array.from({ length: size }, (_, id) => ({
    id,
    team: "Group " + String(id % 12).padStart(2, "0"),
    status: "Pending",
    amount: 20,
  }));
  const model = createLocalRowModel({
    columns,
    rows,
    initialExpansion: { kind: "expanded" },
    query: {
      rowGroups: grouped ? [{ columnId: "team" }] : [],
      sort: [],
      filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
    },
  });
  model.acquireSummaryScopes(["filtered", "all"]);
  const snapshot = () => model.getState().snapshot;
  let scenario = "apply",
    current = true;
  const never = new Promise(() => {});
  let validating = false;
  const displayed = columns.map((column) => ({
    ...column,
    editable: () => scenario !== "locked",
    validate: (value) => {
      validating = true;
      return scenario === "cancel" ? never : value === "Ready";
    },
  }));
  const grant = { coverage: "complete", generation: 0, columnIds: ["status"] };
  const options = {
    owner: 1,
    policy: {
      generation: () => 1,
      authorize: () => {
        if (scenario === "late") current = false;
        return true;
      },
    },
  };
  function swap(batch) {
    const next = rows.slice();
    for (const { rowId, row, previousRow } of batch.rows) {
      if (rows[rowId] !== previousRow) return false;
      next[rowId] = row;
    }
    if (
      batch.isCurrent &&
      (!batch.isCurrent() ||
        batch.targets.some((t) => rows[t.rowId] !== t.version))
    )
      return false;
    rows = next;
    return true;
  }
  const external = owner === "rows";
  const history = external
    ? createRowsHistory({
        ...options,
        getRow: (id) => rows[id],
        getRowId: (r) => r.id,
        compareAndSwap: swap,
        compareAndSwapRange: swap,
      })
    : createModelHistory(model, options);
  assertRangeEdit(grant, columns, history);
  const teams = [...new Set(rows.map((r) => r.team))].sort();
  const expected = grouped
    ? teams.flatMap((team) => rows.filter((r) => r.team === team))
    : rows;
  const boundary = grouped ? expected.findIndex((r) => r.team !== teams[0]) : 1;
  let offset = 1;
  function verify(count) {
    const s = snapshot();
    check(s.visibleDataRowCount === size - count, "Incorrect matching count");
    // Keep the oracle outside the timed work. The same total alone could
    // mask edits to entirely different records.
    for (const i of [offset - 1, offset, s.visibleDataRowCount - 1]) {
      const source = expected[i < offset ? i : i + count];
      const actual = s.dataRowAt(i);
      check(
        actual?.rowId === source.id && actual.row.status === "Pending",
        `Boundary ${i} of ${count} expected ${source.id}, received ${actual?.rowId}`,
      );
    }
    if (grouped) {
      const first = s.rowAt(0);
      const remaining = boundary - Math.min(count, boundary - offset);
      check(
        first?.kind === "group" &&
          first.childCount === remaining &&
          first.aggregates.amount === remaining * 20,
        "Mixed group",
      );
    }
    check(
      s.getSummary("filtered")?.values.amount === (size - count) * 20,
      "Mixed filtered total",
    );
    check(
      s.getSummary("all")?.values.amount === size * 20,
      "Mixed overall total",
    );
  }
  async function attempt(n, mode) {
    current = true;
    validating = false;
    offset = grouped && n < boundary ? boundary - Math.floor(n / 2) : 1;
    scenario = mode;
    const before = snapshot();
    const prior = history.getSnapshot();
    const edge = (i) => ({
      rowId: before.dataRowAt(i).rowId,
      columnId: "status",
    });
    const ranges = [{ start: edge(offset), end: edge(offset + n - 1) }];
    const open = await time(async () => {
      const area = resolveRangeEdit({
        model,
        displayed,
        grant,
        snapshot: before,
        completeLocalTable: true,
        ready: true,
        ranges,
      });
      check(area?.count === n, "Unexpected selection");
      const session = beginRangeEdit({
        area,
        snapshot: before,
        history,
        isCurrent: () => current && snapshot() === before,
      });
      const review = await session.ready;
      return { session, review };
    });
    const { session, review } = open.result;
    if (review)
      check(
        review.ids.length === n &&
          review.ids.every((id, i) => id === expected[i + offset].id),
        "Wrong review targets",
      );
    await pause();
    const apply = await time(async () => {
      if (!review) return history.getSnapshot().lastResult;
      const answer = session.submit("Ready");
      if (mode === "cancel") {
        await Promise.resolve();
        check(validating, "Cancellation missed the validator");
        session.cancel();
      }
      const outcome = await answer;
      if (external && outcome.status === "committed") model.setRows(rows);
      return outcome;
    });
    const result = apply.result;
    const status = result.reason ?? result.status;
    const last = history.getSnapshot().lastResult;
    check(
      !history.getSnapshot().pending && last.pendingBytes <= 1048576,
      "Unreleased or oversized lease",
    );
    const success = status === "committed";
    if (success) {
      check(
        mode === "apply" &&
          result.changedFields === n &&
          snapshot().revision === before.revision + 1,
        "Unexpected commit",
      );
      verify(n);
      for (const id of review.ids) {
        check(
          snapshot().dataIndexOf({ kind: "data", rowId: id }) === -1,
          "Target still visible",
        );
        if (external) check(rows[id].status === "Ready", "Missing owner write");
      }
      const undone = await history.undo();
      check(undone.status === "committed", "Undo failed");
      if (external) model.setRows(rows);
    } else {
      const expected = {
        locked: "locked",
        late: "stale",
        cancel: "cancelled",
        apply: "limit",
      };
      check(
        status === expected[mode],
        "Unexpected " + mode + " outcome " + status,
      );
      check(
        snapshot() === before &&
          prior.redoCount === history.getSnapshot().redoCount,
        "Refusal changed state",
      );
    }
    verify(0);
    return {
      status,
      open: open.command,
      apply: apply.command,
      max: Math.max(open.worst, apply.worst),
      bytes: last.pendingBytes,
    };
  }
  return {
    attempt,
    ready: () =>
      !!snapshot().getSummary("filtered") && !!snapshot().getSummary("all"),
    dispose() {
      history.dispose();
      model.dispose();
    },
  };
}

globalThis.profile = async ({
  owner,
  grouped,
  size,
  warmup,
  samples,
  counts,
}) => {
  const work = fixture({ owner, grouped, size });
  try {
    while (!work.ready()) await pause();
    const records = [];
    for (const [n, mode] of [
      ...counts.map((n) => [n, "apply"]),
      [3, "locked"],
      [32, "locked"],
      [32, "late"],
      [32, "cancel"],
      [3, "late"],
      [3, "cancel"],
    ]) {
      const cold = await work.attempt(n, mode);
      const measured = [];
      for (let i = 0; i < warmup + samples; i++) {
        await pause();
        const observation = await work.attempt(n, mode);
        check(observation.status === cold.status, "Inconsistent outcome");
        if (i >= warmup) measured.push(observation);
      }
      records.push({
        n,
        mode,
        status: cold.status,
        coldMax: cold.max,
        samples,
        openP95: p95(measured.map((v) => v.open)),
        applyP95: p95(measured.map((v) => v.apply)),
        max: Math.max(...measured.map((v) => v.max)),
        overruns: measured.filter((v) => v.max > 8).length,
        bytes: cold.bytes,
      });
    }
    const retained = [heap()];
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 20; i++) await work.attempt(3, "cancel");
      retained.push(heap());
    }
    return { records, retained };
  } finally {
    work.dispose();
  }
};
