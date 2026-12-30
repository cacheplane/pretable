# Local Batch Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people stage up to 16 unrelated scalar cell edits, review them, then atomically save or discard them in a complete local grid.

**Architecture:** Keep one private draft session per surface above the committed row model. Extend the shared history controller with a short, guarded multi-field edit at save time. Reuse typed editors and the atomic range writer, preserving the current filter, output, replay and windowing contracts.

**Tech Stack:** TypeScript, React, Vitest, Playwright, Chrome, Next.js, pnpm.

---

Use the [approved design](../specs/2026-12-29-local-batch-editing-design.md) as the acceptance contract. Work in the dedicated worktree on `blove/local-batch-editing` from 933d8e3c. Use @superpowers:test-driven-development and @superpowers:requesting-code-review. Run each new test before changing production code and check that its failure matches the missing behavior. Get independent spec review followed by quality review on each task, fix findings and repeat before advancing. Defer **all commits** until the visual audit and Chrome smoke test pass.

### Task 1. Guard multiple fields through history

- [x] In `packages/row-model/src/__tests__/history-batch.test.ts`, exercise rows and model owners. Capture two fields on one row and one on a second row. Assert `expect(history.getSnapshot().undoCount).toBe(1)` after Save. Assert exact inverse and replay including absent fields. Run `pnpm --filter @pretable-internal/row-model test history-batch` to see missing batch support.
- [x] Extend `packages/row-model/src/history/{controller,types,command,budget,model}.ts` where needed. Expose a batch capability for an owner-bound read of authorized row version/currentness before async admission, policy/barrier guarding and a short edit lease for Save. Reuse the synchronous compareAndSwapRange callback with every unique target version, one replacement per row and existing policy checks. Keep edit direction and add batch count metadata for replay labels. Refuse unsupported writers.
- [x] Bind ordered unique row/key/column proposals to exact originals and reviewed scalar values. Reject identity dependencies, duplicate keys, stale source or policy, changed normalization, unsupported values, cancellation and any partial confirmation. Guard after waits and before swap. Charge working bytes including drafts and candidates, with 16 targets and 1 MiB combined. Preserve normal lease paths and publication matching, including a newer authoritative revision.
- [x] Test hostile normalization, reentrancy, locks, cancellation, conflict and replay. Run `pnpm --filter @pretable-internal/row-model test history`, then `pnpm --filter '@pretable/react...' build`. Expect green. Review the public boundary and history behavior.

### Task 2. Isolate draft state and validation

- [x] Create `packages/react/src/batch-edit/session.ts` and `packages/react/src/__tests__/batch-session.test.ts`. Start with the five Orders fixture and test `0002.status = Ready`, `0003.amount = 55`, `0005.priority = High`. Expect three draft cells, zero writes, saved sum 160 and one command after save. Run `pnpm --filter @pretable/react test batch-session` to see the missing session.
- [x] Implement grant and direct-field admission, allowlisted typed values, bounded private snapshots and first-edit ordering. Capture original presence and authoritative version before permission waits. A second edit reuses the base, returning to the original removes the change. Support hidden entries and fresh review acknowledgement, individual revert, whole-row conflict use-current or explicit reapply, cancellation, purge, failure, save and publication acknowledgement. Notify only on meaningful transitions. Keep no open lease while drafting.
- [x] On Save freeze the proposal. Validate editability on saved records, validate proposed fields against one complete candidate per row, and call model beforeRowChange once for the ordered set. Verify exact permissions, version and view at every wait and final confirmation. Handle async refusal and late answers, barriers and grant loss. Keep the grid busy until a confirmed publication or a newer matching revision without retry. Supply a typed interface for Task 3.
- [x] Exercise typed blank/zero/false, edited-twice, limits, hidden rows, concurrent updates, multiple surfaces, two-field veto and delayed publication in both owners. Run `pnpm --filter @pretable/react test batch-session history` and `pnpm --filter @pretable/react typecheck`. Review.

### Task 2b. Bound mixed grouped updates

The million-row nested run exceeded the command budget on Undo. A single change to filter membership currently sends every otherwise stable value change through full removal and reinsertion. Keep the budget and the workload.

- [x] Reproduce excessive group work in `packages/row-model/src/__tests__/grouped-paste.test.ts` with 16 reviewed changes, one leaving or entering a filter and 15 stable corrections. Assert both totals, grouped order and counts, journal and replay against a rebuilt report.
- [x] In `transaction-draft.ts` and `group-index.ts`, reuse scalar updates on unchanged paths and touch leaf indexes only when membership changes. Preserve the fallback for changes to group keys or order, blank groups, non-scalar aggregates and incompatible query plans. Run row-model tests and the nested command probe. Review before advancing.

### Task 3. Integrate the grid, review and recovery

