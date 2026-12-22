# Grouped remote validation

**0.24.2 passed both processing limits.** The [hosted publication runs](publication-budget.md)
covered both block sizes at 5,000 entries. Across two runners, the largest
command p95 was 5.793 ms and the longest preparation slice was 5.000 ms.
See the [validation record](acceptance.md) for the current browser results,
the published Retry change and outstanding human checks.

## Historical results for 0.24.1

Both 10,000-cycle workloads passed at both scales.
Mounted scrolling passed the calibrated frame threshold. The 100-row
publication workload exceeded the 8 ms preparation limit on all four attempts.
Keyboard Retry passes locally. Human screen-reader checks remain open.

Tested the 0.24.1 runtime on the 2026-12-21 roadmap merge `4bb83374` with
Node 24.20.0, pnpm 10.12.1 and Playwright 1.66.0 on macOS 26.5. The benchmark
changes are local to the bench app. See the separate [accessibility record](accessibility.md)
for keyboard, native accessibility tree and screen reader results.

### Cache pressure and disposal

**Passed at both scales.** [Chromium results](remote-memory.json) come from
the [memory test](../../apps/bench/tests/remote-memory.spec.ts) and
[synthetic provider](../../apps/bench/src/remote-fixture.ts). Each store
contains 25 departments of 25 orders. The provider generates requested ranges
only. One browser worker drove the headless model with the grid unmounted.
This run measures resource bounds under churn. Its elapsed time has no
bearing on the frame or processing budgets.

| Logical orders | Root stores | Peak entries | Peak accounted payload bytes | Peak accounted metadata bytes | Physical reads |
| -------------: | ----------: | -----------: | ---------------------------: | ----------------------------: | -------------: |
|      1,000,000 |       1,600 |           48 |                       50,496 |                       108,584 |         30,003 |
|    100,000,000 |     160,000 |           48 |                       51,584 |                       109,860 |         30,003 |

After priming, each run performed 10,000 cycles alternating between store 0
and distant stores. Each cycle loaded a store, a department and an order,
then collapsed both groups and checked the previous store was evicted.
Concurrent identical demands produced exactly three reads per cycle and three
to prime. The 5,000 returns to store 0 preserved the identities of all three
nodes. Observed peaks included three stores, one active request and 524,288
reserved ingress bytes. The 48-entry cap deliberately forces eviction. The
[full-residency publication check](publication-budget.md) uses 5,000 entries.

| Logical orders | After opening | After cycles | After disposal |
| -------------: | ------------: | -----------: | -------------: |
|      1,000,000 |     6,622,796 |    7,428,040 |      7,060,272 |
|    100,000,000 |     6,628,104 |    7,427,776 |      7,060,280 |

These are page-wide JavaScript heap bytes after forced garbage collection.
They include the runtime, fixture and browser bookkeeping. After disposal
the provider released its one session, all model counters and resident counts
returned to zero, and weak references to a sampled leaf, its row and the last
expanded and collapsed snapshots cleared while the model stayed reachable.
This checks specific retained objects. Applications holding snapshots themselves
can still retain data.

From the repository root run the following with Chromium installed. Use
`PRETABLE_BENCH_REMOTE_MEMORY=smoke` for an eight-cycle rehearsal.

```sh
PRETABLE_BENCH_REMOTE_MEMORY=1 pnpm exec playwright test apps/bench/tests/remote-memory.spec.ts --workers=1
```

### Mounted endurance

**Passed 10,000 cycles at each scale.** The [endurance test](../../apps/bench/tests/remote-endurance.spec.ts)
kept the React grid mounted, alternating between store 0 and the midpoint
store. It expanded one store, checked the first department and collapsed
the store each time. Two root blocks stayed resident. The previous
department block had to be evicted and fetched again on return. Each run
recorded exactly 10,003 reads including priming and 48 peak resident entries.
The separate unmounted test above exercises both levels and reads orders.

| Logical orders | Frame p95 / max | Seek p95 | Expand p95 | Collapse p95 | Heap before → after (bytes) |
| -------------: | --------------: | -------: | ---------: | -----------: | --------------------------: |
|      1,000,000 |  16.7 / 16.8 ms |  34.2 ms |    17.9 ms |      17.7 ms |       7,125,272 → 9,437,508 |
|    100,000,000 |  16.7 / 49.9 ms |  34.4 ms |    17.9 ms |      17.9 ms |       7,129,856 → 9,428,220 |

