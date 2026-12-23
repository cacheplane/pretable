import { expect, test } from "@playwright/test";
import type {} from "../src/remote-fixture";
import { ROW_MODEL_GATE_CONTEXT } from "../../../scripts/frame-cadence.mjs";

test.use({ ...ROW_MODEL_GATE_CONTEXT });
const mode = process.env.PRETABLE_BENCH_REMOTE_ENDURANCE;
const cycles = mode === "smoke" ? 8 : 10_000;
test.skip(
  (mode !== "1" && mode !== "smoke") ||
    ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
      (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
    ),
  "Set PRETABLE_BENCH_REMOTE_ENDURANCE=1 outside the bench matrix.",
);

for (const leaves of [1_000_000, 100_000_000]) {
  test(`mounted remote grid at ${leaves} logical leaves over ${cycles} eviction cycles`, async ({
    page,
    browser,
    browserName,
  }, { config }) => {
    expect(config.workers).toBe(1);
    expect(browserName).toBe("chromium");
    test.setTimeout(45 * 60_000);
    const cdp = await page.context().newCDPSession(page);
    const heapBytes = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize;
    };
    await page.goto(`/?remote=1&leaves=${leaves}`);
    const grid = page.getByRole("treegrid", { name: "Store orders" });
    const viewport = grid.locator("[data-pretable-scroll-viewport]");
    await expect(page.locator("html")).toHaveAttribute(
      "data-bench-build-id",
      /.+/,
    );
    await expect(grid).toHaveAttribute(
      "aria-rowcount",
      String(leaves / 625 + 1),
    );
    await expect(viewport).toContainText("Store 0 (25)");
    const before = await heapBytes();
    const result = await viewport.evaluate(async (el, cycles) => {
      const { model, stores, inspect, limits, blockSize } =
        window.__pretableRemoteScale!;
      await document.fonts.ready;
      const peak = {
        payloadEntries: 0,
        payloadBytes: 0,
        metadataBytes: 0,
        ingressBytes: 0,
        stores: 0,
        topology: 0,
        expansions: 0,
      };
      const keys = Object.keys(peak) as (keyof typeof peak)[];
      const unsubscribe = model.subscribe(() => {
        const d = model.getDiagnostics();
        for (const key of keys) peak[key] = Math.max(peak[key], d[key]);
      });

      // Diagnostic only. Keep rAF intervals separate from action-to-fill
      // latency and leave the calibrated wheel gate in remote-performance.
      function distribution() {
        // Round observations to 0.1 ms up to the fill timeout.
        const bins = new Uint32Array(20_001);
        let samples = 0;
        let maxMs = 0;
        return {
          add(ms: number) {
            samples++;
            maxMs = Math.max(maxMs, ms);
            bins[Math.round(ms * 10)]++;
          },
          summary() {
            let rank = Math.ceil(samples * 0.95);
            const p95Ms = bins.findIndex((count) => (rank -= count) <= 0) / 10;
            return { samples, p95Ms, maxMs };
          },
        };
      }
      const frames = distribution();
      const seek = distribution();
      const expand = distribution();
      const collapse = distribution();
      const tick = () =>
        new Promise<number>((resolve) => requestAnimationFrame(resolve));
      let previous = await tick();
      let displacementPx = 0;
      let scrollCorrectionPx = 0;
      let cycle = 0;
      function fail(message: string): never {
        throw new Error(
          `Cycle ${cycle}: ${message}, top=${el.scrollTop}, ${el.textContent}, ${JSON.stringify(inspect())}`,
        );
      }

      async function filled(
        index: number,
        expanded: boolean,
        start: number,
        stats?: ReturnType<typeof distribution>,
      ) {
        for (;;) {
          const now = await tick();
          const elapsed = performance.now() - start;
          if (elapsed > 2000 || now - previous > 2000)
            fail(`Incomplete fill at ${index}, expanded=${expanded}`);
          if (cycle) frames.add(now - previous);
          previous = now;
          const origin = el.getBoundingClientRect().top + el.clientTop;
          let edge = origin;
          let offset = 0;
          let count = 0;
          for (const row of el.querySelectorAll('[role="row"]')) {
            const rect = row.getBoundingClientRect();
            if (rect.bottom <= origin) continue;
            const child = expanded && count > 0;
            const label = child
              ? "Department " + (count - 1)
              : "Store " + (index + count);
            if (
              Number(row.getAttribute("aria-rowindex")) !== index + count + 2 ||
              row.getAttribute("aria-expanded") !==
                String(expanded && !count) ||
              !row
                .querySelector("button")
                ?.textContent?.endsWith(label + " (25)") ||
              Math.max(rect.top, origin) !== edge ||
              !rect.height ||
              !rect.width
            )
              break;
            if (!count) offset = rect.top - origin;
            count++;
            edge = rect.bottom;
            if (edge >= origin + el.clientHeight && count > 1) {
              stats?.add(elapsed);
              return { offset, top: el.scrollTop };
            }
          }
        }
      }
      // With both root blocks cached, only one 16-row department block
      // fits. Prime store 0 and alternate branches to force its replacement.
      // The untouched tail uses the surface's 36 px estimate. Seek 4 px
      // into the midpoint store so the anchor has a nonzero offset.
      const middle = stores / 2;
      const middleTop = el.scrollHeight - (stores - middle) * 36 + 4;
      const ids = new Map<number, string>();
      for (; cycle <= cycles; cycle++) {
        const index = cycle % 2 ? middle : 0;
        const seekStart = performance.now();
        el.scrollTop = index ? middleTop : 0;
        const anchor = await filled(
          index,
          false,
          seekStart,
          cycle ? seek : undefined,
        );
        if (anchor.offset !== (index ? -4 : 0)) fail("Seek offset changed");
        const slot = model.readSlot(index);
        if (slot?.kind !== "loaded" || slot.node.kind !== "group")
          fail("Missing store");
        const id = slot.node.id;
        if (ids.has(index) && ids.get(index) !== id) fail("Store ID changed");
        ids.set(index, id);
        for (const expanded of [true, false]) {
          const start = performance.now();
          if (!model.setExpanded(id, expanded)) fail("Toggle failed");
          if (expanded && model.readSlot(index + 1)?.kind !== "unloaded")
            fail("Previous department still resident");
          const current = await filled(
            index,
            expanded,
            start,
            cycle ? (expanded ? expand : collapse) : undefined,
          );
          if (expanded) {
            const child = model.readSlot(index + 1);
            if (
              child?.kind !== "loaded" ||
              child.node.kind !== "group" ||
              child.node.route[0]?.key !== index ||
              child.node.route[1]?.key !== 0
            )
              fail("Wrong department");
          }
          const parent = model.readSlot(index);
          if (parent?.kind !== "loaded" || parent.node.id !== id)
            fail("Anchor ID changed");
          displacementPx = Math.max(
            displacementPx,
            Math.abs(current.offset - anchor.offset),
          );
          scrollCorrectionPx = Math.max(
            scrollCorrectionPx,
            Math.abs(current.top - anchor.top),
          );
        }
        // Two reads to prime, one additional root on the first seek,
        // and exactly one new department per measured expansion.
        const d = inspect();
        if (
          d.capacity ||
          d.reads !== (cycle ? cycle + 3 : 2) ||
          d.payloadEntries !==
            (cycle ? limits.payloadEntries : 2 * blockSize) ||
          d.stores !== 2
        )
          fail("Unexpected reads or residency");
      }
      unsubscribe();
      return {
        stores,
        blockSize,
        limits,
        peak,
        settled: inspect(),
        middleTop,
        frames: frames.summary(),
        visibleFillMs: {
          seek: seek.summary(),
          expand: expand.summary(),
          collapse: collapse.summary(),
        },
        displacementPx,
        scrollCorrectionPx,
      };
    }, cycles);
    const after = await heapBytes();
    console.log(
      "[remote-endurance]",
      JSON.stringify({
        leaves,
        cycles,
        browser: browser.version(),
        ...result,
        heapBytes: { before, after },
      }),
    );
    expect(result.frames.samples).toBeGreaterThanOrEqual(3 * cycles);
    expect(result.displacementPx).toBe(0);
    expect(result.settled).toMatchObject({
      opens: 1,
      releases: 0,
      reads: cycles + 3,
      payloadEntries: 48,
      expansions: 0,
      active: 0,
      queued: 0,
    });
    for (const key of Object.keys(result.peak) as (keyof typeof result.peak)[])
      expect(result.peak[key], key).toBeLessThanOrEqual(result.limits[key]);
  });
}
