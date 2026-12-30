# Per-row selection eligibility

Design for review · December 30, 2026 · Pretable 0.36.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Matching checks](https://pretable.ai/docs/grid/selection#group-selection) · [Group selection design](2026-12-29-group-selection-design.md) · [Batch editing](https://pretable.ai/docs/grid/editing#batch-editing)

## What a check means

A dispatcher needs all 12 pending West orders to reconcile the report. Two are on hold. Checking West should select ten orders, keep the branch closed and leave every amount in the report. Opening Seattle should explain why Cascade has an empty, disabled checkbox. A hold is a restriction on checking a record. The application independently decides who can see, edit, copy, export or release an order.

**Recommend a single opt-in rule on local matching checks.** The same answer governs every gesture, control and API. This follows [AG Grid's per-row eligibility](https://www.ag-grid.com/react-data-grid/row-selection-multi-row/) and builds on [selection of filtered descendants](https://www.ag-grid.com/react-data-grid/grouping-row-selection/). Filtering out held orders would also remove their amounts. Disabling only the visible checkboxes would leave keyboard commands, collapsed groups and programmatic selection with different answers.

### Orders walkthrough

Use a West report with 12 pending orders, four each in Seattle, Portland and Oakland. Orders 0002 and 0008 are held. The companion opens West and Seattle with all ten eligible orders checked so both the reason and the group result are visible.

1. Clear checks, close West and check it. West stays closed. Its count reads **10 of 10 eligible** and **2 on hold**. The ten checks are inside closed groups. The overall amount stays at $7,330.
2. Open West and Seattle. Cascade (0002) stays readable and unchecked. Uncheck Meridian (0003). Seattle becomes **2 of 3 eligible**, West becomes **9 of 10 eligible** and the header is mixed. Check Meridian again.
3. Filter to **On hold**. Two orders match, no orders are eligible and ten checks are filtered out. The header is disabled. Clear checks remains available. Return to **All pending** without clearing.
4. Put Meridian on hold. Saving removes its check. West is now fully checked at **9 of 9 eligible**, with **3 on hold**. Release the hold. West is mixed at **9 of 10 eligible**. Only an explicit check can add Meridian back.

## Scope and compatibility

Support `Pretable` and `PretableSurface` with complete local rows or an explicit local model. Require `rowSelectionColumn.groupSelection` in matching mode, even on a flat report. Both controlled and uncontrolled checks work. Stable unique IDs are mandatory. Keep numeric and string IDs distinct.

With the rule absent, existing group checks retain their behavior, labels and performance. Default checkboxes keep their symbolic Select all and combined cell-range visuals. This proposal leaves that mode, manual windows, partial or externally processed data, remote models, pivots, drill-through, totals and group-only selection unchanged. Reject an invalid initial combination with a configuration error. If an active table loses coverage or enters a pivot, end the checking session. Never silently fall back to unrestricted selection.

## Proposed public contract

Keep the existing scope object serializable. Add an optional typed sibling on the selection column. Neither the callback nor a row travels in a change event or opaque token.

```tsx
rowSelectionColumn={{
  enabled: true,
  groupSelection: {
    scope: "matching",
    coverage: "complete",
    owner: "orders",
    generation: 0,
  },
  eligibility: ({ row }) =>
    row.onHold ? { eligible: false, reason: "On hold" } : true,
}}
```

- Infer `row` and `rowId` from the grid. Supply the committed, read-only leaf record and stable ID. Evaluate a pure, synchronous, bounded rule. No indexes, group nodes, mutable drafts, selection state, requests or side effects. Filtering, disclosure and scrolling cannot change the answer.
- Only literal `true` admits a record. `false` or `{ eligible: false, reason?: string }` denies it. A reason is short, localized, safe plain text. Empty or absent reasons use **Unavailable**. Never use a raw exception, identifier, hidden field or policy detail as a fallback. Do not store a reason per source row.
- The application grants access to every supplied record before loading it and reauthorizes every action on checked IDs. Change `owner` on account or dataset changes. Increase `generation` before changing rule semantics, access or ID meanings, including closed-over values. Inline function identity changes alone do not reset the grant. Enabling or disabling the rule, rotating authority, replacing an explicit model, losing coverage or unmounting invalidates the old session, pending work, reasons, output and announcements. Start empty. Ordinary saved row changes keep the grant.
- Extend `grid.checkedRows` and `group(groupId)` with a read-only `eligible` count of current matches that can be checked. With no rule it equals `total`. Keep existing meanings and support existing consumers that only read the old fields. Expose the new count to localized controls. Keep existing message callbacks source compatible. Provide a separate optional eligibility label formatter for new text, with safe defaults. No per-reason breakdown or new selected-ID array event.

## Counts and actions

Use the settled column filters and Quick Filter before expansion. Count each leaf once. For the whole report and for each group, `total` counts matching leaves, `eligible` counts eligible matches, and `total - eligible` counts unavailable matches. The numerator is `matching` at the header and `group(id).checked` for a branch. The global `checked` also includes eligible checks hidden by filters. `collapsed` counts matching checks behind closed ancestors once, even at multiple depths. Thus `checked - matching` counts filtered-out checks. These figures never depend on mounted rows.

| Eligible matches | Checked matches | State               | Activate                       |
| ---------------- | --------------- | ------------------- | ------------------------------ |
| None             | None            | Disabled, unchecked | No change                      |
| Some             | None            | Unchecked           | Check eligible matches         |
| Some             | A proper subset | Mixed               | Add remaining eligible matches |
| Some             | All eligible    | Checked             | Uncheck eligible matches       |

Branch and header commands leave checks outside their matching scope intact. Disclosure stays independent. No matches shows **No matching orders**. Matches with zero eligible records show **No eligible orders** and an unavailable count. Neither case renders a misleading checked or mixed box. **Clear checks** remains available whenever any accepted checks exist, including filtered-out ones.

- **Leaf and span.** Click or Shift+Space toggles one eligible ID. Activating an unavailable row leaves checks, focus, ranges and anchor intact. Shift-click adds the displayed span between eligible endpoints, skipping unavailable rows, headings and closed descendants. An unavailable target is a no-op. A missing, hidden or newly ineligible anchor falls back to toggling the eligible target. A successful leaf gesture establishes the next anchor.
- **Programmatic commands.** Apply the rule to direct ID toggles, matching group and header calls, visible-only additions, explicit and symbolic replacements, spans and exclusions. Keep each command's current population. Direct calls can target a known filtered-out eligible ID. For replacement, intersect the requested set with eligible live IDs, then apply exclusions. An empty replacement clears. An empty addition does nothing. An effective change produces at most one proposal. Invalid IDs cannot create checks.
- **Independence.** Cell ranges, statistics, Find, summaries and ordinary editing retain their own scope. Cmd/Ctrl+A selects cells only. Range Copy still takes precedence. For checked-row Copy and [Selected CSV](https://pretable.ai/docs/grid/export#selected-csv-with-group-selection), require every accepted check to match and have expanded ancestors. With zero accepted checks, produce no selected file or checked-row clipboard write. Explain hidden counts and block partial output. Recheck the current snapshot before handing off output. Cancel stale preparation. Other exports follow their existing access rules.

## Layout and access

Use the existing pinned checkbox column. Center every box on one axis. Indent only the tree label and disclosure. Keep amounts end-aligned with tabular numbers. Give counts their own aligned space in the Orders example. Display **10 of 10 eligible** with one secondary unavailable count. Use **2 on hold** only when the application supplies that label for a single known policy. The general default is **2 unavailable**. Keep eligibility and its reason visible even when a host hides an ordinary status column. No reason lists in headings.

Keep blocked rows at normal text contrast. Retain the unchecked disabled box and pair a small lock with the reason in the adjacent row heading. Never replace the order name, an amount or an editor. Use a secondary line at narrow widths. When a tree column is unavailable, provide the same text in the leading selection area with adequate width. Preserve full accessible text and wrap long translations. Maintain pinned alignment and the viewport anchor when row height changes. Stack status and actions below the grid at narrow widths. Respect RTL, dark mode, forced colors and reduced motion.

The check controls summarize checked, filtered-out and collapsed counts separately. Use **Check all eligible** or **Uncheck all eligible** for the current result. Respect `headerCheckbox: false` by hiding both header entry points. Retain **Clear checks**. Suppress zero detail counts. Keep counts visible on touch and without hovering.

Keep treegrid focus in data cells. Checkboxes stay outside the tab sequence. Associate the reason with both the disabled control and the focused row's accessible description, preserving host descriptions. Do not advertise a check shortcut on a blocked row. Use [three-state checkbox semantics](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) for groups and name each by its full path. Preserve the disclosure button, Left/Right, Enter and plain Space. Ignore Shift+Space during composition, in an editor, on nested controls or with extra modifiers. Consume it on a blocked row without scrolling. Give one short explanation. Clicking the blocked target must not start selection, drag or editing.

Announce one settled result through the existing polite region. For example, “West. 10 orders checked. 2 on hold.” For automatic removals, announce only a count and a safe explanation once, with no filtered-out names. Keep scrolling, stale work and revocation silent. Restore focus to the invoking control after cancellation if focus remains within the operation. Preserve the current cell on a new hold. If it disappears, use the existing ancestor or nearby-cell fallback. Never steal external focus.

## What happens when data changes

Membership is a set of eligible record lifetimes captured at the time of an action. It never grows through filtering, expansion, sorting, regrouping, inserts, Undo or a policy change.

| Event                                                                              | Required result                                                                                                                                    |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filter, collapse or move between groups                                            | Preserve eligible IDs, recompute counts and visibility. A checked record follows its new path.                                                     |
| Batch draft, cancelled edit, rejected Save or Discard                              | Continue using the saved record. No eligibility changes.                                                                                           |
| Successful Save, paste, Undo, Redo, model transaction or immutable row replacement | Use the published record. Drop newly blocked checks even outside the filter. Recompute all affected paths. Newly eligible records start unchecked. |
| Removed ID, then a later insert with the same ID                                   | Drop the former lifetime. The new record starts unchecked. Hosts must signal identity changes that are indistinguishable from an ordinary update.  |
| Unsettled report or eligibility rebuild                                            | Keep the report readable. Mark checking busy, disable actions and withhold incompatible counts, checked IDs and selected output until coherent.    |
| New owner, grant, model or coverage loss                                           | Clear immediately, including hidden checks, the anchor, delayed proposals and any pending explanation.                                             |

**Controlled grids.** Continue accepting only the latest valid opaque proposal via `state.checkedRows`. A gesture proposes once through `onCheckedRowsChange`. The host may decline. Do not display proposed checks before acceptance. Reject a stale echo after a change of authority, data, membership, filter or competing gesture. A disclosure alone can retain a proposal when membership is identical. A delayed acceptance never repeats speech or moves focus.

Reconciliation is mandatory even when the host retains a prior token. Invalidate a pending proposal on a relevant update. Publish the pruned set, fresh value and increased membership revision together when IDs change. The previous token cannot reintroduce a check. Preserve the existing explicit null reset. No synthetic gesture callback for pruning or count-only changes. Consumers subscribe with `grid.subscribe` and read the latest settled `grid.checkedRows` before acting. An already returned immutable snapshot is historical.

## Data flow, performance and recovery

Keep the decision local to each grid. Two surfaces sharing one model may use different policies. The [local selection index](../../../packages/row-model/src/visible-index.ts) supplies stable slots, lifetimes, matching traversal and ancestor paths. It needs authoritative access to saved leaves beyond the viewport, including filtered-out checked IDs. The [selection engine](../../../packages/react/src/group-selection/engine.ts) owns compact eligibility and checked membership plus counts. The [store](../../../packages/react/src/group-selection/use-checked-rows.ts) coordinates authority, revisions, cancellation and publication. Controls and export consume the same committed result. Never infer eligibility from rendered cells.

Evaluate the initial population in bounded turns. Cache decisions by grant and record lifetime. Resolve display text only for drawn or focused records. Reuse decisions on scroll, expansion and filter changes. Recount eligible matches from the committed query. A leaf toggle touches its membership and ancestor path. A localized saved change invalidates the changed records and affected paths. If a replacement has no trustworthy delta, prepare a bounded full comparison. Preserve every observed eligibility loss across rapid updates, even when a pending recount is superseded. If continuity cannot be proven, clear affected checks conservatively. A host that omits intermediate states is responsible for rotating the grant when required.

Publish one consistent set of membership, eligible counts and check states per accepted report. Validate the source identity and grant again after yielding. A superseded result cannot publish. Escape or Cancel during a bulk gesture restores the previous valid checks. Mandatory reconciliation cannot be cancelled into stale authority. During a rebuild withhold the old actionable snapshot. Keep unavailable records distinct from a failed evaluation.

A thrown callback, promise or malformed result stops checking for that report. Drop pending work, hide counts and prevent output. Show **Couldn’t check availability** with **Retry**. Never log the record or show exception text. Retry re-evaluates the current authorized report from an empty checked set. No automatic retries. A failed or over-budget gesture against a valid unchanged report leaves membership intact. If a required rebuild cannot fit, disable checking and explain the limit. Reading and independent cell actions remain available. Release obsolete references on retry, replacement and teardown.

## Acceptance criteria

- Compare header, branch, membership, hidden counts and exported IDs to a reference set over saved rows. Cover all, none, mixed, zero results, every row blocked, repeated labels, distinct numeric and text IDs, filtered-out holds, closed ancestors and changes of grouping. Verify stable report totals.
- Exercise every gesture and API against the same blocked records. Include host refusal, delayed and out-of-order echoes, null reset, replacement with only blocked IDs, stale output, concurrent update and cancellation, grant rotation, rule failure and Retry. Verify identical behavior with the opt-in absent. Preserve legacy checkbox, window, remote, pivot and range tests.
- Exercise the walkthrough with both local owners, controlled and uncontrolled checks, including batch Save followed immediately by Undo. A blocked row must stay readable and independently editable when allowed. Confirm no check resurrects and no selected output escapes after a hold.
- Review Chromium, WebKit and Firefox at 320, 390 and desktop widths, 200% and 400% zoom, pinned columns, long translations, RTL, forced colors and dark appearance. Check real touch, native composition, VoiceOver with Safari and NVDA with Firefox separately. Verify keyboard reachability, reason descriptions, focus retention and one announcement.
- Repeat the [group selection measurements](../../../status/milestones/2026-12-29-group-selection/README.md) on an isolated runner at 10,002, 100,000 and one million rows. Include flat, nested, open, closed, sparse and high-cardinality cases, both owners, all eligible, all denied and scattered exceptions. Measure initial evaluation, group and header changes, single toggles, changed rows, filtering, replacement and cancellation. Keep command p95 and longest uninterrupted processing turn at or below **8 ms** each, including rule execution. Report host waits, completion and first correct frame separately.
- Keep combined checking storage within the existing **8 MiB per started million source slots** and **1 MiB transient** limits. Charge both old and proposed states, eligibility data, counts and buffers. Verify retained memory stabilizes across repeated filter, update, clear and teardown cycles. No new scans for grids without the option.

This proposal leaves saved views deferred. No implementation plan or release commitment is included.
