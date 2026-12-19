# P5 — local pivots and drill-through

**Approved design · December 18, 2026**

The approved first release covers a complete local dataset, one row dimension,
one column dimension, one measure at a time, row and column totals, a grand
total, and read-only drill-through. The [implementation plan](../plans/2026-12-18-local-pivot.md)
tracks delivery. This design extends the
[roadmap](../../../ROADMAP.md) and the
[pivot research](https://github.com/cacheplane/pretable/blob/5dfac8185a5291e26d46b228f823a5fcce39573e/docs/research/2026-12-12-live-updates-and-pivots.md#p5--what-contributed-to-a-pivot-cell).

## A report the reader can verify

A reader filters orders to **Fulfilled**, sets rows to **Region**, columns to
**Quarter** and the measure to **Average order value**. West has one Q1 order
worth 10 and three Q2 orders worth 20, 30 and 40. East has one Q1 order worth
zero. A cancelled East Q2 order worth 900 falls outside the filter.

| Region          |    Q1 |     Q2 | All quarters |
| --------------- | ----: | -----: | -----------: |
| West            |    10 |     30 |       **25** |
| East            |     0 |      — |        **0** |
| **All regions** | **5** | **30** |       **20** |

West's total is 100 divided by four orders. The grand total is 100 divided by
five. Averaging the displayed regional averages would give 12.5 and lose the
difference in sample sizes. The dash in East Q2 means there were no matches.
The zero in East Q1 opens a real order.

| Open                | Retain in addition to the original filter | Matching values in this example |
| ------------------- | ----------------------------------------- | ------------------------------- |
| West × Q2           | Region West and quarter Q2                | 20, 30, 40                      |
| West × All quarters | Region West                               | 10, 20, 30, 40                  |
| All regions × Q1    | Quarter Q1                                | 10, 0                           |
| Grand total         | No axis constraint                        | 10, 20, 30, 40, 0               |

A matching West Q2 order with a missing amount would raise that cell's match
count to four while leaving three contributors and an average of 30. Its
detail view should explain the excluded amount. Switching to **Count rows**
would report four. Both views keep the original filter.

## How the reader uses it

1. Switch from **Table** to **Pivot**. The right sidebar opens to **Pivot
   settings**. Choose a row field and a different column field under **Layout**,
   then choose a measure under **Values**. Numeric measures also need a value
   field. Use **Swap** to exchange rows and columns in one step. **Apply**
   builds the report. **Cancel** discards the draft and closes the sidebar.
2. Display the active filter and measure above the result. Keep the row labels at
   the leading edge and the **All quarters** total at the trailing edge. Keep
   **All regions** below the data viewport using the existing summary layout.
   The total label must leave the first numeric value intact. With narrow space,
   preserve access to a data column and allow the trailing total to scroll.
3. Activate a populated cell or margin by click or Enter. A labelled, read-only
   dialog shows the measure, typed axis labels, active filter, result, count of
   matching rows and count of contributors. List authorized source fields in
   source order. Identify excluded values with a reason. Allow all matches to
   be inspected without building a second full grid for every intersection.
4. Close with Escape or the dialog's close button. Restore focus by the typed
   cell address. If it disappeared, focus the pivot grid and announce the change.
   Return to **Table** to recover the existing table view and its scroll position.

Use the existing keyboard navigation for the grid. Include headers, measure,
value, contributor count and total scope in accessible names. Make every
populated margin reachable by keyboard, including the bottom-right grand total.
Keep a no-match cell navigable, announce “No matching records” and offer no
detail action. When matches exist but none contribute, show “No numeric values”
and allow inspection. Provide localized labels and visible focus throughout.
A completely empty population shows an empty state and a way to change filters.
It has no synthetic zero or actionable grand total.

## Pivot settings in the right sidebar

Use the [existing React tool panel](../../../packages/react/src/tool-panel/ToolPanel.tsx).
The report and the settings share one horizontal layout. The pane docks on the
right in left-to-right layouts and mirrors with the existing rail in right-to-left
layouts. Opening and resizing it remeasures the grid viewport. Keep the report
interactive, including drill-through, while the pane is open.

Expose **Pivot settings** as an opt-in section for eligible local pivots. Reuse
the host's section ordering, controlled active section and pane width, keyboard
navigation, resize handle and localized messages. Only one section opens at a
time. Respect explicit section lists and a disabled panel. Hosts that supply
their own controls can use the same headless configuration. Preserve the table's
existing sections, including custom sections, when returning to **Table**.
Enabling a tool panel alone never enables pivoting.

### Editing and applying

- Keep the active measure and axes above the matrix. Keep the source filter in
  the toolbar so its scope is visible even with the pane closed. With no applied
  report, show a setup prompt and a way to open settings.
- Populate the controls from approved fields. **Swap** preserves the measure
  and filter. Hide **Field** for **Count rows**. Show validation beside the
  relevant control and enable **Apply** only for a valid changed configuration.
- Keep a draft for the current pivot session outside the mounted section.
  Collapsing the pane, visiting another section or inspecting records retains
  the draft. Mark pending changes on the rail and in its accessible name.
  The visible report and drill-through always use the applied configuration.
- Keep **Cancel** and **Apply** together at the bottom of the pane. On success
  replace the report atomically, announce the new measure and axes, and leave
  the docked pane open for comparison. On failure keep the draft editable and
  explain how to recover. Retain the prior report only if still valid.
  **Cancel** also cancels a pending configuration build. Returning to **Table**
  discards pending edits. Clear draft fields and pending work on source,
  schema or permission changes before notifying observers.
- In the docked pane, Escape returns focus to the rail tab and preserves the
  draft. Escape during resize cancels the gesture. Escape in drill-through
  closes only that dialog and restores focus to its originating cell.

### Layout and small screens

Use an 8 px spacing grid with 16 px section insets and 8 px between controls.
Align the report title, row headers and footer to one leading edge. Align column
headers, tabular figures and totals on the same trailing edges. Use a quiet
background for margins and stronger emphasis for the grand total. Align the
report footer with the settings action bar. Keep field labels visible alongside
their values, stacking them when width or text size requires it.

When docking would crowd out the row label and a usable data column, collapse
to the rail. **Pivot settings** then opens the same controls in a temporary
drawer from the trailing edge. Confine focus to the drawer while open.
Dismissal or Escape preserves the draft. **Cancel** discards it. Successful
**Apply** closes the drawer. Return focus to the rail and preserve the report's
scroll position. A container resize must never apply or discard a draft.

## Source and result contract

Use a separate, opt-in projection owned by the local model. The host keeps its
original columns, row IDs, selection, groups, summaries and edit configuration.
Pivot fields and generated cells never become source columns or write targets.
Resolve or cancel an active editor through its existing lifecycle before
applying a new view. Keep data changes, Undo and Redo in [P3](https://github.com/cacheplane/pretable/blob/5dfac8185a5291e26d46b228f823a5fcce39573e/docs/superpowers/specs/2026-12-12-local-undo-redo-design.md).
Pivot configuration, navigation and inspection create no history commands.

**Host-supplied scope.** The local revision alone cannot certify completeness
or permission. The host supplies a synchronous scope store with `getSnapshot()`
and `subscribe()`. Its immutable snapshot identifies the source, a monotonically
increasing scope generation, complete or partial coverage, permission to inspect
records and separate allowlists for pivot fields and detail fields. Require a
complete population, permission to inspect and at least one approved detail field.
An absent or unreadable scope disables the feature. The host must restrict the
underlying dataset to authorized rows before handing it to the local model.

The host increments the generation and synchronously publishes a new snapshot
on logout, data-source replacement, coverage or policy changes, even if the
model revision stays fixed. Subscribe before starting the first request. Check
the scope again on every public read, continuation and publication. On mismatch
or failure, discard the old projection, pending scans, continuations and dialog
contents before notifying observers. A newly eligible scope requires a fresh
request. Project detail values from approved fields only. Never return raw
records through the pivot API. Hosts must release their own previous copies.

**Headless boundary.** A local pivot request takes the row field ID,
column field ID and a discriminated measure (count rows, or a numeric operation
and field ID). Resolve field IDs against the authorized local schema. Reject
incompatible or missing fields before any projection work. Return a cancellable
request with a completion promise, following the existing
[distinct-value query](../../../packages/row-model/src/distinct-values.ts).
A completed result exposes its source revision, immutable configuration, ordered
typed axes, sparse cell lookup, margin lookup and a bounded detail-page operation.
Each lookup reports match count, contributor count and the aggregate result.
A read performs no work proportional to the source size. Detail requests are
explicit asynchronous operations. Release resources on close or disposal.

Build from the committed root's source order and
[filter membership](../../../packages/row-model/src/filter-membership.ts).
A collapsed group, a hidden viewport row or the current selection cannot
restrict the report. A virtualized local table is eligible when its model owns
the complete population. Decline partial manual data, remote range caches
and evicting source windows. For those modes the host receives an explicit
unavailable result. A future remote implementation would require authorized,
version-bound server aggregation and drill-through.

## Identity, order and aggregates

- Start with first occurrence in filtered source order for both axes. Table
  sorting and expansion do not determine pivot order. A label change leaves
  membership intact. Share the identity rules of `describeValue` in
  [distinct-values.ts](../../../packages/row-model/src/distinct-values.ts).
  The legacy grouping encoder has different blank and signed-zero semantics. Keep
  distinct null, undefined, empty string, NaN, number, bigint, boolean and text
  keys. Treat signed zero as one numeric key. Reject unsupported object keys.
  Dates require a declared stable scalar dimension such as an ISO quarter key.
- Use a tagged, length-delimited address containing the axis field IDs, typed
  keys and measure definition. The structural total has its own tag. A source
  value labelled “Total” never aliases a margin. Display type or blank hints
  when labels collide. Formatting, locale and visible rank never define identity.
- Reuse the local model's [built-in aggregate state](../../../packages/row-model/src/persistent/aggregate-tree.ts)
  for sum, average, minimum, maximum and row count. Count admits every matching
  record. Numeric measures admit numbers except NaN. Preserve the existing
  infinity and rounding behavior. Opposing infinities in a sum or average
  produce an indeterminate value with contributors, distinct from no contributors.
- In a single traversal update the populated intersection, both margins and
  overall accumulator using the same admitted value. Finalize once per result.
  Preserve match counts even when numeric admission rejects a value. A reader
  must be able to reconcile any total with the filtered records in its detail view.

## Preparation, limits and invalidation

A sparse projection allows a wide report with few observed pairs. A dense
matrix makes space proportional to every possible pair. A remote projection
would require a backend contract and remains a separate feature.

These limits apply to the pivot and leave existing window and history budgets
unchanged. Axis and detail bigint values are limited to 4,096 decimal digits
to bound the cost of conversion before allocating text.

| Resource                | Initial limit | Accounting                                                                                                                            |
| ----------------------- | ------------: | ------------------------------------------------------------------------------------------------------------------------------------- |
| Generated data columns  |           100 | Distinct column keys, plus a separately accounted total column                                                                        |
| Populated intersections |        50,000 | Observed row and column pairs, including matches with zero contributors                                                               |
| Projection memory       |        32 MiB | Estimated bytes across current and candidate axes, keys, accumulators, margins, lookup indexes, working buffers and detail references |
| Detail page             |   100 records | One active dialog, one page of references and a bounded continuation                                                                  |

Count key storage and aggregate state before insertion. Charge axes, labels and
margins even for sparse input. These estimates cover additional owned structures.
Measure retained heap separately, including temporary source-root retention.
Avoid storing a copy of each row or per-cell lists of matching IDs. Keep one
cancellable build and one accepted result. Supersede older work and release
its temporary structures promptly. Reject over-limit requests atomically with
a specific suggestion to narrow the filter or choose a lower-cardinality field.
Retain the prior valid report only while it still matches the source and scope.
A failed report must never look like partial totals.

Bind each build and detail operation to the source identity, authorized field
set, schema, committed revision, filter and configuration. Check ownership at
every yield and immediately before publishing. Build cooperatively outside
render. A detail request scans the same filtered population in source order,
applying only the selected non-total axes and reusing the measure's admission
rule. Return a continuation tied to the exact request and revision. Use a
bounded rescan for backward navigation if needed. Release scan state on close.
Require deterministic accessors and a revision change for any data, schema or
derivation change that affects the result.

| Event                                              | Reader-visible outcome                                                                                                                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New report configuration                           | Prepare offscreen. Replace axes, totals and cells together when ready.                                                                                                                                           |
| Source revision, filter change, edit, Undo or Redo | Invalidate unfinished work. Disable old detail actions, replace open rows with a stale message and rebuild from the latest revision. Offer **Reopen** only if the same typed address has a positive match count. |
| Collapse or sort with a new revision               | Conservatively invalidate details. Recompute over the same matching population and preserve typed focus where possible.                                                                                          |
| Access loss, source or schema replacement          | Cancel work and clear old values, labels, captured details and focus references before observers run. Require a newly authorized configuration.                                                                  |
| Cancellation or accessor error                     | Release the candidate and report a safe, localized explanation. Do not expose row values in diagnostics.                                                                                                         |

If both axis keys survive but the intersection becomes empty, restore keyboard
focus to that cell, announce “No matching records” and omit **Reopen**. A
populated cell with zero numeric contributors still supports inspection.

A source change while reading details must never pair an older displayed
aggregate with rows from a newer revision. If access is revoked the stale
message must contain no old field names, values or counts.

## Verification before release

1. **Reconciliation.** Use an independent filtered-record oracle for every
   cell, both margins and the grand total. Reproduce the five fulfilled orders,
   the excluded order and the missing-amount variation above. Check source IDs,
   contribution flags, page boundaries, unequal sample sizes, nulls, zeros,
   non-finite numbers and empty filters. Reconcile count, sum, average and extrema.
2. **Identity and updates.** Exercise typed key collisions, a literal “Total”,
   leading and trailing whitespace, delimiters, formatted label collisions and
   identical labels in different locales. Move a row across both axes, Undo,
   Redo and change filters during preparation and during detail paging. Confirm
   the old continuation cannot publish. Test cancellation, schema replacement,
   permission loss, disposal and synchronous callback reentry. On the same root,
   switch to partial coverage or withdraw a detail field and verify that the
   existing view clears and old page requests fail. Move the last matching order
   out of a cell while preserving both axes. Verify focus, the no-match
   announcement and absence of **Reopen**.
3. **Resource bounds.** Cover each limit just below, at and above capacity,
   sparse high cardinality, long strings, skewed groups and repeated cancellation.
   Verify no Cartesian allocation, no leaked root or detail references and
   no synchronous full-population scans during navigation. Record total latency
   separately from maximum scheduled preparation slice and commit p95. Keep
   the existing 8 ms processing limits and measured browser cadence checks.
4. **Surface and compatibility.** Check keyboard access to each total,
   drill-through, page changes, Escape, focus fallback and screen-reader labels.
   Verify numeric column alignment, horizontal scrolling, narrow viewports and
   restoration of the original table. Run existing summary, grouping, history,
   windowing and eviction regressions. A collapsed local group still contributes.
   A partial source has no pivot action. Opening a pivot issues no remote reads.
5. **Sidebar and layout.** Exercise Swap, measure changes, invalid drafts,
   cancellation during preparation, section switching, permission withdrawal,
   controlled panes and custom section lists. Inspect the applied report with
   pending settings. Check focus, keyboard and pointer resizing, mirrored layout,
   long labels, zoom and crossing the drawer threshold in both directions.
   Verify alignment of numeric headers, cells and totals with the pane open,
   collapsed and resized. Confirm that resizing only changes the viewport and
   leaves aggregation, history and the original table state intact.

## Deferred decisions

Side-by-side measures, nested axes, custom aggregators, server pivots, pivot
editing, report-format exports and saved views are outside this release.
