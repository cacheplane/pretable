# Local history verification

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
