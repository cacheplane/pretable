// Isolate fixtures so a prior million-row report cannot bias the next one.
import { createBatchSession } from "../packages/react/src/batch-edit/session.ts";
import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "../packages/core/dist/index.mjs";

const [, , count, layout, owner] = process.argv;
const diagnostic = process.argv.includes("--correctness-only");
const size = Number(count);
const nested = layout === "nested";
const rowsOwner = owner === "rows";
const columnsFor = (validate) => {
  const c = createColumnHelper();
  return [
    c.accessor("market", { type: "text" }),
    c.accessor("desk", { type: "text" }),
    { ...c.accessor("status", { type: "text" }), editable: true, validate },
    {
      ...c.accessor("amount", { type: "number", aggregate: "sum" }),
      editable: true,
      validate,
    },
  ];
};

async function fixture(length, validate) {
  const columns = columnsFor(validate);
  const rows = Array.from({ length }, (_, id) => ({
    id,
    market: "M" + (id % 4),
    desk: "D" + (Math.floor(id / 4) % 8),
    status: "Pending",
    amount: 20,
  }));
  const model = createLocalRowModel({
    rows,
    ɵimmutableBatchRows: rowsOwner,
    columns,
    initialExpansion: { kind: "expanded" },
    query: {
      sort: [],
      rowGroups: nested ? [{ columnId: "market" }, { columnId: "desk" }] : [],
      filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
    },
  });
  model.acquireSummaryScopes(["filtered", "all"]);
  const snapshot = () => model.getState().snapshot;
  // Wait for both summary scopes to finish their initial build.
  const deadline = performance.now() + 60000;
  while (!snapshot().getSummary("filtered") || !snapshot().getSummary("all")) {
    assert(performance.now() < deadline);
    await new Promise((r) => setTimeout(r, 2));
  }
  // Publish immutable row pages after the swap. Time the host array echo separately.
  const pages = [];
  if (rowsOwner)
    for (let i = 0; i < length; i += 1024) pages.push(rows.slice(i, i + 1024));
  const row = (id) => current[id >>> 10][id & 1023];
  let current = pages;
  function exchange(batch) {
    const next = current.slice(),
      copied = new Set();
    for (const item of batch.rows) {
      const page = item.rowId >>> 10;
      if (!copied.has(page)) {
        next[page] = next[page].slice();
        copied.add(page);
      }
      next[page][item.rowId & 1023] = item.row;
    }
    if (
      batch.isCurrent &&
      (!batch.isCurrent() ||
        !batch.targets.every((t) => row(t.rowId) === t.version))
    )
      return false;
    if (!batch.rows.every((item) => row(item.rowId) === item.version))
      return false;
    current = next;
    return true;
  }
  const options = {
    owner: "orders",
    policy: { generation: () => 1, authorize: () => true },
  };
  const history = rowsOwner
    ? createRowsHistory({
        ...options,
        getRow: row,
        getRowId: (r) => r.id,
        compareAndSwap: exchange,
        compareAndSwapRange: exchange,
      })
    : createModelHistory(model, options);
  const access = history.ɵcaptureBatchAccess(options.owner);
  return {
    columns,
    model,
    history,
    snapshot,
    access,
    // The React owner retains its current rows prop until the next commit.
    props: rowsOwner ? rows : undefined,
    // Concatenating these dense, one-level pages into a fresh array avoids
    // the temporary backing stores observed with flat() on Node 24.
    materialize: () => [].concat(...current),
    verify(n) {
      const s = snapshot();
      const delta = n ? (n - 1) * 35 : 0;
      assert.equal(s.visibleDataRowCount, length - (n ? 1 : 0));
      assert.equal(
        s.getSummary("filtered").values.amount,
        length * 20 + delta - (n ? 20 : 0),
      );
      assert.equal(s.getSummary("all").values.amount, length * 20 + delta);
      for (let i = 0; i < 16; i++) {
        const source = access.row(i);
        assert.equal(source.amount, i > 0 && i < n ? 55 : 20);
        assert.equal(source.status, i === 0 && n ? "Ready" : "Pending");
        assert(access.matchesPublication(i, s));
      }
    },
  };
}

const commands = {},
  cpu = {},
  wall = {},
  host = [];
const peak = (a) => Math.max(...a);
const p95 = (a) =>
  a.slice().sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
let collecting = false;
async function time(label, fn) {
  // A command and its microtasks run in a single turn. Never time separate
  // operations back-to-back in one turn, or include a host wait in CPU.
  await turn();
  const start = performance.now(),
    before = process.threadCpuUsage();
  const result = await fn();
  const { user, system } = process.threadCpuUsage(before);
  if (collecting) {
    if (user + system > 8000)
      console.warn("slow turn", label, {
        start,
        end: performance.now(),
        user,
        system,
      });
    (wall[label] ??= []).push(performance.now() - start);
    (cpu[label] ??= []).push((user + system) / 1000);
  }
  return result;
}
// Keep the individual uninterrupted turns and the total processing CPU
// for the same command. The host's array preparation is neither.
function recordCommand(label, ...rest) {
  if (!collecting) return;
  const stages = [label, ...(rowsOwner ? ["publish"] : []), ...rest];
  const total = stages.reduce((sum, stage) => sum + cpu[stage].at(-1), 0);
  (commands[label] ??= []).push(total);
}
async function publish(f, n) {
  await turn();
  const start = performance.now();
  if (rowsOwner) {
    const next = f.materialize();
    if (collecting) host.push(performance.now() - start);
    await time("publish", () => f.model.ɵpublishBatchRows(next));
    f.props = next;
  }
  f.verify(n);
}

