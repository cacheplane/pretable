# Per-row selection eligibility verification

[Design](../../../docs/superpowers/specs/2026-12-30-row-selection-eligibility-design.md) · [Plan](../../../docs/superpowers/plans/2026-12-30-row-selection-eligibility.md) · [Selection guide](../../../apps/website/content/docs/grid/selection.mdx)

## Try it in Orders

1. Open **Row selection eligibility** in the selection guide. Clear checks and close West. Check West. The group stays closed with ten eligible checks, two held orders and a total of $7,330.
2. Open West. Focus Cascade and press Shift+Space. Its disabled checkbox stays empty, focus stays on the cell and the grid explains **On hold**.
3. Switch to **On hold**. The two remaining orders total $1,300. The header is disabled. All ten checks are filtered out. **Clear checks** still works.
4. Return to **All pending** without clearing. Put Meridian on hold and release it. West goes from 10 of 10 to 9 of 9 to 9 of 10. Select Meridian again to restore its check.
5. Request **Selected CSV** while Portland and Oakland are closed. Reveal the seven hidden checks. Request the file again. Verify ten data rows, excluding 0002 and 0008.

## Local checks

The full row-model, React, UI and website suites passed. Public type tests, API reports and the production website build passed. The existing group selection and new eligibility browser tests passed together on that build in Chromium, Firefox and WebKit, including 320 and 390 CSS pixels. Run the website smoke suite with a local production server on port 4316. Add Firefox as a third Playwright project to repeat the extra browser pass.

```sh
pnpm --filter '@pretable/react...' build
pnpm --filter @pretable-internal/row-model test group-selection
pnpm --filter @pretable/react test group-selection eligibility
pnpm --filter @pretable/app-website test row-eligibility
pnpm typecheck:public
pnpm api:check
BASE_URL=http://127.0.0.1:4316 pnpm --filter @pretable/app-website smoke row-eligibility group-selection --workers=2
```

The Chrome walkthrough covered the held-row shortcut, disabled filter state, closed-group checking and saved hold and release. The visual audit caught a clipped last row, narrow action layout and low-contrast selected text in forced colors. The corrected example kept the selected reason and ID readable with system colors. Chromium at 200% and 400% browser zoom showed the hold reason and amount without clipping. Separate dark fixtures covered pinned and flat layouts with French and RTL Arabic reasons. Physical touch, native composition, VoiceOver with Safari and NVDA with Firefox remain manual checks.

## Isolated measurements

```sh
pnpm exec tsx scripts/bench-group-selection.ts
pnpm exec playwright install chromium
node scripts/bench-group-selection-browser.mjs
```

Use `--smoke` for 10,002 rows or `--eligibility` to isolate the new fixtures. Use the full commands on separate runners pinned to the reviewed PR head for the merge decision. The PR links the measurements. Machine load makes local wall time a poor predictor of interaction latency.

The engine compares accepted IDs and counts against a reference set over the input orders. The 10,002, 100,000 and one million row cases cover flat data, closed and expanded groups, high cardinality, sparse filters, all allowed, all denied and scattered holds. Measurements include rule execution and distinguish thread CPU from elapsed time. The command-start p95 and maximum uninterrupted CPU turn must each stay within 8 ms. The checking storage estimate includes the old and proposed states and working buffers. The limits are 8 MiB per started million source slots and 1 MiB transient. Model indexes and application records are separate. A retention probe checks that obsolete references are released across repeated cycles.

Each engine fixture reports model construction time, a fixed two-second idle period after construction and heap use on both sides of that pause. This lets pending runtime work from construction settle before the first selection command. No selection work runs during this pause. The fixture keeps every command and turn, including initial evaluation and cancellation. It never forces garbage collection during timing.

The mounted Chromium probe starts cold and reports the full time to the first frame with the expected controls and counts. For source changes it reports synchronous setup separately until the first rule call or synchronous return, whichever happens first. The 60-second settling deadline starts there. Direct commands receive no setup deduction. The probe also reports the controlled host's selection acceptance delay. An explicit model exercises uncontrolled checks. These frame measurements include scheduling and paint opportunities and have no CPU threshold.
