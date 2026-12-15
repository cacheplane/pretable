# Local Undo and Redo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give explicit local models and application-owned rows opt-in, bounded, atomic undo and redo for accepted edits and pastes.

**Architecture:** One controller per dataset stores confirmed property transitions. A strict model writer and a synchronous application compare-and-swap writer share the same replay, conflict, budget and ownership rules. React hands gestures to that controller and observes immutable, value-free status.

**Tech Stack:** TypeScript, pnpm 10.12.1, Node 24.20.0, Vitest, React, Playwright, API Extractor.

---

The [approved design](../specs/2026-12-12-local-undo-redo-design.md) controls behavior.
The [verification report](../../../status/local-history/verification.md) includes
both browser gate runs and the large-paste timings. Three of the four original
256-cell workloads exceeded 8 ms at p95. The December 15 grouped-paste
optimization reduced the measured work, with wall time still sensitive to load.
Start at `5dfac818` in the clean `blove/local-history-implementation` worktree.
Keep saved views, managed remote data and its deferred timing series out of scope.
Run heavy builds sequentially. Every task uses @superpowers:test-driven-development
and @superpowers:verification-before-completion. Run each new behavior test red,
then green, before adding the next. Stage only task files, commit, obtain
independent specification then quality review, fix findings and re-review before
advancing. Names below describe the intended boundary and may follow existing
generic conventions. Export public types with TSDoc and no DOM dependencies.

### Task 1 — bounded commands and application writer

**Files:** Create `packages/row-model/src/history/{types,command,controller}.ts`
and `packages/row-model/src/__tests__/history-controller.test.ts`. Export from
`packages/row-model/src/index.ts` for the next task.

- [x] Drive tests with a Map-backed local writer, an async permission gate and
  an explicit owner generation. Run `pnpm --filter @pretable-internal/row-model exec vitest run src/__tests__/history-controller.test.ts --maxWorkers=1`.
  Observe a missing behavior, then implement the smallest passing operation.
- [x] Define typed immutable commands and state, with a controller factory for
  rows. Use a discriminated field state and typed row keys, e.g.
  `type State = {present:false} | {present:true; value:string|number|boolean|bigint|null|undefined}`.
  Start one edit/paste lease before validation. Capture row identity/version
  before waits. The lease supports capacity reservation, cancellation and
  submission of ordered raw cell patches plus accepted/rejected/clipped counts.
  Expose stable getSnapshot, subscribe, undo, redo, clear, cancelPending, dispose,
  external change and identity barrier operations. Never store row references
  or raw clipboard data in a stack.
- [x] Merge by typed ID then string key using Maps. Validate own descriptors
  before reading. Reject touched symbols, accessors, non-enumerable properties,
  objects and exotic row prototypes. Compare presence and Object.is and support
  deletion. Test overlapping setters, signed zero, NaN, bigint, absent versus
  undefined, poison keys and all-skipped/no-op gestures.
- [x] Implement app-owned writes with an immutable proposal, optional async
  normalization restricted to exactly the forward keys, owner-level authorization
  of actual values and a single-use synchronous confirmation of an atomic
  compare-and-swap. Validate expected values, target row versions, approval
  epoch, generation, branch and stack head immediately before commit. Reject
  partial/late/duplicate writes. Replay swaps before/after without normalization.
  Never treat a React render or a promise resolution alone as confirmation.
  Test hidden rows, unrelated changes, rejected/throwing writers, cancellation,
  stale policy and rows, reentrancy, clear during pending redo (including a
  lower conflicting entry), two owners, disposal and listener errors.
- [x] Enforce 100 commands/8 MiB combined and one 1 MiB working allowance.
  Include typed IDs, keys, scalar payloads, both states and container costs.
  Charge pending buffers before retention, including normalized drafts. Expose
  bounded preflight for React's 10,000 target ceiling. Test exact boundaries,
  oversize rejection before writing, oldest eviction, move-without-double-charge,
  and 10,000 operations. Preserve redo on no-op and rejected writes.
- [x] Rerun focused tests, `pnpm --filter @pretable-internal/row-model build`
  and lint. Expect passing assertions and a framework-neutral build.
  Commit `feat: add bounded local command history and confirmed rows writes`.

### Task 2 — strict model commits and public core

**Files:** Extend `packages/row-model/src/{create-local-row-model,transaction-draft,index}.ts`,
add `history/model.ts` and `__tests__/history-model.test.ts` there. Update
`packages/core/src/{create-local-row-model,public_api}.ts`, `packages/core/core.api.md`
and `type-tests/core/history.types.ts` as needed.

- [x] Reproduce partial updates with an unknown final ID. Run
  `pnpm --filter @pretable-internal/row-model exec vitest run src/__tests__/history-model.test.ts src/__tests__/transactions.test.ts --maxWorkers=1`.
  Require history to refuse the batch and the existing transaction to retain
  its ignored-ID behavior. Verify `expect(after.revision).toBe(before.revision)`
  on failed writes.
