# Local pivot measurements

Recorded December 18, 2026 on Apple M1 Max, macOS 26.5 (25F71),
Node 24.20.0, pnpm 10.12.1 and Playwright 1.65.0. Run from the repository root
with the workspace dependencies built. Use an idle machine and one browser worker.

## Local model

```sh
pnpm --filter '@pretable/core...' build
node --expose-gc scripts/bench-local-pivot.mjs
```

The benchmark reads the built core package. Each of 20 rounds builds a sum
report, verifies its first cell and grand total, opens a 100-record page,
and commits a one-row update that invalidates the report and page. The sparse
case has 10,000 occupied pairs across 10,000 row labels and 50 columns.
The skewed case puts 99,901 of 100,000 records in one cell. The cancellation
case also starts and cancels five sparse builds after a scheduled slice in
each round, then verifies that the next successful build sees the latest update.

Elapsed time includes all rounds after model creation. Build latency includes
cooperative yields. Slice time measures wall time inside each scheduled callback,
including any overlapping garbage collection. The final slice includes publication.
Commit time measures the synchronous model transaction. Maximum slice and commit
p95 each have an 8 ms ceiling. Heap deltas compare the process before creating
each dataset with the process after disposal, with four event loop turns and
forced collections at both boundaries. They include runtime caches and do not
measure peak memory or replace the projection's 32 MiB allocation estimate.

Times are in milliseconds. Each run used a fresh Node process.

| Run | Workload     |  Elapsed | Build p95 | Slices | Max slice | Final slice p95 | Commit p95 | Heap delta (bytes) |
| --- | ------------ | -------: | --------: | -----: | --------: | --------------: | ---------: | -----------------: |
| 1   | Sparse       | 1185.428 |    69.869 |   3702 |     0.893 |           0.279 |      0.382 |            +307096 |
| 1   | Skewed       | 8024.249 |   447.174 |  22816 |     2.192 |           0.274 |      0.242 |            +120448 |
| 1   | Cancellation | 1567.159 |    81.994 |   4608 |     1.047 |           0.269 |      0.172 |             +60032 |
| 2   | Sparse       | 1178.631 |    75.846 |   3659 |     1.010 |           0.274 |      0.263 |            +312088 |
| 2   | Skewed       | 6650.691 |   344.175 |  20315 |     0.866 |           0.282 |      0.214 |            +113144 |
| 2   | Cancellation | 1476.262 |    80.521 |   4237 |     4.203 |           0.235 |      0.200 |             +69520 |

An initial development run recorded an 11.090 ms cancellation-workload
slice and failed the 8 ms gate. After adding GC observation and distributing
the skewed workload's small groups across all 50 columns, both consecutive
idle runs above passed the unchanged limits. No GC overlapped the slowest
slice in any of those six measurements. The initial outlier predates
instrumentation and its cause remains unknown.

## Browser scrolling

```sh
pnpm bench:e2e -- apps/bench/tests/pivot.spec.ts --workers=1
```

Chromium 158.0.8127.18, 1440 × 900, device scale factor 1. The idle median
was 16.70 ms, giving a 16.95 ms budget with the existing 0.25 ms quantization
allowance. After 30 warm-up frames, 120 diagonal scroll frames had a p95
of **16.80 ms**, zero missing viewport edges and zero offset drift.
The report mounted 19 rows including header and totals. Jumping to the
bottom right revealed R9999 × Q49 = 1, aligned with a column count of 200.

Only the dedicated single-worker command above calibrates and enforces
frame cadence. The full CI suite also uses one worker and checks scrolling
correctness without timing. A repeat against the existing local preview
returned the same timings. With each of `PRETABLE_BENCH_ADAPTER`,
`PRETABLE_BENCH_SCENARIO`, `PRETABLE_BENCH_SCALE`, `PRETABLE_BENCH_SCRIPT`
and `PRETABLE_BENCH_ROW_MODEL_GATE` set individually, Playwright skipped
the fixture. Both checks below passed with zero gaps and zero drift and
reported no timing metrics.

```sh
CI=1 pnpm bench:e2e -- --workers=1 --grep "scrolls a sparse"
pnpm bench:e2e -- apps/bench/tests/pivot.spec.ts --workers=2
```

## Website example

```sh
pnpm build
# After the final dialog spacing adjustment
pnpm --filter @pretable/ui build
pnpm --filter @pretable/app-website exec next build
pnpm --filter @pretable/app-website exec next start -p 3100 -H localhost
# In a second terminal
BASE_URL=http://localhost:3100 pnpm --filter @pretable/app-website exec playwright test e2e/pivot.spec.ts --workers=1
```

All six cases passed against the Next.js 16.4.5 production build in Chromium
and WebKit. Each browser checked the five fulfilled orders, zero and no-match
cells, weighted totals, keyboard focus, swapped axes, docked and resized
alignment, and a single open dialog when crossing into drawer mode.
The tests also checked the missing amount under average and count, stale
records, revocation, all 201 matches in three pages and restoration of the
800 px table scroll position. To simulate incoming changes while the modal
makes the page inert, the test dispatches host button events directly.

The existing docs and phone layout suites also passed all 24 cases after
isolating article styles from the dialog. The final pivot tests verify the
16 px spacing around the filter and alignment of the numeric header.

```sh
BASE_URL=http://localhost:3100 pnpm --filter @pretable/app-website exec playwright test e2e/docs.spec.ts e2e/docs-mobile-layout.spec.ts --workers=1
```

Screenshots from the production example show the [report](report.png),
[details with a missing amount](details.png) and [narrow drawer](drawer.png).
