# Multi-measure pivot implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compare up to four independent values in the local pivot and inspect the authorized records behind each value and total.

**Architecture:** Extend one sparse projection and one session with a separate typed multi-measure entry point. Adapt the React report to an ordered sequence of column and measure keys while keeping its existing source grid, pivot settings and detail dialog.

**Tech Stack:** TypeScript, React, pnpm, Vitest, API Extractor, Playwright and Next.js.

---

Follow the [approved design](../specs/2026-12-25-multi-measure-pivot-design.md). Use a fresh implementer for each task, then review against the specification and review code quality. Resolve findings before advancing. Keep changes uncommitted until the visual audit and real Chrome smoke test pass. Use an isolated worktree based on main.

### Task 1. Headless model, public core types and invariants

- [x] Add regression cases to `packages/row-model/src/__tests__/pivot.test.ts` or adjacent `pivot-multi.test.ts`. Run `pnpm --filter @pretable-internal/row-model exec vitest run pivot` to see the new cases fail.
- [x] In `packages/row-model/src/pivot-types.ts`, add PretableMultiPivotConfig (rows, columns, ordered tuple of two to four measures), PretableMultiPivotReport, PretableMultiPivotResult and keyed measure descriptors. Export through `packages/core/src/types.ts` and `packages/core/src/public_api.ts`. Preserve the existing single config, results, addresses and numeric third details argument.

```ts
const result = await session.buildMulti({
  rows: "region",
  columns: "quarter",
  measures: [{ kind: "count" }, { kind: "avg", field: "amount" }],
}).finished;
if (result.status === "ready") {
  const average = result.measures[1]!.key;
  result.lookup(null, null, average);
  result.details(null, null, average, 50);
}
```

- [x] Update `packages/row-model/src/pivot-projection.ts` and `pivot.ts` to normalize both inputs once, validate every measure and permission before traversal, reject duplicates and produce immutable keys by kind and field. Keep one traversal, shared axes and match counts, independent accumulators for each populated intersection, row, column and grand total. Use existing numeric admission and typed addressing. Derive details from the selected measure and original filtered revision. Reject unknown keys.
- [x] Enforce 100 generated data leaves plus separate total leaves, 50,000 populated measure intersections, 32 MiB including current and candidate, and pages of up to 100 records. Preserve yielding, cancellation, stale invalidation, revocation and atomic replacement. Keep the sole active detail page across both paths.
- [x] Compare all margins and intersections to individual reductions. Cover weighted average, missing, zero, NaN, infinities, count, 2–4 values, duplicate fields, typed keys, pagination, reordering, failure at limits and supersession across APIs. Run the pivot suite again and `pnpm --filter '@pretable/core...' build`. Expect all passing. Review before Task 2.

### Task 2. React settings, report and drill-through

- [x] Extend `packages/react/src/__tests__/pivot.test.tsx` or adjacent `pivot-multi.test.tsx` and `type-tests/react/pivot.types.tsx`. Verify failures using `pnpm --filter @pretable/react exec vitest run --environment jsdom pivot`.
- [x] Support `pivot={{ scope, config: { rows: "region", columns: "quarter", measures: [{ kind: "count" }, { kind: "avg", field: "amount" }] } }}` in `packages/react/src/pivot/messages.ts`, `runtime.ts` and `use-pivot-view.tsx`. Re-export the new types in `packages/react/src/public_api.ts` and check named imports from both packages in `type-tests/react/pivot.types.tsx`. Preserve single config consumers and external controls. Use semantic equality, atomic Apply, Cancel, view switching, pending drafts and permission invalidation.
- [x] In `settings.tsx`, implement labelled field/aggregation rows, add, move, remove with focus retention, limits, projected width and duplicate validation. Keep the 8 px rhythm, 16 px gutters, responsive drawer, RTL and localization.
- [x] In `report.tsx`, flatten by column key then measure key, including the total group. Use the same geometry for two header tiers, data, totals, ARIA indices, page size and keyboard navigation. Preserve single tier for one measure. Keep source folds independent. Format by measure and field. In `details.tsx` bind inspection, contribution reasons, stale reopen and focus return to the exact measure, including fallback when an address vanishes.
- [x] Test the settings limits, draft roundtrip, external controls, totals, missing values, focus after reordering, keyboard edges, data and scope changes. Run the full React pivot suite and `pnpm typecheck:public`. Review before Task 3.

### Task 3. Hosted example, documentation and browser regression coverage

- [x] Add coverage in `apps/website/e2e/pivot.spec.ts` for the hosted comparison, inspecting a weighted total, changing measures, keyboard, draft cancellation and alignment at wide and narrow sizes. Keep the single-measure fixture covered.
- [x] Follow `apps/website/AGENTS.md`. Update `apps/website/content/examples/local-pivot/OrderPivot.tsx`, `example.ts`, `orders.ts` and `scope.ts` as needed. Explain setup, limits, examples, access and typed lookup in `apps/website/content/docs/grid/pretable-surface.mdx` and `tool-panel.mdx`. Update other conflicting single-measure guidance. Keep saved views, server pivots and extra dimensions deferred.
- [x] Run `pnpm --filter @pretable/app-website examples:gen`, website typecheck and `BASE_URL=http://127.0.0.1:3498 pnpm --filter @pretable/app-website exec playwright test e2e/pivot.spec.ts --workers=1` against the local dev server. Require Chromium and WebKit passes. Review before final integration.

### Integration and publication

- [x] Extend `scripts/bench-local-pivot.mjs` to exercise sparse and dense one, two and four measure inputs. Compare independent results and measure elapsed time and memory. Preserve the 8 ms processing limits. Distinguish loaded-machine evidence from quiet timing runs. Check existing `apps/bench/tests/pivot.spec.ts` and add coverage for grouped scrolling.
- [x] Generate and inspect `packages/core/core.api.md` and `packages/react/react.api.md` with API Extractor local mode. Add `.changeset/pivot-measures.md` for an aligned minor release. Run `pnpm api:check`, public type checks, formatting, lint, affected tests, packaging and final code review. Address regressions and rerun.
- [x] Use Chrome DevTools on the hosted example before committing. Inspect dark and light layouts, zoom, desktop and drawer, overflow, keyboard activation and focus, missing values and total alignment. Record checks and remaining manual screen-reader or idle-machine evidence separately.
- [ ] Only after review and browser checks, commit and push the scoped changes. Open a PR to main, verify all applicable checks at the exact head, squash merge on green and verify production commit, smoke tests and release workflow.
