import { expect, test } from "@playwright/test";
import type {} from "../src/remote-fixture";
import {
  collectFrameCadence,
  deriveFrameCadence,
  ROW_MODEL_GATE_CONTEXT,
} from "../../../scripts/frame-cadence.mjs";

test.use({ ...ROW_MODEL_GATE_CONTEXT });
const mode = process.env.PRETABLE_BENCH_REMOTE_PERF;
test.skip(
  (mode !== "1" && mode !== "smoke") ||
    ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
      (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
    ),
  "Set PRETABLE_BENCH_REMOTE_PERF=1 outside the bench matrix.",
);

for (const leaves of [1_000_000, 100_000_000]) {
  test(`remote scrolling and response isolation at ${leaves} logical leaves`, async ({
    page,
    browser,
    browserName,
  }, { config }) => {
    expect(config.workers).toBe(1);
    expect(browserName).toBe("chromium");
    const cadence =
      mode === "1" ? deriveFrameCadence(await collectFrameCadence()) : null;
    if (cadence) {
      expect(browser.version()).toBe(cadence.calibration.browserVersion);
      expect(page.viewportSize()).toEqual(cadence.calibration.viewport);
    }
    await page.goto(`/?remote=1&leaves=${leaves}`);
    const grid = page.getByRole("treegrid", { name: "Store orders" });
    const viewport = grid.locator("[data-pretable-scroll-viewport]");
    const row = (index: number) =>
      viewport.locator(`[aria-rowindex="${index + 2}"]`);
    const order = (index: number) =>
      row(index).locator('[data-pretable-remote-column="2"]');
    const stores = leaves / 625;
    await expect(grid).toHaveAttribute("aria-rowcount", String(stores + 1));
    await expect(row(0)).toContainText("Store 0 (25)");
    await expect(page.locator("html")).toHaveAttribute(
      "data-bench-build-id",
      /.+/,
    );

    const scroll = await viewport.evaluate(async (el) => {
      const tick = () =>
        new Promise<number>((resolve) => requestAnimationFrame(resolve));
      await document.fonts.ready;
      const height = el
        .querySelector('[aria-rowindex="2"]')!
        .getBoundingClientRect().height;
      const rows = Math.ceil(el.clientHeight / height);
      const intervals: number[] = [];
      let previous = await tick();
      let readsBefore = 0;
      const { inspect, blockSize } = window.__pretableRemoteScale!;
      // Eviction discards off-screen height measurements, so verify logical
      // progress and geometry instead of assuming scrollTop = rank * height.
      for (let frame = 1; frame <= 150; frame++) {
        if (frame === 31) readsBefore = inspect().reads;
        const top = el.scrollTop;
        el.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: height,
            bubbles: true,
            cancelable: true,
          }),
        );
        let now: number;
        // Include any extra frames until this wheel step is visibly filled.
        for (;;) {
          now = await tick();
          if (now - previous > 2000)
            throw new Error(
              "Incomplete scroll at store " + frame + ": " + el.textContent,
            );
          const mounted = el.querySelectorAll('[role="row"]');
          const origin = el.getBoundingClientRect().top + el.clientTop;
          if (
            el.scrollTop > top &&
            mounted.length === rows &&
            Array.from(mounted).every((row, i) => {
              const rect = row.getBoundingClientRect();
              return (
                Number(row.getAttribute("aria-rowindex")) === frame + i + 2 &&
                row
                  .querySelector("button")
                  ?.textContent?.includes("Store " + (frame + i) + " (25)") &&
                rect.top === origin + i * height &&
                rect.height === height
              );
            })
          )
            break;
        }
        if (frame > 30) intervals.push(now - previous);
        previous = now;
      }
      intervals.sort((a, b) => a - b);
      return {
        frames: intervals.length,
        p95Ms: intervals[Math.ceil(0.95 * intervals.length) - 1],
        rows,
        reads: inspect().reads - readsBefore,
        blockSize,
      };
    });
    expect(scroll.frames).toBe(120);
    expect(scroll.rows).toBeGreaterThan(0);
    expect(scroll.reads).toBe(
      Math.ceil((150 + scroll.rows) / scroll.blockSize) -
        Math.ceil((30 + scroll.rows) / scroll.blockSize),
    );

    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(row(stores - 1)).toContainText(`Store ${stores - 1} (25)`);
    await expect(row(stores - 1)).toBeInViewport();
    const middle = stores / 2 + 4;
    await viewport.evaluate((el, middle) => {
      el.scrollTop = middle * 36;
    }, middle);
    await expect(row(middle)).toContainText(`Store ${middle} (25)`);
    await order(middle).click();
    await expect(order(middle)).toBeFocused();

    async function expand(parent: number, label: string) {
      await page.evaluate(() => window.__pretableRemoteScale!.holdNext());
      await page.keyboard.press("Enter");
      await expect(row(parent + 1)).toContainText("Loading");
      await page.keyboard.press("ArrowDown");
      await expect(viewport).toBeFocused();
      await expect(row(parent)).toBeInViewport();
      const fill = await viewport.evaluate(
        async (el, { parent, label }) => {
          const fixture = window.__pretableRemoteScale!;
          const tick = () =>
            new Promise<number>((resolve) => requestAnimationFrame(resolve));
          const anchor = () =>
            el
              .querySelector(`[aria-rowindex="${parent + 2}"]`)!
              .getBoundingClientRect().top - el.getBoundingClientRect().top;
          // Row heights can change as placeholders are measured. Check the
          // actual clip edges and every intervening rank on this frame.
          function filled() {
            const start = el.getBoundingClientRect().top + el.clientTop;
            const end = start + el.clientHeight;
            let edge = start;
            let previous: number | undefined;
            let childVisible = false;
            for (const row of el.querySelectorAll('[role="row"]')) {
              const rect = row.getBoundingClientRect();
              if (rect.bottom <= start || rect.top >= end) continue;
              const index = Number(row.getAttribute("aria-rowindex"));
              if (
                !row.hasAttribute("aria-level") ||
                !row.querySelector('[data-pretable-remote-column="2"]') ||
                !row.textContent?.trim() ||
                !rect.height ||
                !rect.width ||
                Math.max(rect.top, start) !== edge ||
                (previous !== undefined && index !== previous + 1)
              )
                return false;
              if (index === parent + 3) {
                childVisible =
                  rect.top >= start &&
                  rect.bottom <= end &&
                  row.textContent.includes(label);
              }
              previous = index;
              edge = rect.bottom;
            }
            return childVisible && edge >= end;
          }
          const before = anchor();
          const top = el.scrollTop;
          // Leave the placeholder visible for several frames.
          for (let i = 0; i < 5; i++) await tick();
          fixture.releaseRead();
          let displacementPx = 0;
          let scrollCorrectionPx = 0;
          // Measure the first fully filled frame and keep checking the
          // anchor through subsequent row measurements.
          let filledAt: number | undefined;
          let settledFrames = 0;
          while (settledFrames < 3) {
            await tick();
            displacementPx = Math.max(
              displacementPx,
              Math.abs(anchor() - before),
            );
            scrollCorrectionPx = Math.max(
              scrollCorrectionPx,
              Math.abs(el.scrollTop - top),
            );
            if (filled()) {
              filledAt ??= performance.now();
              settledFrames++;
            } else if (filledAt !== undefined) {
              throw new Error("Filled rows disappeared");
            }
          }
          const { at, delayMs, aborted } = fixture.arrival()!;
          return {
            providerDelayMs: delayMs,
            visibleFillMs: filledAt! - at,
            aborted,
            displacementPx,
            scrollCorrectionPx,
          };
        },
        { parent, label },
      );
      expect(fill).toMatchObject({
        aborted: false,
        displacementPx: 0,
      });
      await expect(order(parent + 1)).toBeInViewport();
      await expect(order(parent + 1)).toBeFocused();
      return fill;
    }
    const department = await expand(middle, "Department 0 (25)");
    const leaf = await expand(middle + 1, "Order " + middle * 625);
    await expect(order(middle + 2)).toHaveText("Order " + middle * 625);

    await viewport.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(row(0)).toContainText("Store 0 (25)");

    // Force a successful response from an old query after the new query
    // has filled the same ordinal, with identical IDs and result token.
    await page.evaluate(() => {
      const { holdNext, model, query } = window.__pretableRemoteScale!;
      holdNext();
      void model.setQuery({ ...query, locale: "fr" });
    });
    await page.waitForFunction(() => window.__pretableRemoteScale!.waiting());
    await page.evaluate(async () => {
      const { model, query } = window.__pretableRemoteScale!;
      await model.setQuery(query);
    });
    await expect(row(0)).toContainText("S3 Store 0 (25)");
    const late = await viewport.evaluate(async (el) => {
      const fixture = window.__pretableRemoteScale!;
      let staleVisible = false;
      const observe = () => {
        if (el.textContent?.includes("S2 Store ")) staleVisible = true;
      };
      const observer = new MutationObserver(observe);
      observer.observe(el, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      fixture.releaseRead();
      for (let i = 0; i < 3; i++)
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      observer.disconnect();
      const { held, concurrent, aborted } = fixture.arrival()!;
      const { opens, reads, releases } = fixture.inspect();
      return {
        opens,
        reads,
        releases,
        held,
        concurrent,
        aborted,
        staleVisible,
      };
    });
    const rootRange = { depth: 0, start: 0, end: scroll.blockSize };
    expect(late).toMatchObject({
      opens: 3,
      releases: 2,
      held: { sessionId: "2", ...rootRange },
      concurrent: { sessionId: "3", ...rootRange },
      aborted: true,
      staleVisible: false,
    });
    await expect(row(0)).toContainText("S3 Store 0 (25)");
    console.log(
      "[remote-performance]",
      JSON.stringify({
        mode,
        leaves,
        browser: browser.version(),
        idleMs: cadence?.medianMs,
        budgetMs: cadence?.budgetMs,
        scroll,
        department,
        leaf,
        late,
      }),
    );
    if (cadence) expect(scroll.p95Ms).toBeLessThanOrEqual(cadence.budgetMs);
  });
}
