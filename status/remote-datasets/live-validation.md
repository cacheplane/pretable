# Verifying live remote values

The [provider guide](live-values.md) describes the feature. These checks
separate model processing, end-to-end latency and visible behavior.
The [original grouped grid evidence](acceptance.md) remains a baseline.

## Correctness and compatibility

- The workspace test suite passed, including 634 core, 211 renderer and
  2,351 React tests. Four existing row-model tests were skipped. API reports,
  public type tests, type performance and lint passed. The bench has an
  existing compiler warning for TanStack.
- The grouped fixture checks a visible update with two scopes, an All-only
  change, and a reorder outside the requested interval. Invalid evidence,
  access loss, stale callbacks, delayed presentation and coverage changes
  exercise independent failure paths. A full-cache test replaces 100 of
  5,000 entries while a second view delays presentation. A separate refusal
  test keeps the previous result.
- In Chromium, WebKit and Firefox, 60 browser cases passed across the
  existing grouped dataset and live controls. Ten additional Chromium
  checks passed for manual windowing and eviction. The WebKit Retry test
  initially queried the harness before its effect installed the controls.
  Waiting for the pending operation passed ten repetitions before the
  combined suite.

Run from the repository root after installing locked dependencies and the
Playwright browsers. The default bench project uses Chromium.

```sh
pnpm test
pnpm --filter @pretable/app-bench build
pnpm bench:e2e remote-datasets.spec.ts remote-live.spec.ts windowed-data.spec.ts eviction.spec.ts --workers=1
```

## Existing model processing limits

