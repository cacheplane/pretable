# Local history verification

## Pre-merge confirmation · December 19

At 05:30 Pacific, the unchanged probes on `100d877b` passed the 8 ms wall
p95 limit. Each fresh process ran 20 warmups followed by 60 measured
256-cell pastes on Node 24.20.0.

|      Rows | Layout  | History p95 ms | Thread CPU p95 ms | Ordinary p95 ms |
| --------: | ------- | -------------: | ----------------: | --------------: |
| 1,000,000 | Flat    |          1.686 |             1.693 |           3.253 |
|    10,000 | Grouped |          4.014 |             3.996 |           3.609 |
| 1,000,000 | Grouped |          3.018 |             3.021 |           7.033 |

All three cases recorded 60 revisions and zero evictions. Each operation
evaluated 256 rows and copied zero order nodes. The four browser gate
fixtures (20k and 100k rows, flat and grouped) passed with seed 505.
Across fixtures, commit p95 reached 5.3 ms, the longest rebuild slice
was 4.5 ms, and frame p95 reached 16.8 ms against a measured 16.95 ms
budget. No long tasks, scroll drift or visible-row drift were observed.
All 18 focused history, manual-window and eviction browser cases passed.

These measurements precede the merge with the pivot release and the
subsequent edit and paste validation fixes. The history timing interval
starts after capture and validation.

## Quiet-host grouped paste rerun · December 18

Both grouped 256-cell cases passed the unchanged **8 ms history commit wall
p95** gate on `69323263` at 06:00 Pacific. The commands under Reproduction
below ran sequentially in fresh processes after the row-model build settled,
with Node 24.20.0 and pnpm 10.12.1. Each case used 32 groups, 20 warmups and
60 measured history gestures. This measures headless submission through
confirmation. Clipboard I/O, React, capture and validation are outside the gate.

|      Rows | Wall p95 ms | Thread CPU p95 ms | Capture p95 ms | Validation p95 ms | Ordinary wall p95 ms |  Model heap B | Group nodes copied |
| --------: | ----------: | ----------------: | -------------: | ----------------: | -------------------: | ------------: | -----------------: |
|    10,000 |     2.14333 |             2.132 |        0.10783 |           0.00746 |                4.013 |    21,108,640 |                172 |
| 1,000,000 |     2.55367 |             2.564 |        0.11917 |           0.00654 |              2.73292 | 2,074,166,856 |                170 |

All probe assertions passed. Both sizes changed 256 fields per paste and
recorded 60 revisions for 60 measured commits. Per operation they evaluated
256 rows and copied zero order nodes. Separate instrumentation counted 1,536
indexed source reads with history and 512 for an ordinary transaction.
After 80 gestures each retained an estimated 5,172,640 bytes with zero
evictions. Pending reservations peaked at 116,450 bytes with no lease left
pending. The 8 MiB retained, 1 MiB pending and 100-command bounds held.

The Mac had 10 cores and 32 GiB RAM. Sampled one-minute load and CPU idle
were 4.18–4.31 and 67–73% initially, 4.36–4.49 and 65–75% after the build,
and 4.73–4.89 and 60–74% between probes. System-wide free memory reported by
`memory_pressure -Q` was 44% before both probes and 42% afterward. Swap-in
and swap-out counters were stable. This pass applies to these two runs.
The earlier high-load measurements below remain relevant.

## Grouped paste profile and optimization · December 15

The original December 12 results below describe the initial implementation.
This follow-up compares `430051c9` with the optimized local model. Both use
the same 256 score updates across 32 groups. Each isolated process runs
20 warmups and 60 timed batches per path. Commit p95 covers submission
through confirmation, excluding capture, validation, React and clipboard I/O.
The ordinary transaction runs first in each process. Machine load varied
substantially, so compare work counts as well as elapsed time.

### Where the time went

I sampled the 10k grouped case with Node's CPU profiler at 500 µs intervals.
Percentages count samples inside `applyFlatTransactionDraft` for both ordinary
and history writes. They include callees, count recursive calls once per
sample and exclude initial model construction.

- Initially, 80% of draft samples were in `updateGroupIndex`, including 34%
  in `combineCounts`. Every score update removed and reinserted the row,
  rebuilding order and expansion counts that could not change.
- After batching the aggregate work, 48% of remaining draft samples were in
  change-journal generation. It recalculated ranks on both sides, read the
  same headers twice and simulated moves even when order was unchanged.
