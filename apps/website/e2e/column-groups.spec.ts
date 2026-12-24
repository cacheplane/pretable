import { expect, test, type Locator } from "@playwright/test";
import { waitForGridReady } from "./helpers";

const scope = '[data-example-id="column-groups"]';

async function alignment(example: Locator) {
  await expect
    .poll(() =>
      example.evaluate((root) => {
        const rect = (s: string) =>
          root.querySelector(s)?.getBoundingClientRect();
        const leaves = Array.from(
          root.querySelectorAll<HTMLElement>("[data-pretable-header-cell]"),
        );
        const errors: string[] = [];
        for (const band of root.querySelectorAll<HTMLElement>(
          "[data-pretable-column-group]",
        )) {
          const start = Number(band.ariaColIndex) - 1;
          const span = Number(band.ariaColSpan);
          const first = leaves.find(
            (el) => Number(el.ariaColIndex) === start + 1,
          );
          const last = leaves.find(
            (el) => Number(el.ariaColIndex) === start + span,
          );
          const box = band.getBoundingClientRect();
          if (
            !first ||
            !last ||
            Math.abs(box.left - first.getBoundingClientRect().left) > 1 ||
            Math.abs(box.right - last.getBoundingClientRect().right) > 1
          )
            errors.push(band.textContent ?? "band");
        }
        for (const leaf of leaves) {
          const id = leaf.dataset.pretableColumnId!;
          const anchor = leaf.getBoundingClientRect();
          for (const selector of [
            '[data-pretable-cell][data-pretable-column-id="' + id + '"]',
            '[data-pretable-summary-column="' + id + '"]',
          ]) {
            const cell = rect(selector);
            if (
              !cell ||
              Math.abs(cell.left - anchor.left) > 1 ||
              Math.abs(cell.right - anchor.right) > 1
            )
              errors.push(id);
          }
        }
        return errors;
      }),
    )
    .toEqual([]);
}

test("shipment headings follow pinning, scroll, disclosure and leaf resize", async ({
  page,
}) => {
  await page.goto("/docs/grid/column-layout#grouped-column-headers");
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid");
  const inbound = grid.getByRole("columnheader", { name: "Inbound" });
  const outbound = grid.getByRole("columnheader", { name: "Outbound" });
  await expect(inbound).toHaveAttribute("aria-colspan", "2");
  await alignment(example);
  await page.setViewportSize({ width: 410, height: 810 });
  await inbound.click();
  await expect(inbound).toHaveAttribute("aria-colspan", "1");
  await expect(grid).toHaveAttribute("aria-colcount", "4");
  await alignment(example);
  await page.keyboard.press("ArrowRight");
  await expect(outbound).toBeFocused();
  await page.keyboard.press("Space");
  await expect(grid).toHaveAttribute("aria-colcount", "3");
  await alignment(example);
  await expect
    .poll(() =>
      inbound
        .locator("[data-pretable-column-group-label]")
        .evaluate((el) => getComputedStyle(el).marginLeft),
    )
    .toBe("0px");
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  const actual = grid.locator(
    '[data-pretable-header-cell][data-pretable-column-id="outActual"]',
  );
  await expect(actual).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(outbound).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actual).toBeFocused();
  await inbound.click();
  const handle = grid.locator(
    '[data-pretable-resize-handle][data-pretable-column-id="id"]',
  );
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 26, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(
      async () =>
        (
          await grid
            .locator('[data-pretable-column-group="network"]')
            .boundingBox()
        )?.width,
    )
    .toBeGreaterThan(136);
  await alignment(example);
  await page.setViewportSize({ width: 410, height: 810 });
  await expect
    .poll(() => grid.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeGreaterThan(80);
  await grid.evaluate((el) => el.scrollTo(150, 80));
  await expect
    .poll(() => grid.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(100);
  await alignment(example);
  const network = await grid
    .locator('[data-pretable-column-group="network"]')
    .boundingBox();
  const frame = await grid.boundingBox();
  expect(Math.abs(network!.x - frame!.x)).toBeLessThan(2);
  expect(Math.abs(network!.y - frame!.y)).toBeLessThan(2);
});
