# Local pivot tables and drill-through implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Let a reader pivot a complete, authorized local result and inspect every populated intersection and total.

**Architecture:** The local row model owns a sparse projection and revision-bound detail scans. React keeps the table mounted, projects the applied report in its own read-only viewport and edits a separate draft in the existing tool panel. Use the [approved design](../specs/2026-12-18-local-pivot-design.md) as the acceptance contract. Build on main without depending on unmerged history or remote APIs.

**Tech Stack:** TypeScript, pnpm, Vitest, React, Testing Library, CSS, Playwright, API Extractor and Changesets.

---

For each task run the focused test before implementation, verify its expected failure, implement, rerun, lint, format and commit only the task's files. Require separate specification and quality reviews before advancing. Use @superpowers:test-driven-development and @superpowers:requesting-code-review.

### Task 1 — Local projection, ownership and detail pages

- [x] Create `packages/row-model/src/__tests__/pivot.test.ts`. Start with the six orders from the design, filter to Fulfilled and collapse a group. Run `pnpm --filter @pretable-internal/row-model exec vitest run pivot`. Expect missing pivot capability. Reconcile all five measures, axes, both margins, grand total and detail IDs against an independent scan. Include missing values, empty filters, typed keys, zero, infinities and unequal weights.
- [x] Define public types in `packages/row-model/src/pivot-types.ts`. Add an optional local capability to `types.ts` for compatibility with external models. Export through `index.ts`, `packages/core/src/types.ts` and `packages/core/src/public_api.ts`. Target usage (names may follow existing conventions):

```ts
const session = model.createPivot?.(scope);
if (session) {
  const request = session.build({
    rows: "region",
    columns: "quarter",
    measure: { kind: "avg", field: "amount" },
  });
  const result = await request.finished;
  if (result.status === "ready") {
    const total = result.lookup(null, null);
    const page = await result.details(null, null).finished;
    consume(total, page);
  }
  session.dispose();
}
```

- [x] In `packages/row-model/src/pivot.ts` and `pivot-projection.ts`, bind to the committed root in `create-local-row-model.ts`. Traverse sourceOrder using rowPassesFilter. Share typed keys with `distinct-values.ts` and use aggregateTreeBuiltinAggregators. For each match update the pair, both margins and the grand accumulator once. Finalize independently. Use distinct tags for total, typed blank keys and literal Total. Publish ordered axes, counts and immutable lookups. Empty pairs allocate nothing.
- [x] Subscribe to scope before work. Validate complete coverage, inspection, generation, field IDs, numeric type and detail allowlist. Reject manual/partial inputs. Guard reads, cooperative slices, reentrancy and final publication. Invalidate on model commit/disposal and scope changes. Release captured roots on cancellation. Charge current and candidate memory, keys, margins, work and detail storage before allocation. Bound columns to 100, pairs to 50,000 and estimated bytes to 32 MiB. Preserve valid old results on build failure.
- [x] Page through matches asynchronously in source order with one bounded continuation, at most 100 records, approved scalar fields and contribution reasons. Test forward/backward, cancellation, mutation, replacement, access loss, stale handles and reentry. Check limits below, at and beyond capacity including large keys. Run `pnpm --filter @pretable-internal/row-model test` and `pnpm --filter '@pretable/core...' build && pnpm --filter @pretable/core api`. Expect passing tests and only additive API entries. Commit `feat(core): add scoped local pivots and paged drill-through`.

### Task 2 — React table switch, settings and inspection

