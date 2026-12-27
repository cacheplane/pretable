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
