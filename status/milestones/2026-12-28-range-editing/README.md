# Range editing validation

The first release accepts **2–16 cells** in one eligible column of a complete local grid. The 1 MiB history working limit can reject a smaller selection. Oversized edits refuse before validation and never write a prefix. The general 10,000-target limit for paste is unchanged.

## Browser measurements

Run from the repository root on an idle machine with Node 24 and the pinned pnpm and Playwright versions.

```sh
pnpm install --frozen-lockfile
pnpm --filter '@pretable/react...' build
pnpm exec playwright install chromium
node scripts/bench-range-editing.mjs
```

Use `--correctness-only` for a short diagnostic. The full command checks p95 and every measured processing turn against **8 ms**. It records the first attempt separately, warms each scenario 20 times and measures the next 60. The command fixture measures discovery and review, validation, policy, history, synchronous confirmation and model publication, including `setRows` for the application store. The mounted React example measures frame latency separately. Awaiting a browser frame and waiting for an external validator count toward that latency.

The [first isolated run](https://github.com/cacheplane/pretable/actions/runs/52229346559) showed grouped overruns starting at 32 cells and an expensive full row replacement even at 16 cells. Batching filtered exits reduced repeated group rebuilding. For aligned immutable row replacements, comparing incoming IDs with the committed slots avoids building a duplicate set and looking up every row by ID. A mismatch falls back to full ID checks. We reduced the range ceiling to 16.

[Isolated rerun](https://github.com/cacheplane/pretable/actions/runs/52229972425) on Ubuntu with Chromium 160.0.8195.19, validation revision `488b9a27`. Each fixture starts with 10,002 records, two summary scopes, a Pending filter and either no groups or 12 expanded groups. Grouped edits cross a group boundary. Times in milliseconds. The first two columns measure the 16-cell case. Maxima cover all successful sizes, including 3 and 8 cells.

| Store and layout     | Review p95 | Apply p95 | Longest warm turn | Longest cold turn |
| -------------------- | ---------: | --------: | ----------------: | ----------------: |
| Model, flat          |       0.05 |      0.37 |              1.07 |              3.40 |
| Model, grouped       |       0.09 |      0.71 |              6.26 |              7.12 |
| Application, flat    |       0.06 |      1.05 |              1.78 |              5.16 |
| Application, grouped |       0.07 |      2.78 |              4.14 |              7.31 |

There were zero measured overruns. Attempts at 17, 32, 50, 100, 1,000 and 10,000 cells returned a limit refusal. The harness also checks locked cells, invalidation during authorization, cancellation during an unresolved validator, exact reviewed IDs, boundary records, undo, group aggregates and both summary values. After three additional batches of 20 cancellations per fixture, post-GC heap ended below its starting reading in all four cases. These are browser samples, not a bound on application memory.

Across 20 mounted five-order edits, p95 from Apply to the first animation frame with correct counts, totals and successor focus was 16.9 ms. With an asynchronous validator it was 33.5 ms, including 20.2 ms p95 waiting on validation. Browser scheduling and host callback costs vary. Later React replay bookkeeping is covered by separate delayed-publication tests.

## Interaction checks

- The guide exercises Pending → Ready, cancellation, focus on order 0005, keyboard Undo and Redo, selection restoration, a locked order and Reset. Matching revenue moves from $160 to $100 while all rows remain at $160.
- Check the guide with `BASE_URL=http://127.0.0.1:3393 pnpm --filter @pretable/app-website exec playwright test 'e2e/range-editing.spec.ts' --workers=1` against a running production build.
- Visual checks cover desktop and narrow layouts down to 320 CSS pixels, a reduced viewport, dark theme, RTL, simulated touch and contrast settings. Chromium, Firefox and WebKit exercised dialog placement and keyboard focus. The React suite exercises composition events.
- On 2026-12-28 the [published example](https://pretable.ai/docs/grid/editing#apply-to-selection) passed at 200% and 400% browser zoom in an isolated Chromium profile. The starting viewport was 1,440 × 913 CSS pixels. At 200% it measured 720 × 456. At 400% it measured 360 × 228. The dialog fit horizontally at both sizes. At 400%, Tab scrolled the dialog vertically to reveal Cancel and Apply. Enter applied Ready and moved focus to order 0005. Keyboard Undo restored both $160 totals and the three selected cells.
- Physical touch, native IME and screen reader announcements in VoiceOver with Safari and NVDA with Firefox remain manual checks.