- [x] Create `packages/react/src/__tests__/pivot.test.tsx`. Run `pnpm --filter @pretable/react exec vitest run --environment jsdom pivot` and verify the missing Pivot action. Test both rows and explicit local model, opt-out, manual/partial/window refusal and scope revocation. Include collapsed groups, stale details, typed focus restoration, no matches, no contributors and paging.
- [x] Add an opt-in `pivot` prop to `packages/react/src/pretable.tsx` and `pretable-surface.tsx`, re-export from `public_api.ts`. Create `packages/react/src/pivot/` modules for runtime, settings, report, details and messages. Use indexed.rowModel and the same host scope as task 1. Subscribe before rendering data. Dispose on replacement and unmount. On revision change clear details and rebuild the applied configuration. Offer Reopen only for an identical populated address. On access loss purge all displayed values and draft fields. Use the normal editor cancellation path. Preserve table scroll, grouping, selection, summaries, hidden grid focus and history semantics.
- [x] Integrate Pivot settings into `packages/react/src/tool-panel/` and the existing surface roster. Respect controlled active section, width, explicit sections, custom controls and disabled panels. Keep draft outside the mounted pane. Implement Layout, Swap, Values, conditional Field, Apply, Cancel, dirty indicator, localized validation, atomic replacement and recovery. Use a modal drawer when cramped. Keep Escape scoped to dialog, resize gesture, pane or drawer. Filter controls continue to affect the applied source.
- [x] Use `packages/ui/grid.css` and the existing summary layout conventions. Render only the visible range of pivot rows with accessible keyboard navigation including margins. Keep typed focus and distinguish collisions. Show measure, filters, match and contributor counts, reasons and bounded navigation in a read-only labelled dialog. Match the approved 8 px spacing, 16 px insets, aligned numeric edges, trailing total and fixed bottom total.
- [x] Verify dirty draft survival across section changes and inspection, Cancel during work, table restoration, narrow layouts, localization and keyboard access. Run `pnpm --filter @pretable/react test`, `pnpm --filter '@pretable/react...' build && pnpm --filter @pretable/react api`, and `pnpm typecheck:public`. Expect green and additive API changes. Commit `feat(react): add pivot settings, report and drill-through`.

### Task 3 — Consumer example, browser and resource verification

- [x] Read `apps/website/AGENTS.md` and the relevant installed Next guides. Add `apps/website/e2e/pivot.spec.ts` targeting a runnable example linked from `apps/website/content/docs/grid/pretable-surface.mdx`. Verify it fails without the example. Start the built website with `pnpm --filter @pretable/app-website exec next start -p 3100` and set `BASE_URL=http://localhost:3100` for both Playwright runs. Include the six orders, a separate large fixture with at least 201 matches for paging and the missing-amount variant, keyboard access, Swap, drawer, detail pages, stale and revoked states, summary alignment and table restoration. Exercise the public packages.
- [x] Add the example under `apps/website/content/examples/local-pivot/` using the registry conventions. Regenerate the examples registry. Document the headless and React contracts, host responsibilities, limits and exclusions in the surface guide and `packages/core/README.md`. Update `ROADMAP.md`, resolve design links against main and add `.changeset/local-pivot.md` for the public minor release.
- [x] Create `scripts/bench-local-pivot.mjs` against the built public model. Measure sparse, skewed and repeated cancellation workloads, total latency, scheduled slice time, commit p95 and retained heap after disposal. Add a dedicated large pivot scrolling case (10,000 rows and 50 sparse column keys) under `apps/bench/tests/pivot.spec.ts` using the bench app and its measured idle frame cadence. Run `pnpm bench:e2e -- apps/bench/tests/pivot.spec.ts --workers=1` against the local bench preview. Keep existing 8 ms processing gates and correctness checks. Record commands, environment and results. Run `node --expose-gc scripts/bench-local-pivot.mjs` and `BASE_URL=http://localhost:3100 pnpm --filter @pretable/app-website exec playwright test e2e/pivot.spec.ts --workers=1` with the website running. Expect reconciled values and responsive layout. Commit `docs: demonstrate and verify local pivot reports`.

### Delivery

- [ ] Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm api:check` and targeted browser/performance gates. Review the complete diff against main. Address failures at their source. Preserve all existing performance thresholds.
- [ ] Push the feature branch, open the PR against main and inspect each required check on its exact head. Merge only after successful validation and green CI. Verify the merge commit, production deployment, public example and release workflow. Report release PR separately if publishing requires another merge.
