# Opening one million grouped orders

December 30, 2026 · Pretable 0.37.0 · [main after #714](https://github.com/cacheplane/pretable/commit/e2c93c2857ab7c6f8ccb290e2417e17bb002b8cf)

**Use the existing private group builder for initial local construction with no aggregates or built-in aggregates.** This one change in a disposable bundle cut time to the first correct frame by 89% on the 62,500-desk fixture with eligibility enabled. The faster path still blocked the main thread for seconds. The first fix can reduce startup time while a separate change addresses responsiveness.

## First correct frame in Chromium

Seconds from the start of mounting, including model construction. Each number is the mean of two cold opens paired on the same runner, with case order reversed on the second pass. The two values in each comparison are the shipped path and the experimental path. Flat tables use only the shipped path.

| Orders in West | Owner          |       Rule off |        Rule on | Group index alone, rule on |
| -------------- | -------------- | -------------: | -------------: | -------------------------: |
| Flat           | Rows           |          11.31 |          12.68 |                          — |
| Flat           | Explicit model |           8.45 |           9.36 |                          — |
| 16 desks       | Rows           | 106.59 → 12.89 | 108.76 → 14.42 |               99.97 → 5.60 |
| 16 desks       | Explicit model |   67.83 → 8.33 |   68.65 → 9.86 |               61.61 → 3.59 |
| 62,500 desks   | Rows           | 171.58 → 16.21 | 174.82 → 18.75 |              165.62 → 8.89 |
| 62,500 desks   | Explicit model | 129.27 → 12.65 | 129.21 → 14.01 |              121.71 → 6.77 |

For 62,500 desks with the rule, group indexing took 94–95% of the original wait. Row storage took 7.23 s for rows and 5.80 s for the explicit model. The interval from the first to the millionth eligibility callback was 0.82 s and 0.69 s respectively. This includes scheduler waits. The complete interval from the first decision to the verified frame was 1.94 s and 1.69 s, including the scan. The slow startup also reproduced with eligibility disabled.

The two baseline opens with rows took 174.36–175.27 s and the experiment took 17.72–19.77 s. For an explicit model the ranges were 123.86–134.57 s and 13.79–14.23 s. Compare within each job. Different runners used different CPU models. Two passes do not establish tail latency, a difference between owners or a release budget.

## What consumed the time

[Initial construction](../../../packages/row-model/src/create-local-row-model.ts#L848) builds the row store, then the visible index. [The branch at visible-index.ts](../../../packages/row-model/src/visible-index.ts#L89) currently admits Quick Filter and immutable batch rows to an existing private builder for built-ins. Ordinary grouped loads [insert every record through mutatePath](../../../packages/row-model/src/group-index.ts#L1995). This replaces child and root entries, copies paths and recomputes expansion counts throughout the tree even though nobody can read those intermediate versions.

In the two high-cardinality Node profiles without totals, 74.5–75.3% of all samples included `mutatePath`. [combineCounts](../../../packages/row-model/src/group-index.ts#L312) alone had 40.3–41.4% self samples. Garbage collection accounted for another 22.1–22.9% of samples. [Each measured node](../../../packages/row-model/src/group-index.ts#L415) combines counts twice and allocates frozen depth arrays. Inclusive percentages overlap and must not be added to self percentages.

### Node model construction

Seconds, averaged over two passes per case. The engine fixture has two markets, giving 32 or 125,000 desk groups. The browser fixture has one region. Node ran under the V8 sampling profiler, so compare each pair within its own job. Peak RSS is the process high-water mark at the end of construction, including inputs and runtime, before correctness checks.

| Engine fixture        |      No totals |      Sum of ID | Peak RSS without totals, MiB |
| --------------------- | -------------: | -------------: | ---------------------------: |
| Flat                  |           9.20 |              — |                        1,965 |
| 32 desks, closed      |  101.91 → 9.27 | 113.16 → 10.52 |                6,223 → 2,109 |
| 32 desks, expanded    | 118.47 → 10.63 | 126.89 → 11.49 |                6,106 → 2,121 |
| 125,000 desks, closed | 258.29 → 28.71 | 271.65 → 31.13 |                6,524 → 3,015 |

One sum added 13.36 s in the largest baseline and 2.42 s in the experiment. These paired differences include the cost of maintaining aggregate state throughout construction. Without totals, the faster 28.71 s case spent 6.40 s storing rows, 8.17 s inserting them and 14.13 s finalizing groups. The latter stage still [inserts completed children one at a time](../../../packages/row-model/src/group-index.ts#L1874).

## Recommended sequence

1. **Change only initial local construction.** Pass an explicit initial-build signal from the constructor to the existing draft branch. Keep the built-in guard and preserve custom reducer callback ordering. Avoid setting a batch or Quick Filter feature flag on behalf of users. A blanket change would also reach the [in-place mutation rebuild](../../../packages/row-model/src/create-local-row-model.ts#L1795). Preserve published transaction, manual window and managed remote behavior.
2. **Bulk-build ordered sibling trees during finalization.** Benchmark sorting finished siblings once with the existing comparator, then constructing a balanced tree bottom-up and computing each node’s counts once. Preserve tie breaks, stable IDs, hidden groups and overrides. Start with the high-cardinality case. Check incremental updates against the resulting tree. Profile again before changing count storage or optimizing row ingest.
3. **Address responsiveness separately.** Even the experimental many-desk opens spent about 13–16 seconds building the store and index synchronously in Chromium. Explore cooperative preparation for very large local loads, with cancellation and one coherent publication. Preserve synchronous API expectations until an explicit contract is designed.

Before shipping, compare against the persistent path for filters, sorted ties, expansion depths and overrides, null keys, built-in aggregates beyond sum, custom callback traces, invalid inputs, subsequent edits, retained snapshots and actual pivot drill-through. Rerun the selection suite with both 8 ms CPU limits unchanged. Add a separate cold-start benchmark with more repetitions and matched hardware before setting a threshold.

## Evidence and limitations

- [Runner matrix](https://github.com/cacheplane/pretable/actions/runs/52846198183) and [benchmark code](https://github.com/cacheplane/pretable/tree/207eee8de30d120994989565afac9f7ecd175e1c/scripts/profile-grouped). One isolated Ubuntu job per owner and shape, sequential fresh processes, Node 24.19.0, 2 ms requested CPU sampling interval for the engine, production React in Chromium 160.0.8195.19 without CPU sampling for the browser. The probe inserted boundary timestamps and a switch in generated core output only. Inputs were generated before timing. No forced GC or startup pause.
- [Corrected flat runs](https://github.com/cacheplane/pretable/actions/runs/52846955333) replace both original flat browser jobs. The original probe incorrectly rejected four reads of the denial reasons for visible IDs 1 and 8. The corrected probe verified the full ordered scan separately from these reads. Grouped jobs passed on the original run.
- The browser waited for the first animation frame with the expected header and group checkbox state, zero checks, no pending work and 1,000,000 total rows. Eligibility excluded every ID congruent to 1 modulo 7, leaving 857,143 eligible. Browser heap readings are snapshots after that frame. They include uncollected objects.
- The engine checked child counts, every leaf and every sum against the fixture. Digests covering matching slot order, expanded group IDs, order and record contents matched across builders and passes. This validates the underlying records. Pivot UI drill-through and post-load editing were outside these profiles.
- [All 40 browser samples, 26 Node profiles summarized and parity digests](samples.json). Millisecond fields include `ms` for total time, `store` and `index` for construction phases, and `decisions` for elapsed rule scan time. Node heap is the change in used JS heap. V8 sample shares are percentages by function name. Raw CPU profiles were downloaded to `temp/elig/cpu/` in this worktree. GitHub retains the artifacts for 14 days.
