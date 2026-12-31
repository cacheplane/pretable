import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Wait until the home page's own controls are live.
 *
 * The market toolbar is server-rendered, so it paints, and Playwright considers
 * it clickable, before React has hydrated it. A click in that window is accepted
 * by the browser and dropped. `data-hydrated` comes from `useHydrated()`, which
 * turns true on the first client-only render, the one that attaches the
 * handlers. The grids below the hero mount from effects in the same pass.
 */
export async function waitForHomeReady(page: Page): Promise<void> {
  // Generous: hydration is quick locally but slow on a cold preview deploy.
  await expect(
    page.getByRole("group", { name: "Market stream controls" }),
  ).toHaveAttribute("data-hydrated", "true", { timeout: 20_000 });
}

/**
 * Wait until a grid is not just painted but actually interactive.
 *
 * Same failure mode as `waitForHomeReady`, one layer down. The hero grid is
 * server-rendered, so its header buttons, filter funnels, row-select checkboxes
 * and resize handles are all in the initial HTML — painted, hit-testable, and
 * considered actionable by Playwright — while React has yet to attach a single
 * listener. A click that lands in that window is accepted by the browser and
 * dropped on the floor, and the test then fails somewhere downstream with a
 * symptom that looks unrelated (a dialog locator timing out, a checkbox that
 * never flips).
 *
 * `[data-pretable-scroll-viewport]` cannot discriminate here either: it ships in
 * the prerendered markup alongside the dead controls, so `toBeVisible()` on it
 * is satisfied long before anything works.
 *
 * `data-pretable-hydrated` is emitted by `PretableSurface` from a
 * `useSyncExternalStore` gate that resolves to `"false"` on the server and
 * during hydration, then `"true"` on the first client-only render — the same
 * render that attaches the handlers. It is a documented part of the package's
 * data-attribute contract, not a test hook, so waiting on it is waiting on the
 * library's own statement that the grid is live.
 *
 * `scope` is an optional CSS selector for a section containing exactly one grid
 * (e.g. `"#column-layout"`); omit it for the hero grid. Grids that mount
 * client-side on scroll (the showcase sections) report `"true"` on their very
 * first render, so this is cheap there — but it keeps every grid interaction in
 * both specs on one idiom rather than two.
 */
export async function waitForGridReady(
  page: Page,
  scope?: string,
): Promise<void> {
  const grid = page
    .locator(`${scope ? `${scope} ` : ""}[data-pretable-scroll-viewport]`)
    .first();
  // Generous: hydration is quick locally but slow on a cold preview deploy.
  await expect(grid).toBeVisible({ timeout: 20_000 });
  await expect(grid).toHaveAttribute("data-pretable-hydrated", "true", {
    timeout: 20_000,
  });
}

/**
 * Opens a column's filter menu from its header funnel, and returns the dialog.
 *
 * Same failure mode as the market toolbar above — a click accepted by the
 * browser but dropped because the control is not live yet. It is worse here:
 * the menu never opens and the `fill` that follows burns the whole test timeout
 * instead of failing on the click.
 *
 * This used to re-attempt the click, because when it was written the grid had
 * no `data-hydrated` equivalent to wait on. It has one now, so wait on the
 * signal rather than retrying until a click happens to land: the funnel lives
 * inside the server-rendered hero grid, and `waitForGridReady` resolves exactly
 * when that grid's handlers are attached. The retry's awkward companion
 * problem — the funnel *toggles*, so a blind re-click would close a menu that
 * did open — goes away with it.
 */
