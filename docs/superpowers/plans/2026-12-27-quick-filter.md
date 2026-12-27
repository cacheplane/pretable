# Quick Filter implementation plan

> **For agentic workers** — Use @superpowers:subagent-driven-development and
> @superpowers:test-driven-development. Each numbered task starts with a
> failing focused test and ends with scope review followed by quality review.
> Hold every commit until a visual audit and Chrome smoke pass on the complete
> change. Stage only reviewed paths in the isolated worktree.

**Goal** — Let readers filter a complete local report by authorized displayed
text without losing their other predicates, selection or all-input summary.

**Architecture** — A scoped presentation binding supplies safe readers to
the existing local row model. A query transition derives one immutable result
for grouping, membership, counts and summaries. React owns the draft and the
dock, and gates asynchronous consumers on the committed revision and grant.

**Tech stack** — TypeScript, pnpm, React 18/19, Vitest, Next.js, Playwright.

[Approved design](../specs/2026-12-27-quick-filter-design.md) · Base `0acb54ca`

### 1. Local model and matching

- [x] Add `packages/row-model/src/__tests__/quick-filter.test.ts`. Run
      `pnpm --filter @pretable-internal/row-model test quick-filter`.
      With Q1/100, Q2/20 × 3 and Q2/null expect three records, $60 filtered,
      $160 all, even after collapsing Q2. Show the failure before adding
      the capability. Exercise the flat path and nested OR as well.
- [x] Add `packages/row-model/src/quick-filter.ts`. Parse at most 512 UTF-16
      units with Unicode whitespace splitting, NFC and locale case folding,
      at most 32 distinct terms. Track missing terms per record and stop
      reading once all are found. No joined strings or text corpus. Add
      optional local `quickFilterText` to `column-types.ts`, preserving its
      absence through query capture, equality, canonicalization and copies.
      Reject nonempty text on unbound, external and remote models before
      reads or transport. Use an internal owner-checked binding with an
      immutable scope identity, locale, and approved row readers. Provide
      a committed matching leaf count independent of collapse or summary leases.
- [x] Expose typed grants on both overloads in
      `packages/core/src/create-local-row-model.ts` and export types from
      `public_api.ts`. Test default IDs and custom accessors. Hold an enabled
      initial query until binding with no leaked results. Reject nonempty
      requests on unsupported models. Exclude text via `remote/types.ts`
      and refuse it before transport in `remote/query.ts`.
- [x] Update `create-local-row-model.ts`, `compiled-query.ts`, `query-equality.ts`,
      `distinct-values.ts`, `types.ts` and the cooperative transition paths.
      AND the text verdict after typed tests. Include scope identity in
      reuse decisions and handle same-text rebinding. Cancel and invalidate
      on detach or replacement. Bypass synchronous fast paths for changes
      and Clear. Ensure rows, edits, transactions and filtered distinct
      values use the same predicate. Test reentrancy, supersession, failures,
      stale readers, limits, locale, disabled shape and no denied reads.
      Repeat the focused command, run row-model typecheck and build core.

### 2. Local React binding, draft and toolbar

- [x] Add `packages/react/src/__tests__/quick-filter-surface.test.tsx`.
      Run `pnpm --filter @pretable/react test quick-filter --maxWorkers=2`
      before wiring controls. Cover both wrappers, explicit model, controlled
      echo and rejection, observers, unsupported modes, SSR and strict remount.
- [x] Create `packages/react/src/quick-filter/{source,use-quick-filter,bar}`
      as TS or TSX. Reuse Find display semantics with an independent complete
      grant and generation. Check schema and reader identity before use, skip
      synthetic, hidden, folded, unfilterable and checkbox leaves. Validate safe
      providers and detach on scope loss. Keep one presenter per explicit
      model. Coordinate current requests with `pretable-model.ts` and the
      query channels in `pretable-surface.tsx` including pending column edits.
- [x] In `pretable.tsx`, `pretable-surface.tsx`, `find/bar.tsx`, `messages.ts`,
      `public_api.ts`, `remote/remote-surface.tsx` and `packages/ui/grid.css`
      expose local-only options, localize statuses, share one measured dock
      below grouping. Use 52 px standard, 16 px insets, 8 px gaps, 32 px
      controls, 44 px coarse targets. Wrap before clipping. Keep the viewport
      mounted. Use 200 ms debounce, Enter/blur flush, Escape and Clear,
      IME, prior result labels, error recovery and settled speech. Gate
      unsafe paint synchronously. Cover no stale counts, scope changes, layout,
      filtering inside collapsed groups and Find interaction. Re-run focused
      tests, UI tests, lint and typecheck. Document the boundary for task 3.