async function setup(length) {
  const validation = {};
  const f = await fixture(length, (_, input) => {
    if (validation.hang) {
      validation.entered();
      return new Promise(() => {});
    }
    if (input.row.id === validation.fail) return "Please check this amount";
    return true;
  });
  const grant = {
    coverage: "complete",
    generation: 0,
    owner: "orders",
    columnIds: ["status", "amount"],
    rowLabel: (id) => "Order " + id,
  };
  return {
    ...f,
    validation,
    open: () =>
      createBatchSession({
        grant,
        columns: f.columns,
        model: f.model,
        history: f.history,
        isCurrent: () => true,
        getView: () => ({ snapshot: f.snapshot() }),
      }),
  };
}

async function stage(f, n) {
  const session = await time("start", f.open);
  for (let i = 0; i < n; i++) {
    const ticket = await time("capture", async () => {
      const edit = session.capture(i, i ? "amount" : "status", f.access.row(i));
      assert(await edit?.ready);
      return edit;
    });
    assert.equal(
      await time("stage", () => ticket.stage(i ? 55 : "Ready")),
      true,
    );
  }
  if (n === 16)
    assert.equal(
      await time("refuse17", () => session.capture(16, "amount")),
      undefined,
    );
  assert.equal(session.entries().length, n);
  await time("review", () => session.review());
  f.verify(0);
  return session;
}

async function run(f, n) {
  const before = f.history.getSnapshot().undoCount;
  const session = await stage(f, n);
  // Refuse the last field after validating earlier ones. Cancel a second
  // submission with a hung validator. Neither may create history or publish.
  f.validation.fail = n - 1;
  await time("refusal", () => session.save());
  delete f.validation.fail;
  assert.equal(session.entries().length, n);
  assert.equal(f.history.getSnapshot().undoCount, before);
  f.verify(0);
  await time("correct", async () => {
    const ticket = session.capture(n - 1, n > 1 ? "amount" : "status");
    assert(await ticket?.ready);
    assert.equal(await ticket.stage(n > 1 ? 55 : "Ready"), true);
  });
  f.validation.hang = true;
  const entered = Promise.withResolvers();
  f.validation.entered = entered.resolve;
  // Start and cancel in separate event-loop turns. Keep the interrupted
  // request out of the next measurement, including any microtask cleanup.
  let pending;
  await time("checking", async () => {
    pending = session.save();
    await Promise.race([
      entered.promise,
      pending.then(() => {
        throw Error("Validator was skipped");
      }),
    ]);
  });
  delete f.validation.entered;
  await time("cancel", async () => {
    session.cancel();
    await pending;
  });
  f.validation.hang = false;
  f.verify(0);
  assert.equal(f.history.getSnapshot().undoCount, before);
  assert.equal(session.entries().length, n);
  await time("save" + n, () => session.save());
  assert.equal(f.history.getSnapshot().undoCount, before + 1);
  if (rowsOwner) assert.equal(session.getSnapshot().phase, "publishing");
  await publish(f, n);
  await time("acknowledge", () => session.refresh());
  recordCommand("save" + n, "acknowledge");
  assert.equal(session.getSnapshot().phase, "idle");
  for (const [direction, next] of [
    ["undo", 0],
    ["redo", n],
    ["undo", 0],
  ]) {
    const result = await time(direction + n, () => f.history[direction]());
    assert.equal(result.status, "committed");
    assert.equal(result.batchCount, n);
    await publish(f, next);
    recordCommand(direction + n);
  }
}
async function discard(f, retired) {
  const session = await stage(f, 16);
  retired.push(new WeakRef(session), new WeakRef(session.entries()[0]));
  await time("discard", () => session.discard());
  assert.equal(session.entries().length, 0);
  f.verify(0);
}

// Warm the same code on a small report. Each measured fixture gets its own
// model, snapshots, session and history. Host echoes are separate from commands.
const bench = await setup(size);
// Retire construction garbage before warming the command paths. V8 may
// invalidate optimized code during compaction. Include the very first
// write on the measured report and keep every sample.
await turn();
globalThis.gc();
const warm = await setup(1024);
for (let i = 0; i < 10; i++) await run(warm, 16);
warm.history.dispose();
warm.model.dispose();
const heaps = [];
const retired = [];
collecting = true;
for (const n of [1, 8, 16]) {
  for (let i = 0; i < (diagnostic ? 1 : 4); i++) await run(bench, n);
}
for (let i = 0; i < 5; i++) {
  await discard(bench, retired);
  await turn();
  globalThis.gc();
  heaps.push(process.memoryUsage().heapUsed);
  assert(!retired.some((x) => x.deref()), "discard retained a draft session");
}
bench.history.dispose();
bench.model.dispose();
const worst = peak(Object.values(cpu).flat());
const commandP95 = peak(
  [...Object.values(cpu), ...Object.values(commands)].map(p95),
);
const byAction = Object.fromEntries(
  Object.entries(cpu).map(([action, values]) => [
    action,
    {
      count: values.length,
      p95: p95(values),
      max: peak(values),
      wall: peak(wall[action]),
    },
  ]),
);
console.log(
  "batch",
  JSON.stringify({
    size,
    layout,
    owner,
    commandP95,
    worst,
    byAction,
    commandTotals: Object.fromEntries(
      Object.entries(commands).map(([action, samples]) => [
        action,
        { p95: p95(samples), max: peak(samples) },
      ]),
    ),
    host: host.length ? peak(host) : null,
    heaps,
  }),
);
if (!diagnostic)
  assert(commandP95 <= 8 && worst <= 8, "Command CPU exceeded 8 ms");
