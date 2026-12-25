# Multi-measure local pivots

## Compare and inspect

Open the [hosted example](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through)
and choose **Pivot**, then **Compare measures**. Closing Pivot settings gives
the report enough width to show all three groups in the desktop example.
The four West orders total $160. The average is $40 across the underlying
orders, even though averaging the two displayed averages gives $60.

![Quarter groups with separate count and average totals](comparison.png)

The settings pane shares its bottom edge with the report. Adding a third or
fourth measure scrolls the controls while keeping Apply and Cancel available.

![Two applied measures in the docked settings pane](settings.png)

Choose **Add missing amount**. The Q2 count increases to four and the
average remains $20. Open the $40 total to find five matches, four
contributors and the missing amount. Escape restores focus to the total.

![Dark theme with an additional order missing its amount](dark.png)

## Verification

- Chrome desktop, mobile touch emulation at 390 × 844, light and dark
  themes, 200% CSS zoom, RTL arrow navigation and total drill-through.
  The 665 px report showed all six numeric columns after closing settings.
  The narrow report scrolled horizontally within the grid.
- The hosted suite exercises the comparison and the original single-measure
  example in Chromium and WebKit. Screen-reader testing on physical
  devices remains separate from the automated accessible name and focus checks.
- A seeded cross-check compared 7,560 cells and margins and 258 detail
  pages across 60 reports against independent filtered reductions.
- Both 10,000-row scrolling fixtures mounted 17 rows in Chromium with
  zero missing viewport edges and zero offset drift in the correctness run.

## Profiling

```sh
pnpm --filter '@pretable/core...' build
node --expose-gc scripts/bench-local-pivot.mjs
pnpm bench:e2e -- apps/bench/tests/pivot.spec.ts --workers=1
```

Each model fixture checks every intersection and margin before the timed
20 rounds. Pass fixture names to isolate a workload. Dense reports have
200 rows and 25 column keys. Sparse reports have 10,000 rows with one
populated pair each and either 50 column keys or 25 for four measures.
Each build includes a detail request followed by a transaction that
invalidates the report. The maximum scheduled slice and p95 commit must
each stay within 8 ms. Heap samples include the whole JavaScript process.
The projection's own 32 MiB limit is enforced separately by the model.

During development on a busy M1 Max the arithmetic checks and commit
limits passed, while four of eight workloads exceeded the slice limit.
The slowest callback was 29.429 ms for two sparse measures, with no
observed garbage collection overlap. This run is diagnostic only.
