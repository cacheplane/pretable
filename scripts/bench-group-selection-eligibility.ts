// The reference set, row model and assertions run outside measured turns.
import assert from "node:assert/strict";
import {
  setImmediate as yieldTurn,
  setTimeout as delay,
} from "node:timers/promises";
import {
  createColumnHelper,
  createLocalRowModel,
  type PretableQueryFor,
} from "../packages/core/dist/index.mjs";
import {
  createCheckedRows,
  prepareChecks,
  type CheckAction,
} from "../packages/react/src/group-selection/engine";

type Order = { id: number; market: string; desk: number; held: boolean };
const c = createColumnHelper<Order>();
const columns = [
  c.accessor("market", { type: "text" }),
  c.accessor("desk", { type: "number" }),
  c.accessor("id", { type: "number" }),
] as const;
export const shapes = ["flat", "closed", "expanded", "high-cardinality"];
export const policies = ["allowed", "denied", "scattered"];
const MiB = 1024 * 1024;

function orders(count: number, shape: string, policy: string) {
  return Array.from({ length: count }, (_, id) => ({
    id,
    market: id % 2 ? "West" : "East",
    desk: shape === "high-cardinality" ? Math.floor(id / 16) : id % 32,
    held: policy === "denied" || (policy === "scattered" && id % 7 === 1),
  }));
}

function available({ row, rowId }: { row: object; rowId: number }) {
  const order = row as Order;
  if (order.id !== rowId) throw Error("Incorrect saved record");
  return order.held ? { eligible: false, reason: "On hold" } : true;
}

function query(
  flat: boolean,
  limit?: number,
): PretableQueryFor<typeof columns> {
  return {
    sort: [],
    rowGroups: flat ? [] : [{ columnId: "market" }, { columnId: "desk" }],
    filters:
      limit === undefined
        ? []
        : [{ columnId: "id", operator: "lt", value: limit }],
  } as const;
}

// Let pending runtime work from building the model run before either engine
// fixture starts. No selection runs during this fixed pause. The mounted
// probes measure the cold path separately.
export async function settleModelSetup(buildStart: number) {
  const modelBuildMs = performance.now() - buildStart;
  const heapUsedBeforeIdle = process.memoryUsage().heapUsed;
  const idleStart = performance.now();
  await delay(2_000);
  const setupIdleMs = performance.now() - idleStart;
  const heapUsedAfterIdle = process.memoryUsage().heapUsed;
  return { modelBuildMs, setupIdleMs, heapUsedBeforeIdle, heapUsedAfterIdle };
}

