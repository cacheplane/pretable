# Apply one value to a selection

Proposed for review · 2026-12-28 · Pretable 0.31.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Selection](https://pretable.ai/docs/grid/selection) · [Editing](https://pretable.ai/docs/grid/editing) · [History](https://pretable.ai/docs/grid/undo-redo)

## The interaction

Select several Status cells, choose **Apply to selection**, choose Ready and press **Apply**. Pretable checks the whole range and makes one reversible edit. If a record is locked or has changed, none of the edits land. Readers can cancel while checks run.

The review companion uses a fixed three-cell selection and simulates validation. The proposed feature uses the grid's existing keyboard and pointer selection. Use the same five West orders as [Quick Filter](https://pretable.ai/docs/grid/quick-filter), with a new editable Status column. All five start as Pending. A Status column filter shows only Pending orders.

| Action                                    | Pending orders | Matching amount | All input | Focus                      |
| ----------------------------------------- | -------------- | --------------: | --------: | -------------------------- |
| Select Status on 0002–0004                | 0001–0005      |            $160 |      $160 | Within selection           |
| Open Apply to selection                   | 0001–0005      |            $160 |      $160 | Status editor              |
| Choose Ready and cancel                   | 0001–0005      |            $160 |      $160 | Original cell              |
| Apply Ready successfully                  | 0001 and 0005  |            $100 |      $160 | Status on 0005             |
| Undo                                      | 0001–0005      |            $160 |      $160 | Restored selection on 0002 |
| Redo                                      | 0001 and 0005  |            $100 |      $160 | Status on 0005             |
| Reset and retry with 0003 locked or stale | 0001–0005      |            $160 |      $160 | Close in the dialog        |

0005 has a blank amount. The three edited orders each contribute $20. The example can predict which orders leave this simple filter. In the general case, describe the target count before writing and announce the actual outcome after publication. Never guess whether a custom predicate will match.

## Why an explicit action

- **Recommended — a visible action next to Undo and Redo.** Readers see which column and how many cells will change, can review a draft and can back out. The editor uses the selected column's input type. Show the action only on opted-in tables. Keep a stable place for it while selection changes. Provide a short, accessible reason when disabled.
- **Typing directly into a selection** saves a click but can overwrite many cells unexpectedly. Existing single-cell typing, IME composition and Cmd/Ctrl+Enter in multiline editors keep their current behavior.
- **A fill handle** helps people extend a pattern. It also requires edge scrolling, gesture cancellation, source direction and series rules. Start with an explicit value and reuse the write rules for those gestures later.

### Placement and access

Use the existing tool area and theme tokens. Align controls to the grid edges with 16 px desktop insets, 8 px gaps, a 32–36 px control height and 44 px coarse-pointer targets. Keep the selection outline visible. Anchor a roughly 300 px dialog to the action, flip or clamp within the viewport and avoid covering the target where possible. At narrow widths stack the action below history controls and center the dialog with 12 px minimum margins. Scroll its contents if needed, accounting for the on-screen keyboard. Mirror in RTL. Keep the grid viewport mounted.

Tab reaches the action in normal order. Enter or Space opens a labelled modal with column, count, field, inline feedback, Cancel and Apply. Focus the field. Trap Tab within the modal. Show a common value if all targets share one, otherwise show a neutral mixed placeholder that cannot be submitted. A deliberate nonempty draft enables Apply. A known unchanged draft stays disabled. Preserve native editing shortcuts, composition and Undo in the field. An explicit Apply button is the sole submission path. Never apply on blur. Escape, Cancel or a deliberate backdrop click cancels before confirmation. Prevent click-through and duplicate submits.

While checking, keep Cancel reachable and announce progress once. Suppress competing grid actions, including paste, navigation and history shortcuts within the modal. Coalesce errors into one accessible message. Give a useful location only where authorized. Show “Order 0003 is locked. No orders changed.” for the demo. A correctable input error returns focus to the field with the draft intact. A conflict requires closing and reopening against the current selection. A revoked scope closes immediately, purges the draft, targets and old announcements, and restores focus only to a safe control.

## Which cells qualify

- Complete local tables only, with local processing, a ready report and no unresolved edits or history command. Withhold the action for partial data, manual windows, external processing, managed remote grids, pivot output and drill-through. A grid without the option incurs no range scanning, new shortcuts or layout changes.
- Require exactly one accepted contiguous cell range of at least two data cells in one authorized, displayed, editable data column. Controlled grids use only the owner's accepted selection. Exclude checked rows, select-all, full-row selections, disjoint ranges, groups, summaries, controls and hidden or folded fields. Never fall back to the focused cell.
- Resolve both endpoints by stable ID against the same committed snapshot. A missing, filtered-out or collapsed endpoint invalidates the range. Take the data records between them in current display order, ignoring group headings and collapsed or filtered-out records. Include offscreen records. Reverse selection produces the same targets. Resolve data ranks through the model, independently of mounted DOM and optional statistics.
- Reordering or scrolling without a target change cannot silently change the set. Freeze identities, source versions, column and report at review. If alignment cannot be proved, require a new review. Checkbox selections never add or subtract targets. Reject whole-table geometry even for a one-column grid where Select All and manually selecting every cell are indistinguishable.

## Proposed ownership and write contract

For the first release, opt in with `rangeEdit` on local `Pretable` and `PretableSurface`, alongside the existing matching history controller. The option requires `coverage: "complete"`, a readonly list of permitted column IDs and a nonnegative access generation. Reject unknown or duplicate columns and an incompatible writer. The host advances generation when permissions or value semantics change. The allowlist grants review and edit access. Exclude masked fields and require current read permission before showing any value, mixed state or error detail. Permissions for selection, Quick Filter, Find and Excel confer no write authority. Dispose of the old controller on access-scope replacement. History policy independently authorizes replay.

Use `createRowsHistory` with a synchronous all-or-none store swap for application-owned rows and `createModelHistory` for explicit local models. A per-row callback cannot guarantee atomicity. Keep legacy `onRowChange` and `onPaste` behavior unchanged. A future history-free option would still require an atomic writer and version checks. Limit the initial release to direct scalar fields using supported standard editors. Exclude computed multi-field setters, row identity fields, custom editors, clear/delete gestures and value types that history cannot represent. Enums need the same authorized choices across targets. A checkbox-style boolean uses explicit true and false choices, never a per-cell toggle.

### From review to confirmation

1. **Capture.** Pin the report, selection, schema, access, owner and controller identities. Capture every target's authoritative version and prior field state before asynchronous validation. Use the existing history work limits. Never truncate a range to fit. If another command is active, decline without canceling that command.
2. **Check.** Apply each cell's editability, parser, validation and immutable field staging to the shared draft. Bound concurrency and yield during preparation. Reject the entire change on any locked, missing, invalid or stale target, including a target that already has the proposed value. For range edits, retain all targets through owner normalization, including unchanged cells. Before the existing history step that drops equal values, require one present, nonempty scalar per target with identical type and value, unchanged IDs, order and authorized key. Reject divergent normalization. Validate normalized values again if changed. A model's forward `beforeRowChange` veto and the owner policy must see the complete final batch once, including unchanged targets. Prune unchanged fields only after all checks pass, for the actual write and undo record. Preserve the existing single-cell and paste paths.
3. **Guard.** Invalidate review on selection, query, grouping, expansion, source, policy, writer or relevant schema changes. Check through pending authorization and again immediately before confirmation, including synchronous host callbacks. Existing history guards cover versions and owner policy. Bind a guard for the originating surface's accepted range and report to the actual synchronous swap. Recheck it after every external callback, inside confirmation just before the rows store swaps or the model publishes. The store must check every captured version including unchanged rows in the same atomic operation. Cancel only that request. Ignore late callbacks even if an earlier promise never settles.
4. **Commit.** Submit one `edit` command with all changed fields. Confirm all or none synchronously. No-op, refusal, rejection or cancellation before confirmation creates no entry and leaves redo intact. After confirmation the change is final. Report subsequent presentation errors separately. Existing paste continues to permit partial acceptance.
5. **Publish.** Reconcile the grid once against the confirmed revision, including sorting, groups, matching and all-input summaries. Keep derived statistics and Find pending until current results are ready. Invalidate old previews and withhold stale exports. Interruptions cannot pair new rows with obsolete totals. Replace the generic edit announcement with one changed count after publication. No hidden record values appear in feedback or diagnostics.

## Focus and replay

Keep the active address if still visible. If it disappears, prefer the nearest surviving target in original order, breaking ties toward the next row. If all selected rows leave the report, move to the first surviving successor in the edited column, then the nearest predecessor, then the empty grid's accessible focus target. Scroll minimally. Do not steal focus from another control. Cancel restores the original active cell when it is still safe.

One Undo or Redo replays the full command by ID using current authorization and conflict checks, including rows now filtered out. A stale field refuses the entire replay. Keep a bounded selection bookmark for the originating command and surface. Discard it on access change, history eviction, disposal or subsequent user navigation. After an edit or replay, keep or restore the range only if exactly those target IDs are visible and contiguous in the same column under the same view definition. Clear it if targets vanish or unrelated rows move between them. Never expand the selection to intervening records. Controlled grids request clearing or restoration, respect the accepted result, and require a fresh selection before another write if stale endpoints persist. Never reset filters to reveal a record. The demo assumes an unchanged report definition throughout.

## Validation before shipping

- Compare target IDs, staged changes, committed data and history against an eager reference. Exercise both owners, reverse selection, pinned and offscreen columns, filtered and collapsed groups, edits that remove some or every target, rows interleaving after a sort, normalization to mixed changed and unchanged values, permission changes, mixed values, reentrant callbacks, stale normalization, a hung validator, cancellation, disposal and failed replay.
- Exercise keyboard-only and touch use, IME, zoom, RTL, dark mode and forced colors at 320 px, intermediate and desktop widths in Chromium, Firefox and WebKit. Check VoiceOver with Safari and NVDA with Firefox for dialog naming, focus return, one result announcement and silence after revocation. Keep the default editing, clipboard, history and window suites green.
- Measure small, 100-, 1,000- and 10,000-cell attempts, flat and grouped, including early rejection and late conflicts. Enforce the existing [history limits](../../../packages/row-model/src/history/budget.ts) of 10,000 targets and 1 MiB of working state. A byte limit may refuse smaller selections. Measure retained memory over repeated cancellation, not only successful commits.
- Keep the isolated 8 ms limits on command p95 and longest processing turn. Include target discovery, synchronous validation, authorization callbacks, confirmation and publication. Report time waiting on external validation and input-to-correct-frame latency separately. If atomic confirmation cannot fit, lower the supported target cap based on evidence. Never split one requested edit into multiple visible commits.

## Review boundary

This proposal covers one direct value in a single local column. The companion demonstrates success, cancellation, conflict and replay. The proposed writer requirement, behavior on a locked cell and focus restoration are the decisions to review before implementation planning. Fill, staged edits, remote writes and saved views are separate.
