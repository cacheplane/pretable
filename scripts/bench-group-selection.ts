// Build the workspace first. Each scale case owns a fresh model and heap.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setImmediate as yieldTurn } from "node:timers/promises";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";
import {
  createCheckedRows,
  prepareChecks,
} from "../packages/react/src/group-selection/engine";

import {
  eligibilityFixture,
  eligibilityRetention,
  policies,
  settleModelSetup,
  shapes,
} from "./bench-group-selection-eligibility";

type Order = { id: number; market: string; desk: number };
const c = createColumnHelper<Order>();
const columns = [
  c.accessor("market", { type: "text" }),
  c.accessor("desk", { type: "number" }),
  c.accessor("id", { type: "number" }),
] as const;
const modes = ["flat", "closed", "expanded", "sparse"];
const sizes = [10_002, 100_000, 1_000_000];
const diagnostic = process.argv.includes("--correctness-only");

async function fixture(count: number, mode: string) {
  const rows = Array.from({ length: count }, (_, id) => ({
    id,
    market: id % 2 ? "West" : "East",
    desk: id % 32,
  }));
  const flat = mode === "flat";
  const closed = mode === "closed" || mode === "sparse";
  const matches = mode === "sparse" ? Math.floor(count / 100) : count;
  const buildStart = performance.now();
  const model = createLocalRowModel({
    rows,
    columns,
    initialExpansion: { kind: closed ? "collapsed" : "expanded" },
    query: {
      sort: [],
      filters:
        mode === "sparse"
          ? [{ columnId: "id", operator: "lt", value: matches }]
          : [],
      rowGroups: flat ? [] : [{ columnId: "market" }, { columnId: "desk" }],
    },
  });
  const setup = await settleModelSetup(buildStart);
  const snapshot = model.getState().snapshot;
  const first = snapshot.rowAt(0);
  const groupId = first?.kind === "group" ? first.groupId : undefined;
  assert.equal(groupId === undefined, flat);
  assert.equal(snapshot.visibleDataRowCount, closed ? 0 : matches);
  const branchSize = !flat ? Math.ceil(matches / 2) : matches;
  let current = createCheckedRows(snapshot);
  assert.equal(current.total, matches);
  assert.equal(current.ids.size, 0);
  const branch = { kind: "matching", groupId } as const;
  const commands: number[] = [];
  const completionByAction: Record<string, number> = {};
  const cleared: number[] = [];
  let maxTurn = 0,
    maxWall = 0,
    maxCompletion = 0,
    peakBytes = 0,
    transientBytes = 0,
    turns = 0;
  async function run(action: Parameters<typeof prepareChecks<number>>[1]) {
    const start = performance.now();
    let first = true;
    let task: ReturnType<typeof prepareChecks<number>> | undefined;
    for (;;) {
      const wall = performance.now();
      const before = process.threadCpuUsage();
      task ??= prepareChecks(current, action);
      const next = task.step();
      const cpu = process.threadCpuUsage(before);
      const elapsed = (cpu.user + cpu.system) / 1000;
      maxWall = Math.max(maxWall, performance.now() - wall);
      maxTurn = Math.max(maxTurn, elapsed);
      if (first) commands.push(elapsed);
      first = false;
      turns++;
      peakBytes = Math.max(peakBytes, task.peakBytes);
      transientBytes = Math.max(transientBytes, task.transientBytes);
      if (next) {
        current = next;
        if (action.kind === "clear") cleared.push(current.retainedBytes);
        const duration = performance.now() - start;
        completionByAction[action.kind] = Math.max(
          completionByAction[action.kind] ?? 0,
          duration,
        );
        maxCompletion = Math.max(maxCompletion, duration);
        return;
      }
      await yieldTurn();
    }
  }
  const cancelStart = performance.now();
  const startCpu = process.threadCpuUsage();
  const cancelled = prepareChecks(current, {
    kind: "replace",
    ids: (function* () {
      for (let i = 0; i < count; i++) yield i;
    })(),
  });
  assert.equal(cancelled.step(), undefined);
  cancelled.cancel();
  const cancelledMs = performance.now() - cancelStart;
  const cancelledCpu = process.threadCpuUsage(startCpu);
  const cancelledCpuMs = (cancelledCpu.user + cancelledCpu.system) / 1000;
  maxTurn = Math.max(maxTurn, cancelledCpuMs);
  maxWall = Math.max(maxWall, cancelledMs);
  assert.throws(() => cancelled.step());
  assert.equal(current.ids.size, 0);
  await run(branch);
  assert.equal(current.ids.size, branchSize);
  assert.equal(current.matching, branchSize);
  assert.equal(current.collapsed, closed ? branchSize : 0);
  assert.equal(current.ids.has(0), true);
  if (groupId)
    assert.deepEqual(current.group(groupId), {
      total: branchSize,
      checked: branchSize,
    });
  for (let i = 0; i < 40; i++) await run({ kind: "leaf", rowId: 2 * i });
  assert.equal(current.ids.size, branchSize - 40);
  await run(branch);
  assert.equal(current.ids.size, branchSize);
  await run(branch);
  assert.equal(current.ids.size, 0);
  for (let cycle = 0; cycle < 3; cycle++) {
    await run({
      kind: "replace",
      ids: (function* () {
        for (let i = 0; i < count; i += 3) yield i;
      })(),
    });
    assert.equal(current.ids.size, Math.ceil(count / 3));
    await run({ kind: "matching" });
    assert.equal(current.matching, matches);
    assert.equal(
      current.ids.size,
      matches + Math.ceil(count / 3) - Math.ceil(matches / 3),
    );
    if (!flat && cycle === 0) {
      if (closed) model.expandAll();
      else model.collapseAll();
      await run({ kind: "report", snapshot: model.getState().snapshot });
      assert.equal(current.collapsed, closed ? 0 : matches);
      assert.equal(current.matching, matches);
    }
    await run({ kind: "clear" });
    assert.equal(current.ids.size, 0);
  }
  const p95 = commands.sort((a, b) => a - b)[
    Math.ceil(commands.length * 0.95) - 1
  ]!;
  console.log(
    JSON.stringify({
      count,
      mode,
      ...setup,
      commands: commands.length,
      turns,
      p95CommandCpuMs: p95,
      maxTurnCpuMs: maxTurn,
      maxTurnWallMs: maxWall,
      maxCompletionMs: maxCompletion,
      maxCompletionMsByAction: completionByAction,
      cancelledMs,
      cancelledCpuMs,
      estimatedPeakBytes: peakBytes,
      estimatedTransientBytes: transientBytes,
      estimatedRetainedAfterClear: cleared,
    }),
  );
  assert.equal(cleared.length, 3);
  assert.equal(cleared[2], cleared[0]);
  assert(
    peakBytes > 0 &&
      peakBytes <= 8 * 1024 * 1024 * Math.ceil(count / 1_000_000),
  );
  assert(transientBytes >= 0 && transientBytes <= 1024 * 1024);
  if (!diagnostic) {
    assert(p95 <= 8, "Command p95 exceeded 8 ms");
    assert(maxTurn <= 8, "Selection processing turn exceeded 8 ms");
  }
}

