import { expect, test } from "@playwright/test";
import type {} from "../src/remote-live-fixture";
import { ROW_MODEL_GATE_CONTEXT } from "../../../scripts/frame-cadence.mjs";

const mode = process.env.PRETABLE_BENCH_REMOTE_LIVE;
const cycles = mode === "smoke" ? 8 : 10_000;
const burst = mode === "smoke" ? 128 : 100_000;
test.use({ ...ROW_MODEL_GATE_CONTEXT });
test.skip(
  (mode !== "1" && mode !== "smoke") ||
    ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
      (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
    ),
  "Set PRETABLE_BENCH_REMOTE_LIVE=1 outside the bench matrix.",
);

// Runs inside Chromium. Keep the fixture, diagnostics and samples bounded
// throughout the run. Never send a snapshot to DevTools across heap samples.
async function exercise({
  cycles,
  burst,
  tight,
}: {
  cycles: number;
  burst: number;
  tight: boolean;
}) {
  const { model, inspect, change, limits, blockSize, leaves } =
    window.__pretableRemoteLive!;
  const live = model.liveValues!;
  const peak = {
    payloadEntries: 0,
    payloadBytes: 0,
    metadataBytes: 0,
    ingressBytes: 0,
    stores: 0,
    expansions: 0,
    topology: 0,
    active: 0,
    queued: 0,
    evidenceNodes: 0,
  };
  const keys = Object.keys(peak) as (keyof typeof peak)[];
  let cycle = 0;
  function fail(reason: string): never {
    throw new Error(`Cycle ${cycle}: ${reason}, ${JSON.stringify(inspect())}`);
  }
  model.subscribe(() => {
    const d = model.getDiagnostics();
    for (const key of keys) peak[key] = Math.max(peak[key], d[key]);
  });
  const owner = model.registerView!();
  owner.setSummaryScopes(["filtered", "all"]);
  for (const scope of ["filtered", "all"] as const)
    await model.requestSummary(scope);

  // Measure event-loop frame intervals independently from model latency.
  // The calibrated scrolling and processing gates run separately.
  const bins = new Uint32Array(20_001);
  let previous = 0,
    frames = 0,
    maximum = 0,
    frameId = 0;
  function tick(time: number) {
    if (previous) {
      const ms = time - previous;
      maximum = Math.max(maximum, ms);
      bins[Math.min(bins.length - 1, Math.round(ms * 10))]++;
      frames++;
    }
    previous = time;
    frameId = requestAnimationFrame(tick);
  }
  frameId = requestAnimationFrame(tick);
  async function until(condition: () => boolean) {
    const deadline = performance.now() + 35_000;
    while (!condition()) {
      if (performance.now() > deadline) fail("Update timeout");
      await new Promise(requestAnimationFrame);
    }
  }

  function check(store: number, version: number) {
    const snapshot = model.getSnapshot();
    const parent = snapshot.readSlot(store);
    const leaf = snapshot.readSlot(store + 2);
    const sum = (scope: "filtered" | "all") => {
      const answer = snapshot.getSummary(scope);
      if (
        answer.state !== "ready" ||
        answer.summary.resultToken !== String(version)
      )
        return;
      const value = answer.summary.values.sum;
      return value?.state === "ready" && value.value;
    };
    const increment = 5 * Math.ceil(version / 2);
    const group =
      parent?.kind === "loaded" && parent.node.kind === "group"
        ? parent.node
        : undefined;
    const total = group?.aggregates.sum;
    const order =
      leaf?.kind === "loaded" && leaf.node.kind === "leaf"
        ? leaf.node
        : undefined;
    return (
      snapshot.status.state === "ready" &&
      snapshot.status.session.resultToken === String(version) &&
      snapshot.rootCount === leaves / 1000 &&
      snapshot.displayCount === leaves / 1000 + 1000 &&
      group?.route[0]?.key === store &&
      group.childCount === 1000 &&
      total?.state === "ready" &&
      total.value === (store === 0 ? 10010 + increment : 10000) &&
      order?.id === store * 1000 + 1 &&
      order.row.amount === (store === 0 ? 20 + increment : 10) &&
      sum("filtered") === leaves * 10 + 10 + increment &&
      sum("all") === leaves * 10 + 50 + version * 5
    );
  }

  const updates = [];
  let version = 0;
  let fallbacks = 0;
  async function update(count: number) {
    const before = model.getSnapshot();
    const first = inspect();
    const target = version + count;
    let published = 0,
      mixed = false;
    const stop = model.subscribe(() => {
      const snapshot = model.getSnapshot();
      const at = performance.now();
      if (snapshot === before) return;
      if (!published) published = at;
      if (tight || !check(0, target)) mixed = true;
    });
    live.pause();
    const start = performance.now();
    change(count);
    await until(() => inspect().delivered === target);
    if (
      inspect().pulls !== first.pulls ||
      model.getSnapshot() !== before ||
      !live.getSnapshot().pending
    )
      fail("Unexpected paused state");
    const resumed = performance.now();
    live.resume();
    await until(
      () =>
        !!live.getSnapshot().recovery ||
        (!!published && model.getNotificationStatus() === "watching"),
    );
    stop();
    const d = inspect();
    if (
      mixed ||
      d.pulls !== first.pulls + 1 ||
      d.target !== target ||
      d.reads !== first.reads ||
      (first.pulls && d.started - first.started < 1000)
    )
      fail("Mixed frame or unexpected dispatch");
    if (live.getSnapshot().recovery) fallbacks++;
    if (tight) {
      if (
        !fallbacks ||
        published ||
        model.getSnapshot() !== before ||
        !check(0, version)
      )
        fail("Partial over-budget publication");
    } else {
      if (fallbacks || !check(0, target)) fail("Failed full-cache publication");
      version = target;
    }
    return {
      count,
      burstMs: resumed - start,
      dispatchWaitMs: d.started - resumed,
      providerMs: d.arrived - d.started,
      arrivalToPublicationMs: published ? published - d.arrived : null,
      resumeToPublicationMs: published ? published - resumed : null,
    };
  }

  // Keep one root block and one order block. Each expansion must replace
  // the previous order block. Alternate a changed and an untouched store.
  const started = performance.now();
  for (; cycle <= cycles; cycle++) {
    const store = cycle % 2 ? blockSize - 1 : 0;
    const parent = model.readSlot(store);
    if (parent?.kind !== "loaded" || parent.node.kind !== "group")
      fail("Missing root");
    const id = parent.node.id;
    if (
      !model.setExpanded(id, true) ||
      model.readSlot(store + 2)?.kind !== "unloaded"
    )
      fail("Expected a missing order block");
    const demand = { start: store, end: store + 3 };
    await Promise.all([
      model.demandViewport(demand),
      model.demandViewport(demand),
    ]);
    const d = inspect();
    if (
      d.capacity ||
      d.payloadEntries !== limits.payloadEntries ||
      d.reads !== cycle + 2 ||
      !check(store, version)
    )
      fail("Unexpected residency, values or reads");
    if (!cycle) updates.push(await update(burst));
    else if (cycle === cycles / 2 || cycle === cycles)
      updates.push(await update(1));
    if (
      !model.setExpanded(id, false) ||
      model.getSnapshot().displayCount !== leaves / 1000
    )
      fail("Collapse failed");
  }
  const elapsedMs = performance.now() - started;
  cancelAnimationFrame(frameId);
  const settled = inspect();
  let rank = Math.ceil(frames * 0.95);
  const p95Ms = bins.findIndex((count) => (rank -= count) <= 0) / 10;
  owner.dispose();
  return {
    limits,
    peak,
    settled,
    elapsedMs,
    updates,
    fallbackRate: fallbacks / updates.length,
    frames: { samples: frames, p95Ms, maxMs: maximum },
  };
}