export async function eligibilityFixture(
  count: number,
  shape: string,
  policy: string,
  diagnostic: boolean,
) {
  const flat = shape === "flat";
  const closed = shape === "closed" || shape === "high-cardinality";
  const rows = orders(count, shape, policy);
  const buildStart = performance.now();
  const model = createLocalRowModel({
    rows: [...rows],
    columns,
    query: query(flat),
    initialExpansion: { kind: closed ? "collapsed" : "expanded" },
  });
  const setup = await settleModelSetup(buildStart);
  const snapshot = () => model.getState().snapshot;
  const source = snapshot().ɵgroupSelection!;
  const capacity = source.capacity;
  const [desk, market] = source.ancestors(source.slotOf(0)!);
  assert.equal(market === undefined, flat);
  let current = createCheckedRows(snapshot());
  let calls = 0;
  const eligibility = (input: Parameters<typeof available>[0]) => {
    calls++;
    return available(input);
  };
  let limit = count;
  const expected = new Set<number>();
  const commands: number[] = [];
  const actions: Record<
    string,
    {
      commands: number;
      turns: number;
      cpuMs: number;
      wallMs: number;
      maxCompletionMs: number;
      ruleCalls: number;
      maxTurnCpuMs: number;
    }
  > = {};
  let maxTurnCpuMs = 0,
    maxTurnWallMs = 0,
    estimatedPeakBytes = 0,
    estimatedTransientBytes = 0;

  async function run(
    name: string,
    action: CheckAction<number>,
    evaluations: number | "cancel" = 0,
  ) {
    const sample = (actions[name] ??= {
      commands: 0,
      turns: 0,
      cpuMs: 0,
      wallMs: 0,
      maxCompletionMs: 0,
      ruleCalls: 0,
      maxTurnCpuMs: 0,
    });
    sample.commands++;
    const start = performance.now();
    const before = calls;
    let task: ReturnType<typeof prepareChecks<number>> | undefined;
    for (;;) {
      const first = !task;
      const turn = performance.now();
      const cpu = process.threadCpuUsage();
      task ??= prepareChecks(current, action);
      const next = task.step();
      if (evaluations === "cancel") task.cancel();
      const { user, system } = process.threadCpuUsage(cpu);
      const elapsed = (user + system) / 1000;
      if (first) commands.push(elapsed);
      sample.turns++;
      sample.cpuMs += elapsed;
      sample.maxTurnCpuMs = Math.max(sample.maxTurnCpuMs, elapsed);
      maxTurnCpuMs = Math.max(maxTurnCpuMs, elapsed);
      maxTurnWallMs = Math.max(maxTurnWallMs, performance.now() - turn);
      estimatedPeakBytes = Math.max(estimatedPeakBytes, task.peakBytes);
      estimatedTransientBytes = Math.max(
        estimatedTransientBytes,
        task.transientBytes,
      );
      if (next || evaluations === "cancel") {
        const duration = performance.now() - start;
        sample.wallMs += duration;
        sample.maxCompletionMs = Math.max(sample.maxCompletionMs, duration);
        sample.ruleCalls += calls - before;
        if (evaluations === "cancel") {
          assert.equal(next, undefined);
          assert.throws(() => task!.step(), /no longer active/);
        } else {
          assert.equal(calls - before, evaluations, name);
          assert(next);
          assert(
            task.peakBytes >=
              current.retainedBytes + next.retainedBytes + task.transientBytes,
            name,
          );
          current = next;
        }
        return;
      }
      await yieldTurn();
    }
  }

  // Always derive the oracle from input rows. Only use the model to look up
  // the two opaque group keys for the market and nested desk containing ID 0.
  function verify() {
    assert.equal(current.total, limit);
    assert.equal(snapshot().visibleDataRowCount, closed ? 0 : limit);
    assert.equal(current.ids.size, expected.size);
    for (const id of current.ids)
      if (!expected.has(id)) assert.fail("Unexpected checked order " + id);
    const all = { total: 0, eligible: 0, checked: 0 };
    const east = { ...all },
      firstDesk = { ...all };
    function add(tally: typeof all, row: Order) {
      tally.total++;
      if (!row.held) tally.eligible++;
      if (expected.has(row.id)) tally.checked++;
    }
    for (let id = 0; id < limit; id++) {
      const row = rows[id]!;
      add(all, row);
      if (row.market === "East") {
        add(east, row);
        if (row.desk === 0) add(firstDesk, row);
      }
    }
    assert.equal(current.eligible, all.eligible);
    assert.equal(current.matching, all.checked);
    assert.equal(current.collapsed, closed ? all.checked : 0);
    if (!flat) {
      assert.deepEqual(current.group(market!), east);
      assert.deepEqual(current.group(desk!), firstDesk);
    }
  }
  async function toggle(branch: boolean) {
    await run(branch ? "group" : "header", {
      kind: "matching",
      ...(branch ? { groupId: market! } : {}),
    });
    // No target array. Avoid allocating another million references next
    // to the model just to check a bulk operation.
    const target = (row: Order) =>
      row.id < limit && !row.held && (!branch || row.market === "East");
    const remove = rows.every((row) => !target(row) || expected.has(row.id));
    for (const row of rows) {
      if (!target(row)) continue;
      if (remove) expected.delete(row.id);
      else expected.add(row.id);
    }
    verify();
  }
  async function save(name: string, id: number, held: boolean) {
    model.applyTransaction({ update: [{ id, changes: { held } }] });
    rows[id] = { ...rows[id]!, held };
    if (held) expected.delete(id);
    await run(name, { kind: "report", snapshot: snapshot() }, 1);
    verify();
  }
  async function filter(next: number) {
    limit = next;
    await model.setQuery(query(flat, next === count ? undefined : next))
      .finished;
    await run(limit === count ? "restore" : "filter", {
      kind: "report",
      snapshot: snapshot(),
    });
    verify();
  }

  try {
    const initial = {
      kind: "report",
      snapshot: snapshot(),
      eligibility,
    } as const;
    await run("cancelInitial", initial, "cancel");
    assert(calls > 0 && calls < count);
    await run("initial", initial, count);
    verify();
    if (!flat) {
      await toggle(true);
      await toggle(true);
    }
    await toggle(false);
    await run("cancelReplace", { kind: "replace", ids: rows.keys() }, "cancel");
    verify();
    for (let rowId = 0; rowId < 32; rowId++) {
      await run("leaf", { kind: "leaf", rowId });
      if (!rows[rowId]!.held && !expected.delete(rowId)) expected.add(rowId);
      assert.equal(current.ids.has(rowId), expected.has(rowId));
      assert.equal(current.ids.size, expected.size);
    }
    verify();
    await toggle(false);
    await filter(Math.floor(count / 100));
    await toggle(false);
    await toggle(false);
    // A visible and a filtered-out record change their saved decision. A
    // release never restores a check, even after the filter is removed.
    const hidden = count - (count % 7) - 7;
    for (const id of [0, hidden]) {
      const held = rows[id]!.held;
      await save(held ? "release" : "hold", id, !held);
      await save(held ? "hold" : "release", id, held);
    }
    await filter(count);
    function* thirds() {
      for (let id = 0; id < count; id += 3) yield id;
    }
    await run("replace", {
      kind: "replace",
      ids: thirds(),
      excludedIds: [0, 3],
    });
    expected.clear();
    for (const id of thirds()) if (id > 3 && !rows[id]!.held) expected.add(id);
    verify();
    await run("clear", { kind: "clear" });
    expected.clear();
    verify();
    const p95CommandCpuMs = commands.sort((a, b) => a - b)[
      Math.ceil(commands.length * 0.95) - 1
    ]!;
    console.log(
      JSON.stringify({
        count,
        shape,
        policy,
        ...setup,
        commands: commands.length,
        p95CommandCpuMs,
        maxTurnCpuMs,
        maxTurnWallMs,
        estimatedPeakBytes,
        estimatedTransientBytes,
        actions,
      }),
    );
    assert(
      estimatedPeakBytes > 0 &&
        estimatedPeakBytes <= 8 * MiB * Math.ceil(capacity / 1_000_000),
    );
    assert(estimatedTransientBytes > 0 && estimatedTransientBytes <= MiB);
    if (!diagnostic) {
      assert(p95CommandCpuMs <= 8, "Command p95 exceeded 8 ms");
      assert(maxTurnCpuMs <= 8, "Selection processing turn exceeded 8 ms");
    }
  } finally {
    model.dispose();
  }
}