The [initial two runners](https://github.com/cacheplane/pretable/actions/runs/51426278651)
on Node 24.20.0 recorded one failure. A timer turn spent 8.143 ms in preparation
with no commit on the first 1,000-row process. The trace does not distinguish
a scheduling interruption from work inside the callback. That temporary
workflow also used a different Node version from the repository's CI pin.

The [integrated run](https://github.com/cacheplane/pretable/actions/runs/51432445187)
used the pinned Node 24.19.0. Each independent runner ran three processes
per block size. Both gates use the original 8 ms limit at 5,000 entries.
These probes exercise ordinary remote publication. They do not measure a
whole live request or React rendering.

| Runner | Rows per block | Highest command p95 | Max preparation | Preparation samples |
| ------ | -------------: | ------------------: | --------------: | ------------------: |
| 1      |          1,000 |            6.636 ms |        5.224 ms |               1,228 |
| 1      |            100 |            6.062 ms |        3.193 ms |               4,382 |
| 2      |          1,000 |            4.342 ms |        4.877 ms |               1,205 |
| 2      |            100 |            4.051 ms |        3.948 ms |               4,321 |

A [subsequent cache revision](https://github.com/cacheplane/pretable/actions/runs/51437581099)
recorded 8.589 ms in a root publication turn on one runner. Preparation
took 4.437 ms and commit took 4.152 ms. The other runner reached 7.961 ms.
Commit `fcb58780` moves identity sorting into reserved preparation and
projects ordinary rows directly. Private live projections still yield
between rows. No probe or threshold changed.

The [optimized rerun](https://github.com/cacheplane/pretable/actions/runs/51442667785)
at `fcb58780` passed on both runners with 11,160 preparation samples.
The temporary CI workflow was removed after the measurements.

| Runner | Rows per block | Highest command p95 | Max preparation | Preparation samples |
| ------ | -------------: | ------------------: | --------------: | ------------------: |
| 1      |          1,000 |            4.880 ms |        4.479 ms |               1,196 |
| 1      |            100 |            4.436 ms |        2.822 ms |               4,309 |
| 2      |          1,000 |            6.165 ms |        6.947 ms |               1,254 |
| 2      |            100 |            5.656 ms |        3.608 ms |               4,401 |

Reproduce with `node scripts/probe-remote-publication-series.mjs --check`
on an isolated machine.

## Mounted grid

At `fcb58780`, local Chromium 160.0.8195.19 mounted ten rows in each case. A provider in
the page spent 0–2 ms preparing each answer. No network transport was
involved. Times below run from answer arrival to the first animation frame
that observed the new DOM. Each transition was measured once. Physical
paint and assistive technology output require separate observation.

| Logical leaves | Rows per block | Visible change | All-only change | Frame p95 |
| -------------- | -------------: | -------------: | --------------: | --------: |
| 1 million      |            100 |        81.7 ms |         45.8 ms |   16.7 ms |
| 1 million      |          1,000 |     1,046.8 ms |        554.7 ms |   16.7 ms |
| 100 million    |            100 |        77.6 ms |         40.9 ms |   16.8 ms |
| 100 million    |          1,000 |       986.6 ms |        552.4 ms |   16.8 ms |

Each run sampled 120 frame intervals and checked both model and DOM
versions. No sampled frame mixed rows and totals. The larger blocks took
longer to become visible even with similar frame cadence.

```sh
PRETABLE_BENCH_REMOTE_LIVE_MOUNTED=1 pnpm bench:e2e remote-live-mounted.spec.ts --workers=1 --retries=0
```

### Next profiling pass

Keep the 8 ms processing limits. In the mounted samples, increasing the
block from 100 to 1,000 rows added about 0.9 seconds for a visible change
at both dataset sizes. The All-only change also slowed down. The headless
runs below show a similar pattern before React renders. The revisions
differ, so subtracting their timings cannot isolate React work.

On a quiet machine, use the same commit and browser for the four mounted
cases and the short eviction matrix. Capture a baseline without tracing.
Then collect separate Chromium traces for a visible change and an All-only
change. For each target, record provider completion, model publication and
the first frame observing matching rows and totals. Within the first
interval, report active validation and projection time separately from
time waiting between scheduled tasks. Within the second, inspect React,
layout and frame scheduling. Compare task counts and longest processing
turns alongside elapsed time. Repeat without tracing after any change and
keep the version, memory and disposal checks enabled.

## Eviction and replay in Chromium

[Four isolated runs](https://github.com/cacheplane/pretable/actions/runs/51434363313)
used the headless model at `2d3196d0`. Each completed 10,000 cycles with
a cache sized for one root block and one child block. Alternating stores
forced an eviction and reread each time. Each run reported 10,002 reads,
two summary requests, four watches and three pulls for 100,002 notices.
All three updates succeeded in each run. Each separate capacity refusal
kept the old view unchanged. All four sessions were released and the
diagnostics returned to zero after disposal.

The update column gives the elapsed milliseconds from provider response
to model publication for the 100,000-notice burst and the next two single
notices, in order. Provider work is the longest of the three calls.
The provider ran in the page without network latency. Frame p95 was
16.7 ms in all four runs. This measures browser scheduling without React.

| Leaves | Block | Update times (ms)     | Provider (ms) | Run (s) | Heap before / after / disposed (bytes) |
| ------ | ----: | --------------------- | ------------: | ------: | -------------------------------------- |
| 1M     |   100 | 80.2 / 71.6 / 27.4    |           0.3 |   311.5 | 6,134,808 / 7,397,164 / 6,865,944      |
| 1M     | 1,000 | 817.5 / 812.4 / 437.8 |           1.9 | 2,055.6 | 7,040,772 / 8,456,248 / 6,808,464      |
| 100M   |   100 | 67.7 / 64.3 / 26.2    |           0.5 |   289.3 | 6,134,660 / 7,399,908 / 6,868,560      |
| 100M   | 1,000 | 869.6 / 850.0 / 450.8 |           2.3 | 2,231.8 | 7,056,668 / 8,473,292 / 6,828,988      |

These are the largest charged byte counts observed at model notifications.
Short-lived reservations between observations can be higher.

| Leaves | Block |   Payload |  Metadata |    Ingress |
| ------ | ----: | --------: | --------: | ---------: |
| 1M     |   100 |   191,920 |   504,228 |  8,579,908 |
| 1M     | 1,000 | 1,874,332 | 4,494,940 | 10,232,316 |
| 100M   |   100 |   191,944 |   504,316 |  8,579,932 |
| 100M   | 1,000 | 1,874,356 | 4,495,028 | 10,232,340 |

Since the endurance revision, the implementation has changed how it charges displaced frames,
filters unsupported summaries and prepares identity offsets. The four short
eviction cases and mounted checks passed again after those changes. Use
`PRETABLE_BENCH_REMOTE_LIVE=smoke` for eight cycles per case or run the
full matrix with the following command.

```sh
PRETABLE_BENCH_REMOTE_LIVE=1 pnpm bench:e2e remote-live-endurance.spec.ts --workers=1 --retries=0
```

## Human checks still open

Complete the [baseline reader scenarios](accessibility.md#human-checks-still-required)
in NVDA with Firefox and VoiceOver with Safari. For live behavior, start
`pnpm dev:bench`, open `/?remote=1&live=1` and use
`window.__pretableRemoteLive` in the browser console to drive the fixture.

1. Focus Pause with the keyboard. Use Enter, send `.change(100)` and
   return to the grid. Check for one pending indication and no cell changes.
   Resume with Space. Verify the next Tab stop is Refresh.
2. Select an order and a cell range. Send `.change()` and listen for a
   single range-cleared message. Verify focus and row selection remain.
3. Trigger `.disconnect()` and `.gap()`. Confirm that the recovery prompt
   is announced, that Refresh is reachable and that outside focus is left
   alone. Repeat with `.deny()` and verify protected content disappears.
4. Record browser and reader versions, spoken text, keyboard focus and
   unexpected repetition. Automated DOM tests alone cannot establish these.
