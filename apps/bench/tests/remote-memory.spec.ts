import { expect, test } from "@playwright/test";
import type {} from "../src/remote-fixture";

declare global {
  interface Window {
    __remoteWitnesses?: Record<string, WeakRef<object>>;
  }
}

// The matrix collects every spec. Only a dedicated Chromium run opts in.
const mode = process.env.PRETABLE_BENCH_REMOTE_MEMORY;
const cycles = mode === "smoke" ? 8 : 10_000;
test.skip(
  (mode !== "1" && mode !== "smoke") ||
    ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
      (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
    ),
  "Set PRETABLE_BENCH_REMOTE_MEMORY=1 outside the bench matrix.",
);

for (const leaves of [1_000_000, 100_000_000]) {
  test(`remote memory at ${leaves} logical leaves over ${cycles} eviction cycles`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Requires Chromium CDP");
    test.setTimeout(15 * 60_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    async function heapBytes() {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize;
    }

    await page.goto(`/?remote=1&headless=1&leaves=${leaves}`);
    await page.waitForFunction(
      () => window.__pretableRemoteScale?.model.getStatus().state === "ready",
      undefined,
      { timeout: 5000 },
    );
    await expect(page.locator("html")).toHaveAttribute(
      "data-bench-build-id",
      /.+/,
    );
    await expect(page.getByRole("treegrid")).toHaveCount(0);
    const before = await heapBytes();
    const result = await page.evaluate(async (cycles) => {
      const {
        model,
        stores,
        departmentsPerStore,
        ordersPerDepartment,
        limits,
        blockSize,
        inspect,
      } = window.__pretableRemoteScale!;
      const peak = {
        payloadEntries: 0,
        payloadBytes: 0,
        metadataBytes: 0,
        ingressBytes: 0,
        stores: 0,
        topology: 0,
        expansions: 0,
        active: 0,
        queued: 0,
        subscribers: 0,
        evidenceNodes: 0,
      };
      const keys = Object.keys(peak) as (keyof typeof peak)[];
      // Include dispatch and publication, not just settled samples. Leave this
      // listener attached to exercise model-owned cleanup during disposal.
      model.subscribe(() => {
        const d = model.getDiagnostics();
        for (const key of keys) peak[key] = Math.max(peak[key], d[key]);
      });

      async function load(start: number) {
        const viewport = { start, end: start + 1 };
        // Concurrent identical demands must coalesce to a single provider read.
        await Promise.all([
          model.demandViewport(viewport),
          model.demandViewport(viewport),
        ]);
        const slot = model.readSlot(start);
        if (slot?.kind !== "loaded")
          throw new Error(
            `Rank ${start} ${slot?.kind}: ${JSON.stringify(inspect())}`,
          );
        return slot.node;
      }

      // Prime the three blocks at store 0. Alternate between it and distant
      // stores so every return to 0 must recover the same IDs after eviction.
      let previous = 0;
      let firstIds = "";
      let refetches = 0;
      for (let i = 0; i <= cycles; i++) {
        const index =
          i % 2 ? stores - 1 - (Math.floor(i / 2) % (stores / 2)) : 0;
        const store = await load(index);
        if (store.kind !== "group" || !model.setExpanded(store.id, true))
          throw new Error(`Store expansion failed at cycle ${i}`);
        const department = await load(index + 1);
        if (
          department.kind !== "group" ||
          !model.setExpanded(department.id, true)
        )
          throw new Error(`Department expansion failed at cycle ${i}`);
        const leaf = await load(index + 2);
        if (
          leaf.kind !== "leaf" ||
          leaf.id !== index * departmentsPerStore * ordersPerDepartment ||
          leaf.row.store !== index ||
          leaf.row.department !== 0
        )
          throw new Error(`Wrong leaf at cycle ${i}`);
        if (index === 0) {
          const ids = JSON.stringify([store.id, department.id, leaf.id]);
          if (!i) firstIds = ids;
          else if (ids !== firstIds)
            throw new Error("Identity changed on refetch");
          else refetches++;
        }
        if (
          !model.setExpanded(department.id, false) ||
          !model.setExpanded(store.id, false) ||
          model.getSnapshot().displayCount !== stores
        )
          throw new Error(`Collapse failed at cycle ${i}`);
        if (i && model.readSlot(previous)?.kind !== "unloaded")
          throw new Error(`Previous root still resident at cycle ${i}`);
        const d = inspect();
        if (
          d.capacity ||
          d.reads !== (i + 1) * 3 ||
          d.payloadEntries !== limits.payloadEntries
        )
          throw new Error(
            `Unexpected residency or reads at cycle ${i}: ${JSON.stringify(d)}`,
          );
        previous = index;
      }
      const { residentCount, residentLeafCount, residentGroupCount } =
        model.getSnapshot();
      return {
        stores,
        departmentsPerStore,
        ordersPerDepartment,
        limits,
        blockSize,
        refetches,
        peak,
        settled: {
          ...inspect(),
          residentCount,
          residentLeafCount,
          residentGroupCount,
        },
      };
    }, cycles);
    const after = await heapBytes();
    const disposed = await page.evaluate(() => {
      const { model, inspect } = window.__pretableRemoteScale!;
      // Reopen the last cached branch without reads after the heap sample.
      // Keep the fixture rooted, but never send a snapshot or node to DevTools.
      function expand(index: number) {
        const slot = model.readSlot(index);
        if (
          slot?.kind !== "loaded" ||
          slot.node.kind !== "group" ||
          !model.setExpanded(slot.node.id, true)
        )
          throw new Error("Final branch missing");
        return slot.node.id;
      }
      const store = expand(0);
      const department = expand(1);
      const leaf = model.readSlot(2);
      if (leaf?.kind !== "loaded" || leaf.node.kind !== "leaf")
        throw new Error("Final leaf missing");
      const expanded = new WeakRef(model.getSnapshot());
      if (
        !model.setExpanded(department, false) ||
        !model.setExpanded(store, false)
      )
        throw new Error("Final collapse failed");
      window.__remoteWitnesses = {
        leaf: new WeakRef(leaf.node),
        row: new WeakRef(leaf.node.row),
        expanded,
        collapsed: new WeakRef(model.getSnapshot()),
      };
      model.dispose();
      const { opens, reads, releases } = inspect();
      const { residentCount, residentLeafCount, residentGroupCount } =
        model.getSnapshot();
      return {
        ...model.getDiagnostics(),
        opens,
        reads,
        releases,
        residentCount,
        residentLeafCount,
        residentGroupCount,
      };
    });
    // WeakRef targets stay alive until the end of the creating JS job.
    const afterDispose = await heapBytes();
    const retained = await page.evaluate(() => {
      const refs = window.__remoteWitnesses!;
      delete window.__remoteWitnesses;
      return Object.entries(refs)
        .filter(([, ref]) => ref.deref() !== undefined)
        .map(([name]) => name);
    });
    const {
      stores,
      departmentsPerStore,
      ordersPerDepartment,
      settled,
      peak,
      limits,
    } = result;
    const expectedReads = 3 * (cycles + 1);
    console.log(
      "[remote-memory]",
      JSON.stringify({
        leaves,
        cycles,
        ...result,
        amplification: settled.reads / expectedReads,
        disposed,
        retained,
        heapBytes: { before, after, afterDispose },
      }),
    );
    expect(stores * departmentsPerStore * ordersPerDepartment).toBe(leaves);
    expect(result.refetches).toBe(cycles / 2);
    expect(settled).toMatchObject({
      opens: 1,
      reads: expectedReads,
      releases: 0,
      listeners: 1,
      scopes: 1,
      stores: 3,
      payloadEntries: 48,
      residentCount: 48,
      residentLeafCount: 16,
      residentGroupCount: 32,
      active: 0,
      queued: 0,
      subscribers: 0,
      ingressBytes: 0,
      expansions: 0,
    });
    expect(peak.active).toBe(1);
    expect(peak.ingressBytes).toBeGreaterThan(0);
    expect(peak.payloadBytes).toBeGreaterThan(0);
    expect(peak.metadataBytes).toBeGreaterThan(0);
    expect(peak.expansions).toBe(2);
    expect(peak.evidenceNodes).toBe(limits.payloadEntries);
    const bounds = {
      ...limits,
      active: 1,
      queued: 1,
      subscribers: 1,
      evidenceNodes: limits.payloadEntries,
    };
    for (const key of Object.keys(peak) as (keyof typeof peak)[])
      expect(peak[key], key).toBeLessThanOrEqual(bounds[key]);
    const { opens, reads, releases, ...diagnostics } = disposed;
    expect({ opens, reads, releases }).toEqual({
      opens: 1,
      reads: expectedReads,
      releases: 1,
    });
    for (const [key, value] of Object.entries(diagnostics))
      expect(value, `disposed ${key}`).toBe(0);
    expect(retained).toEqual([]);
  });
}