// Keep cancelled jobs reachable after disposal to catch accidental captures
// of a rule, old report or membership in their suspended generators.
export async function eligibilityRetention() {
  assert(global.gc, "Run with --expose-gc");
  const cancelled = [];
  async function cycle() {
    const rows = orders(10_002, "closed", "scattered");
    const model = createLocalRowModel({
      rows,
      columns,
      query: query(false),
      initialExpansion: { kind: "collapsed" },
    });
    const eligibility = (input: Parameters<typeof available>[0]) =>
      available(input);
    const snapshot = () => model.getState().snapshot;
    let current = createCheckedRows(snapshot());
    const retired = [
      new WeakRef<object>(model),
      new WeakRef(eligibility),
      new WeakRef(rows[0]!),
    ];
    async function commit(action: CheckAction<number>) {
      const task = prepareChecks(current, action);
      for (;;) {
        const next = task.step();
        if (next) {
          current = next;
          retired.push(
            new WeakRef(current.ids),
            new WeakRef(snapshot().ɵgroupSelection!),
          );
          return;
        }
        await yieldTurn();
      }
    }
    await commit({ kind: "report", snapshot: snapshot(), eligibility });
    await commit({ kind: "matching" });
    assert(current.ids.has(0));
    await model.setQuery(query(false, 4000)).finished;
    await commit({ kind: "report", snapshot: snapshot() });
    model.applyTransaction({ update: [{ id: 0, changes: { held: true } }] });
    await commit({ kind: "report", snapshot: snapshot() });
    assert(!current.ids.has(0));
    await commit({ kind: "clear" });
    assert.equal(current.ids.size, 0);
    const job = prepareChecks(current, { kind: "replace", ids: rows.keys() });
    assert.equal(job.step(), undefined);
    job.cancel();
    cancelled.push(job);
    model.dispose();
    return retired;
  }
  const memory = [];
  for (let i = 0; i < 5; i++) {
    const retired = await cycle();
    // Leave completed scheduler callbacks and async frames behind before
    // inspecting reachability. Dereferencing earlier keeps targets alive.
    for (let j = 0; j < 5; j++) {
      await yieldTurn();
      global.gc();
    }
    const { heapUsed, arrayBuffers } = process.memoryUsage();
    memory.push({ heapUsed, arrayBuffers });
    assert.deepEqual(
      retired.flatMap((ref, index) =>
        ref.deref() !== undefined ? [index] : [],
      ),
      [],
      "Retained a discarded model, saved record, rule, membership or report",
    );
  }
  assert.equal(cancelled.length, 5);
  assert(
    memory.at(-1)!.arrayBuffers <= memory[0]!.arrayBuffers,
    "Array buffers grew across teardown cycles",
  );
  console.log(
    "Five eligibility filter/update/clear/teardown cycles",
    JSON.stringify(memory),
  );
}
