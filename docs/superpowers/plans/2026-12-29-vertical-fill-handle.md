# Vertical Fill Handle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Drag a single selected local cell down to review an atomic Fill Down, following the [approved design](../specs/2026-12-29-vertical-fill-handle-design.md).

**Architecture:** Use a separate opt-in, private gesture state, indexed row geometry and a single accepted selection handoff into the existing guarded session. The model, history writer, toolbar and window contracts stay intact.

**Tech Stack:** TypeScript, React, CSS, Vitest, Next.js, Playwright and Chromium.

---

Use the isolated feature worktree. Each task starts with a failing test. Require a specification review followed by a code quality review between tasks. Resolve findings before proceeding. Defer all commits until the visual audit and Chrome smoke test pass.

## 1. Eligibility, pointer math and selection handoff

- [x] Add failing cases in `packages/react/src/__tests__/fill-handle.test.ts` and `type-tests/react/history.types.tsx`. Run `pnpm --filter @pretable/react test fill-handle --maxWorkers=1`. Cover malformed or missing flags, clipping and bounds, edge scrolling from the last visible source, typed IDs, column exclusions, 1, 15 and 16 destinations and no value reads during tracking.
- [x] Extend `packages/react/src/range-edit/area.ts` with `fillHandle?: boolean`. Require `fillDown === true` when enabled. Reuse the existing range rules for a possible two-cell selection. Add pure helpers in `packages/react/src/range-edit/fill-handle.ts` for eligibility, geometry, downward threshold, edge stepping and proposed selection. Use the difference of data ranks, enforce 1–15 destinations and preserve typed IDs. Use a 24 px edge band and clamp elapsed-time movement to 480 px/s, 16 px and half the viewport. No DOM or writes in these helpers.
- [x] In `packages/react/src/range-edit/use-range-edit.ts` expose an internal eligible source and a drop action, separate from the toolbar. Capture current identity, reject invalidation, publish one range anchored at source and wait for exact acceptance in the first committed render, forcing reconciliation if ignored. Discard delayed, transformed or revoked requests. Only then call existing Fill Down open. Add focused React hook tests for both selection owners in `packages/react/src/__tests__/fill-handle-drop.test.tsx`. Keep notices localizable in `packages/react/src/messages.ts`. Rerun tests, typecheck and update `packages/react/react.api.md` via the workspace API command.

## 2. Surface gesture and feedback

- [x] Add failing tests to `packages/react/src/__tests__/fill-handle-surface.test.tsx` for separate opt-in, press, 4 px downward motion, untouched selection while dragging, review on release, cancel, stale work, pointer cleanup, Undo, controlled acceptance and refusal. Run `pnpm --filter @pretable/react test fill-handle --maxWorkers=1`.
- [x] Use a focused hook/component under `packages/react/src/range-edit/` and small integration points in `packages/react/src/pretable-surface.tsx`. Keep the handle off touch-only input and disjoint, busy, clipped and incompatible cells. Avoid interfering with the existing marquee, IME, scrolling, row activation and cell controls. Scope tracking by owner and pointer, detach on every exit and suppress only a drag-generated click. Resolve the latest row on release even before a queued frame. Use measured geometry and typed IDs across virtualized rows, groups, pinned boundaries and height changes. Stop on invalidation and support backtracking from the first excess row.
- [x] Style in `packages/ui/grid.css` with existing tokens, an 8 px square and 2 px keyline, 24 px internal target, dashed destination segments, unobtrusive counts, RTL, dark and forced colors. Localize descriptions, settled reasons and safe labels. Reuse the existing review, history and focus recovery. Run `pnpm --filter @pretable/react test fill-handle range-edit row-activation --maxWorkers=1`, `pnpm --filter @pretable/ui test` and React typecheck. Include real-browser coverage in the next task.

## 3. Interactive guide and browser proof

- [x] Read `apps/website/AGENTS.md` and the installed Next.js guides. Add red tests in `apps/website/__tests__/range-editing.test.tsx` and `apps/website/e2e/fill-handle.spec.ts`. Preserve all existing Orders scenarios. In `apps/website/content/examples/fill-down/{PriorityGrid.tsx,orders.ts,orders.module.css}` offer a clear single-source drag scenario and enough rows for valid and oversized edge scrolling. Document enabling, recovery, limits and alternative controls in `apps/website/content/docs/grid/editing.mdx`. Refresh generated files with `pnpm --filter @pretable/app-website examples:gen`.
- [x] Exercise real pointer actions, reverse correction, max size, stale and locked cases, keyboard alternative, scrolling and cross-browser cancellation. Run `pnpm --filter @pretable/app-website test examples-registry-guard range-editing --maxWorkers=1`, build and run `BASE_URL=http://127.0.0.1:3393 pnpm --filter @pretable/app-website exec playwright test e2e/fill-handle.spec.ts e2e/range-editing.spec.ts e2e/range-selection.spec.ts --workers=1`. Repeat with Firefox via a temporary config.
- [x] Extend `scripts/bench-range-editing{,-frame}.mjs` for mounted drag, cancellation, oversize and correct-frame measurements. Keep the existing 10,002-row flat/grouped model and application fixtures, 1 MiB and both 8 ms limits. Measure drop through accepted review and confirmation separately from frame latency. First verify an incorrect drop fails, then run `node scripts/bench-range-editing.mjs --correctness-only`. Include retries, repeated edge scroll and cancellation retention checks.

## 4. Release checks

- [ ] Add a minor fixed-group `.changeset/vertical-fill-handle.md`, record evidence in `status/milestones/2026-12-29-vertical-fill-handle/README.md`. Run `pnpm format`, targeted ESLint, `pnpm typecheck:public`, `pnpm api:check` and full React tests. Complete final review. Visually audit real grids at desktop and 320 px, dark, RTL, forced colors, pinned and variable-height grouped layouts, 200% and 400% zoom. Use Chrome DevTools to drag, review, cancel, fill and undo. Track physical pen, touch, IME and screen readers separately.
- [ ] Only after the user-requested precommit checks pass, stage intended files, commit, push and open a PR to main.
- [ ] After pushing, run full timing on an isolated runner. On a separate validation branch rooted at the PR head add only the read-only workflow from `488b9a27:.github/workflows/range-editing.yml` with its branch trigger adjusted, checkout `ref` pinned to the full feature SHA and `test "$(git rev-parse HEAD)" = <feature-sha>` before building. Report results in the PR and repeat for any new feature commit. Require green PR checks and isolated timing for the same SHA. Verify the squash merge, version PR, release workflows, npm versions and production revision and repeat browser smoke on the deployed example.