// A separate GC-enabled run for reachability. Keep the model and current
// selection live. Test the discarded memberships and report capabilities
// independently of the engine's byte estimates.
async function retention() {
  assert(global.gc, "Run this case with --expose-gc");
  const rows = Array.from({ length: 10002 }, (_, id) => ({
    id,
    market: id % 2 ? "West" : "East",
    desk: id % 32,
  }));
  const query = {
    rowGroups: [{ columnId: "market" }, { columnId: "desk" }],
    sort: [],
    filters: [],
  } as const;
  const model = createLocalRowModel({
    rows,
    columns,
    query,
    initialExpansion: { kind: "collapsed" },
  });
  let state = createCheckedRows(model.getState().snapshot);
  async function commit(action: Parameters<typeof prepareChecks<number>>[1]) {
    const job = prepareChecks(state, action);
    for (;;) {
      const next = job.step();
      if (next) {
        state = next;
        return;
      }
      await yieldTurn();
    }
  }
  async function cycle(limit: number) {
    const retired = [
      new WeakRef<object>(model.getState().snapshot.ɵgroupSelection!),
    ];
    await commit({ kind: "matching" });
    retired.push(new WeakRef(state.ids));
    assert.equal(state.ids.size, rows.length);
    await model.setQuery({
      ...query,
      filters: [{ columnId: "id", operator: "lt", value: limit }],
    }).finished;
    await commit({ kind: "report", snapshot: model.getState().snapshot });
    assert.equal(state.matching, limit);
    assert.equal(state.ids.size, rows.length);
    retired.push(
      new WeakRef(state.ids),
      new WeakRef(model.getState().snapshot.ɵgroupSelection!),
    );
    await commit({ kind: "clear" });
    await model.setQuery(query).finished;
    await commit({ kind: "report", snapshot: model.getState().snapshot });
    assert.equal(state.ids.size, 0);
    return retired;
  }
  const memory = [];
  for (let i = 0; i < 5; i++) {
    const retired = await cycle(4000 + i);
    await yieldTurn();
    global.gc();
    await yieldTurn();
    global.gc();
    const { heapUsed, arrayBuffers } = process.memoryUsage();
    memory.push({ heapUsed, arrayBuffers });
    assert.equal(
      retired.filter((r) => r.deref() !== undefined).length,
      0,
      "Retained a retired membership or report",
    );
  }
  assert.equal(model.getState().snapshot.sourceRowCount, state.total);
  console.log(
    "Five check/filter/clear cycles released all retired memberships and report capabilities",
    JSON.stringify(memory),
  );
  model.dispose();
}

