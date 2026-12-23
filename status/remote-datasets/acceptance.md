# Grouped remote validation through 0.24.3

December 22, 2026 · [Accessibility](accessibility.md) · [Performance history](performance.md)

## Published packages

[#670](https://github.com/cacheplane/pretable/pull/670) merged at `45e3b1a3`.
The [0.24.3 release](https://github.com/cacheplane/pretable/actions/runs/51135157557)
published React, core, UI and stream adapter. All four npm latest tags
resolved to 0.24.3. Each archive matched the registry integrity value,
and the provenance statements named the release workflow and commit
`1437a919128befb0059f0e3468e5e8faf32813b6`.

The benchmark build `865ea7dd-8598-4a12-bcef-9c008ff13851` used the
published modules and UI styles. The ten grouped tests from the Retry
branch passed in each of Chromium, WebKit and Firefox. These include
keyboard recovery at both levels and Retry near the scroll endpoint.

## Extended local checks

The local candidate `1b74e8256ac9f3d25250c6a6a9b2c344574890e5` builds on
main `885d5c19`. It includes additional fixtures and the
[React Retry change](../../packages/react/src/remote/remote-surface.tsx).
Package sources match the 0.24.3 release. The local production benchmark
build ID was `5868b60c-7bd1-4368-b308-0f2a19c299a1`. Tests used macOS
26.5, Node 24.20.0, pnpm 10.12.1 and Playwright 1.66.0 with one worker.

## Compatibility

| Area                                 | Evidence                                                                       | Result                                  |
| ------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------- |
| Managed remote model                 | `pnpm --filter @pretable/core test src/remote`                                 | 501 passed                              |
| Layout                               | `pnpm --filter @pretable-internal/layout-core test`                            | 163 passed                              |
| DOM renderer                         | `pnpm --filter @pretable-internal/renderer-dom test`                           | 205 passed                              |
| Remote React, eviction and windowing | `pnpm --filter @pretable/react test remote eviction windowed`                  | 125 passed                              |
| Probe accounting                     | `node --test scripts/__tests__/publication-probe-accounting.test.mjs`          | 11 passed                               |
| Grouped browsing                     | [Three-engine procedure](accessibility.md#repeat-the-browser-checks)           | 13 each in Chromium, WebKit and Firefox |
| Manual windows and eviction          | `pnpm exec playwright test windowed-data.spec.ts eviction.spec.ts --workers=1` | 10 passed in Chromium                   |

The production build, React type check, benchmark TypeScript check, ESLint
and Prettier for the changed TypeScript and JavaScript files passed.
These focused checks do not cover the full repository release workflow.

**Fixed in 0.24.3.** On published React 0.24.2, all four
root and child keyboard Retry checks in Chromium and WebKit failed after
the data loaded. The fix moves focus to the stable viewport
before removing a focused Retry button. The [comparison and native
observations](accessibility.md#december-22-recheck-on-the-0242-baseline)
explain why human checks are still needed.

## Processing at full residency

Recomputed the [two hosted runs](publication-budget.md) from the recorded
samples. The core sources, probe and accounting used at `4d6235dc` match
this candidate. All 12 processes retained 5,000 entries and 5,001 topology
nodes. Both 100-row and 1,000-row blocks passed on both hosts. The largest
pooled command p95 was 5.793 ms. None of 11,241 preparation samples exceeded
8 ms, with a maximum of 5.000 ms. This was a recheck of the existing data.
Frame cadence and network delay are separate measurements.

## Candidate browser workloads

The [recorded observations](validation-0.24.2.json) cover two scales in
Chromium with 16-row blocks and a 48-entry limit. The benchmark uses
synthetic groups and generates only the requested ranges.

| Logical orders | Memory cycles | Peak entries | Physical reads | Peak payload bytes | Peak metadata bytes | Heap after disposal |
| -------------: | ------------: | -----------: | -------------: | -----------------: | ------------------: | ------------------: |
|      1,000,000 |        10,000 |           48 |         30,003 |             50,496 |             108,584 |           7,074,344 |
|    100,000,000 |        10,000 |           48 |         30,003 |             51,584 |             109,860 |           7,073,680 |

Both **unmounted** workloads used three reads to prime and three per cycle.
Overlapping demands shared requests. Each session released once. After
disposal, model resource counters returned to zero and none of the sampled
objects remained reachable. Heap figures are page-wide bytes after forced
collection. They include browser and fixture allocations.

The **mounted smoke tests** ran eight cycles and made 11 reads per scale.
Both retained the anchor with zero displacement. Each scroll check covered
120 filled steps and seven reads. The four artificial provider delays
ranged from 150.1 to 170.5 ms. Response to visible fill took 16.2 to
17.7 ms. Each aborted second session returned its held range after the
third session filled it. Neither stale response became visible. The test
observes the rendered rows, not an internal counter of discarded responses.

The host was busy and paging. These smoke tests did not apply a calibrated
frame threshold. The [previous 10,000-cycle mounted runs](performance.md#mounted-endurance)
used 0.24.1 and do not establish 0.24.2 performance.

With the production preview running as in the [browser procedure](accessibility.md#repeat-the-browser-checks),
reproduce the six checks from the repository root.

```sh
export PRETABLE_BENCH_BASE_URL=http://127.0.0.1:4197 PRETABLE_BENCH_EXTERNAL_SERVER=1
PRETABLE_BENCH_REMOTE_MEMORY=1 PRETABLE_BENCH_REMOTE_ENDURANCE=smoke PRETABLE_BENCH_REMOTE_PERF=smoke \
  pnpm exec playwright test remote-memory.spec.ts remote-endurance.spec.ts remote-performance.spec.ts --workers=1
```

## Full mounted results

The [observations and host counters](mounted-0.24.3.json) came from the
same candidate build. Each scrolling run had a 16.7 ms idle median and
a 16.95 ms frame budget. Both passed across 120 filled steps. Provider
delay was 106.5–135.2 ms and visible fill after response took 15.6–16.8 ms.
Both late responses stayed out of view. Idle CPU samples ranged from
80% to 91% around the calibrated run, with 63 swap-ins and no swap-outs.

| Logical orders | Scroll p95 | Mounted cycles |  Reads | Peak entries | Anchor displacement | Seek p95 | Expand p95 | Collapse p95 |
| -------------: | ---------: | -------------: | -----: | -----------: | ------------------: | -------: | ---------: | -----------: |
|      1,000,000 |    16.7 ms |         10,000 | 10,003 |           48 |                0 px |  34.3 ms |    17.6 ms |      18.0 ms |
|    100,000,000 |    16.8 ms |         10,000 | 10,003 |           48 |                0 px |  33.6 ms |    17.3 ms |      17.3 ms |

The separate 22-minute endurance run passed all residency, request and
anchor assertions. Host paging increased by 49,317 swap-ins and 24,106
swap-outs during that run. Treat its action timings as diagnostic.
The calibrated scrolling result above is the frame gate.

Repeat with the same production fixture and environment.

```sh
PRETABLE_BENCH_REMOTE_PERF=1 pnpm exec playwright test remote-performance.spec.ts --workers=1
PRETABLE_BENCH_REMOTE_ENDURANCE=1 pnpm exec playwright test remote-endurance.spec.ts --workers=1
```

## Open checks

Record the [five human scenarios](accessibility.md#human-checks-still-required)
with VoiceOver/Safari on macOS and NVDA/Firefox on Windows. Verify speech
after Retry and collapse, including row positions. Keep the
[grouped browsing plan](../../docs/superpowers/plans/2026-11-19-remote-datasets.md)
open until those observations are recorded.
