# Fill Down

Approved December 29, 2026 · Baseline Pretable 0.32.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Range editing](./2026-12-28-range-editing-design.md) · [History](https://pretable.ai/docs/grid/undo-redo)

## What the reader sees

Select Priority on orders 0002–0005, in either direction. Choose **Fill Down** beside **Apply to selection**. The review shows **High** from order 0002 and the three destinations below it. Choose **Fill 2 cells** to confirm. One Undo restores just the two previous values. The clipboard is untouched.

| Order | Before | Role              | After  | Undo   |
| ----- | ------ | ----------------- | ------ | ------ |
| 0001  | Normal | Outside selection | Normal | Normal |
| 0002  | High   | Source            | High   | High   |
| 0003  | Normal | Change            | High   | Normal |
| 0004  | High   | Already matches   | High   | High   |
| 0005  | Low    | Change            | High   | Low    |

The companion uses fixed four- and sixteen-cell selections with simulated validation. The production interaction uses existing grid selections. The table shows values as committed until the publication succeeds.

## One explicit action

A visible action makes the source and overwrite count reviewable from both the keyboard and a pointer. **Apply to selection** still accepts a new value for the entire selection. A combined editor would make it easy to confuse which cells get written. A drag handle introduces scrolling, gesture cancellation and direction choices. Defer the handle and series generation until this command is proven.

- Enable with `rangeEdit={{ coverage: "complete", columnIds: ["priority"], generation, fillDown: true }}`. The optional flag defaults off. It uses the same column access grant and history owner. Existing setups keep their actions, messages and keyboard behavior. Reject malformed flags or incompatible controllers at configuration time. Use the existing button slot and localizable message mechanism, including singular forms, reasons and result announcements.
- Keep the button in a stable place while opted in. When unavailable, expose the reason on focus and hover and associate it with the button. For example, “Select 2–16 cells in one editable column.” Determine shape from indexed endpoints without reading any values. Disable during composition, editing, pending commands or an unsettled report.
- Use the top selected **data** cell in current display order. Ignore the drag direction, active endpoint, insertion order and checked rows. Include offscreen selected cells. Exclude headings, totals, filtered records and collapsed descendants. Allow a contiguous range across visible groups. Every remaining data cell below the source is a destination. Never skip locked or unchanged destinations.
- Match the existing [range eligibility rules](../../../packages/react/src/range-edit/area.ts) for a single contiguous range in one displayed direct editable column on a complete local table. Keep whole-dataset, ambiguous whole-grid, hidden, synthetic, computed, custom editor, setter, disjoint, windowed, pivot and remote cases unavailable. Pinned data columns qualify. Enforce **2–16 cells including the source** and the existing 1 MiB working budget. Decline larger selections before enumeration.

## Values and permissions

Copy the stored scalar exactly. Accept nonblank text with its original spacing, finite numbers including zero, booleans including false, valid calendar date strings and current enum values. Show text verbatim with whitespace preserved, numbers losslessly, dates unambiguously, booleans with explicit labels and enum labels with the stored key when ambiguous. Show long values in a wrapping, scrollable read-only region. Never parse rendered markup or formatted display strings. Exclude columns with `parseEditValue` or `formatEditValue` in this release because their conversion rules may depend on the destination.

A missing, null, empty, whitespace-only or invalid source blocks Fill Down. Explain “The top cell is empty. Select a value to fill down.” for blanks. Leave data and history intact. An empty destination may receive a valid value.

The grant asserts read access to the stored values of the entire permitted column. Hosts with masking or row-specific read restrictions must leave that column out. Advance the grant generation before access or semantics change. A readable source may itself be locked against edits. It requires no write permission and receives no write callback. If at least one value would change, each destination must be independently writable, including an already matching one. An all-match preview ends after authorized reads. It skips editability and write checks, so an existing lock does not override the all-match message.

## Approved preview layout

Keep the source, change count, matches and action row visible. Only the destination list scrolls. Fit short lists to their content. A long list shows about six rows at standard density. Keep the last row fully reachable. For unusually short viewports or very large text, allow the whole dialog to scroll as a fallback if even one row and the controls cannot fit. A long source value has its own labelled, keyboard-scrollable region if needed. For multiline values or text longer than 48 code units, each proposal refers to the source instead of repeating the full text.

Use the range editor's modal geometry, spacing and theme. Anchor below the action when possible, flip above if needed and center on small screens with at least 12 px of viewport clearance. Mirror placement in RTL. Outline the range and label its top cell **Source** only during a current Fill Down preview. Remove the label on close, invalidation or switching to Apply.

## Toolbar and keyboard behavior

Keep the existing history controls in order. Group **Apply to selection** and **Fill Down** at the trailing edge, separated by 8 px. Both open a review, so use equally weighted neutral buttons. Reserve the primary action for confirmation inside the dialog. Keep Apply's existing styling when Fill Down is off. On narrow grids wrap the pair together below Undo and Redo, stacking if translated labels need more room. Preserve text labels, logical focus order, visible focus and 44 px minimum touch targets.

Use the existing Tab sequence. Keep the grid's configured Tab navigation and editor behavior. In the simple companion, Shift+Tab from the active cell reaches Fill Down. Additional controls and wrap-rows mode can change that path. Provide a discoverable button without binding a global shortcut. The companion's **Focus selected cell** link is a testing aid only.

On open, focus the heading. Enter on the heading cannot commit. Tab visits overflowing read-only regions in order, then Cancel and the explicit confirmation. Omit non-scrolling regions from the Tab sequence. Arrow and Page keys scroll the focused list. Tab and Shift+Tab cycle in the dialog. During checks move focus to Cancel, disable repeat submission and keep Escape available. Announce the result once after confirmed publication. Return to the originating active cell when safe, using the focus fallback below if the view moved.

## Review and recovery

1. **Review.** Focus the named dialog heading on open. Describe the column, source row and value, destination count, changes and matches. Show a compact list in display order with each authorized row label, previous value and proposed value or “Already matches”. Use visible data ordinals when no safe row label exists. Use the captured value and type-sensitive history equality throughout. If all match, show “All 3 cells already match” and **Close** without submitting or invoking write callbacks. Verify that closing this preview releases the lease and preserves Redo.
2. **Check.** A deliberate activation of **Fill 2 cells** starts validation. Keep Cancel available during asynchronous work. Mark the dialog busy, reject duplicate submission and announce “Checking 3 destinations”. Preserve the review until completion or invalidation.
3. **Decline.** One locked, invalid or changed row blocks the entire fill. Name an affected row only when still authorized. Explain how to recover and focus **Close**. For a locked match, explain that all destinations must be editable, even ones that already match. A blank source, lock or invalid value offers Close and guidance for changing the selection. Never offer to skip a cell.
4. **Cancel.** Escape or Cancel releases the request, even if a validator never settles. Selection, report, schema, owner or grant changes also invalidate it. On access loss or disposal remove sensitive content immediately, clear any retained preview and suppress late announcements. On other view changes close the review with a neutral explanation. Ignore stale completions.
5. **Publish.** After a successful synchronous swap, cancellation is over. Publish rows, sorting, grouping, filters and summaries coherently. Keep Find, statistics and exports from exposing mixed revisions. Announce once, for example “Filled 2 Priority cells. 1 already matched.” Report any later presentation fault separately.

Tab stays within the dialog. Enter and Space activate focused buttons. Leave Cmd/Ctrl+D, text input, IME, clipboard and editor shortcuts alone. Escape during composition belongs to the editor. On close, return to the original active address when safe. Never pull focus away from a control the reader deliberately moved to.

**Review again** is available only for a data-version conflict when the owner, access, selection, column and ordered selected row IDs still qualify under the same view definition. End the old lease, discard all old values and explain that no cells were filled. Focus **Close** first. Review again takes a fresh capture under current permissions, shows the new differences and requires another explicit confirmation. It cannot retry a write. If eligibility cannot be proven, close and request a fresh selection. Revocation takes precedence and removes all protected feedback. A post-commit display error must never offer to repeat the write.

## Transaction and history

Use one history edit lease and the existing [atomic range writer](../../../packages/row-model/src/history/types.ts) for both model-owned and application-owned rows. A change to the range contract is necessary. The [current command builder](../../../packages/row-model/src/history/command.ts) assumes every captured ID is a proposed write and needs two fields.

- Give Fill Down an explicit range mode. Require a controller that advertises support for guarding a read-only source. Preserve the existing Apply mode and its minimum of two proposed fields. In Fill Down, preflight the full selection and capture the first row as a read dependency followed by 1–15 ordered destinations. Reject duplicates, omitted IDs, extra fields, changed ordering and a submitted source patch. Account for the source, IDs, versions, preview and working values within the same budget.
- Bind the originating surface, accepted endpoints, column, report revision, access generation, policy generation and owner to the request. Capture immutable row identities or authoritative version tokens. Check freshness before exposing values, around every external callback and await, and at confirmation. Distinguish a version conflict from a permission loss. Permission loss always wins.
- Reuse destination editability, type checks, column validation, policy authorization and the batch veto hook. Present all destinations in order to the forward validation path, including equal cells. A normalized proposal must preserve the exact source value for every destination, even when all would normalize to the same different value. Never pass the source as a proposed field. Remove equal fields only after checks. No rejection, no-op or cancellation creates a command or invalidates Redo.
- At the synchronous store boundary, include **all** captured versions in `batch.targets`, including the source and unchanged destinations. Call `batch.isCurrent()`, check every version and swap only the changed rows atomically with no intervening callbacks. Refuse if any prerequisite fails. Notify subscribers after confirmation. A two-cell selection has two guarded rows and exactly one possible write.
- Record one command with changed fields only. Undo and Redo use normal authorization and conflict checks on those fields, including hidden records. Redo replays the committed scalar even if the old source later changes. A changed destination refuses the entire replay. Clear selection bookmarks on new navigation, history eviction, access change or disposal.

Preserve the active address if visible, otherwise prefer the nearest surviving selected row in original order, breaking ties toward the next row. Then use the next surviving neighbor, previous neighbor or empty grid focus target. Scroll minimally. Restore a selection only when all original IDs, including the source, remain visible and contiguous in the same column under the same view definition. Never select intervening records. For controlled selection, request the change and honor the accepted result. Block stale endpoints until a fresh selection arrives. Do not reset a filter to reveal edited rows.

## Acceptance criteria

| Scenario                                                | Observable result                                                                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Select 0005 up to 0002, then fill                       | 0002 remains the source. Only 0003 and 0005 change. Undo and Redo each take one action.                               |
| Select 0002–0003, then fill                             | One guarded write, with the same source protection as a longer range.                                                 |
| All destinations match, including a locked one          | Show the all-match result with Close. No editability callbacks, write attempt or change to Redo.                      |
| Lock 0004, which already matches                        | The entire fill is refused. Existing Redo survives.                                                                   |
| Replace the source while checking, even with equal text | The new source version blocks confirmation. No destination changes.                                                   |
| Review again after a conflict                           | A new preview receives focus. Closing it leaves data and Redo intact. Revocation before recapture prevents reopening. |
| Scroll 15 destinations by keyboard                      | The last row, source, totals of changed and matching cells and actions remain visible together at normal height.      |
| Open Apply after cancelling Fill Down                   | The source marker is gone. Apply still addresses the entire selection.                                                |
| Fill a filtered, grouped report sorted by Priority      | Target IDs come from the original display order. Totals reconcile once. Interleaved unrelated rows stay unselected.   |
| Select 16, then 17 cells                                | At most 15 writes succeed. The larger selection declines without enumerating it.                                      |
| Interrupt pending validation, revoke access or dispose  | No late mutation, leaked value, duplicate announcement or retained lease.                                             |
| Normalize all destinations to a different scalar        | No write. A changed preview needs a fresh decision.                                                                   |

Exercise both owners against an eager reference. Include invalid types, blank sources, false, zero, custom conversions, duplicate labels, large values, hidden and offscreen rows, a read-only source, a locked match, reentrancy inside confirmation, repeated cancellation, failed replay, controlled selection and loss of focus. Prove existing editing, range editing, paste, history, virtual window and remote behavior unchanged.

Check keyboard, pointer, touch, composition, RTL, dark mode, forced colors and 200%/400% zoom at narrow and desktop widths across Chromium, Firefox and WebKit. Record actual speech and focus with VoiceOver/Safari and NVDA/Firefox separately from automated results.

On isolated runners measure 2- and 16-cell successes, a match-only selection, an oversized request and a final conflict on flat and grouped reports. Keep **8 ms** for both command p95 and the longest processing turn, including discovery, validation CPU, swap and publication. Report external wait and input-to-correct-frame latency separately. Check memory after repeated cancellations. Keep atomicity and the budget fixed if a fixture fails.

## Review boundary

The first release covers an explicit downward copy of one existing scalar. Vertical dragging, series generation, clearing a range, multi-column fill, staged edits, remote mutation and saved views remain outside it. The companion simulates interactions on a fixed report. The [Orders example](../../../apps/website/content/examples/fill-down/PriorityGrid.tsx) uses the production API.
