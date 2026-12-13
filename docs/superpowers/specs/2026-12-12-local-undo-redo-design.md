# P3 — local undo and redo

Date: 2026-12-12

Status: Approved for implementation on 2026-12-12

[Implementation plan](../plans/2026-12-12-local-undo-redo.md) · [Design PR #635](https://github.com/cacheplane/pretable/pull/635)

Scope: Local cell edits and paste batches in Pretable and PretableSurface

This is a focused proposal under the [roadmap](../../../ROADMAP.md#p3--local-undo-and-redo)
and [command foundation](2026-08-09-persistence-and-history-design.md#commands-and-local-history).
The December roadmap defers saved views. No persistence service, network mutation
protocol or remote dataset release is required for local data history.

## What a user can rely on

A user pastes three prices. Two pass validation, one is rejected. Changing a
price also changes its currency through a custom setter. After the rows move
under sorting, one Undo restores both accepted prices and the affected currency
fields. The rejected cell stays untouched. A later Redo reinstates the values
that were actually saved. Neither action changes the sort.

If someone has since changed one affected price, Undo changes **none** of the
fields. The grid explains the conflict and keeps the command available. A change
only to an unrelated note survives Undo. A filter can hide a row without
preventing data undo or revealing that row.

The first release is opt-in. Existing editing and paste behavior stays the
default. Group headers, summaries and computed display cells are never write
targets. A writable computed column contributes the actual fields its setter
changes. Row insertion, deletion, reordering, custom command plugins, view
history, remote writes and durable audit are separate work.

## Why store field changes

| Approach                                     | Benefit                                                             | Cost                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Retain whole snapshots                       | Simple time travel                                                  | Pins unrelated data and view state. Restoring it can overwrite later edits.       |
| Replay gestures or clipboard text            | Small intent records                                                | Parsers, locale, selection, and setters can produce different writes later.       |
| Record confirmed field changes (recommended) | Exact undo for edits and paste, even after sorting or normalization | Requires a strict batch writer and explicit confirmation where the app owns rows. |

The local model already commits batches in
[create-local-row-model.ts](../../../packages/row-model/src/create-local-row-model.ts).
Its change journal supports incremental readers and can issue reset barriers.
Keep its existing behavior. It does not retain the property values or user
intent needed to undo an edit.

## A command and its inverse

A controller owns one local dataset and its undo and redo stacks. Several
surfaces showing the same model share one controller. Separate datasets never
share history. An app that replaces its dataset or authorization scope must
replace the owner identity even when row IDs are reused.

Each submission has a unique request ID, owner generation, direction
(edit, paste, undo or redo), and a stable command ID shared by its replays.
A command records its gesture label and an ordered set of field changes.
Each change contains a typed row ID, a string property key, and two states
called before and after. A state is either absent or present with a value.
Keep the originating column IDs for policy checks and announcements. Never
address data by display rank, formatted label, recycled slot, or column position.

- Use the existing edit and paste gates to parse, check editability and validate.
  For paste, retain row-major target order, clipping and rejected-cell diagnostics.
  All accepted cells form one indivisible write. If the write fails, none of
  those cells commits. Report skipped cells separately from failure to save.
- Factor the raw setter or accessor-key patch out of
  [deriveRowChange](../../../packages/react/src/row-change.ts). Call that
  operation once per accepted cell on the captured row. Validate own
  descriptors before materializing a history row. Avoid the existing
  Object.assign preview on this path. Preserve the original prototype and
  define data properties directly on one draft per changed row. Leave the
  legacy callback proposal unchanged. Coalesce repeated writes by row ID and
  property key in target order. Keep the original before state and the final
  proposed value. Two setters writing the same key use the last proposed value.
- Capture actual property states using own data descriptors. Compare presence
  and values with Object.is. Keep numeric and string row IDs distinct. Preserve
  null, present undefined, signed zero and NaN. Removing an added property
  on Undo differs from assigning undefined. Apply keys as data without invoking
  setters or inherited prototype behavior. Recheck that row identity is unchanged.
- Initially support ordinary and null-prototype records with touched enumerable
  string data keys and scalar values (string, number, boolean, null, undefined
  and bigint). Reject unsupported touched fields, accessors, symbol keys, objects
  or values outside the admission limits before the history-enabled write.
  Untouched fields stay intact. Do not stringify arbitrary objects or retain
  row references. These restrictions apply only to this opt-in writer.
- Discard unchanged fields **after** authoritatively resolving the write.
  A no-op, rejection or cancelled draft creates no entry and preserves Redo.
  An inverse exchanges before and after. Replay never re-runs a parser, setter,
  clipboard mapping or notification that could write the same change twice.

## One writer per ownership mode

Proposed contract names below describe behavior for API review. Enabling history
requires a stable dataset identity, a controller and exactly one authority.

Surface-level editable predicates and validators govern the original gesture.
The controller never retains them for replay. The data owner authorizes every
direction, including changes to hidden rows or columns after the originating
surface unmounts. A policy-free local dataset may explicitly allow all such
writes. Where a policy exists, authorize the complete final transition, including
normalized values and deletions, under a policy generation. Capture the target
row versions before awaiting approval. A change to any target row during that
wait (including a lock flag), a policy generation change, or a changed proposed
value invalidates approval. Recheck those versions and generation synchronously
at commit. Changes to unrelated fields _before_ replay begins are preserved.
Use a model source record identity or an app-owned per-row version, independent
of the visible index. An owner that cannot verify approval currency must refuse.

### Explicit local model

Provide an opt-in local model history controller with a strict update operation
inside the row model. The public [transaction API](../../../packages/row-model/src/types.ts)
continues to report ignored missing IDs for existing users.
[Transaction drafting](../../../packages/row-model/src/transaction-draft.ts)
must instead refuse the entire history operation on a missing target, mismatched
field, unsupported property, identity change or error. Check and draft against
the same current source rows, including filtered and collapsed rows. Support a
private remove-property operation for inverses. Do not replace the full dataset.

Honor the model's existing pre-write veto for forward edits and paste. In
history mode, use a direction-aware authorization gate for all commands,
including replay, with the complete field transition including any deletions.
An edit-only veto cannot silently authorize replay. Require that gate when
adopting history with a pre-write policy. The existing paste callback may
observe or veto original paste as today. Do not send replay to that callback.
A second writer is invalid.

Finish asynchronous approval before the guarded commit. Recheck owner,
identity, write permissions and expected states after the wait. If the underlying
row used to derive a forward proposal changed during validation, refuse and
ask for a new edit. An unrelated row changing does not invalidate the proposal.
For replay, compare touched fields only. Publish the row result, stack transition
and counts together before listeners run. No user callbacks inside the final
compare-and-commit step. A successful effective operation causes one data
revision, including all derived group and summary changes.

### Application-owned rows

The [drop-in grid](../../../packages/react/src/pretable.tsx) takes rows. The
[surface](../../../packages/react/src/pretable-surface.tsx) has separate
model and rows write paths. An application may persist or normalize a proposed
write, then render a new rows array. A resolved callback, new array identity,
or matching visible row cannot establish which batch was committed.

Offer an opt-in rows writer on both components for **all four** directions.
Exclude concurrent legacy write callbacks in this mode at type and runtime
boundaries. With no history config, keep legacy callback signatures, timing
and ownership intact. The application supplies a local atomic writer with
access to its authoritative row store, including rows hidden by the view.

1. Pretable sends one frozen proposal with owner generation, request and
   command IDs, expected fields, requested replacements and paste diagnostics.
   Forward proposals include a way to guard the captured source row version
   across async validation. Only the current owner can accept a result.
2. The app checks expectations, then prepares a whole batch.
   It may normalize forward values on the proposed keys. It cannot add keys,
   apply a subset or normalize an undo or redo. It submits the actual field
   states for owner authorization, then supplies the approved batch and version
   tokens to a synchronous, single-use confirmation function **before writing**.
   The controller verifies the exact key set, before states, supported values,
   owner, request, limits and, for replay, exact requested transitions.
3. If valid, confirmation runs the app's synchronous atomic compare-and-swap
   function with that prepared batch. The function checks the authoritative
   state and approval tokens again and either replaces everything or returns a definite refusal
   without effects. No asynchronous work or listener notification inside this
   function. Stage the app's next state in a local store and notify React only
   after confirmation returns. A React setState enqueue alone cannot acknowledge
   an applied batch. A failed comparison leaves both data and stacks alone.
4. On success, the controller records the confirmed values, publishes once
   and returns success. The app provides the corresponding rows on the next
   render. Tie edit completion and focus movement to this confirmation once,
   even when a row becomes hidden. A late rejection after confirmation cannot
   undo a successful commit. A writer returning without confirmation is a
   refusal. Duplicate, stale, disposed or cancelled confirmations cannot write.

This contract targets local state. A store that cannot make an atomic local
decision, or a save whose outcome is unknown, needs the later revisioned
mutation protocol. Do not promise to reverse external side effects.

## History state and concurrency

| Event                                                                 | Data and history                                                                                                 |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Accepted effective edit or paste                                      | Push one command, clear Redo, evict oldest undo entries as needed.                                               |
| Undo                                                                  | Require current touched states equal after, apply before, move the entry to Redo.                                |
| Redo                                                                  | Require current touched states equal before, apply after, move the entry to Undo.                                |
| Validation or policy refusal, missing target, conflicting value       | Keep data and both stacks. Return a typed reason. Never skip the top entry silently.                             |
| View change                                                           | Keep stacks. Sort, filter, grouping, expansion and layout do not become commands.                                |
| External field update in the same dataset                             | Do not record it. Preserve unrelated changes. Compare touched fields at replay and invalidate incompatible Redo. |
| Removal, ID reuse, wholesale model replacement or incompatible schema | Clear both stacks and cancel pending work before IDs can refer to new records.                                   |
| Owner or auth change, clear or disposal                               | Revoke outstanding confirmations and release history and working buffers. Old completions are inert.             |

Only one request may be in flight per controller. Claim it before async gates
and reject reentrant requests as busy. An explicit cancellation works until
the synchronous commit begins. Escape during editing retains normal editor
behavior. Failure or a cancelled request never consumes a command. A conflict
can be retried after correction or the user can explicitly clear history.
New successful edits remain available while a conflicted entry is on the stack.

For the explicit model, treat setRows as wholesale replacement and effective
removals as identity barriers. For controlled rows, ordinary renders preserve
history. The app must signal replacement, removal or identity reuse through
the owner generation and deliver same-owner external changes to the controller
with affected IDs and fields. An owner unable to identify the affected fields
must invalidate history conservatively. External changes intersecting any redo
entry clear the redo branch. Clearing a branch advances its generation and
revokes an outstanding replay on that branch, even when only a lower entry
conflicted. Both writers must check branch generation and exact stack head
again at synchronous commit. A superseded replay cannot move an entry or
write data. Use the bounded history to check intersection,
never scan all source rows. Undo conflicts use current field equality, so a
field changed away and back to the identical state is compatible within one
identity lifetime.

## Controls and feedback

Expose observable availability, pending direction, counts, the next action's
label and the most recent typed refusal. Expose undo, redo, cancel-pending
and clear-history actions without exposing stored values. Offer two accessible
buttons with localized labels such as **Undo paste (12 cells)** and
**Redo edit**. Show them together above the viewport only when enabled,
with the same actions available for an application toolbar. The row count,
scrolling body, header coordinates and fixed summary area exclude these controls.
Keep buttons disabled when their stack is empty or a write is pending. Provide
an explicit clear action in the conflict message. Do not require a history panel.

- Within the focused grid use Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z and Ctrl+Y.
  Respect composition, active editors, editable descendants, menus, dialogs,
  nested grids and already handled events. Only consume a shortcut the grid owns.
  Keep native text undo in inputs and do not bind document-wide shortcuts.
- Keep the current focus and selection by stable identity using existing
  reconciliation. Do not navigate back to a prior view, expand a group or clear
  a filter to find a target. Maintain focus on a toolbar action when invoked
  there, even if it becomes unavailable. Use focusable aria-disabled buttons
  with activation guards for that case.
- Announce one result via the existing polite region after commit or refusal.
  Examples include “Undid paste of 12 cells” and “Cannot undo paste. One of
  the edited values changed.” Report applied cell counts separately from
  changed property counts. Do not announce raw data or row IDs. Preserve
  existing skipped and clipped paste feedback.

## Provisional limits and verification

Propose **100 commands and 8 MiB** total for both stacks, plus **one pending
command up to 1 MiB**. Charge a command once when it moves between stacks.
The clipboard text and its existing parsed input matrix belong to clipboard
ingestion. Start the history reservation before mapping targets or expanding
a tile. Preflight the clipped rectangle with checked arithmetic and a hard
limit of 10,000 addressed cells, including skipped and rejected cells.
Reject a larger selection before allocating targets. Stream bounded batches
through validation, charging each retained target, candidate, outcome, rejection
and diagnostic before allocation. Store offsets into the parsed matrix during
the gesture, never retain clipboard text in history. Count an all-rejected
paste against the same preparation limit. Do not construct full preview rows
per cell. The existing row model's single transaction draft and the app's own
source storage remain separate from history memory and must be measured
separately. Release pending storage on every terminal path.
Use one deterministic estimator for retained and staged data. Charge fixed
headers for commands, rows, fields and container entries, variable typed
IDs and keys, both value states, labels and column IDs. Count strings by UTF-16
storage and bigints by magnitude. Bound all work buffers, including proposed
and normalized values during confirmation, inside the pending allowance.
A whole-command rejection before writing is preferable to silent loss of
undo for a single oversized paste. Preflight against the smaller of total and
pending capacity and evict oldest entries only after a successful new edit.
These numbers are design defaults to verify, not measured heap limits.

Capture should scale with touched cells, distinct fields and payload size.
Reuse source lookups and normal transaction derivations. No history-only
full dataset copy, rerender scan or second aggregation pass. Separate
application validation latency from processing. Benchmark single edits and
large batches with a fixed touched set on 10k and 1M source rows, both grouped
and flat. Measure time, retained bytes, eviction and additional source visits.
Use the existing 8 ms processing and measured frame cadence checks for the
relevant grid paths. Never split one accepted paste into visible partial commits.

| Proof            | Acceptance criterion                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Round trip       | Randomized accepted commands followed by inverses restore exact touched states, optional key absence, order and derived totals. Redo restores the confirmed result.                                                              |
| Setter and batch | Two cells update overlapping fields, one is rejected, a computed column touches several keys and a boolean toggles directly. Only effective accepted work enters history.                                                        |
| Strict failure   | Missing last row, a target locked during approval, stale policy, cleared redo branch during a pending replay, forbidden property, huge tile, all-rejected paste or failing derivation changes zero rows and consumes no history. |
| Ownership        | Test both grid modes, normalized forward values, hidden target, duplicate and late confirmation, stale async gates, reentrant listeners, StrictMode remount and two grids with different owners.                                 |
| External data    | Preserve unrelated stream updates. Refuse a conflicting field. Verify redo invalidation, removal and reinsert barriers, clearing and disposal.                                                                                   |
| Boundedness      | At the exact limits, one unit over and after 10,000 operations, account for both stacks and pending work. Rejected requests release reservations. Old entries become collectible.                                                |
| Browser          | Exercise keyboard and buttons, native editor undo, focus after filtering, paste rejection, conflict announcement and localized labels. Verify existing edit, paste, manual window and summary behavior with history off.         |
| Public API       | Compile both ownership modes and reject mixed writers. Run API and packed consumer checks. Include a working example for each writer.                                                                                            |

## P4 and P5 boundaries

Live provider notifications never create local undo entries. A future remote
write needs a revisioned command and server acceptance, outside P3. Manual
windows may evict rows, so exclude windowed and managed remote inputs from
history in this release. Reject mixed configurations before any writer runs.

Pivot cells are derived output. If drill-through later exposes editable local
source records, those edits must use the source dataset's controller. A pivot
layout change is a view change. An accepted edit or inverse must update the
affected aggregates through normal model derivation, including when a record
moves between pivot groups.

## Approved decisions for planning

1. Support both explicit local models and application-owned rows with a single
   opt-in writer. Model-only would be smaller but would exclude the drop-in grid.
2. Preserve current paste validation and make the accepted subset one undo step.
   Reject an entire replay on conflict and never force an overwrite.
3. Start with scalar field history, strict preflight and the limits above.
   Custom value codecs and structural row commands can follow separately.
