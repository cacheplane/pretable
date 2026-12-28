# Range editing implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply one reviewed scalar to a contiguous single-column selection on a complete local table in one reversible operation.

**Architecture:** Add opt-in checks to the existing history lease and guard confirmation at the store. Resolve targets from the accepted report in React and drive an accessible editor from that snapshot. Both owners share the history and presentation paths.

**Tech Stack:** TypeScript, React, Vitest, Playwright, Chrome, Next.js and pnpm.

[Approved design](../specs/2026-12-28-range-editing-design.md) · baseline 83062e9e

Use focused failing tests first. Gate each task with a design review followed by a code review. Defer implementation commits until the visual audit and Chrome smoke test pass.

## 1. Guard the atomic history operation

- [x] Extend `packages/row-model/src/__tests__/history-controller.test.ts` and `history-model.test.ts`. Start with two rows, one already Ready. Expect two fields in normalization, final validation and policy, one in history. Reject stale unchanged rows, divergent or empty normalization, reentrant invalidation, hung work followed by cancellation, and a veto. Verify redo survives refusals.
- [x] Run `pnpm --filter @pretable-internal/row-model exec vitest run history-controller history-model` before and after implementing. Check legacy edit and paste remain unchanged.
- [x] In `packages/row-model/src/history/{types,controller,command,model}.ts` add an optional range submission contract to an edit lease. Capture all versions before validation. Check one direct field per target and one nonempty scalar after normalization. Invoke the range validator and policy on the complete proposal, then prune unchanged fields. Expose a stable command identifier on successful results for replay.
- [x] Enforce the originating guard through the synchronous write and inside model publication. Require an explicit range-capable rows writer, expose this capability to React, and give that writer all captured versions and a final guard followed by callback-free version checks and an immediate swap. Test a stale unchanged record and invalidation inside the store. Keep history's byte and target checks. Export public types via the row model and `packages/core/src/public_api.ts`. Build with `pnpm --filter '@pretable/core...' build`.

## 2. Resolve and stage the accepted selection

- [x] Add `packages/react/src/__tests__/range-edit.test.ts`. Compare forward, reverse, grouped and offscreen targets against displayed leaf IDs. Reject missing endpoints, hidden or folded columns, disjoint and whole-grid geometry, group endpoints and unsupported editors. Test stale ownership, a locked unchanged target, mixed values, false, normalization and cancellation.
- [x] In `packages/react/src/range-edit/` implement bounded target discovery and a cancellable operation using the reviewed history contract, standard editor semantics and `history/patch.ts`. Define the option as `{ coverage: "complete", columnIds: readonly string[], generation: number }`. Never infer access from another feature. Use report ranks and stable IDs, skip headings, include offscreen rows, honor memory limits, yield regularly and stop on the first refusal. Capture sources before asynchronous validation. Validate again if normalized. Call the model beforeRowChange veto once with the entire normalized batch including unchanged cells. Assert call count and contents.
- [x] Run `pnpm --filter @pretable/react test range-edit` from red to green and verify the public package still builds.

## 3. Connect the dialog, history and focus

- [x] Add `packages/react/src/__tests__/range-edit-surface.test.tsx` covering both owners, controlled selection, disabled and omitted states, cancellation, focus, stale report and permission changes, mixed and normalized inputs, sorting and filtering, undo and redo. Confirm existing editor shortcuts, default grids, remote data, windows, pivots and clipboard remain unaffected.
- [x] Integrate `rangeEdit` with `packages/react/src/{pretable-surface.tsx,public_api.ts}`, `history/{history-controls.tsx,use-history.ts}` and a dedicated hook and dialog in `range-edit/`. Reject legacy writers before review. Require compatible history, complete ready local data and explicit editable fields. Dispose drafts on revocation. Disable competing commands during review. Localize reasons and progress. Retain a bounded command bookmark per originating surface and restore only exact contiguous identities after publication. Clear stale ranges without selecting unrelated rows. Preserve external focus. Suppress the generic announcement, wait for the confirmed report and announce the changed count once. Test delayed publication, stale totals, Find, statistics, previews, exports and revocation.
- [x] Style in `packages/ui/grid.css` using current theme tokens, the approved 16 px insets and 8 px gaps, RTL, high contrast, zoom and narrow touch layout. Keep the viewport mounted. Run `pnpm --filter @pretable/react test range-edit history- selection-statistics` and check types with `pnpm typecheck:public`.

## 4. Publish an example and validation evidence

- [x] Add a website regression under `apps/website/__tests__/` first. In `apps/website/content/examples/range-editing/` create the real five-order example with the Pending filter, both totals and an initial three-cell selection. Verify $160 becomes $100 matching and $160 overall, one Undo restores the range, Redo reapplies. Cover cancellation, locked and stale refusal in tests. Register the example and link it from `apps/website/content/docs/grid/editing.mdx` and `undo-redo.mdx`. Document store obligations, permissions, unsupported data, limits and recovery.
- [x] Exercise actual preparation, validation and commit with a reproducible benchmark under `scripts/`. Time publication as part of the work. Measure small, 100, 1,000 and 10,000 targets flat and grouped, including refusal, late conflict, cancellation and memory. Count resource refusals separately. Keep command p95 and maximum processing turn at 8 ms, report end-to-end latency separately and lower the supported cap if atomic work cannot fit. Record scope, environment and limitations in `status/milestones/`.
- [x] Run `pnpm api`, public type tests, affected suites, format, lint, build and website checks. Add a minor changeset. Visually audit desktop and narrow widths, keyboard, RTL, contrast, zoom and focus in Chromium, Firefox and WebKit including IME and touch. Check VoiceOver with Safari and NVDA with Firefox when available. Record outstanding manual checks. Smoke test in Chrome using real interactions. Review the final diff and fix failures before committing.
**After local validation** — Commit only this feature on the isolated branch. Open a PR targeting main, monitor checks and merge on green. Verify the exact production revision, release workflow and published versions. Preserve the original checkout.
