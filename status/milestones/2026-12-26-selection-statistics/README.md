# Selection statistics validation

[Design](../../../docs/superpowers/specs/2026-12-26-selection-statistics-design.md) · [Selection guide](https://pretable.ai/docs/grid/selection#selection-statistics)

## Correctness

The calculation suite compares inclusive ranges with an independent cell union for 200 seeded inputs. A denied column or missing reader anywhere in the selection blocks reads across the whole selection. Tests cover grouped data ranks, blanks, repeated values, compensated sums, mixed columns, non-finite inputs and overflow.

The surface tests exercise committed selections, rejected updates, independent grants on shared models, access changes and unmount between slices, delayed announcements and hydration. A two-cell paste takes the sum from 30 to 42. Undo restores 30 and redo restores 42.

## Layout

Chromium 160.0.8195.19, WebKit 27.2 and Firefox 162.0 passed the layout matrix using the built React package. The cases include 200% CSS zoom, RTL, dark appearance, narrow and short hosts, and a fixed horizontal strip. The local matrix renders 500 rows using the default theme. The selected amounts are 100, 20, 20, 20 and a blank. At a scroll offset of 1,300 px, reducing the selection to three 20s leaves both the viewport height and scroll offset unchanged. Repeatedly toggling the option with a focused bare grid preserves the viewport node, focus and scroll offset.

With statistics disabled, the viewport dimensions, scroll extent, mounted row count and ARIA row count match the 0.28.0 baseline at `8e6561a2`. For a 960 px browser window with 12 px body margins, the 460 px bare viewport measures 936 × 460. With both summary scopes, group panel, pinned columns and tool rail the viewport measures 900 × 264. Both have 501 ARIA rows including the header.

Manual listening with VoiceOver and Safari or NVDA and Firefox remains unverified. Automated checks cover the live region content, timing, cancellation and focus behavior.

## Interactive example

The Orders example uses real selections and raw amounts. Its presets omit the design companion’s simulated pending state. Five local orders normally finish before the 150 ms threshold. The delayed “Calculating…” state is covered with a controlled clock and a rebuilding model in the surface tests.

With long translated labels and an unusually wide amount, WebKit originally focused the overflow area without scrolling on Right Arrow. After explicit handling, Chromium, WebKit and Firefox all moved 40 CSS pixels on the same keystroke. Unit tests cover both text directions and preserve modified keys.

## Visual and browser review

[Desktop](orders.png) · [Phone](phone.png) · [Dark grid](dark.png) · [RTL](rtl.png)

All five interactive cases passed on the production build in Chromium, WebKit and Firefox. Chrome smoke testing extended the selection with Shift+Down, checked focus on order 0004, cleared with Escape, and dragged in reverse. Three $20 amounts produced a $60 subtotal and a $160 Matching rows total. On a narrow screen, choosing zero instead of a blank changed the average from $40 to $32. Restricted access removed both counts and all four measures.

Inspecting the dark grid on a light page revealed that a translucent tint let the page background through the strip. The corrected tint mixes the theme’s focus color with the grid surface. The toolbar uses the surrounding documentation colors. Narrow screens keep the picker aligned to the end of the grid.

## Isolated Chromium measurements

[GitHub Actions run 52025085542](https://github.com/cacheplane/pretable/actions/runs/52025085542) used Chromium 160.0.8195.19 on Ubuntu. The validation branch added only the runner workflow to feature commit `d6e45cd3`. Reproduce with `node scripts/bench-selection-statistics.mjs` after building the package dependencies and installing Playwright Chromium.

Each row measures a burst of 20 requests with one final answer. The revision case adds a replacement. Command p95 measures synchronous calculator launch and cancellation. The longest slice includes scheduler checks, preparation, reads and requeueing. Both have an 8 ms limit. Active time sums these turns. Elapsed time includes waiting and, for the revision test, replacing a record. These measurements exclude React authorization and rendering, input dispatch, layout and paint. Heap figures are sampled post-GC deltas in bytes from a separate replay, including the first, middle, final and settled turns. They estimate retained memory and do not capture every transient allocation.

| Workload                 | Command p95 (ms) | Longest slice (ms) | Active (ms) | Elapsed (ms) | Final reads | Cancelled reads | Peak heap delta | Settled delta |
| ------------------------ | ---------------: | -----------------: | ----------: | -----------: | ----------: | --------------: | --------------: | ------------: |
| 100,000 amounts          |            0.035 |              2.445 |      94.915 |       98.070 |     100,000 |               0 |          62,652 |        15,876 |
| 1 million amounts        |            0.050 |              5.980 |   1,317.995 |    1,328.465 |   1,000,000 |               0 |          78,412 |        73,544 |
| 10,000 rows × 64 columns |            0.030 |              2.160 |     106.055 |      107.145 |     320,000 |               0 |          75,264 |        75,264 |
| 1,000 overlapping ranges |            0.015 |              2.400 |      95.565 |       96.720 |     100,000 |               0 |         108,624 |        74,776 |
| Denied                   |            0.035 |              0.180 |       0.180 |        0.420 |           0 |               0 |          71,580 |        71,580 |
| Drag reversal            |            0.080 |              2.245 |      74.460 |      137.140 |      50,000 |          40,417 |          16,940 |        16,924 |
| Revision change          |            0.040 |              2.190 |      93.395 |       96.945 |     100,000 |             763 |          88,280 |        88,264 |

Cancelled reads occurred before supersession. There were no stale publications or text accessor calls. The mixed case counted 640,000 cells and 256,000 numbers. Both grouped and flat pivot scrolling passed 120-frame checks at 16.8 ms p95 against a measured 16.7 ms refresh interval and 16.95 ms frame budget. Both recorded zero gaps, zero drift and 17 mounted rows.

## Local verification

The new tests passed alongside selection, windowing, summaries and clipboard regressions. The existing range selection, summary, pivot and Excel browser suites passed all 34 cases in Chromium and WebKit. The production build, API report, public types, packed consumers and React 18 and 19 compatibility checks passed. One of the 726 website tests reached its 30-second timeout during concurrent work. The unchanged ScaleGrid test passed separately in 19.38 seconds.
