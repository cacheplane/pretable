# Find validation

[Design](../../../docs/superpowers/specs/2026-12-27-find-design.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-27-find.md) · [Find guide](https://pretable.ai/docs/grid/find)

## Matching and authorization

The focused tests compare ordinal lookups and original-text spans against an eager reference across reordered rows and columns. The scanner keeps cumulative counts in at most 4,096 blocks. A million dense matches therefore need at most 4,096 counts, with at most 245 cells to revisit for an ordinal lookup.

Only complete, local tables with an explicit grant expose Find. The session tests exercise withdrawal of access during rendering, replacement readers without a new revision, provider exceptions and stale work after unmount. Checkbox controls contribute no results. Unsupported grids do no search work. A private custom renderer needs an explicit safe text provider.

Run `pnpm --filter @pretable/react test find- --maxWorkers=2` to check the matcher, scanner, session and surface. `pnpm consumer:check` checks the packed types. `pnpm react:compat` hydrates the packed grid, searches for Ada, closes Find and opens Excel review with React 18.0.0, 18.3.1 and 19.2.8.

## Navigation and layout

A local Playwright fixture mounted the production React bundle with the default theme, 500 rows, 30 columns, pinned first and last columns, a grouped header, and a wrapped three-line value every ninth row. The three matches were at zero-based positions (2, 0), (427, 25) and (498, 29). The middle match began outside both mounted axes. The test checked the cell's bounds and hit-tested its center, navigated in both directions through wrap and verified DOM focus after Escape.

Chromium, Firefox and WebKit passed the desktop and touch runs. The matrix included RTL with aligned totals, a grouped grid with the Columns panel open, a 260 px host, 200% CSS zoom, dark appearance, composition events, removal of a visited row, collapsing column groups, revocation, controlled focus, an active draft and 44 px touch targets. Composition and touch were simulated. Automated live-region checks cover content, coalescing, cancellation and silence after Clear. Manual listening in VoiceOver with Safari and NVDA with Firefox remains unverified.

### Scrolling compared with 0.29.0

Baseline `0b7cb596` and the updated build used the same 960 px window with 12 px page margins and a 460 px host. The mixed grid has both total scopes, a group panel, two pinned columns, a tool rail and selection statistics.

| Grid  | Baseline  | Disabled  | Closed    |
| ----- | --------- | --------- | --------- |
| Bare  | 936 × 460 | 936 × 460 | 936 × 408 |
| Mixed | 900 × 216 | 900 × 216 | 900 × 164 |

In all three engines, the closed dock reserved 52 px. The data extent stayed at 24,052 px with 501 ARIA rows, including the header. The visible anchor row and its pixel offset matched at scroll positions 0, 170, 6,500, 2,850, 300 and back to 0. Every sampled window covered the viewport with contiguous rows.

## Orders walkthrough

On the production build, Chrome found three Amount cells for `$20`. Shift+Enter wrapped from the first to the last and Enter wrapped back. At 2 of 3 the status read “2 of 3, Amount, row 3”. Escape returned keyboard focus to Amount in order 0003. The five selected cells, four numbers, $160 sum, $40 average and $160 Matching rows total stayed unchanged. On the phone layout, Next retained button focus and Clear returned focus to the empty field without an announcement.

The production website suite uses `BASE_URL=http://127.0.0.1:3417 pnpm --filter @pretable/app-website exec playwright test e2e/find.spec.ts --workers=1` against a running production build. The additional Firefox run uses Desktop Firefox with the same test directory and base URL.

[Desktop](orders.png) · [Phone](phone.png) · [Dark appearance](dark.png) · [Forced colors](forced.png) · [RTL](rtl.png)

## Performance protocol

Build the dependencies with `pnpm --filter '@pretable/react...' build`, install Playwright Chromium and run `node scripts/bench-find.mjs`. The default gate requires command p95, launch p95, step command p95 and the longest processing slice to stay within 8 ms. The optional `--correctness-only` mode checks results and records timings without enforcing machine-dependent limits.

Each workload runs 20 commands including replacement of debounced queries. Workloads with multiple matches then take 24 forward and reverse steps through the wrap boundary. First hit and count times include the final query's 120 ms debounce. Step latency ends at publication. The paint probe builds marks in a synthetic 20 × 10 DOM viewport and reports the two-frame wait separately. The retained heap estimate compares forced-GC snapshots before the commands and after the announcement while the session is still open, before DOM paint. Timing of a synchronous application reader includes its entire execution. An individual reader cannot be interrupted.

### Isolated runner results

The [initial run](https://github.com/cacheplane/pretable/actions/runs/52064336299) measured a 10.055 ms maximum slice on the first 100k miss. Fresh browser processes showed that constructing the first number formatter could itself exceed 8 ms. Find now reuses the counter’s resolved locale, keeping the original display locale for calendar changes. The [rerun](https://github.com/cacheplane/pretable/actions/runs/52065180508/job/160987037721) on Chromium 160.0.8195.19 passed all 12 workloads and all three pivot checks. Both used the same benchmark and thresholds. The validation revision differs from feature commit 08965742 only by the isolated runner workflow.

Times are milliseconds. A dash indicates no hit or no step. Each row also made 200 paint reads. Denied reads, out-of-order reads and stale publications were zero throughout. Both revision workloads interrupted the superseded job after one read.

| Workload      | Command p95 | Worst slice |   First |    Count | Step p95 | Paint | Frame wait | Heap Δ, bytes | Scan reads | Step reads |
| ------------- | ----------: | ----------: | ------: | -------: | -------: | ----: | ---------: | ------------: | ---------: | ---------: |
| 100k-miss     |       0.025 |       2.275 |       — |  175.430 |        — | 0.555 |      8.075 |        152772 |     100000 |          0 |
| 100k-last     |       0.020 |       2.115 | 173.145 |  173.170 |        — | 0.675 |     13.425 |         51864 |     100000 |          0 |
| 100k-all      |       0.020 |       2.010 | 120.345 |  173.665 |    0.035 | 0.725 |     14.920 |         73240 |     100000 |        450 |
| 100k-long     |       0.020 |       2.250 | 120.370 |  350.670 |    0.090 | 1.640 |     21.775 |         64876 |     100000 |        450 |
| 100k-format   |       0.010 |       2.010 | 120.535 |  249.700 |    0.060 | 0.800 |      7.265 |        100112 |     100000 |        426 |
| 100k-revision |       0.015 |       2.015 | 120.410 |  176.655 |    0.035 | 0.710 |      4.855 |         79600 |     100000 |        510 |
| 1m-miss       |       0.010 |       2.290 |       — |  656.005 |        — | 0.340 |     12.095 |         68616 |    1000000 |          0 |
| 1m-last       |       0.020 |       3.055 | 664.240 |  664.260 |        — | 0.455 |     17.875 |         66792 |    1000000 |          0 |
| 1m-all        |       0.010 |       2.420 | 120.395 |  689.380 |    0.150 | 0.750 |     10.780 |         68020 |    1000000 |       2790 |
| 1m-long       |       0.025 |       2.345 | 120.385 | 2451.560 |    0.490 | 2.135 |     25.275 |         68212 |    1000000 |       2790 |
| 1m-format     |       0.015 |       2.595 | 120.395 | 1472.850 |    0.235 | 0.945 |     14.290 |         78812 |    1000000 |       2766 |
| 1m-revision   |       0.015 |       2.025 | 120.385 |  667.790 |    0.115 | 0.790 |     12.655 |         58728 |    1000000 |       2850 |
