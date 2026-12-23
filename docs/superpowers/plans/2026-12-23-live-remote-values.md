# Live Remote Values Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal** Follow stable grouped remote values without losing the reader’s place or showing a mixed result.

**Architecture** One model owns replay, the physical pull clock and the accepted result. A provider attests whole-result stability. The model validates the bounded resident part and prepares a private candidate with each attached view before a single publication. Refresh remains the default.

**Tech Stack** TypeScript, React, Vitest, Playwright and pnpm. Work in the isolated live branch. Follow the [approved design](../specs/2026-12-22-live-remote-values-design.md) including its timing table and adversarial acceptance cases. No changes to manual windows or saved views.

Each task starts with a failing regression, runs the focused suite again after implementation, and ends with a scoped commit, spec review and quality review. From the repo root, run `pnpm --filter @pretable/core exec vitest run src/remote` for core tasks, then `pnpm --filter @pretable/core build` before testing React. Paths below are relative to packages/core/src/remote unless qualified.

## 1. Prove a bounded transition

- [x] Write `__tests__/live-proof.test.ts` and a reusable grouped orders fixture. Materialize A, B and C independently, include excluded-only change C and refuse an equal-count reorder outside the requested range.
- [x] In `types.ts`, `model-types.ts` and the public barrel add optional provider.liveValues.pull(request, signal), model options and controller with stable getSnapshot, pause, resume. Request a watched base, canonical query, target position, exact resident intervals, retained groups and scope union. Return a typed refusal or a fresh watched result with explicit global stability, echoed base and exact evidence.
- [x] Build `live-proof.ts` using existing response validators. Reject wrong provenance, incomplete aggregates, invalid payloads, missing/extra/duplicate evidence and ordinal changes. Rebind unchanged immutable entries to B. Bound and yield work, preserve A. Run core tests and typecheck. Commit the contract and proof.

## 2. Bound scheduling and replay

- [x] Add `__tests__/live-watch.test.ts` and clock tests in `__tests__/live-clock.test.ts`. Exercise B, pending C, omitted C at D, retry after B, gap and close timeout. Verify exactly one start at 999 ms and two at 1,000, including after Pause or cancellation.
- [x] Extend `notification-watch.ts` with optional replay state, latest linked cursor and required successor boundary. Preserve notification-only behavior. Keep one iterator and bounded reconnect, rejecting provisional checkpoints until the required cursor was seen.
- [x] Add `live-clock.ts` and a low priority, no-retry operation in `scheduler.ts`. Recheck current target at dispatch. Charge one shared physical slot until settlement. Keep one pending target across a 100,000-edge burst, enforce monotonic deadlines from enqueue through presentation and prevent idle polling. Test four ignored aborts and a queued cancellation. Commit when core and existing notification tests pass.

## 3. Preserve viewport ownership

- [x] Write `__tests__/live-viewport.test.ts` for disjoint and overlapping owners, detach, 4/5/50/64/65 blocks, delayed timers and old callbacks. Make the focused block start first and check waiter settlement.
- [x] In `viewport-reads.ts`, `create-remote-model.ts`, `model-types.ts` and a viewport owner helper, register bounded owners including headless demand. Share the 64-block ceiling and four starts per slice with the existing 2 ms yield. Preserve previous demand on refusal and retry per owner.
- [x] Capture summary scopes and accepted/deferred intent per owner. On live swap retire A timers and waiters and recompute B demand. Discard on manual replacement. Expose registration, preparation, presentation and release hooks for React. Commit with core viewport, eviction and scheduler tests green.

## 4. Publish one authorized snapshot

- [x] Write `__tests__/live-model.test.ts` using the orders fixture and real model. Cover the option matrix, simultaneous views, totals-only C, one coverage retry then refusal, expiry, revoked ranges/sessions and pinned exports. Assert every subscriber sees only coherent versions.
- [x] Wire `create-remote-model.ts`, `session.ts` and a live coordinator. Keep A active while preparing B. Fence by exact session, generation, query, cursor, access, demand, deadline and owner. Handle denial before stale success. Release unused sessions, close the old watch and require replay through newer notices. Preserve pause and start clock on Refresh.
- [x] In `model-retention.ts`, `model-view.ts` and cache helpers reserve raw, working, staged and retired costs, including topology and view metadata. Validate shared identity and capacity at commit. Test full 5,000 with 100 changed and over-budget refusal. Revalidate on recency-only change. Cancel obsolete reads, transfer demand and swap atomically, holding old charges until presentation/detach. Revoke stalled frames at deadline.
- [x] Run core suite including baseline and all live tests, lint, typecheck and build. Commit only after verifying no mixed frame and no pull in default mode.

## 5. Present updates and reader controls

- [x] Add tests under packages/react/src for StrictMode, option identity, two views with delayed frames, Enter/Space, focus recovery, paused reconnect, range vs session denial and selection at B and C.
- [x] In packages/react/src/remote/{use-remote-model,remote-read-adapter,remote-surface,use-remote-selection,use-remote-navigation} and renderer-dom remote layout, prepare matching layouts using registered demand and budgets. Keep scroll anchor, focus and selected IDs through verified continuity only. Clear ranges and announce once at presentation. Gate copy and CSV on displayed authorization, and block stale actions on delayed roots.
- [x] In packages/react/src/remote-updates.tsx render persistent Pause/Resume, Refresh and safe status. Follow design precedence and coalesce announcements alongside existing feedback. Run `pnpm --filter @pretable/react exec vitest run --environment jsdom remote`, React build, lint, typecheck and existing renderer tests. Commit the reviewed integration.

## 6. Verify and deliver

- [x] Extend apps/bench/src/remote-harness.tsx and tests with a deterministic live provider and keyboard/browser scenarios. Run `pnpm bench:e2e apps/bench/tests/remote-datasets.spec.ts` plus focused live tests. Exercise 1M and 100M with 100 and 1,000 blocks, bursts and 10,000 cycles. Keep 8 ms gates unchanged. Record measurements and outstanding human reader checks separately in status/remote-datasets.
- [x] Document provider proof, compatibility, Pause, selection and failure handling. Add a minor changeset for core and React. Run `pnpm api`, `pnpm api:check`, `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and inspect the diff. Commit evidence and reports. Get final independent review.
- [ ] Push the isolated branch, open a PR against main, investigate failures and merge the reviewed SHA only on green. Follow the version PR and release workflow. Verify the deployed revision, registry versions and package contents. Recheck original checkout.