export async function openFilterMenu(page: Page, column: string) {
  await waitForGridReady(page);
  // The funnel is opacity-0 until the header row is hovered. Opacity does not
  // block Playwright actionability, but hover first to mirror real usage (and
  // dodge engine flakiness).
  await page.locator("[data-pretable-header-row]").first().hover();
  await page.getByRole("button", { name: `Filter ${column}` }).click();
  const dialog = page.getByRole("dialog", { name: `Filter ${column}` });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

/**
 * `isMobile` for `test.use`, everywhere but Firefox.
 *
 * Playwright's Firefox gives a mobile page a layout viewport as tall as all of
 * its content, so nothing can scroll into view, and `setViewportSize` never
 * returns. `hasTouch` alone already makes it report `pointer: coarse`, which is
 * what the grid's touch styles depend on.
 */
export const isMobileUnlessFirefox = async (
  { browserName }: { browserName: string },
  provide: (isMobile: boolean) => Promise<void>,
) => provide(browserName !== "firefox");

/**
 * Wait until the docs page's client components are live.
 *
 * Third instance of the same failure mode as `waitForHomeReady` and
 * `waitForGridReady`, on the routes neither of them covers: docs pages render
 * no `PretableSurface`, so `data-pretable-hydrated` is nowhere on the page.
 *
 * `DocsMobileDrawer`'s Menu button is the one docs control that is both
 * server-rendered and pressable, so it is the one that publishes readiness:
 * `data-hydrated`, written from `useHydrated()` — the same
 * `useSyncExternalStore` gate the grid uses — is `"false"` in the SSR HTML and
 * flips to `"true"` on the first client-only render, the render that attaches
 * `onClick`.
 *
 * It gates the ⌘K palette too, even though the palette is a different
 * component. `DocsSearch` renders `null` until its keydown listener fires
 * (app/components/docs/DocsSearch.tsx), so it has no element of its own to
 * carry an attribute, and adding a hidden one purely to be waited on would be a
 * test hook rather than a product signal. It does not need one: both
 * components are siblings under `DocsShell` in a single React root, so they
 * hydrate in the same pass, and the ordering runs the right way round —
 * `DocsSearch`'s listener is registered in a passive effect of the hydration
 * commit, while the attribute flip is a re-render *scheduled from* that same
 * effect flush. The attribute can therefore only reach the DOM after the
 * listener is attached, never before. Measured, not just argued: 72 gated
 * single presses under 9-worker load on a box at load 108–320, no misses.
 *
 * Located by CSS rather than by role on purpose — the button is `lg:hidden`,
 * so at desktop viewports it is `display: none` and out of the accessibility
 * tree, which is exactly where the palette test needs this gate.
 */
export async function waitForDocsReady(page: Page): Promise<void> {
  // Generous: hydration is quick locally but slow on a cold preview deploy.
  await expect(page.locator('button[aria-label="Menu"]')).toHaveAttribute(
    "data-hydrated",
    "true",
    { timeout: 20_000 },
  );
}

/**
 * Opens the docs sidebar drawer from its Menu button, and returns the dialog.
 *
 * Small-viewport only: the button is `lg:hidden`, so callers must set a mobile
 * viewport first.
 */
export async function openDocsMenu(page: Page) {
  await waitForDocsReady(page);
  await page.getByRole("button", { name: /menu/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

/**
 * Presses the docs search shortcut and returns the palette.
 *
 * This used to re-press until the palette opened, because when it was written
 * the docs routes had no readiness signal at all to wait on. They have one now
 * (`waitForDocsReady`), so wait on it and press once — one idiom across the
 * toolbar, the grid and the docs routes rather than three.
 */
export async function openDocsSearch(page: Page) {
  await waitForDocsReady(page);
  await page.keyboard.press("Control+K");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

/**
 * Resolves once `locator`'s box has held the same position across
 * `samples` consecutive polls, and returns that box.
 *
 * The showcase sections lazy-mount on intersection and the page scrolls
 * smoothly (`scroll-behavior: smooth` in app/globals.css), so content keeps
 * moving well after a grid first reports visible. Sampling the column-layout
 * resize handle on a local production build showed ~22px of scroll easing
 * followed by a discrete ~31px relayout roughly 700ms in. Playwright's own
 * stability check only requires two consecutive animation frames, which that
 * quiet gap before the relayout can satisfy, so hold the bar higher here.
 *
 * Best-effort by design, and deliberately short: a heavily loaded machine may
 * never hold still, and neither failing nor waiting it out is right — both
 * trade a flake for a different flake, and the tests only get 30s each.
 * Settling improves the odds that a press lands; callers still have to verify
 * that it did.
 */
export async function waitForStablePosition(
  locator: Locator,
  { samples = 4, gapMs = 120, timeout = 3_000 } = {},
) {
  const deadline = Date.now() + timeout;
  let previous: { x: number; y: number } | null = null;
  let held = 0;
  while (Date.now() < deadline) {
    const box = await locator.boundingBox();
    if (
      box &&
      previous &&
      Math.abs(box.x - previous.x) < 0.5 &&
      Math.abs(box.y - previous.y) < 0.5
    ) {
      held += 1;
      if (held >= samples) return box;
    } else {
      held = 0;
    }
    previous = box;
    await locator.page().waitForTimeout(gapMs);
  }
}

/**
 * The four addressable boxes of one column, as CSS selectors.
 *
 * A column is not one element. Its header cell, its 4px resize strip and its
 * 18px filter funnel are separate subtrees of the header row — the two overlays
 * live in a zero-width `[data-pretable-header-overlays]` anchor parked on the
 * column's trailing edge, NOT inside the header cell (interactive controls
 * nested in the header `<button>` would be invalid HTML). Only the header cell
 * and the overlay anchor carry `data-pretable-column-id`, so the funnel slot has
 * to be reached through its anchor rather than matched directly.
 *
 * Selectors rather than locators so that a test measuring several boxes in ONE
 * `evaluate` — one layout frame, no shifting between round-trips — spells them
 * the same way a test that clicks them does. {@link columnParts} wraps these as
 * locators for the clicking case.
 */
export function columnSelectors(columnId: string, rowId?: string) {
  const row = rowId
    ? `[data-pretable-row][data-pretable-row-id="${rowId}"] `
    : "";
  return {
    cell: `${row}[data-pretable-cell][data-pretable-column-id="${columnId}"]`,
    header: `[data-pretable-header-cell][data-pretable-column-id="${columnId}"]`,
    handle: `[data-pretable-resize-handle][data-pretable-column-id="${columnId}"]`,
    funnel: `[data-pretable-header-overlays][data-pretable-column-id="${columnId}"] [data-pretable-filter-funnel-slot]`,
  };
}

/** {@link columnSelectors} as locators scoped to `scope`. */
export function columnParts(scope: Locator, columnId: string, rowId?: string) {
  const selectors = columnSelectors(columnId, rowId);
  return {
    cell: scope.locator(selectors.cell),
    header: scope.locator(selectors.header),
    handle: scope.locator(selectors.handle),
    funnel: scope.locator(selectors.funnel),
  };
}

/**
 * Scrolls a grid's scrollport horizontally and resolves once the scroll has
 * actually taken, returning the offset it landed on.
 *
 * Assigning `scrollLeft` does not settle synchronously for the caller's next
 * measurement, and the extremes are only knowable in-page (`scrollWidth -
 * clientWidth`), so every caller was writing the same assign-then-poll pair.
 * The achieved offset is returned rather than asserted here because "did it
 * move far enough to be a real test" differs per call site.
 */
export async function scrollViewportTo(
  viewport: Locator,
  to: number | "start" | "middle" | "end",
): Promise<number> {
  const target = await viewport.evaluate((el, t) => {
    const max = el.scrollWidth - el.clientWidth;
    const value =
      t === "start"
        ? 0
        : t === "middle"
          ? Math.round(max / 2)
          : t === "end"
            ? max
            : t;
    el.scrollLeft = value;
    return value;
  }, to);
  // Within a pixel, not exact: a fractional device pixel ratio makes the
  // browser report back a rounded scrollLeft that never equals the assignment.
  await expect
    .poll(
      async () =>
        Math.abs((await viewport.evaluate((el) => el.scrollLeft)) - target),
      { timeout: 5_000 },
    )
    .toBeLessThanOrEqual(1);
  return target;
}

/**
 * Drags a column's resize handle right by `deltaX`, proving the press engaged
 * the drag before moving the pointer.
 *
 * The handle is a 4px-wide strip (see the resize handle in
 * packages/react/src/pretable-surface.tsx). If the header shifts between the
 * measurement and the press — which it does while the page is still settling,
 * and settling takes longer under parallel test load — the press lands beside
 * the handle and the resize silently never starts, leaving the column at its
 * original width. `data-pretable-dragging` is the grid's own signal that the
 * press armed a resize, so assert on it and re-aim from a fresh measurement
 * instead of dragging nothing.
 */
export async function dragResizeHandle(handle: Locator, deltaX: number) {
  const page = handle.page();
  for (let attempt = 1; attempt <= 3; attempt++) {
    await waitForStablePosition(handle);
    // hover() re-checks visibility and stability, asserts the handle is the
    // element that actually receives pointer events at that point, and parks
    // the pointer on its centre.
    await handle.hover();
    const box = await handle.boundingBox();
    if (!box) throw new Error("resize handle disappeared before the press");
    await page.mouse.down();
    if ((await handle.getAttribute("data-pretable-dragging")) !== "true") {
      // The press missed the strip. Release and re-aim.
      await page.mouse.up();
      continue;
    }
    // WebKit only engages pointer capture once the pointer traverses
    // intermediate positions, so move in steps rather than a single jump.
    const startX = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(startX + deltaX / 4, y, { steps: 6 });
    await page.mouse.move(startX + deltaX, y, { steps: 12 });
    await page.mouse.up();
    return;
  }
  throw new Error(
    "column resize never engaged: data-pretable-dragging stayed false across 3 presses",
  );
}

/**
 * Chooses `value` from a kit picker (`PretableSelect`), and waits for the
 * commit.
 *
 * The pickers used to be native `<select>`s, which Playwright drives in one
 * call (`selectOption`) and reads with `toHaveValue`. They are select-only
 * comboboxes now: the trigger is a `<button>`, which has no `.value` at all,
 * and its list is not a child of the trigger — it is portalled to
 * `document.body` (the grid viewport's `contain: content` would clip a fixed
 * popover), so it cannot be located under the trigger either.
 *
 * Hence the three steps: press the trigger, find the option by its
 * `data-pretable-option-value` anywhere in the document, and read the commit
 * back off the trigger's `data-pretable-value` — the attribute the component
 * writes for exactly this reason. Waiting on that attribute rather than
 * returning after the click also keeps the caller off a stale value: the
 * commit is a React state update, so the next assertion would otherwise race
 * it.
 *
 * Call it with the value the picker has ALREADY committed and it proves
 * nothing: the component fires no `onChange` for a no-op choice, so the
 * closing attribute assertion passes on the value that was there before the
 * click. Callers must choose a value different from the current one.
 */
export async function chooseOption(
  page: Page,
  trigger: Locator,
  value: string,
): Promise<void> {
  await trigger.click();
  const option = page.locator(
    `[data-pretable-listbox] [data-pretable-option][data-pretable-option-value="${value}"]`,
  );
  await expect(option).toBeVisible();
  await option.click();
  await expect(trigger).toHaveAttribute("data-pretable-value", value);
}

/**
 * Clicks a kit checkbox (`PretableCheckbox`) and waits for the state to land.
 *
 * The kit's checkbox is a `button[role="checkbox"]`, not an `<input>`.
 * Playwright's `.check()` / `.uncheck()` do run on it — their state read
 * honours `aria-checked` for `role=checkbox` — but they are wrong here for two
 * reasons. First, that read collapses `aria-checked="mixed"` to `false`, so
 * `.check()` on a header select-all in the mixed state clicks, re-reads
 * `false`, and throws "Clicking the checkbox did not change its state" on a
 * box that changed exactly as intended. Second, `_setChecked` reads the final
 * state ONCE with no retry, so it races the React commit that writes
 * `aria-checked` — the same race `expect(...).toHaveAttribute` retries away.
 * So the driver is a plain click plus a retrying wait on `aria-checked`.
 *
 * `toBeChecked()` is fine on these boxes for the same `aria-checked` reason,
 * so binary checked/unchecked ASSERTIONS need no helper; it is the two acting
 * methods that this replaces.
 *
 * Unlike `chooseOption`, this takes no `page`: the click and the wait both
 * land on the box itself, where `chooseOption` needs `page` to reach a listbox
 * portalled out to `<body>`.
 *
 * `next` is the state expected AFTER the click, which for a header select-all
 * can be `"mixed"`. Call it with the state the box is already in and it proves
 * nothing, exactly as with `chooseOption`.
 */
export async function toggleCheckbox(
  box: Locator,
  next: boolean | "mixed",
): Promise<void> {
  await box.click();
  await expect(box).toHaveAttribute("aria-checked", String(next));
}

/** The grouping section's rail tab. */
export function groupingRailTab(page: Page): Locator {
  return page.locator(
    '[data-pretable-tool-tab][data-pretable-section="grouping"]',
  );
}

/**
 * Loads `/fixtures/grouping` and waits until its grid — and the tool panel
 * rail beside it — have stopped moving, so the press that follows lands.
 */
export async function mountGroupingFixture(page: Page): Promise<void> {
  await page.goto("/fixtures/grouping", { waitUntil: "domcontentloaded" });
  await waitForGridReady(page);
  await waitForStablePosition(groupingRailTab(page));
}

/**
 * Opens the grouping pane from its rail tab, with the same bounded re-click
 * as the columns pane, for the same dropped-press family — and toggle-safe
 * for the same reason: the section mounts synchronously with the activation,
 * so "no section after the wait" means the click never landed.
 */
export async function openGroupingPane(page: Page): Promise<void> {
  const section = page.locator("[data-pretable-tool-grouping]");
  for (let attempt = 0; attempt < 3; attempt++) {
    await groupingRailTab(page).click();
    try {
      await expect(section).toBeVisible({ timeout: 1_500 });
      return;
    } catch {
      // fall through to re-click
    }
  }
  await expect(section).toBeVisible();
}

/** Hover a grid's header row and wait for its buttons to finish fading in. */
export async function revealHeaderButtons(page: Page, scope: string) {
  const row = page.locator(`${scope} [data-pretable-header-row]`);
  // Centred, because the site's own sticky header covers the top of the screen.
  await row.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await expect
    .poll(async () => {
      // Aimed each time, because the page can still move under the mouse. By
      // the scrollport: sideways, the row's own left edge scrolls away.
      const view = (await page
        .locator(`${scope} [data-pretable-scroll-viewport]`)
        .boundingBox())!;
      await page.mouse.move(view.x + 20, (await row.boundingBox())!.y + 4);
      return row.evaluate((el) =>
        [
          ...el.querySelectorAll(
            "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
          ),
        ].every((button) => getComputedStyle(button).opacity === "1"),
      );
    })
    .toBe(true);
}

/**
 * Where each drawn end-aligned header's label and buttons are, in px.
 *
 * `label` is the part of the text that paints: the text's own range, clipped to
 * the span that may truncate it. `cut` says whether it does. `buttons` is only
 * the ones showing: with a mouse, hover the header row first.
 */
export const endAlignedHeaders = (page: Page, scope: string) =>
  page
    .locator(
      `${scope} [data-pretable-header-cell][data-pretable-column-align="end"]`,
    )
    .evaluateAll((cells) =>
      cells.map((cell) => {
        const text = document
          .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
          .nextNode()!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const full = range.getBoundingClientRect();
        const box = text.parentElement!;
        const clip = box.getBoundingClientRect();
        const cellBox = cell.getBoundingClientRect();
        const arrow = cell
          .querySelector("[data-pretable-sort-indicator]")
          ?.getBoundingClientRect();
        return {
          id: cell.getAttribute("data-pretable-column-id")!,
          cell: { left: cellBox.left, right: cellBox.right },
          label: {
            left: Math.max(full.left, clip.left),
            right: Math.min(full.right, clip.right),
          },
          cut: box.scrollWidth > box.clientWidth,
          ellipsis: getComputedStyle(box).textOverflow === "ellipsis",
          arrow: arrow && { left: arrow.left, right: arrow.right },
          buttons: [
            ...(cell.nextElementSibling?.querySelectorAll(
              "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
            ) ?? []),
          ]
            .filter((button) => getComputedStyle(button).opacity !== "0")
            .map((button) => {
              const { left, right } = button.getBoundingClientRect();
              return { left, right };
            }),
        };
      }),
    );

/** Fails if a header button covers a label or an arrow, or leaves its column. */
export function expectClearLabels(
  headers: Awaited<ReturnType<typeof endAlignedHeaders>>,
  scope: string,
) {
  for (const { id, cell, label, arrow, buttons } of headers) {
    const where = `${scope} ${id}`;
    expect(buttons.length, `${where} shows buttons`).toBeGreaterThan(0);
    for (const button of buttons) {
      for (const [name, box] of [
        ["label", label],
        ["arrow", arrow],
      ] as const) {
        if (!box || box.right <= box.left) continue;
        const overlap =
          Math.min(button.right, box.right) - Math.max(button.left, box.left);
        expect(overlap, `${where}: button over its ${name}`).toBeLessThan(0.5);
      }
      expect(button.left, `${where}: button in its cell`).toBeGreaterThan(
        cell.left - 0.5,
      );
      expect(button.right, `${where}: button in its cell`).toBeLessThan(
        cell.right + 0.5,
      );
    }
  }
}

/**
 * Which control answers at each point across a header cell, as runs in px from
 * its leading edge, and the part of its label that paints.
 *
 * `foreign` is another column's control. Engines round a box's left edge out to
 * a whole pixel when they hit test, so a run of 1px is the edge, not an overlap.
 */
export async function headerRuns(header: Locator) {
  await expect(header).toBeVisible();
  return header.evaluate((cell) => {
    cell.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
    const id = cell.getAttribute("data-pretable-column-id");
    const box = cell.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const all: { owner: string; from: number; to: number }[] = [];
    for (let x = 0.25; x < box.width; x += 0.5) {
      const hit = document.elementFromPoint(box.left + x, y);
      const overlays = hit?.closest("[data-pretable-header-overlays]");
      const owner = !hit
        ? "other"
        : overlays
          ? overlays.getAttribute("data-pretable-column-id") !== id
            ? "foreign"
            : hit.closest("[data-pretable-filter-funnel]")
              ? "filter"
              : hit.closest("[data-pretable-column-menu-button]")
                ? "menu"
                : "resize"
          : cell.contains(hit)
            ? "sort"
            : "other";
      const last = all.at(-1);
      if (last?.owner === owner) last.to = x + 0.25;
      else all.push({ owner, from: x - 0.25, to: x + 0.25 });
    }
    const text = document
      .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      .nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const full = range.getBoundingClientRect();
    const span = text.parentElement!;
    const clip = span.getBoundingClientRect();
    return {
      runs: all.filter(
        (run) => run.owner !== "foreign" || run.to - run.from > 1,
      ),
      label: {
        left: Math.max(full.left, clip.left) - box.left,
        right: Math.min(full.right, clip.right) - box.left,
        cut: span.scrollWidth > span.clientWidth,
      },
    };
  });
}

/** The buttons each `/fixtures/header-label-targets` grid has per column. */
export const LABEL_TARGET_GRIDS = [40, 60, 96, 120, 164, 208].flatMap((width) =>
  (["filter", "menu", "both"] as const).map((buttons) => ({ width, buttons })),
);

/**
 * Fails if any of a header's visible label is inside a button's hit area, or if
 * a hit area is under `smallest` px wide or leaves its place in the column.
 *
 * The hit areas are read from layout, `::after` included, because a hit test
 * rounds an edge out to a whole pixel and so cannot tell touching from
 * overlapping. {@link headerRuns} then checks that taps agree.
 */
export async function expectClearHitAreas(
  page: Page,
  scope: string,
  smallest: (owner: "filter" | "menu") => number,
) {
  const headers = page.locator(`${scope} [data-pretable-header-cell]`);
  await expect(headers).toHaveCount(3);
  for (const header of await headers.all()) {
    const { runs, label } = await headerRuns(header);
    const seen = await header.evaluate((cell) => {
      const box = cell.getBoundingClientRect();
      const targets = (parent: Element | null) =>
        [
          ...(parent?.querySelectorAll(
            "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
          ) ?? []),
        ].map((button) => {
          const drawn = button.getBoundingClientRect();
          const after = getComputedStyle(button, "::after");
          const owner = button.matches("[data-pretable-filter-funnel]")
            ? ("filter" as const)
            : ("menu" as const);
          if (after.content === "none")
            return {
              owner,
              left: drawn.left - box.left,
              right: drawn.right - box.left,
            };
          const right = drawn.right - parseFloat(after.right) - box.left;
          return { owner, left: right - parseFloat(after.width), right };
        });
      const strip = cell.nextElementSibling?.querySelector(
        "[data-pretable-resize-handle]",
      );
      return {
        align: cell.getAttribute("data-pretable-column-id"),
        width: box.width,
        strip: strip?.getBoundingClientRect().width ?? 0,
        targets: targets(cell.nextElementSibling).sort(
          (a, b) => a.left - b.left,
        ),
      };
    });
    const where = `${scope} ${seen.align}: ${JSON.stringify({ label, seen, runs })}`;
    expect(seen.targets.length, where).toBeGreaterThan(0);
    // In order: inside the column, clear of each other and of the strip.
    let edge = 0;
    for (const target of seen.targets) {
      expect(target.left, where).toBeGreaterThanOrEqual(edge - 0.05);
      expect(target.right - target.left, where).toBeGreaterThanOrEqual(
        smallest(target.owner) - 0.05,
      );
      edge = target.right;
      if (label.right - label.left > 0.05)
        expect(
          Math.min(target.right, label.right) -
            Math.max(target.left, label.left),
          where,
        ).toBeLessThanOrEqual(0.05);
      const reached = runs.filter((run) => run.owner === target.owner);
      expect(reached, where).toHaveLength(1);
      expect(Math.abs(reached[0]!.from - target.left), where).toBeLessThan(1.5);
      expect(Math.abs(reached[0]!.to - target.right), where).toBeLessThan(1.5);
    }
    expect(edge, where).toBeLessThanOrEqual(seen.width - seen.strip + 0.05);
    expect(
      runs.filter((run) => run.owner === "foreign"),
      where,
    ).toEqual([]);
  }
}

/**
 * Pastes `text` into a grid cell by pressing the keys a person would.
 *
 * The text is copied out of a text field, so the browser's own copy command
 * puts it on the real clipboard. That needs no clipboard permission, which only
 * Chromium lets a test grant. The paste that follows is the browser's own
 * event, aimed wherever that browser aims it: Firefox picks `<body>`, and a
 * test that dispatched its own event at the cell would never notice.
 *
 * WebKit gets a scripted event instead. That runs the grid's listener and
 * everything after it, but not the shortcut or the clipboard.
 */
export async function pasteIntoCell(
  page: Page,
  cell: Locator,
  text: string,
): Promise<void> {
  if (page.context().browser()!.browserType().name() === "webkit") {
    await cell.click();
    await expect(cell).toBeFocused();
    await cell.evaluate((target, value) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: () => value },
      });
      target.dispatchEvent(event);
    }, text);
    return;
  }
  const field = await scratchField(page, text);
  await field.press("ControlOrMeta+a");
  await field.press("ControlOrMeta+c");
  await field.evaluate((el) => el.remove());
  await cell.click();
  // A paste goes to whatever has focus.
  await expect(cell).toBeFocused();
  await page.keyboard.press("ControlOrMeta+v");
}

/** Fails unless pasting into an empty text field gives `text`. */
export async function expectClipboardText(
  page: Page,
  text: string,
): Promise<void> {
  const field = await scratchField(page, "");
  await field.press("ControlOrMeta+v");
  await expect(field).toHaveValue(text);
  await field.evaluate((el) => el.remove());
}

async function scratchField(page: Page, value: string): Promise<Locator> {
  await page.evaluate((text) => {
    const el = document.createElement("textarea");
    el.id = "scratch-field";
    el.value = text;
    el.style.cssText = "position:fixed;top:0;left:0;z-index:9999";
    document.body.append(el);
  }, value);
  return page.locator("#scratch-field");
}