- [x] Add `packages/react/src/__tests__/batch-editing.test.tsx` and `type-tests/react/batch-editing.types.tsx`. Mount both owners with `batchEdit={{ coverage: "complete", owner: "orders", generation: 0, columnIds: ["status", "priority", "amount"], rowLabel: id => String(id) }}`. Run `pnpm --filter @pretable/react test batch-editing` and see missing UI. Test option-off, unsupported modes and stale commands.
- [x] Connect `packages/react/src/{pretable,pretable-surface}.tsx`, `surface-types.ts`, `public_api.ts`, `messages.ts`, `use-cell-edit-controller.ts`, `history/`, `remote/remote-surface.tsx` and new `batch-edit/` hook/components. Keep state surface-local. Share command guards across gestures, callbacks and grid handle. Use the existing editor lifecycle with batch capture before admission, parsing, Tab, boolean and IME behavior, and stage without writing. Paint drafts only in data cells. Reconcile hidden counts, pinned layouts, focus, row labels and owner loss.
- [x] Build a localized responsive review panel with saved/draft values, Revert, corrections, conflict comparison, explicit discard, cancel, hidden confirmation, count and Undo. Use `packages/ui/grid.css` and existing theme tokens. Keep actions below summaries. Verify keyboard navigation, return focus, accessible states and single speech. Prevent alternative writes, pivot switches, Find and history bypass. Label saved totals, statistics and output. Exercise range precedence, copied values, CSV/Excel and access loss during output.
- [x] Run `pnpm --filter @pretable/react test batch-editing batch-session range-edit group-selection history quick-filter`, `pnpm --filter @pretable/ui test`, `pnpm -r --filter './packages/*' build`, `pnpm api`, and `pnpm typecheck:public`. Check generated reports and expected type errors. Review integrations and option-off compatibility.

### Task 4b. Verify immutable application publication

- [x] Reproduce the 33 ms publication turn on a 100,000-row nested report. Include synchronous grid publication in the command budget for Save, Undo and Redo. Keep host array materialization separate.
- [x] Test sparse immutable echoes through the mounted React surface and row model. Reuse atomic replacement for up to 16 same-ID changes and the normal fallback for structural changes. Preserve ordinary setRows integrity checks. Review the engine and benchmark.

### Task 4c. Wait for batch replay publication

- [x] Test a delayed host echo through Save, Undo and Redo. Confirm the grid reports busy and holds back completion announcements and new writes while updated rows are outstanding.
- [x] Tie acknowledgement to the displayed snapshot for every touched ID. Release on a matching newer update, barrier, owner loss or unmount. Verify unrelated range and ordinary history behavior. Review.

### Task 4d. Reduce private index allocations for immutable batch rows

- [x] Profile the isolated million-row outliers. Measure row comparisons separately from report updates and capture CPU stacks during publication.
- [x] Reuse transient builders for initial built-in group indexes and scalar summary acquisition in opted-in application-owned grids. Preserve membership, ordering, custom callbacks, default paths and progress during ongoing host writes. Mirror the real grid constructor in the benchmark. Keep every measured sample and both 8 ms gates.

### Task 4. Deliver the real example and validation

- [x] Read `apps/website/AGENTS.md` and installed Next guides. Create `apps/website/__tests__/batch-editing.test.tsx` and `apps/website/e2e/batch-editing.spec.ts`. Run `pnpm --filter @pretable/app-website test batch-editing` before the demo. In the real grid assert $160/$160 before Save, $175/$195 after Save, Undo back to five Pending and Redo to four. Include hidden confirmation, conflict, invalid input, discard and narrow layouts.
- [x] Build `apps/website/content/examples/batch-editing/` and update `apps/website/content/docs/grid/{editing,undo-redo}.mdx` plus related output and selection guides. Show both ownership contracts, permission boundaries and recovery. Run `pnpm --filter @pretable/app-website examples:gen` and tests. Add `.changeset/local-batch-editing.md` covering four aligned public packages. Review.
- [x] Add `scripts/bench-batch-editing.mjs` and a mounted browser fixture, with evidence in `status/milestones/2026-12-29-local-batch-editing/README.md`. Exercise 1/8/16/17 edits in flat/grouped reports of 10,002/100,000/1,000,000 rows with both ownership types and refusals, cancel, discard, replay and delayed host publication. Separate CPU p95 and longest processing turn (both ≤8 ms) from wall, validation, host wait and correct paint. Check retained memory. Run the probe locally, investigate outliers and report local results.
- [x] Run `pnpm test`, `pnpm typecheck`, `pnpm typecheck:public`, `pnpm api:check`, `pnpm lint`, `pnpm format` and `git diff --check`. Use `pnpm --filter @pretable/app-website dev --port 3217` and `BASE_URL=http://127.0.0.1:3217 pnpm --filter @pretable/app-website smoke batch-editing`. Exercise Firefox separately. Before committing, use Chrome DevTools MCP in installed Google Chrome to start Batch edit, stage the three corrections, inspect hidden changes, save, undo, redo, discard and exercise conflict recovery. Audit Chrome desktop and 320px, zoom, RTL, dark, forced colors, pinned columns, keyboard, touch emulation, hidden drafts and recovery. Report manual device limits. Resolve issues, repeat tests and obtain final diff review.
- [ ] After these checks stage only reviewed files, run `git diff --cached --check`, then `git commit -m "feat: review and save local batch edits"` and `git push -u origin blove/local-batch-editing`. Open a PR to main. Require green CI and isolated timings on a read-only workflow pinned to the PR SHA. Verify merged SHA, live example and release workflows through registry publication. Recheck the original checkout.
