import { expect, test } from "@playwright/test";
import {
  collectFrameCadence,
  deriveFrameCadence,
  ROW_MODEL_GATE_CONTEXT,
} from "../../../scripts/frame-cadence.mjs";

test.use({ ...ROW_MODEL_GATE_CONTEXT });

// This fixture always mounts Pretable with its own dataset. A matrix
// selection or the row-model gate must never collect its measurements.
const selected = [
  "PRETABLE_BENCH_ADAPTER",
  "PRETABLE_BENCH_SCENARIO",
  "PRETABLE_BENCH_SCALE",
  "PRETABLE_BENCH_SCRIPT",
  "PRETABLE_BENCH_ROW_MODEL_GATE",
].filter((name) => process.env[name] !== undefined);
test.skip(
  selected.length > 0,
  `Pivot fixture is independent of ${selected.join(", ")}.`,
);

for (const grouped of [false, true]) {
  const title = grouped
    ? "scrolls a grouped 10,000 by 25 local pivot with four aligned measures"
    : "scrolls a sparse 10,000 by 50 local pivot with aligned totals";
  test(title, async ({ page, browser }, { config }) => {
    // CI runs the whole suite with one worker. Only the dedicated pivot
    // command opts into calibration and the frame budget. FullConfig.argv
    // captures the runner's command line, unlike the worker's process.argv.
    const files = config.argv.slice(3).filter((arg) => !arg.startsWith("-"));
    const measure =
      config.workers === 1 &&
      files.length === 1 &&
      files[0] === "apps/bench/tests/pivot.spec.ts";
    const cadence = measure
      ? deriveFrameCadence(await collectFrameCadence())
      : null;
    await page.goto(grouped ? "/?pivot=1&layout=grouped" : "/?pivot=1");
    const pivot = page.getByRole("button", { name: "Pivot", exact: true });
    await expect(pivot).toBeVisible();
    await pivot.click();
    const grid = page.getByRole("grid", { name: /Pivot/ });
    const tiers = grouped ? 2 : 1;
    await expect(grid).toHaveAttribute("aria-rowcount", String(10001 + tiers));
    if (grouped) {
      await expect(grid).toHaveAttribute("aria-colcount", "105");
      await expect(
        grid.getByRole("gridcell", { name: /Grand total/ }),
      ).toHaveText(["10,000", "50,005,000", "1", "10,000"]);
      await expect(grid.getByRole("gridcell", { name: /^R0, Q1,/ })).toHaveText(
        ["—", "—", "—", "—"],
      );
    } else {
      await expect(grid).toHaveAttribute("aria-colcount", "52");
      await expect(
        grid.getByRole("gridcell", { name: /Grand total/ }),
      ).toHaveText("10,000");
      await expect(
        grid.getByRole("gridcell", { name: /^All regions, Q0,/ }),
      ).toHaveText("200");
      await expect(grid.getByRole("gridcell", { name: /^R0, Q1,/ })).toHaveText(
        "—",
      );
    }
    const result = await grid.evaluate(
      async (el, { measure, tiers }) => {
        const intervals: number[] = [];
        const tick = () =>
          new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const header = el.querySelector('[aria-rowindex="1"]')!;
        const footer = el.querySelector(
          '[aria-rowindex="' + (10001 + tiers) + '"]',
        )!;
        const height = header.getBoundingClientRect().height;
        const step = height / 2;
        let previous = await tick();
        let gaps = 0;
        let drift = 0;
        // Warm up the same vertical and horizontal scroll path for 30 frames.
        for (let frame = 1; frame <= 150; frame++) {
          el.scrollTop = frame * step;
          el.scrollLeft = frame * step;
          const now = await tick();
          if (measure && frame > 30) intervals.push(now - previous);
          previous = now;
          if (el.scrollTop !== frame * step || el.scrollLeft !== frame * step)
            drift++;
          const first = Math.floor(el.scrollTop / height);
          const last =
            Math.ceil(
              (el.scrollTop +
                el.clientHeight -
                tiers * height -
                footer.clientHeight) /
                height,
            ) - 1;
          if (
            !el.querySelector(
              '[aria-rowindex="' + (first + tiers + 1) + '"]',
            ) ||
            !el.querySelector('[aria-rowindex="' + (last + tiers + 1) + '"]')
          )
            gaps++;
        }
        intervals.sort((a, b) => a - b);
        return {
          ...(measure
            ? {
                frames: intervals.length,
                p95Ms: intervals[Math.ceil(0.95 * intervals.length) - 1],
              }
            : {}),
          gaps,
          drift,
          mounted: el.querySelectorAll('[role="row"]').length,
        };
      },
      { measure, tiers },
    );
    console.log(
      JSON.stringify({
        browser: browser.version(),
        grouped,
        idleMs: cadence?.medianMs,
        budgetMs: cadence?.budgetMs,
        ...result,
      }),
    );
    expect(result.gaps).toBe(0);
    expect(result.drift).toBe(0);
    expect(result.mounted).toBeLessThan(32);
    await grid.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      el.scrollTop = el.scrollHeight;
    });
    if (grouped) {
      const last = grid.getByRole("gridcell", { name: /^R9999, Q24,/ });
      await expect(last.first()).toBeInViewport();
      await expect(last).toHaveText(["1", "10,000", "10,000", "10,000"]);
      await expect(
        grid.getByRole("gridcell", { name: /^All regions, Q24,/ }),
      ).toHaveText(["400", "2,005,000", "25", "10,000"]);
      // Both sticky tiers must still line up with each visible leaf at the
      // far edge of the sheet, including the separately generated totals.
      const groups = grid.locator('[aria-rowindex="1"] [aria-colspan]');
      await expect(groups.last()).toBeInViewport();
      await expect(groups.last()).toHaveText("Total");
      await expect(
        grid.locator('[aria-rowindex="2"] [aria-colindex="105"]'),
      ).toBeInViewport();
      await expect(
        grid.getByRole("rowheader", { name: "R9999", exact: true }),
      ).toBeInViewport();
      const edges = await grid.evaluate((el) => {
        const cells = (row: number) =>
          Array.from(
            el.querySelectorAll('[aria-rowindex="' + row + '"] > *'),
          ).map((cell) => {
            const { left, right } = cell.getBoundingClientRect();
            return [left, right];
          });
        return {
          groups: cells(1).slice(-2),
          leaves: cells(2).slice(-8),
          body: cells(10002).slice(-8),
          footer: cells(10003).slice(-8),
        };
      });
      expect(edges.body).toEqual(edges.leaves);
      expect(edges.footer).toEqual(edges.leaves);
      expect(edges.groups).toEqual([
        [edges.leaves[0][0], edges.leaves[3][1]],
        [edges.leaves[4][0], edges.leaves[7][1]],
      ]);
    } else {
      const last = grid.getByRole("gridcell", { name: /^R9999, Q49,/ });
      await expect(last).toBeInViewport();
      await expect(last).toHaveText("1");
      const right = grid.getByRole("gridcell", { name: /^All regions, Q49,/ });
      await expect(right).toHaveText("200");
      expect((await right.boundingBox())!.x).toBe(
        (await last.boundingBox())!.x,
      );
    }
    if (cadence) {
      expect(result.frames).toBe(120);
      expect(result.p95Ms).toBeLessThanOrEqual(cadence.budgetMs);
    }
  });
}
test("keeps RTL pivot values and filters readable across the drawer breakpoint", async ({
  page,
}) => {
  const desktop = { width: 780, height: 1200 };
  await page.setViewportSize(desktop);
  await page.goto("/?pivot=1&layout=rtl");
  await page.getByRole("button", { name: "الجدول المحوري" }).click();
  const grid = page.getByRole("grid", { name: /الجدول المحوري/ });
  const settings = page.locator('[data-pretable-pivot="settings"]');
  const drawer = page.locator('[data-pretable-pivot="drawer"]');
  const swap = settings.getByRole("button", { name: /تبديل/ });
  const apply = settings.getByRole("button", { name: /تطبيق/ });
  const filter = page.locator('[data-pretable-pivot="toolbar"] > span');

  async function checkAlignment() {
    // In RTL the numeric text itself should line up on the left, including
    // the last column and the footer, even when header and body fonts differ.
    await expect(grid.getByRole("row")).toHaveCount(4);
    const edges = await grid.getByRole("row").evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.children)
          .slice(1)
          .map((cell) => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return range.getBoundingClientRect().left;
          }),
      ),
    );
    expect(edges[0]).toHaveLength(3);
    expect(edges[0][0]).toBeGreaterThan(edges[0][1]);
    expect(edges[0][1]).toBeGreaterThan(edges[0][2]);
    for (const row of edges.slice(1)) expect(row).toEqual(edges[0]);
  }

  await expect(page.getByRole("separator")).toBeVisible();
  await checkAlignment();
  await expect(swap).toBeInViewport({ ratio: 1 });
  await swap.click();
  await expect(apply).toBeEnabled();
  // Match the effective CSS viewport at 200% browser zoom.
  await page.setViewportSize({
    width: desktop.width / 2,
    height: desktop.height / 2,
  });
  await expect(drawer).toBeVisible();
  await expect(apply).toBeInViewport({ ratio: 1 });
  await expect(drawer.getByRole("combobox").first()).toHaveValue("quarter");
  await apply.click();
  await expect(drawer).toHaveCount(0);
  await checkAlignment();
  expect(await filter.innerText()).toContain("North  East");
  await expect(filter).toHaveCSS("text-overflow", "ellipsis");
  expect(await filter.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  const first = grid.getByRole("gridcell", { name: /^Q1, East,/ });
  const second = grid.getByRole("gridcell", { name: /^Q1, West,/ });
  await first.press("ArrowLeft");
  await expect(second).toBeFocused();
  await second.press("Enter");
  const details = page.getByRole("dialog");
  await expect(details.getByRole("table")).toBeVisible();
  expect(await details.locator("p").innerText()).toContain("North  East");
  expect(await details.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(second).toBeFocused();
  await page.getByRole("tab", { name: /إعدادات/ }).click();
  await expect(drawer).toBeVisible();
  await page.setViewportSize(desktop);
  await expect(drawer).toHaveCount(0);
  await expect(swap).toBeInViewport({ ratio: 1 });
  await checkAlignment();
});
