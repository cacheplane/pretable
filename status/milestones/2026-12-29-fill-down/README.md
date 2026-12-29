# Fill Down verification

[Design](../../../docs/superpowers/specs/2026-12-28-fill-down-design.md) · [Plan](../../../docs/superpowers/plans/2026-12-29-fill-down.md) · [Interactive guide](https://pretable.ai/docs/grid/editing#fill-down)

## Try it in Orders

1. Open the four-cell review. Order 0002 supplies High. Order 0004 already matches. Fill the other two cells and use one Undo to restore Normal and Low. The selection should stay intact.
2. Try **Locked match**. Even a matching destination must pass the permission check. Close without writing.
3. Try **Source changes**. The first attempt stops. Choose **Review again** to inspect the updated source. A second confirmation is required.
4. Try **16 cells**. Tab to the scrolling list and scroll to order 0017. The source and confirmation controls remain available. Escape cancels.

## Local checks before commit

- Both history owners passed the controller and model suites, including the three collection tests with Vitest worker flag `--execArgv=--expose-gc`. React tests exercise guarded review, invalidation, focus, replay and selection. The shared range publication tests cover Find, statistics, summaries and export availability during delayed publication.
- The production website build passed all seven range-editing scenarios in each of Chromium, WebKit and Firefox. Chrome DevTools checks included a bottom-to-top selection, keyboard review and Undo, cancellation and a changed source.
- Reviewed desktop and 320 px layouts, 200% and 400% zoom, dark theme, forced colors, RTL and touch emulation. Added regressions for narrow overflow and the direction of the compiled RTL arrow. Long or multiline values stay readable in the source region, with a localized reference in each proposal.
- Native IME, physical touch, VoiceOver with Safari and NVDA with Firefox still need device checks.

## Browser timing

Run `pnpm --filter '@pretable/react...' build`, install Chromium with `pnpm exec playwright install chromium` and run `node scripts/bench-range-editing.mjs`. The local `--correctness-only` pass checks results without enforcing timings. The full isolated run is linked from the feature PR so the validation job can point at the exact reviewed commit.

The benchmark uses 10,002 records in flat and grouped views for both history owners. It tests 2- and 16-cell fills, refusal at 17, all matches, a changed source and cancellation alongside the existing Apply cases. After 20 warmups, all 60 samples per case contribute to the unchanged 8 ms limit on command p95 and the longest processing turn. Cold observations and mounted frame latency are reported separately.

### Grouped results and follow-up

[Two initial attempts](https://github.com/cacheplane/pretable/actions/runs/52573219640) exceeded the 8 ms budget for grouped 16-cell edits. On the second attempt, Fill Down with application-owned rows reached 14.42 ms. The [diagnostic trace](https://github.com/cacheplane/pretable/actions/runs/52574402012) put most of the slowest Fill Down turn inside row publication. Local CPU sampling also found repeated WeakMap writes from private fields in the ES2018 bundle.

The row model now batches scalar aggregate changes for replacements with stable order, group paths and filter membership. The two-level regression fixture previously copied 192 group nodes. It now enforces at most 12 and zero order-node copies. The persistent map and scalar cell each keep one private record to reduce WeakMap writes. The benchmark, target size and limits are unchanged. See [PR #697](https://github.com/cacheplane/pretable/pull/697) for the final isolated measurements.