Each [run](remote-endurance.json) recorded 40,002 animation frame intervals.
Seek and toggle times run from the action to visible fill, including any
scheduling delay. Both the top store ID and its pixel offset held at the
first fully populated frame after each toggle. The midpoint anchor started
4 px above the viewport edge. Neither anchor moved and the scroll offset
needed no correction. This does not rule out transient movement during
loading. Heap samples followed forced collection before cycling and with the
cache still full after cycling. These diagnostic intervals are separate
from the calibrated scrolling test below.

```sh
PRETABLE_BENCH_REMOTE_ENDURANCE=1 pnpm exec playwright test apps/bench/tests/remote-endurance.spec.ts --workers=1
```

### Mounted scrolling and delayed responses

The [mounted test](../../apps/bench/tests/remote-performance.spec.ts) uses the
same 48-entry cache in Chromium 160.0.8195.19 at 1440 × 900. After 30 warm-up
steps, it measured 120 single-row wheel steps. Each step waits for all ten
visible store labels at the expected positions. Each run needed seven block
reads during measurement. The shared [frame calibration](../../scripts/frame-cadence.mjs)
ran immediately before each scale.

| Logical orders | Idle median | Frame budget | Filled step p95 | Department hold → fill | Order hold → fill |
| -------------: | ----------: | -----------: | --------------: | ---------------------: | ----------------: |
|      1,000,000 |    16.70 ms |     16.95 ms |        16.70 ms |        136.8 → 17.5 ms |   105.8 → 16.7 ms |
|    100,000,000 |    16.70 ms |     16.95 ms |        16.80 ms |        135.0 → 17.1 ms |   106.6 → 17.0 ms |

Both calibrated checks passed on a busy machine. Treat this as diagnostic.
Each pair shows the artificial provider delay followed by time from response
to the first animation frame with contiguous visible rows and the requested
child fully in view. These are single expansion samples, separate from the
scrolling percentile. They include frame scheduling and layout.

Both runs reached the final store, then sought back to the middle. Across
the two delayed expansions per run, maximum parent displacement was 0 px
through three filled frames. Physical scroll offset changed by 32 px for
the department and 0 px for the order. In each query race the aborted second
session delivered root rows [0, 16) after the third session filled that same
range. No stale label appeared during observation through three more frames.
This checks visible output. The model exposes no internal drop count here.

```sh
PRETABLE_BENCH_REMOTE_PERF=1 pnpm exec playwright test apps/bench/tests/remote-performance.spec.ts --workers=1
```

Use `PRETABLE_BENCH_REMOTE_PERF=smoke` to exercise correctness without timing
assertions. With both smoke options enabled, the accessibility, memory and
mounted Chromium suites passed all 12 cases together.

## Reproducing full-cache processing

The [publication series](../../scripts/probe-remote-publication-series.mjs)
runs three independent processes per block size. Each admits 5,000 entries.
Both the largest pooled command p95 and the longest preparation slice must
stay within 8 ms. The [current evidence](publication-budget.md) records
the exact revision and links to the two runners.

```sh
node scripts/probe-remote-publication-series.mjs --check > remote-publication.json
```

Run from a clean checkout with the frozen dependencies installed. Record
the commit, CPU model, OS, Node version, system load and paging counters
before and after the run. Keep other builds and browser tests off the runner.
Store the JSON with the runner observations even if the command fails.

`--check` requires three independent runs at each block size. It writes
both groups to standard output on a measured failure and returns a nonzero
status. Missing measurements or a failed process also fail the check and
may leave no report. Omitting the flag keeps the diagnostic behavior.
The runner never certifies its own host conditions.

## Historical failures before batched viewport setup

Replaying the recorded samples from the four 0.24.1 attempts below through
`--check` reproduced all four failures and retained identical measurements
and pooled results. These replays add no fresh timing evidence.

### First run under load

| Rows per block | Command p95 | Max preparation | Preparation over 8 ms | Observed result |
| -------------: | ----------: | --------------: | --------------------: | --------------- |
|          1,000 |    5.185 ms |        3.495 ms |             0 / 1,195 | Pass            |
|            100 |    5.435 ms |       18.703 ms |             5 / 4,309 | Fail            |

