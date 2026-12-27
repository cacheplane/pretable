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
| 100,000        |         206.3 ms |        54.2 ms |     260.5 ms |             2.9 ms |             16.7 ms |
| 1,000,000      |         204.6 ms |       297.2 ms |     501.8 ms |             0.1 ms |             13.4 ms |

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

Before the grant handoff check was added, the four fixtures passed the correctness assertions. Each exercised 15 scenarios, 43 commands and 26 superseded transitions. There were zero denied or duplicate display reads. Timing varied with local load. In a Chromium trace before the optimizations, 232 of 249 measured intervals above 8 ms overlapped garbage collection. The model now accumulates scalar summaries without a second map of records, builds slot chunks incrementally and reuses compatible records on grouped filter changes. In the grouped million-cell fixture the largest sampled heap dropped from 419,258,184 bytes after the slot change to 246,033,436 bytes with grouped reuse. A local 77.96 ms interruption still exceeded the budget. Only the isolated run decides the performance gate.

## Isolated runner results

[Chromium 160.0.8195.19 on GitHub Actions](https://github.com/cacheplane/pretable/actions/runs/52176758037/attempts/2) passed the 8 ms command and full-slice limits on all four fixtures. The validation branch differed from feature commit `7e1ab22b` only by the read-only workflow. Each fixture exercised 15 scenarios, including 44 commands and 26 supersessions. No unauthorized or duplicate display reads, stale commits or retained superseded snapshots were detected.

| Eligible cells and layout | Command p95 (ms) | Longest slice (ms) | Dense elapsed (ms) | Longest scenario (ms) | Sampled peak (bytes) | Retained growth (bytes) |
| ------------------------- | ---------------: | -----------------: | -----------------: | --------------------: | -------------------: | ----------------------: |
| 100k flat                 |            2.045 |              3.725 |                 34 |                    97 |           53,050,444 |                  34,248 |
| 100k grouped              |            2.765 |              4.245 |                 55 |                   106 |           57,061,204 |                  25,948 |
| 1m flat                   |            2.045 |              5.865 |                356 |                   919 |          174,779,444 |                  21,320 |
| 1m grouped                |            3.475 |              4.565 |                596 |                  1122 |          206,404,068 |                  37,728 |

Elapsed time includes scheduler waits through publication. The longest scenario can include multiple cancellations. The browser benchmark drives the model directly and excludes React rendering, debounce and paint. The separate React measurements above include the input delay.

## Timing variability and fixes

- The [first correctness run](https://github.com/cacheplane/pretable/actions/runs/52173672827) tried to rebind readers while the preceding Clear was still pending. The benchmark now checks that text, results and readers stay withheld, waits for publication and measures the extra bind.
- The [next run](https://github.com/cacheplane/pretable/actions/runs/52174130347) passed correctness but the grouped million-cell fixture took 23.41 ms on its first command. The model now builds opted-in groups with built-in aggregates in a draft and shares unfiltered scalar summaries. The [next measurement](https://github.com/cacheplane/pretable/actions/runs/52175521262) passed grouped timing. The million-cell flat case still had 16 over-budget slices, all coinciding with heap drops.
- Quick Filter now packs visible ID lookups into shared buckets during rebuilds. The million-cell flat peak fell from 190,913,676 bytes to 174,779,444 bytes on the passing run. At most eight levels precede a terminal bucket. Distinct IDs with identical 32-bit hashes share a linear lookup within that bucket.
- The [first attempt on the final code](https://github.com/cacheplane/pretable/actions/runs/52176758037/attempts/1) passed all correctness assertions and three timing fixtures. The flat million-cell case recorded 8.42 ms during dense matching and 15.80 ms during grant replacement, both with heap drops. Its formatted query took 18.07 ms without a heap drop. The cause of that single pause is unconfirmed. The complete rerun on a fresh runner used the same commit, workload, browser and thresholds. Timing can vary with runtime pauses and scheduling.
