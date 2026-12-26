# Selection statistics implementation plan

> **For agentic workers** — Use @superpowers:subagent-driven-development and
> @superpowers:test-driven-development. Review each task for scope and then
> quality. Hold commits until the visual audit and Chrome checks pass.

**Goal** — Let readers verify selected amounts in complete, authorized local
tables without changing the report.

**Architecture** — Derive the cell union from committed indexed ranges,
visual column order and data ranks. A cancellable calculation owned by each
React surface supplies a measured strip below existing totals. Keep this
out of the selection reducers and public grid handles.

**Tech stack** — TypeScript, React, Vitest, Playwright, Next.js and pnpm.

[Approved design](../specs/2026-12-26-selection-statistics-design.md)
· Baseline `8e6561a2`

---

### 1. Bounded local calculation

Work in `packages/react/src/selection-statistics/` with a pure
`calculate.ts` and `packages/react/src/__tests__/selection-statistics.test.ts`.

- [x] Start with the spec's eight examples. Run
      `pnpm --filter @pretable/react exec vitest run selection-statistics.test.ts`
      and verify the missing calculator failure.
- [x] Bind a snapshot, cell ranges, ordered column definitions and allowlist.
      Resolve endpoints through `dataIndexOf` and visual IDs including the
      checkbox sentinel. Drop synthetic cells after resolving. Check access
      for the entire union before any value read. Return unavailable for an
      unresolved extent or failure.
- [x] Expose a resumable calculation with no React or timer dependency.
      Merge inclusive row intervals per column, in rank order, with bounded
      steps even during preparation. Accumulate distinct counts and compensated
      numeric results. Return idle, single, counts with reason, complete values
      or unavailable. Keep storage proportional to columns and ranges.
- [x] Add randomized rectangular-union comparisons, cancellation, synthetic
      bounds, non-finite and throwing values. Verify zero unauthorized reads,
      zero text accessor calls and no duplicate value reads. Rerun to green.

### 2. React ownership, public contract and accessible strip

Use `packages/react/src/selection-statistics/use-selection-statistics.ts`
and `strip.tsx`. Wire `pretable-surface.tsx`, `pretable.tsx`, `messages.ts`,
`public_api.ts` and the remote props as needed. Test in
`packages/react/src/__tests__/selection-statistics-surface.test.tsx`
and `type-tests/react/selection-statistics.types.tsx`.

- [x] First exercise both local components with
      `selectionStatistics={{ coverage: "complete", columns: ["amount"], generation: 1 }}`.
      Expect the missing region to fail in
      `pnpm --filter @pretable/react test selection-statistics`.
- [x] Add the optional typed contract and localized messages. Reject managed
      remote props at compile time. Suppress unsupported inputs and preserve
      the bare grid DOM and costs when absent. Test partial totals, offset
      zero, external processing, explicit models, pivot and remote boundaries.
- [x] Use the same committed selection and snapshot as painting. Separate
      semantic changes from presentation and scrolling. Invalidate before
      paint. Coalesce changes, yield between slices, cancel on replacement
      and unmount. Test controlled selection, rebuilds, rejected writes,
      edits, history, revocation, shared models, Strict Mode and hydration.
- [x] Reserve the responsive band once in viewport math and render after
      summaries outside the grid. Apply native formatting and translated
      states. Test 150 ms pending and 300 ms settled speech, keyboard and
      pointer release, overflow, narrow layouts and stable focus.
- [x] Rerun the focused tests, `pnpm --filter @pretable/react typecheck`,
      `pnpm --filter '@pretable/react...' build`, `pnpm --filter @pretable/react api`
      and the public type tests from `pnpm typecheck:public`.
      Review `packages/react/react.api.md` for incidental exports.

### 3. Consumer example and browser regressions

Use `apps/website/content/docs/grid/selection.mdx`, a dedicated
`apps/website/content/examples/selection-statistics/` example, the generated
registry and `apps/website/e2e/selection-statistics.spec.ts`.

- [x] Read the local Next.js guidance. Write a browser test for the missing
      example. Use the existing registry conventions and a distinct grid label.
- [x] Show the five West orders. Make it easy to select Amount and compare
      the blank with zero. Keep report totals independent. Explain access,
      multiple ranges, unsupported inputs, native formatting and revocation.
- [x] Run `pnpm --filter @pretable/app-website examples:gen` then
      `pnpm --filter @pretable/app-website examples:check`. Exercise keyboard,
      drag, additive selection, summary isolation, width changes and focus.
      Run `BASE_URL=http://localhost:3417 pnpm --filter @pretable/app-website exec playwright test e2e/selection-statistics.spec.ts --workers=1`
      against the local server. Add a local Firefox project in a temporary
      config extending `apps/website/playwright.config.ts` and run the same
      suite with `--config playwright.firefox.config.ts --project firefox`.
      Verify the documentation build and regressions in the existing suite.

### 4. Performance evidence and delivery

- [ ] In `scripts/bench-selection-statistics.mjs` exercise the real
      calculation on 100k and 1M records, wide mixed columns, 1,000 overlaps,
      drag reversal and revision cancellation. Assert exact results, bounded
      reads, command p95 and maximum slice at most 8 ms. Report elapsed and
      memory separately. Record observations and limitations under
      `status/milestones/2026-12-26-selection-statistics/README.md`.
- [ ] Run `node scripts/bench-selection-statistics.mjs` and check mounted
      grid regressions against baseline. Review disabled behavior, scroll
      and anchor stability. Add a minor React changeset under `.changeset/`.
- [ ] Use a local Playwright fixture with the built React package to exercise
      a bare grid, both summary scopes, group and tool panels, pinned columns
      and short heights in Chromium, WebKit and Firefox. Verify focus, bounds,
      scroll anchors, counts and no layout jump during selection. Record
      unavailable environments separately.
- [ ] Run the package tests, type checks, format, lint and packaging checks.
      Audit desktop, narrow, dark, RTL, zoom and keyboard behavior in Chrome.
      Check real downloads and other grid interactions for regressions where
      affected. Record manual assistive checks separately. Resolve findings
      and get final review before committing only reviewed files.
- [ ] Push the feature branch, open a PR to main, watch all checks and merge
      the tested head on green. Verify production, release automation, public
      package versions and the live example. Keep the original checkout intact.