One-minute load rose from 7.22 to 11.27 on ten logical CPUs. The system
`vm_stat` swap-in count rose from 77,928,298 to 77,928,481. The two slowest
turns were preparation only. The probe
measures callback durations using `performance.now()`, which includes
interruptions.

Three **separate diagnostic** 100-row processes sampled
`process.threadCpuUsage()` alongside each callback's elapsed time. Summing
both by turn gave the following pairs for all three over-budget preparation
turns. None included a commit.

|  Elapsed | Main-thread CPU |
| -------: | --------------: |
| 20.53 ms |        0.704 ms |
|  9.64 ms |        0.605 ms |
| 10.10 ms |        0.772 ms |

Most of that time elapsed off CPU. This does not identify what interrupted
the thread or establish the cause of the original five slow samples.
The gate still counts the full elapsed time.

### Lower-load repeat

CPU idle samples were 76%, 77% and 79% immediately beforehand. Across
the processing and browser runs the system recorded 685 additional swap-ins
and no swap-outs. The 1,000-row commands reached 4.439 ms p95 with a
2.939 ms maximum preparation time across 1,190 samples. The 100-row
commands reached 5.725 ms p95. **The 100-row check failed again.** Two
of 4,335 preparation samples exceeded 8 ms at 24.570 and 13.772 ms.
Both mounted checks passed again at 16.7 and 16.8 ms p95 with the same
16.95 ms frame budget.

### December 21 midday repeat

Three CPU samples immediately before processing were 90%, 89% and 85% idle.
The one-minute load from `uptime` was 2.19 before CPU sampling and 2.58
after the series. The system recorded 60 swap-ins during measurement
and no swap-outs.

| Rows per block | Command p95 | Max preparation | Preparation over 8 ms | Observed result |
| -------------: | ----------: | --------------: | --------------------: | --------------- |
|          1,000 |    4.139 ms |        2.714 ms |             0 / 1,179 | Pass            |
|            100 |    5.531 ms |        8.678 ms |             1 / 4,340 | Fail            |

The slowest turn contained no commit. This run did not capture thread CPU
time, so the reason for that overrun is unknown.

### Repeat after the Retry fix

The [local Retry change](../../packages/react/src/remote/remote-surface.tsx)
at `a9d97020` affects the React surface. The publication series exercises
the headless model. The last three CPU samples were 89%, 90% and 89% idle,
with stable swap counters before the run. During processing, one-minute
load moved from 2.89 to 3.04 with 24 system swap-ins and no swap-outs.

| Rows per block | Command p95 | Max preparation | Preparation over 8 ms | Observed result |
| -------------: | ----------: | --------------: | --------------------: | --------------- |
|          1,000 |    4.296 ms |        2.818 ms |             0 / 1,181 | Pass            |
|            100 |    6.089 ms |        9.447 ms |             1 / 4,351 | Fail            |

Both calibrated browser checks passed on the rebuilt grid. Filled-step p95
was 16.8 ms at one million orders and 16.7 ms at 100 million, each against
a 16.95 ms budget. Both reported zero anchor displacement.

The 9.447 ms sample contained no commit. Three separate 100-row diagnostics
captured two slow preparation turns at 13.329 and 10.201 ms elapsed. They
used 1.650 and 0.763 ms of main-thread CPU respectively. Six further
diagnostic processes observed garbage collection and sampled resource usage
around callbacks. None reproduced a preparation turn over 8 ms. These
instrumented runs can change scheduling. They neither identify the cause
of the original overrun nor replace the failed gate.

The subsequent [isolated series](publication-budget.md) measured the
batched implementation in 0.24.2. Those results supersede these attempts
for release decisions. They cannot identify what interrupted a past sample.

## Historical compatibility checks for 0.24.1

The remote core tests (496), layout suite (163), DOM renderer suite (205)
and React remote, eviction and window tests (119) passed. The existing
Chromium manual window and eviction suites passed all ten cases. These checks
cover the legacy window path independently of managed remote browsing.

After the local Retry change, the full React suite passed 2,323 tests
across 167 files. Both manual window and eviction browser suites passed
again. The [accessibility record](accessibility.md) covers the rebuilt
remote grid in Chromium and WebKit.
