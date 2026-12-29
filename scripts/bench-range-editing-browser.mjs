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
import { sameCells } from "../packages/react/src/range-edit/bookmark.ts";
import {
  fillEndpoint,
  resolveFillSource,
} from "../packages/react/src/range-edit/fill-handle.ts";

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
  let wait = 0;
  let start = performance.now();
  globalThis.setTimeout = (callback, delay, ...args) => {
    const handle = original(() => {
      start = performance.now();
      wait += start - scheduled;
      callback(...args);
    }, delay);
    const scheduled = performance.now();
    turns.push(scheduled - start);
    return handle;
  };
  try {
    const result = await action();
    turns.push(performance.now() - start);
    return {
      result,
      command: turns.reduce((a, b) => a + b, 0),
      wait,
      worst: Math.max(...turns),
    };
  } finally {
    globalThis.setTimeout = original;
  }
}

function fixture({ operation, grouped, owner, size }) {
  const fillHandle = operation === "fillHandle";
  const fillDown = fillHandle || operation === "fillDown";
  const external = owner === "rows";
  const columnId = fillDown ? "amount" : "status";
  let scenario, sourceChanged, current;

  const c = createColumnHelper();
  const columns = [
    c.accessor("team", { type: "text" }),
    // A local model guards against reentrant transactions. Simulate a host
    // mutating the captured scalar during derivation, before final validation.
    fillDown && !external
      ? c.accessor(
          "status",
          (row) => {
            if (
              scenario === "staleSource" &&
              row.amount === 100 &&
              row !== source
            ) {
              source.amount = 101;
              sourceChanged = true;
            }
            return row.status;
          },
          { type: "text" },
        )
      : c.accessor("status", { type: "text" }),
    c.accessor("amount", { type: "number", aggregate: "sum" }),
  ];
  let rows = Array.from({ length: size }, (_, id) => ({
    id,
    team: "Group " + String(id % 12).padStart(2, "0"),
    status: "Pending",
    amount: 20,
  }));
  const teams = [...new Set(rows.map((r) => r.team))].sort();
  const expected = grouped
    ? teams.flatMap((team) => rows.filter((r) => r.team === team))
    : rows;
  const boundary = grouped ? expected.findIndex((r) => r.team !== teams[0]) : 1;
  const secondCount = grouped
    ? expected.filter((row) => row.team === teams[1]).length
    : 0;
  const sourceIndex = grouped ? boundary - 1 : 1;
  const source = expected[sourceIndex];
  if (fillDown) source.amount = 100;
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
  let edits, validations, authorizations, swaps, targets;
  const displayed = columns.map((column) => ({
    ...column,
    editable: () => {
      edits++;
      return scenario !== "locked";
    },
    validate: (value) => {
      validations++;
      if (scenario === "cancel") return new Promise(() => {});
      return value === (fillDown ? 100 : "Ready");
    },
  }));
  const grant = {
    coverage: "complete",
    generation: 0,
    columnIds: [columnId],
    fillDown,
    fillHandle,
  };
  const options = {
    owner: 1,
    policy: {
      generation: () => 1,
      authorize: () => {
        authorizations++;
        if (scenario === "late") current = false;
        return true;
      },
    },
  };
  function swap(batch) {
    swaps++;
    targets = batch.targets;
    const next = rows.slice();
    for (const { rowId, row, previousRow } of batch.rows) {
      if (rows[rowId] !== previousRow) return false;
      next[rowId] = row;
    }
    if (scenario === "staleSource") {
      // Replace just the read dependency, keeping its scalar identical.
      rows[source.id] = { ...source };
      sourceChanged = true;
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
  let offset = 1;
  function verifyFill(changed) {
    const s = snapshot();
    const total = size * 20 + (1 + changed) * 80;
    check(
      s.visibleDataRowCount === size &&
        s.getSummary("filtered")?.values.amount === total &&
        s.getSummary("all")?.values.amount === total,
      "Incorrect fill totals",
    );
    if (grouped) {
      check(
        s.rowAt(0).aggregates.amount === boundary * 20 + 80 &&
          s.rowAt(boundary + 1).aggregates.amount ===
            secondCount * 20 + changed * 80,
        "Incorrect fill group totals",
      );
    }
    check(s.dataRowAt(sourceIndex).row === source, "Source was replaced");
    for (let i = offset - 1; i <= offset + 16; i++) {
      const id = expected[i].id;
      const value = i >= sourceIndex && i <= sourceIndex + changed ? 100 : 20;
      const actual = s.dataRowAt(i);
      check(
        actual.rowId === id &&
          actual.row.amount === value &&
          (!external || rows[id] === actual.row),
        "Incorrect filled row " + id,
      );
    }
  }
  function verify(count) {
    if (fillDown) return verifyFill(count);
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
  // Time the same indexed release, drop recheck and accepted selection as
  // the handle. React scheduling and DOM hit testing run in the mounted page.
  function handleArea(input, n) {
    const { snapshot, ranges } = input;
    const { start, end } = ranges[0];
    const selected = { anchor: start, ranges: [{ start, end: start }] };
    const source = resolveFillSource({ ...input, selected, current: start });
    const access = history.ɵcaptureFillDownAccess();
    check(source && access?.(), "Handle unavailable");
    const hit = fillEndpoint(source, snapshot, end.rowId);
    if (n > 16) {
      check(hit === "limit", "Oversized drop admitted");
      return;
    }
    check(hit?.count === n - 1 && access(), "Invalid handle release");
    const proposal = fillEndpoint(
      source,
      snapshot,
      hit.selection.ranges[0].end.rowId,
    );
    check(
      proposal?.count === n - 1 &&
        resolveRangeEdit({ ...input, ranges: proposal.selection.ranges }),
      "Invalid handle proposal",
    );
    check(
      access() && sameCells(proposal.selection, { anchor: start, ranges }),
      "Incorrect handle selection",
    );
    return resolveRangeEdit({ ...input, ranges: proposal.selection.ranges });
  }

  async function attempt(n, mode) {
    current = true;
    sourceChanged = false;
    edits = validations = authorizations = swaps = 0;
    targets = undefined;
    offset = fillDown
      ? sourceIndex + (mode === "match" ? 1 : 0)
      : grouped && n < boundary
        ? boundary - Math.floor(n / 2)
        : 1;
    scenario = mode;
    const before = snapshot();
    const prior = history.getSnapshot();
    const edge = (i) => ({
      rowId: before.dataRowAt(i).rowId,
      columnId,
    });
    const ranges = [{ start: edge(offset), end: edge(offset + n - 1) }];
    const open = await time(async () => {
      const input = {
        operation: fillHandle ? "fillDown" : operation,
        model,
        displayed,
        grant,
        snapshot: before,
        completeLocalTable: true,
        ready: true,
        ranges,
      };
      const area = fillHandle ? handleArea(input, n) : resolveRangeEdit(input);
      if (fillDown && n > 16) {
        check(!area, "Oversized fill admitted");
        return {};
      }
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
    if (fillDown && n <= 16) {
      const preview = review?.fillDown;
      const match = mode === "match";
      check(
        preview?.source.rowId === expected[offset].id &&
          preview.source.value === (match ? 20 : 100) &&
          preview.changed === (match ? 0 : n - 1) &&
          preview.matched === (match ? n - 1 : 0) &&
          preview.destinations.length === n - 1 &&
          preview.destinations.every(
            (cell, i) =>
              cell.rowId === review.ids[i + 1] &&
              cell.value === 20 &&
              cell.matches === match,
          ),
        "Incorrect fill review",
      );
    }
    // A user confirms in a later task. Exclude that pause from command work.
    await pause();
    const apply = await time(async () => {
      if (!session) return { status: "limit" };
      if (!review) return history.getSnapshot().lastResult;
      if (mode === "match") {
        session.cancel();
        return { status: "matched" };
      }
      const answer = fillDown ? session.submit() : session.submit("Ready");
      if (mode === "cancel") {
        await Promise.resolve();
        check(validations === 1, "Cancellation missed the validator");
        session.cancel();
      }
      const outcome = await answer;
      if (external && outcome.status === "committed") model.setRows(rows);
      return outcome;
    });
    const result = apply.result;
    const status = result.reason ?? result.status;
    const after = history.getSnapshot();
    const bytes = session ? after.lastResult.pendingBytes : 0;
    check(!after.pending && bytes <= 1048576, "Unreleased or oversized lease");
    const success = status === "committed";
    if (external && fillDown && (success || mode === "staleSource"))
      check(
        swaps === 1 &&
          targets?.length === n &&
          targets.every((target, i) => target.rowId === review.ids[i]) &&
          targets[0].version === source,
        "Missing source or destination guard",
      );
    if (success) {
      const changed = fillDown ? n - 1 : n;
      check(
        mode === (fillDown ? "fill" : "apply") &&
          result.changedFields === changed &&
          edits === changed &&
          validations === changed &&
          after.undoCount === prior.undoCount + 1 &&
          snapshot().revision === before.revision + 1,
        "Unexpected commit",
      );
      verify(changed);
      if (!fillDown)
        for (const id of review.ids) {
          check(
            snapshot().dataIndexOf({ kind: "data", rowId: id }) === -1,
            "Target still visible",
          );
          if (external)
            check(rows[id].status === "Ready", "Missing owner write");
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
        fill: "limit",
        match: "matched",
        staleSource: external ? "stale" : "conflict",
      };
      check(
        status === expected[mode],
        "Unexpected " + mode + " outcome " + status,
      );
      if (mode === "staleSource") {
        check(sourceChanged, "Missed final source conflict");
        // Remove only the injected conflict for the next iteration.
        if (external) rows[source.id] = source;
        else source.amount = 100;
      }
      if (mode === "cancel")
        check(
          !authorizations && !swaps,
          "Cancelled validator reached the writer",
        );
      if (mode === "match" || status === "limit") {
        check(
          !edits && !validations && !authorizations && !swaps,
          "Unexpected write callbacks",
        );
        if (!session) check(after === prior, "Oversized fill acquired a lease");
      }
      check(
        snapshot() === before &&
          prior.undoCount === after.undoCount &&
          prior.redoCount === after.redoCount,
        "Refusal changed state",
      );
    }
    verify(0);
    return {
      status,
      open: open.command,
      apply: apply.command,
      max: Math.max(open.worst, apply.worst),
      command: open.command + apply.command,
      wait: open.wait + apply.wait,
      bytes,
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
  operation,
  owner,
  grouped,
  size,
  warmup,
  samples,
  counts,
}) => {
  const work = fixture({ operation, owner, grouped, size });
  try {
    while (!work.ready()) await pause();
    const records = [];
    const scenarios =
      operation !== "apply"
        ? [
            ...counts.map((n) => [n, "fill"]),
            [16, "match"],
            [16, "staleSource"],
            [16, "cancel"],
          ]
        : [
            ...counts.map((n) => [n, "apply"]),
            [3, "locked"],
            [16, "locked"],
            [16, "late"],
            [16, "cancel"],
            [3, "late"],
            [3, "cancel"],
          ];
    for (const [n, mode] of scenarios) {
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
        commandP95: p95(measured.map((v) => v.command)),
        waitP95: p95(measured.map((v) => v.wait)),
        max: Math.max(...measured.map((v) => v.max)),
        overruns: measured.filter((v) => v.max > 8).length,
        bytes: cold.bytes,
      });
    }
    const retained = [heap()];
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 20; i++)
        await work.attempt(operation === "apply" ? 3 : 16, "cancel");
      retained.push(heap());
    }
    return { records, retained };
  } finally {
    work.dispose();
  }
};