for (const leaves of [1_000_000, 100_000_000]) {
  for (const blockSize of [100, 1000]) {
    test(`live remote ${leaves} leaves, ${blockSize} rows per block, ${cycles} eviction cycles`, async ({
      page,
      browser,
      browserName,
    }, { config }) => {
      test.skip(browserName !== "chromium", "Requires Chromium CDP");
      test.setTimeout(90 * 60_000);
      expect(config.workers).toBe(1);
      const cdp = await page.context().newCDPSession(page);
      async function heapBytes() {
        await cdp.send("HeapProfiler.collectGarbage");
        return (await cdp.send("Runtime.getHeapUsage")).usedSize;
      }
      const url = `/?remote=1&live=1&headless=1&leaves=${leaves}&blockSize=${blockSize}`;
      for (const tight of [true, false]) {
        await page.goto(url + (tight ? "&tight=1" : ""));
        await page.waitForFunction(
          () =>
            window.__pretableRemoteLive?.model.getNotificationStatus() ===
            "watching",
          undefined,
          { timeout: 10000 },
        );
        const before = await heapBytes();
        const options = tight
          ? { tight, cycles: 0, burst: 1 }
          : { tight, cycles, burst };
        const result = await page.evaluate(exercise, options);
        const after = await heapBytes();
        const disposed = await page.evaluate(async () => {
          const { model, inspect } = window.__pretableRemoteLive!;
          model.dispose();
          await new Promise(requestAnimationFrame);
          return {
            diagnostics: model.getDiagnostics(),
            releases: inspect().releases,
          };
        });
        const afterDispose = await heapBytes();
        console.log(
          "[remote-live-endurance]",
          JSON.stringify({
            ...options,
            leaves,
            blockSize,
            browser: browser.version(),
            ...result,
            disposed,
            heapBytes: { before, after, afterDispose },
          }),
        );
        const { settled, limits, peak } = result;
        expect(result.fallbackRate).toBe(tight ? 1 : 0);
        expect(result.frames.samples).toBeGreaterThan(0);
        expect(settled).toMatchObject({
          opens: 1,
          reads: options.cycles + 2,
          summaries: 2,
          pulls: tight ? 1 : 3,
          watches: tight ? 1 : 4,
          notices: tight ? 1 : burst + 2,
          payloadEntries: 2 * blockSize,
          expansions: 0,
          active: 0,
          queued: 0,
        });
        const bounds = {
          ...limits,
          active: 1,
          queued: 1,
          evidenceNodes: limits.payloadEntries,
        };
        for (const key of Object.keys(peak) as (keyof typeof peak)[])
          expect(peak[key], key).toBeLessThanOrEqual(bounds[key]);
        expect(disposed.releases).toBe(settled.pulls + 1);
        for (const [key, value] of Object.entries(disposed.diagnostics))
          expect(value, key).toBe(0);
      }
    });
  }
}
