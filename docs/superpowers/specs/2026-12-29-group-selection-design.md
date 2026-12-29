# Group selection for local tables

Design proposal for review · December 29, 2026 · Pretable 0.34.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Checkboxes](https://pretable.ai/docs/grid/selection#checkbox-column) · [Tree navigation](https://pretable.ai/docs/grid/grouping#keyboard) · [CSV](https://pretable.ai/docs/grid/export)

## One action, one set of orders

Filter Orders to Pending. West is collapsed, with 12 matches. Check West. All 12 matching orders are checked and West stays collapsed. Open West, then Seattle. Uncheck order 0003. Seattle, West and the header are mixed. West shows **11 of 12**. Choose All statuses. West now shows **11 of 16**. The four newly revealed orders are unchecked. The same 11 IDs remain checked.

The checkbox answers “Which records should my next action use?” The chevron answers “Which records should I see?” Neither gesture edits data. A group is a control over records and never a selected record itself.

## Decision and alternatives

**Recommend an opt-in matching scope for complete local tables.** Use the committed column filters and Quick Filter, including matching descendants behind closed groups. Use the same scope for the header across the entire report. This is the closest to AG Grid's [filtered descendants](https://www.ag-grid.com/react-data-grid/grouping-row-selection/). Capture membership when the user acts. A later filter or incoming order cannot silently enlarge the checked set.

- **Expanded records only** fits the visible index, but closing a group could make its checkbox useless. A reader would have to expand every nested branch before acting.
- **Every descendant regardless of filter** makes whole-region operations easy. It also lets a Pending report select fulfilled orders that the reader cannot inspect.
- **Matching descendants** requires access to the filtered group tree before expansion. It keeps the scope legible and independent of the viewport. Choose this for the first release. A future remote version needs a separately authorized, version-bound [server selection contract](https://www.ag-grid.com/react-data-grid/server-side-model-selection/).

## What readers see

Use the existing leading checkbox column. Align the header, every group and every leaf on one vertical axis, including when pinned. Indent only the chevron and label in the adjacent tree column. Keep existing chevrons, group totals, row heights and hover treatments. A group keeps its disclosure state and focus when checked. Clicking the gap, an aggregate or the label never checks the branch.

Show **checked of matching** beside a group name, including zero. Use a dedicated aligned count column in the Orders example. At narrow widths move the same count alongside or beneath the label in the available tree cell and drop optional example fields first. Preserve the meaning of any existing child count, which can count subgroups. Never relabel a child or aggregate count as the number of matching orders. Keep the existing group total over all matches.

Use a neutral empty square, a filled square with a horizontal bar for mixed, and the same fill with a check for all. Give a checked leaf a subtle selection tint and retain independent cell outlines. Use the theme selection color, system colors in forced colors, 16 px marks, 8 px gaps and 16 px outer padding. Give checkbox and disclosure separate targets of at least 24 CSS px, growing to 44 px for coarse input. Mirror the leading edge in RTL. Do not make the whole row a checkbox.

Show one compact status line in the existing controls area. For example, **11 checked · 8 matching · 3 filtered out**. When some matching checks are collapsed, also show **5 in closed groups**. These five are part of the eight. Keep **Clear checks** available even when the filter returns nothing. Wrap the status and actions on narrow screens, reserve space for progress and avoid shifting the viewport when counts change. The companion uses the Orders footer for this line and a local CSV scope preview for review.

## Selection rules

Let M be the distinct authorized matching data IDs under a branch before expansion. For the header, M covers the entire committed result. Let C be the checked data IDs in the current authorized source. Use stable typed IDs, so numeric 7 and string “7” remain distinct. Rows outside M are unaffected by a branch or header action.

| State     | Meaning                          | Activate                       |
| --------- | -------------------------------- | ------------------------------ |
| Unchecked | M contains records, none checked | Add M to C                     |
| Mixed     | Some of M checked                | Add the remaining matches      |
| Checked   | All of nonempty M checked        | Remove M from C                |
| Disabled  | No matches or unavailable report | Change nothing and explain why |

- Checking a child updates each ancestor and the header in the same committed view. Count each leaf once. Parent and child actions do not create competing rules. A second activation of a previously mixed branch clears its matches.
- An unchecked header can coexist with filtered-out checks. **Clear checks** empties C across filters. It leaves cell ranges, focus, filters, expansion and history alone. The existing clear-everything command still clears both selection slices.
- A checkbox click on a leaf toggles that ID alone. Shift-click a leaf checkbox to add the inclusive displayed leaf span from the most recent leaf anchor. Skip headings and closed descendants. Fall back to an ordinary toggle if no valid anchor remains. Reset the anchor after a group, header, clear, order or membership change. Shift-click on a group has the ordinary group meaning.
- Preserve checks across sorting, expansion, filtering, column changes, regrouping and value updates under the same owner. If an order moves from West to East, its check follows it and both counts update. With grouping removed, the matching header and checked leaves still work. Inserted records start unchecked. Deleted IDs leave C, and a later insert with that ID starts unchecked.
- Eligibility is about access to select records. An edit lock alone does not prevent checking a readable record. This proposal assumes every supplied record is authorized for selection. Hosts must scope the source before enabling the feature. Per-row eligibility rules and actions on group totals are separate decisions.

## Focus, keyboard and speech

Keep one roving focus path through the treegrid. The existing synthetic checkbox column is skipped by arrow navigation. Preserve Left and Right for tree navigation and Enter and plain Space for expanding a group. **Shift+Space** on a focused group toggles its matching records, including from an aggregate cell. Offer the same check-only gesture on a focused data row. Preserve plain Space on a data row and its existing activation and cell-selection behavior. Ignore extra modifiers, editors, IME composition and events owned by inner controls. In this opt-in mode, Cmd/Ctrl+A in the grid selects cells only. It leaves C unchanged and fires no checked-row event. Today the [Select All handler](../../../packages/react/src/pretable-surface.tsx) also checks rows. Preserve that behavior with the option off. Escape outside another command retains its existing clear-everything meaning.

Expose the matching header action through the existing header checkbox and a keyboard-reachable **Check all matching** or **Uncheck all matching** action alongside **Clear checks** in the controls when the header is enabled. Use native buttons for the controls. Return focus to the invoking control after a command. If the active row disappears, use the existing nearest visible ancestor or viewport fallback. Never pull focus away from an external control.

Give each checkbox a localized name such as “Check matching orders in West, Seattle”, a programmatic false, mixed or true state and a description such as “3 of 4 matching orders checked. Shift+Space to check all four.” Keep expansion on the disclosure. Provide the same state and shortcut in the focused group's description without replacing host descriptions. Use a single polite settled announcement for the user action, including the affected scope and any hidden checks. Suppress per-leaf speech, stale results and duplicate parent announcements. Scrolling alone stays silent.

## Integration contract for review

**Proposed names.** Enable the checkbox column and set `rowSelectionColumn.groupSelection` to `{ scope: "matching", coverage: "complete", owner: "orders", generation: 0 }`. Off by default. Honor `headerCheckbox: false` by omitting both matching-all controls. Keep Clear checks. The first release targets complete, locally processed record grids in both local row ownership modes. Require stable unique IDs and authoritative access to the matching tree. An initially invalid configuration fails with an actionable message. A transient rebuild disables commands and marks the last authorized view busy. Suppress controls and checked data on manual windows, external processing, managed remote data, pivots and drill-through. A pivot transition clears the checked scope. Do not infer complete coverage from mounted rows.

**Authority and lifetime.** Require a stable, nonempty, opaque owner key and a nonnegative safe integer generation supplied by the host in both ownership modes. The key identifies one logical dataset in one account. Rotate it before switching accounts or datasets. Increase the generation before permissions, eligible records by policy or ID semantics change, even if every ID stays the same. Never reuse an old grant while old events can arrive. An explicit model replacement, changed grant or loss of coverage ends the selection session. Start a fresh session when access returns. Ordinary immutable row-array updates, filters, sorting and regrouping under a stable grant preserve membership. Bind every value and proposal to the session and grant. An old value cannot select records in a new session even if all IDs coincide. Never use a row array reference, account name shown in the grid or group path as proof of ownership.

**One source of truth.** The checked slice represents exact membership compactly, for example with an immutable set backed by source slots. Never retain old row values, filter predicates or one snapshot per click. Retain only ID membership, exceptions and bounded counts needed by the current selection. No range of visible endpoints can describe a collapsed branch. Use model membership before flattening. Full or partial cell ranges do not contribute to checkbox paint in this opt-in mode. Checking a group or the header never replaces a cell range, starts a range edit or fires row activation.

**Read and control.** Propose a read-only `checkedRows` snapshot with a scope identity, a revision, counts for checked, matching checked and collapsed checked records, typed ID membership, and explicit iteration on demand. Expose it through the grid handle. An immutable selection value within it represents C and can be echoed through `state.checkedRows`. A new `onCheckedRowsChange` supplies one proposed value and the action scope per effective gesture. Include the previous selection revision and committed report revision. Rendering a new count or accepting a host update does not emit another user change. Expose view count changes through the grid subscription.

- Uncontrolled grids publish once and notify once. Controlled grids propose once and paint only the value the host accepts. A refusal leaves the prior selection and announces no success. A delayed valid host update is an external replacement. It cannot replay a gesture or move focus. Reject proposals from a stale report, superseded revision, different owner or access scope. Already accepted C survives filter changes. Intersect with current source membership on deletion before exposing a count.
- The existing indexed `selection.rows` remains an exact read-only projection using its explicit typed set. It must not allocate a full array on each change. `describeRowSelection` may materialize IDs only when explicitly requested. Keep the new controlled contract exclusive of legacy `state.rowSelection` and `onRowSelectionChange` in matching mode. Explain conflicts at configuration time. An existing user must deliberately migrate. Existing configurations retain their symbolic Select all, spans, exclusions, callback behavior and combined cell/checkbox visuals.
- Provide matching-group, matching-all and clear-check commands sharing the gesture rules. A toggle takes an opaque current group identity, never a display label. A direct leaf toggle targets an authorized ID. A legacy explicit replacement, Shift span or symbolic all request in this mode resolves once against the current eligible population with its exclusions. Name-specific visible-only commands remain limited to expanded records. No imperative call can bypass host acceptance. Never turn an old symbolic rule into a standing subscription to future rows.

## Interaction with other features

**Cell operations.** Keep existing cell-selection precedence for Copy. With no cell ranges, a checked-row fallback may copy only checked, matching, expanded leaves in display order. If any checked leaf is filtered out or collapsed, stop the fallback and explain how to reveal it. No automatic expansion, hidden reads or partial clipboard write. Apply, Fill Down, drag fill, paste, statistics and Find continue to use their own inputs. Checks do not change either summary scope or create Undo entries. Undoing a data edit recomputes membership and counts using the same rules as any data update.

**Selected CSV.** In matching mode a selection-only export with no checked records produces no file. This includes the case where the legacy empty-selection default would export everything. If any checks are filtered out or in a closed branch, stop before serialization. Report both disjoint omission counts. Offer guidance to clear the relevant filter and expand the branch, or clear checks and choose a smaller set. Require a fresh export request. With every check available, pass exactly those IDs to the existing serializer in report order with its usual group context. Recheck scope and revision before delivery. Preserve explicit all-row export, explicit ID export, Excel report scope and remote CSV. No new server calls.

**No surprise writes.** Checking a group does not grant access to export, edit or act on those records. Application commands must reauthorize the IDs they consume. No group edits, batch editing, saved views, selection persistence or remote selection are included.

## Publication, recovery and scale

- Resolve a gesture against one settled report, filter, grouping, owner, access generation and selection revision. A pending Quick Filter or other query transition disables the action until controls and counts agree. Keep checking unavailable during editing, composition, modal review, drag selection, fill tracking and write publication.
- Keep the last committed selection intact during preparation. For longer work show **Checking West…** with **Cancel**. Prevent duplicate commands. Escape cancels pending work before ordinary grid Escape. A cancelled or failed action leaves the prior checks, announces one reason and permits a fresh gesture. No late partial results.
- Cancel a pending action when its inputs change. Scrolling and expansion alone must not invalidate group membership. A data or query change recomputes the current counts without applying the stale proposal. On a changed source identity, access generation or lost coverage, immediately remove protected counts, checks, labels and pending output. Old controlled values cannot revive them. Reauthorize before a fresh selection.
- Group checks must not expand branches, enumerate the DOM or materialize every selected ID into a callback. A single leaf change should touch only its ancestor path and the affected counts. Use indexed membership, share unchanged state, and yield during expensive recomputation. Use a proposed ceiling of 8 MiB of additional selection storage per million source slots and 1 MiB of transient work buffers, excluding existing model indexes and explicitly requested ID lists. Account for both old and proposed memberships, metadata, counts and live temporaries. Measure peak and retained bytes. For unusually high group cardinality, compute counts on demand in bounded turns. If work exceeds the budget, refuse the action atomically and explain how to narrow the filter.
- Test 10,002, 100,000 and one million local records, flat and nested, both ownership modes, with open and closed branches, sparse matches and many exceptions. Require command processing p95 and the longest uninterrupted processing turn at or below 8 ms on an isolated runner. Record end-to-end time to correct paint, host wait, cancelled work and retained memory separately. Verify that memory stabilizes after repeated check, filter and clear cycles. Do not count frame latency or host wait as CPU work.

## Review criteria

| Exercise                                                              | Required outcome                                                |
| --------------------------------------------------------------------- | --------------------------------------------------------------- |
| Check closed West with Pending active                                 | 12 matches checked, no expansion or change to totals            |
| Uncheck 0003 under Seattle, then clear the filter                     | West moves from 11 of 12 to 11 of 16. No new checks             |
| Switch to Fulfilled with only pending orders checked                  | Header unchecked, hidden count shown, selected export blocked   |
| Check all matching, then uncheck all matching                         | Only matching IDs change. Previously hidden checks survive      |
| Check a mixed nested group twice                                      | Complete the group, then clear it. Unrelated checks stay put    |
| Change sorting, regroup or move a checked order                       | The same IDs stay checked and parent counts reconcile           |
| Remove and later reinsert a checked ID                                | The replacement starts unchecked                                |
| Select an entire row of cells and check another branch                | Cell ranges, copy precedence and statistics stay independent    |
| Change the filter during preparation or reject a controlled request   | No stale result, duplicate callback or focus theft              |
| Revoke access during a selection or export                            | No stale counts, payload, speech or replay                      |
| Switch account with identical IDs and replay the old controlled value | Empty checks and counts. Reject the stale value                 |
| Use Cmd/Ctrl+A after unchecking one child                             | Cell selection changes and the checked exception survives       |
| Check the header with zero matches                                    | Disabled. Clear checks still works if other records are checked |

Verify keyboard-only use, touch, RTL, pinned and horizontally scrolled columns, narrow layouts at 320 px, 200% and 400% zoom, dark mode and forced colors. Check NVDA with Firefox and VoiceOver with Safari. Exercise Chromium, Firefox and WebKit and run existing selection, clipboard, export, grouping, filtering, editing, window and remote regressions with the option off.

## Review boundary

The companion uses a small Orders fixture. It demonstrates membership, counts, nesting, changing the status filter, clearing checks and a selected CSV scope check. It neither creates a file nor simulates the production model, host callback timing, virtualization, permissions or assistive speech. The proposal is ready for design review. Implementation planning waits for approval.
