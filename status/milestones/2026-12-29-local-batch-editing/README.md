# Local batch editing verification

[Design](../../../docs/superpowers/specs/2026-12-29-local-batch-editing-design.md) · [Plan](../../../docs/superpowers/plans/2026-12-29-local-batch-editing.md) · [Editing guide](../../../apps/website/content/docs/grid/editing.mdx)

## Orders walkthrough

1. Start a batch on the five Pending orders. Set 0002 to Ready, 0003 to $55 and 0005 to High priority.
2. Review all three changes. The two totals should still be $160. Verify the original $20 on 0003 and the proposed $55. Close review and reopen the amount editor. Escape should restore the $55 draft.
3. Save once. Four Pending orders should remain. Matching should be $175 and All should be $195. Undo should restore all five orders and both $160 totals. Redo should restore the saved report.
4. Start another batch. Hide one edit using a filter and try to save. Verify the review names the hidden change before committing anything. Return to editing and discard. The previous Undo entry should still work.

## Reproduce the checks

```sh
pnpm --filter '@pretable/react...' build
pnpm --filter @pretable-internal/row-model test history --execArgv=--expose-gc
pnpm --filter @pretable/react test batch-session batch-editing
pnpm --filter @pretable/app-website test batch-editing
pnpm exec playwright install chromium
node scripts/bench-batch-editing.mjs
```

Use Node 24 and the repository's pinned pnpm version. The benchmark starts a fresh process per owner, report and size. It exercises flat and two-level grouped reports at 10,002, 100,000 and 1,000,000 records. Each report filters on Pending and maintains both summary scopes. The first change moves a record out of Pending. The remaining changes raise amounts in different groups.

Each process warms up on a separate 1,024-row report. It measures 1, 8 and 16 edits, a seventeenth attempted edit, failure on the last field, cancellation with a pending validator, Save, Undo, Redo and repeated discard. Each command gets its own event loop turn. Thread CPU includes work through microtask completion and the synchronous atomic swap. Both the per-command 95th percentile and the slowest turn must stay within 8 ms. Wall time is recorded separately. The optional `--correctness-only` flag reduces sample counts and skips the timing assertion.

The model owner updates the report inside the measured write. The application owner exchanges immutable pages and checks every target version. Only host array materialization is timed separately. The grid's synchronous publication is measured as its own turn. Save adds its matching publication and acknowledgement CPU, and each Undo and Redo adds its own publication CPU, before computing command percentiles. The immutable array comparison scans references in input order. For up to 16 same-ID replacements the grid derives only changed rows. Structural changes use the normal full replacement. The probe checks the published rows and both totals after every write. It also checks weak references to discarded sessions and entries after forced garbage collection.

The mounted Chromium test measures Save through the first animation frame with the expected body and both totals. It includes a 20 ms validator wait and adds a second 20 ms wait for application-owned rows. These observations describe the user-visible delay separately from command CPU.

## Mixed membership and order

In the initial local run, Undo of 16 edits peaked at 13.427 ms on a nested million-row model. A single exit or entry made the row model remove and reinsert all 16 leaf records. With unchanged group paths and sort keys, scalar history replacements now update leaf order only for membership transitions. The regression test in `grouped-paste.test.ts` compares the visible report, group counts, both totals and change journal to a rebuilt model. It reduced copied order nodes on Save from 188 to at most one.

The headless probe collects construction garbage before warming command paths. The first write on the measured report counts and all slow samples remain in the results. After the change the same nested million-row case peaked at 1.668 ms for Save, 1.044 ms for Undo and 1.227 ms for Redo. Five discarded sessions released their entries. These are local Node 24 observations.

The first probe included grid publication in host delay. After separating the two, a 100,000-row grouped application report took up to 33.262 ms to publish. This failed the 8 ms gate and led to the sparse publication path. After the change, the same 100,000-row grouped run measured a 3.852 ms maximum publication turn and 4.187 ms maximum command p95 including publication. Across all eight local cases at 10,002 and 100,000 rows, the highest command p95 was 6.159 ms and the longest uninterrupted turn took 5.789 ms. The first isolated runner found slow million-row array comparisons even though the same test passed locally. On arrays of scattered objects, using `Object.is` to compare row references avoided reading the underlying objects. The next runner measured most commands at 3–5 ms but still saw a first publication of 8.989 ms. A V8 trace showed deoptimization and recompilation inside the replacement loop. Moving comparison into a small independent loop retained every identity check. Seven additional tests cover short, odd and even lengths, adjacent changes and the final positions. The local million-row flat application case then reached 3.874 ms command p95 and 3.751 ms maximum publication CPU. Host array preparation took up to 22.75 ms of wall time. On the isolated runner the flat case passed, but the grouped application case still had occasional publication spikes. A local allocation probe showed the simulated host used 31.5 MB of heap to flatten its million-record pages into an 8 MB array. Concatenating the same dense pages used 8 MB and preserved every row reference and position. The fixture now uses that single allocation. It still passes a fresh full array after every write, measures every grid publication and checks both summary scopes. The model owner avoids scanning an array and is preferable for large reports. Use the isolated validation job for the full matrix.

## Publication profiling

The reduced host allocation alone did not resolve every outlier. A separate [CPU profile](https://github.com/cacheplane/pretable/actions/runs/52707816111) split the slow grouped publication into a 2.61 ms identity scan and 11.83 ms updating the report. Most samples in the latter were in private field and method initialization on `PersistentMeasuredGroupTree`. The ES2018 build emits weak collections for those fields. Initial ingestion created new persistent versions of the same small set of groups for each source record.

Grids initialized with immutable batch rows now build built-in groups in a private draft and seal them once. In a 256-row report with 12 groups, ordering took fewer than 48 comparisons, down from 1,424. Scalar summary acquisition also uses private accumulators and replays changed IDs without restarting. A regression test requires totals to appear while the host updates one row every two slices. Custom aggregates retain their original callback order. The timing fixture passes the same internal ownership option as the React grid.

## Mounted grid

Ten local Chromium samples per owner reached the first correct frame in 32.8–34.0 ms on the explicit model and 66.7–99.7 ms on application rows. Measured validation accounted for 20.4–21.6 ms and the rows host waited another 21.1–21.9 ms. The fixture uses 10,002 records, a single changed amount and both summary scopes.

A pinned numeric column's neighbor retained its original alignment after staging a value. Tab moved to the next eligible cell, and Review focused the panel heading. The browser pass checked a right-to-left grid with the dark theme, 200% and 400% tab zoom and forced colors. At extreme zoom the actions follow review in the page flow so the focused change stays readable. The selected draft uses the system highlight text color in forced colors.

In desktop Chrome the Orders walkthrough preserved both saved totals before Save, Undo and Redo restored their expected reports, and the hidden change required explicit confirmation. Simulating an update displayed $32 alongside the original $20 and proposed $55. Review again adopted the new baseline. Discard kept the other writer's change. The panel stacked below the grid in touch emulation at 390 and 320 CSS pixels. Physical touch devices, a native IME and screen readers still need hands-on testing.

Firefox exposed a layout loop during invalid input. A fractional line box let the error text extend 0.1 pixels past the stretched cell. Row measurement rounded up repeatedly. Using the font's normal line height kept the row at 42 pixels. The browser regression checks the row settles across successive frames.
