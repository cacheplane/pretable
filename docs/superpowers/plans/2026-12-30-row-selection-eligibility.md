# Row selection eligibility implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development with a fresh implementer, specification review and then code review per task.

**Goal** — Keep all readable records in the report and check only eligible matching records. Follow the [approved design](../specs/2026-12-30-row-selection-eligibility-design.md).

**Architecture** — Local snapshots supply saved records and lifetimes. The selection engine owns bounded eligibility data per surface. The React store owns publication and controlled checks. The surface consumes the same decisions for presentation, keyboard commands and selected output.

**Tech stack** — TypeScript, React, pnpm, Vitest, Playwright, Chrome, Changesets.

Work only on the isolated feature branch. For each task observe the new tests fail first, implement, rerun and inspect the diff. Resolve review findings before the next task. Hold every commit until the actual browser walkthrough and visual audit pass.

### 1. Local records and engine

- [ ] Extend `packages/row-model/src/__tests__/group-selection.test.ts` and `packages/react/src/__tests__/group-selection-engine.test.ts`. Use 12 matches including two blocked, closed nested groups, a filtered checked ID and a reinserted ID. Check `total === 12`, `eligible === 10`, `matching === 10`, empty eligibility, exclusions and cancellation.
- [ ] Run `pnpm --filter @pretable-internal/row-model test group-selection` and `pnpm --filter @pretable/react test group-selection-engine`. Verify the missing behavior.
- [ ] In `packages/row-model/src/types.ts` and `visible-index.ts` provide internal saved-record access by slot including filtered rows. Bind it to the immutable report. Use record identity or a reliable delta for changes. Preserve the rule-free path.
- [ ] Extend `packages/react/src/group-selection/engine.ts` and a focused eligibility module. Build a private decision index per surface in cancellable turns. Cache across filters and disclosure. Charge memory for old, proposed and temporary storage. Count eligible matches across all descendants using the committed tree. Use `eligible > 0 && checked === eligible` for removal. Gate leaf, spans, replace, add, all, reconciliation and explicit hidden IDs. Preserve exclusions and mixed ID types. Reject failures without partial publication.
- [ ] Rebuild via `pnpm --filter '@pretable/react...' build` and repeat both suites. Require unchanged legacy assertions, per-grid isolation, bounded evaluation counts on updates and proof of invalid rule handling.

### 2. React authority, controls and public API

- [ ] Add focused cases to `packages/react/src/__tests__/group-selection.test.tsx` or a colocated eligibility suite and `type-tests/react/group-selection.types.tsx`. Run `pnpm --filter @pretable/react test group-selection eligibility` and verify blocked gestures or invalid counts fail.
- [ ] Extend `packages/react/src/group-selection/use-checked-rows.ts`, `controls.tsx`, `packages/react/src/pretable-surface.tsx`, `pretable.tsx` and relevant messages and styles. Infer `eligibility: ({row, rowId}) => row.onHold ? {eligible: false, reason: "On hold"} : true` on matching checks only. Keep scope serializable. Preserve total and add eligible to snapshots and group results. Test both owners and both components.
- [ ] Guard every facade, keyboard and pointer path, including Shift spans, stale echoes, hidden checks, anchors, Cancel, null reset and output. Suppress stale state through asynchronous work. Prune without synthetic proposals even across rapid saved updates, Save/Undo and grant changes. A rule error disables checking until successful Retry from empty. Confirm no selected clipboard or CSV delivery with zero checks, revoked authority or hidden checks. Keep ordinary cell operations independent.
- [ ] Align disabled checkboxes, reasons, counts, accessible descriptions, focus and localized status. Support narrow, pinned, RTL and forced-color views. Verify old configurations and unsupported modes. Run the focused tests, `pnpm typecheck:public`, `pnpm --filter @pretable/react typecheck` and refresh generated public API reports before `pnpm api:check`.

### 3. Orders, documentation and release notes

- [ ] Read `apps/website/AGENTS.md` and the installed Next.js guide. Add failing tests in `apps/website/__tests__/row-eligibility.test.tsx` and `apps/website/e2e/row-eligibility.spec.ts`. Run `pnpm --filter @pretable/app-website test row-eligibility`.
- [ ] Add a live example in `apps/website/content/examples/row-eligibility/` using the actual grid, with `example.ts`, `demo.tsx` and the Orders component. Retain the old group demo. Update `apps/website/content/docs/grid/selection.mdx`, selected-output guidance in `export.mdx`, and the registry via `pnpm --filter @pretable/app-website examples:gen`. Add `.changeset/row-selection-eligibility.md` for the four aligned minor releases.
- [ ] Assert $7,330 across 12 West orders, 10 eligible, closed West, hidden checks, zero eligible, Meridian hold, release and mixed state. Verify keyboard, disclosure, disabled reasons, small widths and output. Rerun website tests and `pnpm --filter @pretable/app-website examples:check`.

### 4. Performance, browser verification and delivery

- [ ] Extend `scripts/bench-group-selection.ts` and mounted browser probes alongside `scripts/bench-group-selection-browser.mjs`. Assert results against a reference set with both owners, flat/nested, sparse, dense, all blocked and high cardinality, 10,002 to one million records. Include rule CPU, initial evaluation, reconciliation, updates, exceptions, cancellation and retention. Preserve existing fixtures. Run probes locally for correctness and on an isolated runner for timing after the audited commit. Both command p95 and maximum uninterrupted CPU turn must stay within 8 ms. Enforce 8 MiB per started million source slots for combined storage and 1 MiB transient. Separate wall, paint and host delay. Record evidence in `status/milestones/2026-12-30-row-selection-eligibility/README.md`.
- [ ] Run `pnpm --filter @pretable/app-website dev --port 4316` and `BASE_URL=http://localhost:4316 pnpm --filter @pretable/app-website smoke row-eligibility group-selection --workers=2`. Run the same cases with an additional temporary Firefox Playwright project. Audit 320, 390 and desktop widths, long translations, pinned cells, 200% and 400% zoom, RTL, forced colors and dark mode. Separately test the live example with installed Chrome before committing. Repeat after relevant fixes. Record any device checks that remain manual.
- [ ] Require final review, `git diff --check`, formatting, lint, tests, builds, type and API checks. Commit only reviewed files. Open the feature PR, require green CI on the exact reviewed head and passing isolated budgets before squash merge, then check main CI, version PR, published packages and production example. Preserve the original checkout and saved views deferral.