### 3. Consumers, exports and compatibility

- [x] Add `packages/react/src/__tests__/quick-filter-consumers.test.tsx` and
      failing projection tests under `packages/react/src/__tests__`.
      Run `pnpm --filter @pretable/react test quick-filter --maxWorkers=2`.
      Exercise a direct column whose custom text reads a denied dependency.
- [x] Wire `pretable-surface.tsx`, `excel/projection.ts`, workbook sessions,
      selection statistics, pivot and clipboard actions to the committed
      revision. No stale files, previews, grid copy or writes while pending.
      Check selected CSV intersections, no widening, Excel transitive fields
      including required computed entries for custom providers, pivot refusal,
      selection by ID, edit replay, and summary authority. Verify existing
      behavior with the feature absent. Repeat focused tests and related suites.
- [x] Add `type-tests/react/quick-filter.types.tsx`, check remote exclusion,
      grant inference and local query types. Run `pnpm typecheck:public`,
      `pnpm api` after builds, inspect the reports and add a minor changeset
      in `.changeset/quick-filter.md`. Check packed React compatibility.

### 4. Hosted example and guide

- [x] Read `apps/website/AGENTS.md` and relevant installed Next.js docs.
      Add `apps/website/e2e/quick-filter.spec.ts` for /docs/grid/quick-filter.
      Check failure against baseline. Add a five-order example under
      `apps/website/content/examples/quick-filter`, preserving existing Find.
      Enable Quarter filtering and both summary scopes. Test the six design
      states, mobile, keyboard, Find and the distinction between zero and blank.
- [x] Add `apps/website/content/docs/grid/quick-filter.mdx` with real API,
      access, failure and scope examples. Link from filtering and Find.
      Refresh navigation, registry and sitemap as needed. Run
      `pnpm --filter @pretable/app-website examples:check` and the website
      tests. Start the production build on 127.0.0.1 port 3417. Set
      `BASE_URL=http://127.0.0.1:3417` on both Playwright runs. Use
      `pnpm --filter @pretable/app-website exec playwright test e2e/quick-filter.spec.ts`
      and `pnpm exec playwright test --config temp/qf/firefox.config.ts quick-filter.spec.ts`.
      The local config extends the website config with its absolute test
      directory and a single Desktop Firefox project.

### 5. Performance and release evidence

Local profiling found repeatable long pauses during summary construction and
whole-population slot copies at publication. Keep both 8 ms thresholds and
review the measured fixes separately before the isolated run.

- [x] Reduce per-row allocation and duplicate work in summary transitions.
      Preserve both scopes, custom aggregates, replay and old snapshots.
      Cover corrected and deleted records during a build.
- [x] Bound publication work in flat and grouped transitions, including
      deltas, old snapshots, canceled requests and slot reuse. Check the
      complete benchmark again after each change.
- [x] Reuse compatible grouped records for changes to Quick Filter alone.
      Verify no duplicate display calls, no stale membership after replay,
      and accurate ordering even for custom aggregates.

- [x] Add `scripts/bench-quick-filter.mjs` and a browser fixture using the
      real local model. Begin with assertions against an independent reference
      and prove mismatches fail. Exercise 100k and 1m cells, flat and grouped,
      sparse, dense, no match, formatted and long values, revisions, rapid
      reversals, Clear and access changes. Verify identities, summaries, counts,
      stale commits, denied reads, cache growth and cancellation. Measure
      command p95 and longest full processing slice independently of paint
      and elapsed latency. Use strict 8 ms limits on an isolated runner.
- [x] Rebuild `pnpm --filter '@pretable/react...' build` before every
      local and hosted run to refresh the bundled row model. Run
      `node scripts/bench-quick-filter.mjs --correctness-only` locally.
      Record processing, elapsed, paint and memory evidence and limitations in
      `status/milestones/2026-12-27-quick-filter/README.md`. Keep the strict
      run separate from correctness. Recheck disabled and Find-only scrolling.
- [x] Review combined diff. Audit desktop, 320 px, intermediate layouts,
      zoom, RTL, forced colors and dark mode. Smoke test real Chrome before
      committing, including totals, selection, keyboard and Find. Run package
      and website checks. Commit after review, run strict performance checks,
      and publish the feature PR. Distinguish physical assistive checks from
      automated evidence.

After final CI, merge the exact reviewed head on green. Verify main, the
hosted example and the released packages.