- In the final profile, aggregate updates took 24% and journal generation
  took 17% of draft samples. The three profiles contained 4,160, 696 and
  429 samples inside the transaction draft, respectively.

The model now checks group path, source order, sort keys and filter membership
once per update. For unchanged positions with scalar aggregates (sum, average,
count), it applies the exact deltas to each affected ancestor and publishes
the resulting group nodes bottom-up once per group. It shares the order trees
and visibility counts with the previous revision. The journal reuses each
group's position and emits only visible row and aggregate updates, sorted by
final index. Structural changes, changes to ordered or custom aggregates,
and blank-key aggregate replacements keep the general update path. All
accepted cells still commit in one revision.

### Reproduction

Build the internal row-model package in both checkouts with Node 24.20.0 and
pnpm 10.12.1. Use the same updated probe in both so the baseline also reports
work counters and thread CPU time. Run each case in its own process, first on
the baseline then on the optimized build. For the CPU profile, add
`--cpu-prof --cpu-prof-interval=500` before the script name on the 10k case.
Profiled runs are excluded from the timing table.

```sh
pnpm --filter @pretable-internal/row-model... build
node --import tsx --expose-gc --max-old-space-size=6144 scripts/probe-local-history.mjs '{"size":10000,"grouped":true,"count":256}'
node --import tsx --expose-gc --max-old-space-size=6144 scripts/probe-local-history.mjs '{"size":1000000,"grouped":true,"count":256}'
```

### Timings and work counts

Each cell in the table shows **original → optimized** p95 milliseconds.
The first two runs measured wall time only. The third also sampled
`process.threadCpuUsage` around submission and confirmation. That metric
excludes time off the main thread and does not replace the wall-time budget.

| Source rows |   First wall |   Repeat wall | Instrumented wall | Instrumented thread CPU |
| ----------: | -----------: | ------------: | ----------------: | ----------------------: |
|      10,000 | 18.82 → 2.16 |  45.82 → 7.58 |      43.09 → 5.22 |            29.03 → 5.16 |
|   1,000,000 | 23.76 → 3.10 | 48.23 → 68.78 |     48.89 → 20.37 |            36.51 → 8.61 |

The million-row repeat was slower after the change under high host load.
The first baseline and optimized measurements were taken at different stages
of development. These runs do not establish a consistent 8 ms wall-time
guarantee. No performance thresholds were changed.

| Source rows | Group nodes copied | Order nodes copied | Indexed source reads |
| ----------: | -----------------: | -----------------: | -------------------: |
|      10,000 |       11,024 → 172 |          4,352 → 0 |        2,304 → 1,536 |
|   1,000,000 |       11,024 → 170 |          7,936 → 0 |        2,304 → 1,536 |

Every history batch still evaluated 256 rows. Peak pending reservations
remained 116,450 bytes, and retained history after 80 gestures remained
5,172,640 bytes. Group-node and order-node figures are model diagnostic
counts per measured operation. Source reads were counted separately after
timing. These figures apply to the tested scalar workload.

### Regression checks

- 826 row-model tests with exposed GC, 17 core tests, and 102 focused React
  tests covering history, paste, summaries and manual window coordinates.
- Row-model typecheck and lint, public type tests and package builds.
- A separate seeded comparison with the original build matched 960 snapshots
  and journal results across sum, average, min and max with count, sorting,
  filters, nested grouping, expansion changes and structural updates.
- [Grouped paste tests](../../packages/row-model/src/__tests__/grouped-paste.test.ts)
  check work bounds and exact journal indices through paste, undo and redo.
  They also cover parent totals that cancel, hidden rows, both summary scopes
  and later row removal or regrouping.

## Initial verification

December 12, 2026 · macOS arm64 · 32 GiB · Node 24.20.0 · pnpm 10.12.1 · Chromium 158.0.8127.18

## Functional checks

- The first production-browser run failed at the missing localized Undo button.
  After wiring the examples, the history, manual window and eviction suites
  passed together, 18/18 (8 + 4 + 6). Both local owners confirmed normalized
  edits and whole paste batches. The tests check a policy veto, rejected and
  clipped cells, native text undo, shortcuts, focus on unavailable toolbar
  actions, an undo under a filter, and one value-free conflict announcement
  with the full batch preserved.
