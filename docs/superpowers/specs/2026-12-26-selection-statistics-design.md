# Selection statistics for local tables

Design for review · December 26, 2026 · Pretable 0.28.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Selection](https://pretable.ai/docs/grid/selection) · [Orders example](https://pretable.ai/docs/grid/excel-export)

## Reader experience

Select the five Amount cells in Orders. One amount is missing. A fixed strip
below the table reads **Selection · 5 cells · 4 numbers · Sum $160 · Average
$40 · Min $20 · Max $100**. Select just the three $20 orders to see $60.
The report's Matching rows total stays $160. A reader can check a subtotal
without changing a filter, opening a pivot or creating a file.

The first release is opt-in, local and read-only. It uses existing cell
gestures and requires no new selection mode. Existing grids incur no new
viewport reservation, listeners, scans or announcements when disabled.
Saved views remain deferred.

## Placement and alternatives

**Recommend a dedicated strip below report totals.** It is always in the same
place, including during drag. The cost is a small fixed portion of the host's
height. Keep the report's column-aligned totals and their labels intact.
Use a selection outline icon and the word Selection, quiet labels and
tabular values. Give Sum and Average the strongest emphasis. No interactive
chips, sticky overlay, extra toolbar or persistent preferences.

Two alternatives were considered. A compact disclosure saves space but
hides extrema and adds a tab stop. A floating readout near the active cell
is close to the pointer but covers adjacent values and moves during drag.
Use neither for the first release.

### Layout contract

- The readout is a sibling immediately after the optional summary rows,
  outside the grid or treegrid and inside the table side of the tool panel.
  It stays put on horizontal scroll. It adds no data row, ARIA row index,
  cell address, export value or clipboard target.
- At normal density, allow 16 px inline padding, 12 px between groups and
  4 px between label and value. Use the active theme's grid surface, border,
  text, focus and selection tokens. Keep numbers aligned to the logical end.
  Use sentence case and the grid's locale and direction.
- At 680 px of available table width and above, use a single band around
  48 px high. Label the two counts inline and align the four labelled values.
  Below 680 px, put Selection and the counts above four equally spaced
  values, around 80 px total. Below 400 px or with enlarged text, use two
  pairs per line, around 120 px total. Reserve that footprint in **every**
  state at a given width. Break earlier when translated labels need space.
  Keep full values available, including at 200% zoom. For exceptionally
  long formatted values, use a keyboard-scrollable horizontal metrics region
  only when it overflows, with a visible scrollbar and accessible name.
- Measure the reserved strip alongside the group panel and both summary
  scopes. Subtract its height exactly once from the data viewport. Honor
  the existing minimum body height. When the host is too short, let the
  outer stack overflow vertically so a data row and the strip remain
  reachable. Preserve the data anchor through width and density changes.
  Switching to Pivot removes the whole table strip and its reservation.

## What counts

The input is the **committed cell-range slice** shared with selection paint,
including controlled selections. A tentative controlled callback, focused
cell with no range, checkbox selection or an editor draft contributes nothing
on its own. A full-row **cell range** counts the data columns it covers even
when its left endpoint is the synthetic checkbox sentinel. Checkbox state
never adds cells. Existing Escape, arrow, Shift, drag, Cmd/Ctrl and Tab
semantics remain authoritative.

1. Resolve both endpoints against the same committed snapshot and ordered
   visible data columns used for paint, including pinned and reordered
   columns. Use visible **data** ranks, independent of mounted rows.
   Include offscreen records and horizontally virtualized columns. Exclude
   group rows, filtered-out or collapsed descendants, hidden or folded
   leaves, synthetic columns, summaries and presentation-only placeholders.
   Follow the grid's reconciled selection after a transition. Resolve
   synthetic endpoints in paint order before excluding their columns.
   A resolved range covering only the synthetic group column contributes
   zero cells. If the whole union is empty, return to idle.
2. Normalize reversed rectangles and take their union by cell position.
   Distinct cells with equal values count separately. One cell covered by
   two ranges counts once. Never multiply the row summary by a column count.
   If a retained range cannot be proved against that snapshot, suppress
   the entire answer until it resolves or the user reselects. Never invent
   an endpoint. An empty reconciled selection returns to idle.
3. **Cells** includes blanks. **Numbers** counts finite JavaScript numbers
   in authorized, declared number columns. Use the committed model value
   before rendering and rounding. Ignore null, undefined, empty or numeric
   strings, dates, booleans, bigint, NaN and infinities for arithmetic.
   Include zero and negatives. Normalize negative zero for display.
4. Sum, Average, Min and Max require at least two selected cells, one data
   column and at least one contributing number. Average uses the numeric
   count. Never combine multiple columns, even if they share a currency.
   For mixed columns show both counts and the reason “Multiple columns”.
   For a single text column or all blanks show both counts and “No numbers”.
   Never present a missing result as a zero.
5. Use compensated floating-point summation in visible data order.
   If the sum or average becomes non-finite, retain exact counts and show
   “Outside numeric range” in place of all four values. Display rounding
   follows the column's native number format and locale, including accounting
   and raw percentage scaling. Use locale decimal formatting by default.
   Format only final values. The feature makes no arbitrary-precision claim.

### Examples and acceptance values

| Selected values or action               | Cells | Numbers |  Sum | Average |    Min |   Max |
| --------------------------------------- | ----: | ------: | ---: | ------: | -----: | ----: |
| $100, $20, $20, $20, blank              |     5 |       4 | $160 |     $40 |    $20 |  $100 |
| Amount rows 1–3 plus 3–4                |     4 |       4 | $160 |     $40 |    $20 |  $100 |
| Amount rows 1 and 4                     |     2 |       2 | $120 |     $60 |    $20 |  $100 |
| Last $20 and blank                      |     2 |       1 |  $20 |     $20 |    $20 |   $20 |
| $100, $20, $20, $20, $0                 |     5 |       5 | $160 |     $32 |     $0 |  $100 |
| Five text IDs and five original amounts |    10 |       4 |    — |       — |      — |     — |
| Two text IDs, including “0001”          |     2 |       0 |    — |       — |      — |     — |
| Raw percentages 0, 0.125, −0.125        |     3 |       3 |   0% |      0% | −12.5% | 12.5% |

Dashes mean the strip shows the applicable explanation instead of those
metrics. The $0 example replaces the blank. The report total is independent.

## Availability and access

Propose one optional React prop, `selectionStatistics`, on `Pretable` and
`PretableSurface` in local rows and local model modes. Its value is a
read-only object with three required fields.

| Field        | Contract                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coverage`   | Literal `"complete"`. The host attests it supplied the full authorized local input.                                                               |
| `columns`    | Immutable allowlist of data column IDs approved for counts and, for numeric fields, arithmetic. Use column ID inference where available.          |
| `generation` | Nonnegative safe integer. Increment with access or value-semantics changes, including closed-over accessor state. Publish the new props together. |

The app is responsible for enforcing access before loading rows. A mask,
cell renderer, export grant or clipboard formatter grants no statistics
permission. Authorize only columns whose raw values can be summarized
safely for every row and whose units are consistent. A selection touching
any unapproved field shows “Statistics unavailable” without counts. Check
the entire column union before calling a value accessor. Reject invalid or
unknown configuration safely. Revocation clears visual and accessible
results in the same commit. Do not retain values in logs or saved state.

- A complete local `rows` input or Pretable local row model is eligible.
  Explicit models must supply the committed schema and synchronous,
  side-effect-free access to the same local snapshot. Use the authoritative
  model schema for values and the surface's effective native presentation.
  Require immutable inputs and fast pure accessors.
- No statistics on manual windows, partial results, managed remote models,
  external sort or filter authority, pivot output or drill-through. Reject
  known incompatibilities even with host attestation. An explicit window
  at offset zero still counts as a window. Reject unknown/estimated totals
  and exact totals implying missing records. A complete unwindowed input
  can omit total metadata. Unsupported configurations render no strip and
  run no work. Exclude the prop from managed remote typings.
- Use existing `messages` for localizable labels, plural forms, state
  messages and the spoken sentence. No new imperative API, value callback,
  configurable formulas, copy action or public changes to
  `getCellSelectionSummary()` or `getSelectionSummary()`.

## Interaction and state

| Condition                                                          | Visible content                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Eligible, no cell ranges                                           | Selection · Select cells to see statistics                                                                       |
| One authorized cell                                                | Selection · 1 cell. Suppress arithmetic and numeric count.                                                       |
| New range or revision                                              | Clear old figures immediately. Show Selection alone for up to 150 ms, then “Calculating…” while work is pending. |
| Ready                                                              | Publish both counts and either all four values or the applicable reason together.                                |
| Invalid access, unresolved range, failed accessor, format or model | Statistics unavailable. Show no counts or previous figures. Retry on the next relevant change.                   |
| Rebuilding                                                         | Withhold results until the model settles. Use the same delayed pending message.                                  |

Apply availability and authority checks before displaying counts. While
editing, the last committed snapshot remains valid until a write changes it.
Pending drafts never affect the answer. A rejected edit leaves the previous
committed result intact. A rejected model replacement or derivation that
leaves displayed inputs inconsistent suppresses the answer.

Maintain one answer per surface, even for a shared model. Recompute on
range, data revision, filter, sort, expansion, effective column order or
visibility, schema or grant changes. Reformat a current result on a pure
locale or presentation change. Resizing, scrolling, hover, row checkboxes
and focus alone must not rescan values. Clear retained work on disable,
model change, disposal or pivot entry. Returning to Table uses its current
reconciled selection. No network, clipboard, history or mutation side effects.

## Keyboard and assistive technology

Use a named Selection statistics region with accessible label/value pairs.
Keep the grid's single tab stop and existing focus behavior. No automatic
focus transfer. The rare overflow region is a separate tab stop outside
the grid. Keep the values navigable as text. Use a single atomic polite
announcement for the settled answer after 300 ms of inactivity and pointer
release. Cancel superseded speech. Avoid repeating the existing row count
announcement or reading every drag frame. Suppress automatic statistics
speech for empty or single-cell selection. Announce an unavailable result
once for a failed multi-cell request. Localize the entire sentence.

Support keyboard-only extension, touch selection where already supported,
RTL, forced colors, reduced motion and 200% zoom. Distinguish selected
cells with the existing boundary as well as tint. Check NVDA with Firefox
and VoiceOver with Safari, including rapid selection, cancellation and blur.

## Consistency and cost

The existing [indexed selection engine](../../../packages/grid-core/src/indexed-selection.ts)
resolves each range against data positions. The [React surface](../../../packages/react/src/pretable-surface.tsx)
owns visual order, the current snapshot and the fixed summary layout.
Use those authorities rather than DOM text or mounted cells. The existing
indexed summary answers a row-count question and cannot prove cell coverage.

Bind every pending answer to model identity, committed revision, selection,
effective columns, authority and configuration generation. Invalidate before
paint on mismatch. Allow one active calculation and one latest replacement
per surface. Check identity before resuming and publishing. Discard stale
work, including late success or failure after rapid reversal. Never combine
revisions. A thrown accessor stops the calculation without leaking details.

Use merged intervals per covered column or an equivalent bounded sweep.
For R ranges, C visible data columns and N distinct selected cells, target
O(C × R log(R + 1) + N) time plus indexed model lookup cost, and O(C + R)
auxiliary space by processing one column at a time. Skip value access for
non-numeric columns. No per-cell set, snapshot clone, viewport scan or
unbounded queue. Chunk range preparation as well as reads. Yield between
bounded turns and coalesce rapid changes. Target a first answer for ordinary
selections within one frame. Enforce the existing **8 ms** command p95
and maximum preparation slice on isolated runners. Report elapsed time
separately from active processing, layout, paint and scheduler waits.

## Acceptance evidence before release

- Compare against an independent cell-union oracle across randomized range
  order, reverse endpoints, overlap, identical values, collapsed groups,
  hidden and pinned columns, column groups, full rows and checkbox-only input.
  Exercise all example rows above, accounting, decimal rounding, overflow,
  mixed types, masks and throwing accessors.
- Exercise controlled updates, optimistic display versus committed rows,
  paste, undo/redo, streaming replacement, loss of access mid-scan, invalid
  endpoints, shared models, unmount, Strict Mode and server hydration.
  Assert no forbidden reads, stale frame, leaked announcement or background
  work when disabled. Prove zero extra reads on scroll and zero fetches.
- Check the bare grid, both summary scopes, group panel, tool panel, pinned
  columns and short containers in Chromium, WebKit and Firefox. Capture
  light, dark, RTL and narrow layouts. Verify unchanged keyboard, selection,
  focus, copy, export, pivot, remote and manual window behavior.
- Measure 100,000 numeric cells, a million-row selection, a wide mixed
  selection, 1,000 overlapping ranges, rapid drag reversal and cancellation
  during a model revision. Report peak retained memory, accessor calls,
  worst slice and end-to-end latency. Keep the existing scroll benchmarks
  free of gaps and anchor drift. Compare disabled behavior to 0.28.0.
- Record public type tests, consumer examples, benchmark traces and manual
  accessibility results. Distinguish unavailable environments from passes.

## Companion and decisions for review

The Orders companion demonstrates the fixed strip with a matching total.
Its Example picker switches between five amounts, overlapping ranges,
separate ranges, mixed columns, text, zero, pending, restricted and idle
states. Drag over Amount, use Shift with arrow keys, or add a second
range with Cmd/Ctrl. On a narrow screen the sample omits Region and then
Date to keep Amount in view. These are demonstration controls and example
column choices. The product keeps the host's columns and grid navigation.

Approve the dedicated strip, single-column arithmetic and explicit access
contract together, or identify changes before planning. Remote statistics,
pivot statistics, per-column breakdowns and configurable metric sets remain
separate decisions.
