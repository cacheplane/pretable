import { expect, test } from "@playwright/test";
import type {} from "../src/remote-live-fixture";
import { ROW_MODEL_GATE_CONTEXT } from "../../../scripts/frame-cadence.mjs";

test.use({ ...ROW_MODEL_GATE_CONTEXT });
test.skip(
  process.env.PRETABLE_BENCH_REMOTE_LIVE_MOUNTED !== "1" ||
    ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
      (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
    ),
  "Set PRETABLE_BENCH_REMOTE_LIVE_MOUNTED=1 outside the bench matrix.",
);

async function measure() {
  await document.fonts.ready;
  const { model, change, inspect, leaves, blockSize } =
    window.__pretableRemoteLive!;
  const rows = () =>
    Array.from(document.querySelectorAll("[data-pretable-remote-index]"));
  const mounted = rows().length;
  const scopes = ["filtered", "all"] as const;
  const base = leaves * 10;
  // First change an open order, then an excluded one. Include every mounted
  // sibling and its rank so an empty or partially replaced window fails.
  const expected = [
    [10010, 20, base + 10, base + 50],
    [10015, 25, base + 15, base + 55],
    [10015, 25, base + 15, base + 60],
  ].map(([group, order, filtered, all]) =>
    JSON.stringify([
      ["Store 0 (1000)", String(group)],
      ...Array.from({ length: mounted - 1 }, (_, i) => [
        "Order " + i,
        String(i === 1 ? order : 10),
      ]),
      String(filtered),
      String(all),
    ]),
  );

  const publications: number[] = [];
  let invalidSnapshot: string | undefined;
  function sampleSnapshot() {
    const snapshot = model.getSnapshot();
    const token =
      snapshot.status.state === "ready"
        ? snapshot.status.session.resultToken
        : undefined;
    const values = Array.from({ length: mounted }, (_, i) => {
      const slot = snapshot.readSlot(i);
      if (slot?.kind !== "loaded") return;
      const { node } = slot;
      if (node.kind === "leaf" && node.id === i - 1)
        return [node.row.order, String(node.row.amount)];
      if (node.kind === "group" && node.aggregates.sum?.state === "ready")
        return [
          node.label + " (" + node.childCount + ")",
          String(node.aggregates.sum.value),
        ];
    });
    const sums = scopes.map((scope) => {
      const answer = snapshot.getSummary(scope);
      if (
        answer.state === "ready" &&
        answer.summary.resultToken === token &&
        answer.summary.values.sum?.state === "ready"
      )
        return String(answer.summary.values.sum.value);
    });
    const frame = JSON.stringify([...values, ...sums]);
    const version = expected.indexOf(frame);
    if (
      token !== String(version) ||
      snapshot.rootCount !== leaves / 1000 ||
      snapshot.displayCount !== leaves / 1000 + 1000
    )
      invalidSnapshot ??= `Unexpected snapshot at token ${token}: ${frame}`;
    if (version !== publications.at(-1)) publications.push(version);
  }

  function sampleDom() {
    const values = rows().map((row, i) => {
      if (row.getAttribute("aria-rowindex") !== String(i + 2)) return;
      return [
        i
          ? row.querySelector('[data-pretable-column-id="order"]')?.textContent
          : row
              .querySelector('button[aria-expanded="true"]')
              ?.textContent?.replace("▾ ", ""),
        row.querySelector('[data-pretable-column-id="amount"]')?.textContent,
      ];
    });
    const sums = scopes.map(
      (scope) =>
        document.querySelector(
          `[data-pretable-summary-scope="${scope}"][data-pretable-summary-state="ready"] [data-pretable-summary-column="amount"]`,
        )?.textContent,
    );
    const frame = JSON.stringify([...values, ...sums]);
    const version = expected.indexOf(frame);
    if (version < 0) throw new Error("Mixed DOM frame: " + frame);
    return version;
  }

  const tick = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve));
  const intervals: number[] = [];
  const updates = [];
  let previous = await tick();
  sampleSnapshot();
  const stop = model.subscribe(sampleSnapshot);
  let version = sampleDom();
  if (version !== 0) throw new Error("Missing initial frame");
  change();
  do {
    const now = await tick();
    // Sample at callback entry. The rAF timestamp measures cadence, while
    // performance.now() shares the provider clock. Neither proves paint.
    const observed = performance.now();
    if (invalidSnapshot) throw new Error(invalidSnapshot);
    intervals.push(now - previous);
    previous = now;
    const current = sampleDom();
    if (model.liveValues!.getSnapshot().recovery)
      throw new Error("Unexpected live recovery");
    if (current !== version) {
      const { started, arrived, target } = inspect();
      if (
        current !== version + 1 ||
        current !== target ||
        current !== publications.at(-1)
      )
        throw new Error("Unexpected DOM version " + current);
      version = current;
      updates.push({
        target,
        providerMs: arrived - started,
        arrivalToDomFrameMs: observed - arrived,
      });
      if (current === 1) change();
    }
  } while (intervals.length < 120 || version !== 2);
  stop();
  intervals.sort((a, b) => a - b);
  const { opens, reads, pulls, summaries, payloadEntries } = inspect();
  return {
    leaves,
    blockSize,
    mounted,
    publications,
    updates,
    opens,
    reads,
    pulls,
    summaries,
    payloadEntries,
    frames: {
      samples: intervals.length,
      p95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1],
      maxMs: intervals.at(-1),
    },
  };
}

for (const leaves of [1_000_000, 100_000_000]) {
  for (const blockSize of [100, 1000]) {
    test(`mounted live remote ${leaves} leaves, ${blockSize} rows per block`, async ({
      page,
      browser,
      browserName,
    }, { config }) => {
      test.skip(browserName !== "chromium", "Chromium measurement");
      expect(config.workers).toBe(1);
      await page.goto(
        `/?remote=1&live=1&leaves=${leaves}&blockSize=${blockSize}`,
      );
      await expect(page.getByRole("status")).toHaveText("Live");
      await page.getByRole("button", { name: "Store 0 (1000)" }).click();
      await expect(
        page.locator('[aria-rowindex="4"] [data-pretable-column-id="amount"]'),
      ).toHaveText("20");
      await expect(
        page.locator('[data-pretable-summary-column="amount"]'),
      ).toHaveText([String(leaves * 10 + 10), String(leaves * 10 + 50)]);
      const result = await page.evaluate(measure);
      console.log(
        "[remote-live-mounted]",
        JSON.stringify({ browser: browser.version(), ...result }),
      );
      expect(result).toMatchObject({
        leaves,
        blockSize,
        publications: [0, 1, 2],
        opens: 1,
        reads: 2,
        summaries: 2,
        pulls: 2,
        payloadEntries: 2 * blockSize,
      });
      expect(result.mounted).toBeGreaterThan(2);
      for (const update of result.updates)
        expect(update.arrivalToDomFrameMs).toBeGreaterThanOrEqual(0);
    });
  }
}
