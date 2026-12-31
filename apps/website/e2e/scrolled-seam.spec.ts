import { expect, test, type Page } from "@playwright/test";

import { waitForGridReady } from "./helpers";

/**
 * The house theme is frameless, so the sticky header's only seam against rows
 * scrolling under it is a shadow keyed on `data-pretable-scrolled`. This
 * asserts the PAINTED longhand on the real component, per the
 * prove-the-pixel rule: a rule that matches and a token that resolves are
 * not proof anything draws.
 *
 * Why this is a browser test and not a jsdom one: jsdom does apply attribute
 * selectors and does inherit custom properties, but it cannot resolve `var()`
 * inside `getComputedStyle`, so `box-shadow: var(--pretable-shadow-header)`
 * never becomes a shadow string there. The jsdom half — that the surface flips
 * the attribute at `scrollTop > 0` — lives in
 * `packages/react/src/__tests__/scrolled-attribute.test.tsx`.
 *
 * Both engines serialise a computed box-shadow colour-first (`rgba(...) 0px
 * 1px ...`), so the scrolled check matches on that prefix rather than
 * `not "none"`, which an empty string would satisfy vacuously.
 */

const FIXTURE = "/fixtures/scrolled-seam";

test("the header casts a seam only while scrolled", async ({ page }) => {
  await page.goto(FIXTURE);
  await waitForGridReady(page);

  const viewport = page.locator("[data-pretable-scroll-viewport]").first();
  const header = viewport.locator("[data-pretable-header-row]").first();

  await expect(viewport).not.toHaveAttribute("data-pretable-scrolled");
  await expect(header).toHaveCSS("box-shadow", "none");

  await viewport.evaluate((el) => {
    el.scrollTop = 200;
  });
  await expect(viewport).toHaveAttribute("data-pretable-scrolled", "");
  await expect(header).toHaveCSS("box-shadow", /^rgba?\(/);

  await viewport.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(viewport).not.toHaveAttribute("data-pretable-scrolled");
  await expect(header).toHaveCSS("box-shadow", "none");
});

test("the viewport has no frame", async ({ page }) => {
  await page.goto(FIXTURE);
  await waitForGridReady(page);

  const viewport = page.locator("[data-pretable-scroll-viewport]").first();

  for (const side of ["top", "right", "bottom", "left"]) {
    await expect(viewport).toHaveCSS(`border-${side}-width`, "0px");
  }
  for (const corner of [
    "top-left",
    "top-right",
    "bottom-right",
    "bottom-left",
  ]) {
    await expect(viewport).toHaveCSS(`border-${corner}-radius`, "0px");
  }
  await expect(viewport).toHaveCSS("box-shadow", "none");
});

/**
 * The frozen edge's seam is one pseudo-element per plane, so nothing in the DOM
 * has its box. Read it off the pixels: paint the seam colour magenta, take a
 * strip of each plane, and find the columns at full strength. The gradient is
 * strongest against the pinned edge on both sides.
 */
async function seamsIn(page: Page, scope: string, plane: string, dy: number) {
  const view = (await page
    .locator(`${scope} [data-pretable-scroll-viewport]`)
    .boundingBox())!;
  const box = (await page.locator(`${scope} ${plane}`).first().boundingBox())!;
  const png = await page.screenshot({
    clip: { x: view.x, y: box.y + dy, width: view.width, height: 4 },
    scale: "css",
  });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    const context = Object.assign(document.createElement("canvas"), {
      width: image.width,
      height: image.height,
    }).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 1, image.width, 1);
    const at: number[] = [];
    for (let x = 0; x < image.width; x++) {
      const [r, g, b] = data.subarray(x * 4, x * 4 + 3);
      if (r! > 240 && g! < 40 && b! > 240) at.push(x);
    }
    return at;
  }, png.toString("base64"));
}

// 120px pinned left and 90px pinned right, in a 360px box with 16px padding.
const LEFT = 120;
const RIGHT = 90;

for (const { id, left, right } of [
  { id: "left", left: true, right: false },
  { id: "right", left: false, right: true },
  { id: "both", left: true, right: true },
  { id: "groups", left: true, right: true },
]) {
  test(`header and body draw one frozen edge: ${id}`, async ({ page }) => {
    await page.goto("/fixtures/pinned-seams");
    const scope = `#${id}`;
    await waitForGridReady(page, scope);
    const viewport = page.locator(`${scope} [data-pretable-scroll-viewport]`);
    await viewport.scrollIntoViewIfNeeded();
    const width = await viewport.evaluate((el) => {
      el.style.setProperty("--pretable-seam-color", "rgb(255, 0, 255)");
      return el.clientWidth;
    });
    const edges = [
      ...(left ? [LEFT] : []),
      // The last pixel before the right-pinned group.
      ...(right ? [width - RIGHT - 1] : []),
    ];
    const planes: [string, number][] = [
      ["[data-pretable-header-row]", 4],
      ["[data-pretable-scroll-content]", 60],
    ];
    if (id === "groups") planes.push(["[data-pretable-column-group-row]", 4]);
    for (const scrollLeft of [0, 60, 10_000]) {
      await viewport.evaluate((el, x) => (el.scrollLeft = x), scrollLeft);
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(done)),
      );
      for (const [plane, dy] of planes) {
        const seams = await seamsIn(page, scope, plane, dy);
        const where = `${plane} at ${scrollLeft}: ${seams.join(",")}`;
        for (const edge of edges) expect(seams, where).toContain(edge);
        // And nothing else: a stray seam inside the scrolling columns fails.
        for (const x of seams)
          expect(
            edges.some((edge) => Math.abs(edge - x) <= 1),
            where,
          ).toBe(true);
      }
    }
  });
}
