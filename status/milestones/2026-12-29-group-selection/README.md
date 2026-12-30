# Matching group selection verification

[Design](../../../docs/superpowers/specs/2026-12-29-group-selection-design.md) · [Plan](../../../docs/superpowers/plans/2026-12-29-group-selection.md) · [Selection guide](../../../apps/website/content/docs/grid/selection.mdx)

## Try it in Orders

1. With Pending applied, check West while it is closed. Verify **12 of 12** without opening the branch.
2. Expand West and Seattle. Uncheck order 0003. Both parent checks should be mixed. Switch to All statuses. West should show **11 of 16**.
3. Switch to Fulfilled. All 11 checks are hidden. Selected CSV should explain how to reveal the checks without delivering a partial file.
4. Check and uncheck all matching rows. The 11 hidden checks should remain. Clear checks should remove them too.

## Repeatable checks

Run these commands with the repository's pinned tools after installing the workspace dependencies.

```sh
pnpm --filter '@pretable/react...' build
pnpm --filter @pretable-internal/row-model test group-selection
pnpm --filter @pretable/react test group-selection
pnpm typecheck:public
pnpm exec tsx scripts/bench-group-selection.ts
pnpm exec playwright install chromium
node scripts/bench-group-selection-browser.mjs
```

The engine probe runs each fixture in a separate process. It exercises 10,002, 100,000 and one million orders in flat, closed, expanded and sparsely filtered reports. It clears and replaces checks, introduces individual exceptions, changes disclosure and cancels in-flight work. Both the 95th percentile of command-start CPU time and the maximum uninterrupted processing turn must stay within 8 ms. It records thread CPU, wall time, completion by action and cancellation separately. Model construction happens before timing.

The React probe mounts the shipped grid in Chromium. It checks that cancelling a group leaves the previous checks intact and that a closed group stays closed across four check and uncheck cycles. It measures time to the first animation frame with correct checkbox state and accepted count. The rows case includes a delayed controlled host and separately reports the wait. The explicit model case uses uncontrolled checks. Use `--smoke` for the 10,002-row browser cases.

## Local observations

All 12 engine cases passed on the development machine. The highest command p95 was 3.04 ms and the longest CPU turn was 5.72 ms. Elapsed time varied with machine load. At one million rows the expanded fixture took about one second for its slowest operation. The closed fixture took 8.18 seconds to replace one third of the IDs under load. Processing remained interruptible between turns. Use the isolated run pinned to the PR head for the merge decision.

The largest engine estimate was 451,408 bytes including 40,960 bytes of temporary space. These estimates charge the old and proposed values and bounded working buffers. They exclude the model indexes, host data and explicitly materialized ID lists. The source-order index carries an additional revision number on reused slots to distinguish a later record with the same ID. In the independent five-cycle retention probe, garbage collection released all retired membership and report references. The array-buffer total was stable across cycles.

## Browser review

The hosted example passed five checks each in Chromium, Firefox and WebKit. They cover the closed-group shortcut, the exception when widening the filter, blocked downloads and a fresh export of exactly order 0017, both narrow layouts and the height of the grid when the status wraps. The narrow grid exports all three fields and announces the same column count. The serializer's `-PARTIAL` suffix describes the grouped report when branches are closed.

Chrome review covered desktop and touch emulation at 320 and 390 CSS pixels. The checkboxes, headers and counts stayed aligned. The mixed state and the 11 of 12 and 3 of 4 counts remained distinguishable at 200% and 400% browser zoom and with forced colors in Chromium. A separate mounted grid exercised RTL, dark mode, pinned and grouped headers, compact controls, Quick Filter, Find and summaries. Six checked records survived hiding one searchable field with Paid applied. Hiding the last searchable field suppressed the checks. Restoring Status under the same grant restored the six checks.

Automated accessible names, states, live messages and focus checks do not establish what a screen reader speaks. NVDA with Firefox, VoiceOver with Safari, physical touch and native input methods still need a device pass.
