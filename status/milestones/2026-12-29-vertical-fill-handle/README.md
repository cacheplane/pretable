# Vertical fill handle verification

[Design](../../../docs/superpowers/specs/2026-12-29-vertical-fill-handle-design.md) · [Plan](../../../docs/superpowers/plans/2026-12-29-vertical-fill-handle.md) · [Orders example](https://pretable.ai/docs/grid/editing#fill-down)

## Try it in Orders

1. Choose **Try dragging**. Drag the corner of High in order 0002 to 0005. Three destinations appear and all values stay unchanged. Release to review two changes and one match. **Fill 2 cells** and **Undo edit** should each take one step.
2. Drag from 0002 near the bottom edge until 0018 comes into view. The warning replaces the preview. Return to 0017 to review 15 destinations or press Escape to keep just the source.
3. Try **Locked match** and **Source changes**. Select High in 0002 again to use the handle. A locked match blocks the whole edit. After a source change, **Review again** reads the new value and requires fresh confirmation.
4. Use Shift+Down three times from the single source, then choose **Fill Down**. Touch users can try the initial four-cell range with the same action.

## Precommit verification

- The full React suite passed 2,877 tests. The UI suite passed 133 tests and the targeted website suites passed 18. Public type tests, API reports and the production website build passed.
- All 14 handle, range editing and range selection browser cases passed in each of Chromium, WebKit and Firefox. Chrome DevTools covered drag, review heading focus, cancellation, confirmation, Undo and recovery from a changed source.
- Additional local browser probes exercised pinned columns, variable-height grouped rows, horizontal drift, scrolling past a recycled source, controlled refusal and restoring the source on cancellation. Remeasuring the selected row after showing and hiding a sibling column kept it at 48 px in all three engines.
- Inspected desktop, 320 px, RTL, dark, forced colors, touch emulation and 200% and 400% browser zoom. Chrome pen emulation exercised the primary tip. Physical pen and touch, native IME, VoiceOver with Safari and NVDA with Firefox still need device checks.

## Reproduce the measurements

Build with `pnpm --filter '@pretable/react...' build` and install Chromium with `pnpm exec playwright install chromium`. Run `node scripts/bench-range-editing.mjs --correctness-only` for the local correctness pass. The feature PR records full timings from an isolated runner using the exact reviewed revision.

The processing fixture contains 10,002 rows in flat and grouped reports for both history owners. It exercises indexed source and endpoint checks, proposed and accepted selection, guarded review and publication. It covers 2 and 16 cells, refusal at 17, matches, source changes and cancellation. After 20 warmups, all 60 samples per case count toward the 8 ms command p95 and longest processing turn limits. The preparation cap stays at 1 MiB.

A separate mounted flat grid uses synthetic pointer events with real Chromium layout. It records pointer-to-preview, release-to-review, confirmation-to-correct-frame and validator wait. It checks both summaries, selection, focus, repeated edge scrolling, backtracking, retained heap after cancellation and fresh drags following refused or cancelled attempts. Browser tests cover the separate **Review again** action after a conflict.