const smoke = process.argv.includes("--smoke");
const eligibilityOnly = process.argv.includes("--eligibility");
const args = process.argv
  .slice(2)
  .filter(
    (arg) => !["--correctness-only", "--smoke", "--eligibility"].includes(arg),
  );
if (args.length === 1 && args[0] === "--retention") {
  if (eligibilityOnly) await eligibilityRetention();
  else await retention();
} else if (args.length) {
  const [size, mode, policy] = args;
  assert(sizes.includes(Number(size)));
  if (eligibilityOnly) {
    assert(
      args.length === 3 && shapes.includes(mode!) && policies.includes(policy!),
    );
    await eligibilityFixture(Number(size), mode!, policy!, diagnostic);
  } else {
    assert(args.length === 2 && modes.includes(mode!));
    await fixture(Number(size), mode!);
  }
} else {
  const failed: string[] = [];
  function run(...params: string[]) {
    const isRetention = params.includes("--retention");
    const child = spawnSync(
      process.execPath,
      [
        isRetention ? "--expose-gc" : "--max-old-space-size=8192",
        // V8's background compiler can keep discarded rows alive across
        // the eligibility probe's GC turns. Keep timed runs on V8 defaults.
        ...(isRetention && params.includes("--eligibility")
          ? ["--no-concurrent-recompilation"]
          : []),
        "--import",
        "tsx",
        process.argv[1]!,
        ...params,
        ...(diagnostic ? ["--correctness-only"] : []),
      ],
      { stdio: "inherit" },
    );
    if (child.status !== 0) failed.push(params.join(" "));
  }
  if (!eligibilityOnly) run("--retention");
  run("--eligibility", "--retention");
  for (const size of smoke ? sizes.slice(0, 1) : sizes) {
    if (!eligibilityOnly) for (const mode of modes) run(String(size), mode);
    for (const shape of shapes)
      for (const policy of policies)
        run("--eligibility", String(size), shape, policy);
  }
  assert.deepEqual(failed, []);
}
