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

### Isolated measurements

[GitHub Actions run 51819056280](https://github.com/cacheplane/pretable/actions/runs/51819056280)
tested the source from `861e6fbd` with a workflow-only addition, using
Node 24.19.0 and separate Ubuntu runners for sparse, dense, lifecycle and
Chromium checks. All eight workloads passed the original limits. Heap
deltas compare the process before creation with the same process after
disposal and forced collection. Negative deltas include reclaimed memory
from previous work.

| Workload     | Build p95 (ms) | Max slice (ms) | Commit p95 (ms) | Heap delta (bytes) |
| ------------ | -------------: | -------------: | --------------: | -----------------: |
| sparse       |        131.093 |          2.475 |           0.420 |             393256 |
| sparse-2     |        140.749 |          1.529 |           0.236 |              37856 |
| sparse-4     |        123.274 |          2.442 |           0.167 |              73992 |
| dense        |         40.337 |          0.455 |           0.315 |          -16108064 |
| dense-2      |         32.516 |          0.709 |           0.137 |          -16783120 |
| dense-4      |         43.835 |          0.489 |           0.144 |              62440 |
| skewed       |        199.137 |          0.532 |           0.326 |             385472 |
| cancellation |         68.262 |          1.178 |           0.150 |              58192 |

Chromium 160 measured a 16.70 ms idle cadence and a 16.95 ms frame
budget. Across 120 measured frames per report, p95 was 16.70 ms for the
single measure and 16.80 ms for four measures. Both kept 17 mounted rows
with zero gaps and zero drift.