- Bench passed TypeScript, 212/212 Vitest tests in 16 files, and lint with one
  existing TanStack `useVirtualizer` warning. jsdom reported its canvas stub
  and Vite reported the existing large bundle warning.
- Row model passed 823 tests with exposed GC and one worker. Core passed 17
  tests with one worker. React passed 2,125 tests in 155 files with two
  workers. Each package passed lint and typecheck.
- `pnpm typecheck:public`, `pnpm api:check` and `pnpm consumer:check` passed.
  The packed check needed registry access after the sandbox could not resolve
  React. The fixture compiles both ownership modes across both React components
  and expects errors for mixed writers and mismatched controllers.
- Changed source and documentation passed Prettier and `git diff --check`.

To repeat the browser checks, build the bench app, serve its production build
at an available loopback port and set the same port for Playwright.

```sh
pnpm --filter @pretable/app-bench build
pnpm --filter @pretable/app-bench exec vite preview --host 127.0.0.1 --port 48131 --strictPort
# In a second terminal
PRETABLE_BENCH_BASE_URL=http://127.0.0.1:48131 PRETABLE_BENCH_EXTERNAL_SERVER=1 \
  pnpm bench:e2e apps/bench/tests/history.spec.ts apps/bench/tests/windowed-data.spec.ts apps/bench/tests/eviction.spec.ts --workers=1
```

## Existing processing and cadence gate

The first `pnpm bench:row-model:gate` run **failed**. The local 100k grouped
stream recorded a single 123 ms long task where the limit is zero. Its maximum
frame interval was 116.7 ms. The observer starts after setup and records only
durations. The Playwright trace contains screenshots and actions, with no
CPU profile to attribute that stall to a particular function. The gate uses
the S5 update stream with history disabled, seed 505, 50 patches per batch at
1,000 patches/s, a 1440 × 900 viewport and scale factor 1. Every case applied
3,000 patches with the expected checksum and zero scroll or visible-row drift.
The first 120-frame calibration had p05/median/p95 of 16.6/16.7/16.7 ms.
The frame budget was 16.95 ms. The processing budget remained 8 ms.

| Run |    Rows | View    | Commit p95 ms | Frame p95 ms | Rebuild slice max ms | Long tasks |
| --- | ------: | ------- | ------------: | -----------: | -------------------: | ---------: |
| 1   |  20,000 | Flat    |           4.5 |         16.7 |                    0 |          0 |
| 1   |  20,000 | Grouped |           3.0 |         16.7 |                  4.4 |          0 |
| 1   | 100,000 | Flat    |           3.9 |         16.7 |                    0 |          0 |
| 1   | 100,000 | Grouped |           3.0 |         16.8 |                  5.0 |          1 |
| 2   |  20,000 | Flat    |           3.1 |         16.7 |                  0.0 |          0 |
| 2   |  20,000 | Grouped |           2.8 |         16.7 |                  3.9 |          0 |
| 2   | 100,000 | Flat    |           3.8 |         16.7 |                  0.0 |          0 |
| 2   | 100,000 | Grouped |           3.0 |         16.8 |                  4.9 |          0 |

The unchanged second run **passed** all four cases with the same rounded
calibration and no long tasks. Neither run weakened any threshold. The single
stall did not reproduce. This leaves the cause of the first failure unresolved.
The two calibrations started at 07:37:53 and 07:42:58 UTC on December 13.
Each of the eight browser invocations passed 36 tests and skipped the unrelated
resident-cap memory scenario per the existing scenario selector.

## Local model history probe

After building the internal row model, run `node scripts/probe-local-history.mjs`.
Each case ran sequentially in its own Node process, with 20 warmups then
60 measured operations for each path. The same first 1 or 256 IDs receive
numeric changes. The grouped case maintains sums across 32 groups. The reference
is a public transaction on that model **before** binding history. It runs first,
so differences include JIT and GC variation. These local measurements cannot
isolate a causal overhead by subtracting percentiles.

The table reports nearest-rank p95 milliseconds. Capture includes lease setup,
preflight, staging (96 bytes plus ID, key and score per cell) and row version
capture. Validation uses a finite-number check. Commit runs from submission to
resolution, including transaction derivation. Each measured operation advanced
the model revision once. This headless probe excludes React, clipboard parsing,
network and arbitrary application validation time. The probe and the browser
gate ran separately on a shared developer machine, without thermal or CPU
isolation. No remote dataset timing runs were performed.

