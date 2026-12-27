# Quick Filter validation

[Design](../../../docs/superpowers/specs/2026-12-27-quick-filter-design.md) · [Implementation plan](../../../docs/superpowers/plans/2026-12-27-quick-filter.md) · [Hosted example](https://pretable.ai/docs/grid/quick-filter)

## Orders and interactions

In Chrome the unfiltered grid had five orders. Typing `Q2` left four, including the blank amount. Enter on `Q2 $20` showed 0002–0004 with $60 matching and $160 all input. Find visited the second $20 and Escape focused that cell. Shift+Down selected two amounts. Adding Quarter contains Q1 left zero matches, an empty matching aggregate and $160 overall. Clearing Quick Filter returned focus to its field and left only order 0001 at $100. Clearing Quarter restored all five orders. The console had no warnings or errors on the rebuilt guide.

The site tests exercise the visible totals, filtered Find results, keyboard behavior, column filters, empty state and layout. A separate rendered test supplies a real zero alongside a blank, which the five-order fixture does not contain. It checks that only the zero matches `$0` and that the matching sum displays $0.

- Chromium and WebKit passed the five Quick Filter and six existing Find tests each. Firefox passed all five Quick Filter tests with the same Playwright suite.
- Visual review covered desktop, intermediate and 320 px pages, both tools open, forced colors, dark appearance, RTL, no results and excessive input. An RTL test checks actual text positions and clearance between the Quarter label and its filter button.
- The local browser fixture used 500 rows and 30 columns, pinned edges, wrapping and matches at (2, 0), (427, 25) and (498, 29). In Chromium, Firefox and WebKit the viewport stayed mounted across updates. Find revealed the offscreen center match. The runs included a tool panel, 200% CSS zoom, collapsed groups, folded columns, access replacement and simulated touch with 44 px Clear targets.
- In Chromium a failing reader followed by a delayed retry preserved the authorized prior result and then applied the corrected result. This passed at compact, default and spacious densities in each of the Pretable, Material and Excel themes.
- Against the 0.30.0 baseline at `0acb54ca`, all 48 comparison points matched for viewport dimensions, scroll offsets and mounted row and cell counts. Each of the three browsers exercised disabled and Find-only grids, LTR and RTL, at the start, middle, end and back at the start.

The focused tests include composition, settled status text, disposal, reader revocation, denied dependencies, held and rejected queries, supersession, sparse selection, paste completion, history, Pivot exclusion, CSV and Excel delivery. Touch and composition were simulated. Physical touch devices and manual listening with VoiceOver/Safari and NVDA/Firefox remain unverified.

## Local React example measurements

One local Chromium run used the production React bundle with ten eligible text columns and a separate amount column. One row matched in the final text column. Both summary scopes were requested. An input event started the clock. A DOM observer waited for the correct count, matching row and filtered amount. The field retained focus and both totals were correct. The update interval includes model work and React rendering. The frame callbacks approximate display opportunities. These elapsed measurements are informational.

| Eligible cells | Input to request | Request to DOM | Input to DOM | DOM to first frame | Next frame interval |
| -------------- | ---------------: | -------------: | -----------: | -----------------: | ------------------: |
| 100,000        |         204.6 ms |        46.8 ms |     251.4 ms |             2.9 ms |             16.8 ms |
| 1,000,000      |         205.4 ms |       283.9 ms |     489.3 ms |            12.1 ms |             16.7 ms |

## Reproducing the benchmark

Build from the revision under test before each local or hosted run. The runner imports the compiled core package, including its bundled row model. Use the repository's pinned Node and pnpm versions and Playwright Chromium.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm --filter '@pretable/react...' build
node scripts/bench-quick-filter.mjs --correctness-only
```

For the isolated runner, use the same setup and omit `--correctness-only`. Both the p95 command and the longest complete processing slice must stay within 8 ms. The report includes heap samples at command and continuation boundaries. These samples measure JavaScript heap use at those points, so peaks between samples and browser process memory are outside this measurement. Retained growth is measured after collection across three equivalent dense reports, each following repeated cancellations.

## Local diagnosis

The four fixtures passed the correctness assertions. Each exercised 15 scenarios, 43 commands and 26 superseded transitions. There were zero denied or duplicate display reads. Timing varied with local load. In a Chromium trace before the optimizations, 232 of 249 measured intervals above 8 ms overlapped garbage collection. The model now accumulates scalar summaries without a second map of records, builds slot chunks incrementally and reuses compatible records on grouped filter changes. In the grouped million-cell fixture the largest sampled heap dropped from 419,258,184 bytes after the slot change to 246,033,436 bytes with grouped reuse. A local 77.96 ms interruption still exceeded the budget. Only the isolated run decides the performance gate.