- [x] Bind one controller to one model, with source-row access by ID through
  the current root. Use a guarded strict draft with real key removal, row
  identity checks, atomic validation and one normal transaction commit.
  Update history before listeners, with no post-write rejection. Preserve
  change journal, summaries, distinct values, query transitions and grouped
  derivation. Use model-bound methods across bundles rather than assuming
  React and core share module-local registries.
- [x] Use seeded randomized command sequences against an independent eager
  oracle. Undo to the exact original field states, source order and aggregate
  totals, then redo to the confirmed result, including normalized values.
  Test target change during veto, unrelated updates, interleaved external
  writes, missing properties, unsafe identity changes, failed derivation,
  undo while hidden by grouping/filtering, data totals and redo after resort.
  Clear on setRows, effective removals, incompatible schema, owner replacement
  or disposal. Check visibility-only changes leave stacks intact. Route external
  committed changed fields to redo invalidation, avoiding dataset scans.
- [x] Expose both factories and types through core, preserving ordinary model
  inference. Run full row-model tests, `pnpm --filter @pretable/core... build`,
  `pnpm --filter @pretable/core api`, core typecheck, lint and core tests.
  Inspect generated declarations. Commit `feat: apply model history atomically`.

### Task 3 — grid gestures, controls and accessibility

**Files:** In `packages/react/src` modify `pretable-surface.tsx`, `pretable.tsx`,
`row-change.ts`, `paste.ts`, `public_api.ts` and edit lifecycle helpers as needed.
Create `history/use-history.ts`, `history/history-controls.tsx`,
`__tests__/history-surface.test.tsx` and `__tests__/history-paste.test.tsx`.
Update `type-tests/react/history.types.tsx` and `packages/react/react.api.md`.

- [x] Start with a failing editable grid test in both modes. Run
  `pnpm --filter @pretable/react exec vitest run --environment jsdom src/__tests__/history-surface.test.tsx src/__tests__/history-paste.test.tsx --maxWorkers=1`.
  Explicitly reject rows writer plus legacy write callbacks, wrong controller,
  manual window or remote inputs before dispatch. Keep disabled grids unchanged.
- [x] Claim the controller before async editing or paste validation and use
  the original captured row and raw setter patch once. Preserve forward model
  vetoes and original paste notification, never invoke them during replay.
  Preflight clipped tiled counts with checked arithmetic before target
  expansion, charge pending candidates/outcomes/diagnostics and batch validation.
  Do not use Object.assign previews or per-cell row copies in history capture.
  Cover boolean toggles, mixed rejection, collisions, clipping, huge tiles,
  all-invalid paste, stale unmount, cancellation and StrictMode.
- [x] Use useSyncExternalStore with stable snapshot and inert fallback.
  Add localized Undo/Redo buttons above the viewport with aria-disabled focus
  guards, conflict clear action and polite feedback. Handle Cmd/Ctrl+Z,
  Shift+Cmd/Ctrl+Z and Ctrl+Y only for the owning grid. Keep native editor,
  composition, menus and nested grids independent. Verify focus, summaries,
  two grids sharing a model, private values never announced, and selection.
- [x] Run focused and existing paste/edit/window suites, React lint/typecheck,
  `pnpm typecheck:public` and `pnpm --filter @pretable/react api`. Inspect
  both declaration reports. Commit `feat: integrate grid undo and redo`.

### Task 4 — working examples, browser and package evidence

**Files:** Create `apps/bench/src/history-example.tsx`, wire it in
`apps/bench/src/app.tsx` alongside the windowed harness, add `apps/bench/tests/history.spec.ts`,
`scripts/probe-local-history.mjs`, `status/local-history/verification.md`
and `.changeset/local-history.md`. Extend `test-fixtures/packed-consumers/types/public-api.tsx`
and the public React and core package READMEs.

- [x] Drive Playwright against a local fixture for each owner. Run
  `pnpm bench:e2e apps/bench/tests/history.spec.ts --workers=1` with explicit
  local PRETABLE_BENCH_BASE_URL. Start with missing controls, then show actual
  confirmed edits, clipboard paste, skip feedback, conflict refusal and keyboard
  undo/redo. Test focus and native editing, filter-hidden target and a veto.
  Assert localized accessible button names and exactly one localized conflict
  announcement without cell values in a real browser.
- [x] Document both working writer examples, normalized values, irreversible
  side-effect exclusions, lifecycle, shortcuts, limits, barriers and error
  recovery. Include a minor changeset for both public packages. Verify actual
  packed core and React consumers can share one controller.
- [x] Measure single edits and fixed-size paste batches on 10k and 1M flat
  and grouped datasets in isolated processes. Separate validation, commit,
  source visits, retained/pending bytes and evictions. Run the 10,000-step
  retention exercise and relevant existing processing/cadence checks. Report
  host limitations and raw results without changing thresholds. Do not rerun
  remote dataset performance tests.
- [x] Run `pnpm typecheck:public`, `pnpm api:check`, `pnpm consumer:check`,
  full affected package tests/lint/typechecks, legacy manual window and eviction
  browser checks, formatting and `git diff --check`. Record exact outcomes.
  Commit `docs: demonstrate and verify local undo and redo`. Complete two-stage
  review and final combined review. Push a draft stacked on #635, never merge
  or publish a release here. Verify the original workspace diff hash.