|      Rows | View    | Cells | Capture | Validation |   Commit | Ordinary commit |
| --------: | ------- | ----: | ------: | ---------: | -------: | --------------: |
|    10,000 | Flat    |     1 | 0.00767 |    0.00038 |  0.04808 |         0.03371 |
|    10,000 | Flat    |   256 | 0.16200 |    0.01183 |  5.65421 |         4.50342 |
|    10,000 | Grouped |     1 | 0.00667 |    0.00033 |  0.13300 |         0.12700 |
|    10,000 | Grouped |   256 | 0.15729 |    0.00896 | 35.61312 |        51.68504 |
| 1,000,000 | Flat    |     1 | 0.02329 |    0.00054 |  0.14417 |         0.19988 |
| 1,000,000 | Flat    |   256 | 0.15533 |    0.00379 |  9.26292 |         7.77279 |
| 1,000,000 | Grouped |     1 | 0.01571 |    0.00075 |  1.50608 |         0.21617 |
| 1,000,000 | Grouped |   256 | 0.24492 |    0.02658 | 53.64017 |        55.47317 |

All four single edits stayed under 8 ms. Only the 10k flat paste met that
reference. At 1M flat rows the history paste took 9.26 ms p95 versus 7.77 ms
for the ordinary transaction. Both grouped cases exceeded 8 ms even on the
ordinary path. The 1M grouped paste took 53.64 ms p95. These batches remained
atomic. This run cannot establish an 8 ms processing guarantee for large pastes.

After timing, a temporary counter in each child observes successful indexed
source-record lookups in the persistent map during one ordinary transaction
and one history gesture on the same IDs. These count repeated reads, separate
from the row model's own row evaluation counter. The model heap column is
the post-GC heap change during construction, before creating the controller.
The other byte columns are deterministic controller estimates after 80 changes
and peak pending reservations. The process heap also includes V8, model
storage and instrumentation.

|      Rows | View    | Cells |  Model heap B | Evaluations | Ordinary reads | History reads | Retained B | Peak pending B | Evicted |
| --------: | ------- | ----: | ------------: | ----------: | -------------: | ------------: | ---------: | -------------: | ------: |
|    10,000 | Flat    |     1 |    16,849,560 |           1 |              5 |             9 |     31,680 |            678 |       0 |
|    10,000 | Flat    |   256 |    16,854,824 |         256 |          1,280 |         2,304 |  5,172,640 |        116,450 |       0 |
|    10,000 | Grouped |     1 |    21,095,872 |           1 |              5 |             9 |     31,680 |            678 |       0 |
|    10,000 | Grouped |   256 |    21,348,752 |         256 |          1,280 |         2,304 |  5,172,640 |        116,450 |       0 |
| 1,000,000 | Flat    |     1 | 1,686,817,552 |           1 |              5 |             9 |     31,680 |            678 |       0 |
| 1,000,000 | Flat    |   256 | 1,686,818,424 |         256 |          1,280 |         2,304 |  5,172,640 |        116,450 |       0 |
| 1,000,000 | Grouped |     1 | 2,074,172,872 |           1 |              5 |             9 |     31,680 |            678 |       0 |
| 1,000,000 | Grouped |   256 | 2,074,168,136 |         256 |          1,280 |         2,304 |  5,172,640 |        116,450 |       0 |

The probe counted four additional indexed lookups per target for capture and
rechecks. Both paths reevaluated one row per touched ID. Neither source size
nor grouping changed the deterministic charges for a fixed payload.

## Retention

In a separate child, 10,000 edits on 10,000 flat rows evicted exactly 9,900
commands. A 50-undo check split the remaining 100 commands across both stacks
with the same 39,600 bytes retained. Forward requests peaked at 678 bytes.
Every edit completed with no pending request. Clearing released both stacks
(0 retained bytes). Post-GC process heap in bytes at each 1,000-edit interval
was 26,991,872 / 26,846,216 / 26,828,088 / 26,825,392 / 26,767,832 /
26,814,056 / 26,769,640 / 26,757,080 / 26,762,280 / 26,853,496.
After clearing it was 26,712,624 bytes. Model diagnostics still reported
one live root, zero explicitly retained snapshots and the independent 128-entry
consumer journal. The journal is separate from both undo stacks.
