# Native Excel export for local tables and pivots

Design for review · December 25, 2026 · Baseline 0.27.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Research and alternatives](../../research/2026-12-25-native-excel-export.md) · [Order example](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through)

## The promise

A reader can send a colleague the report they are looking at. The recipient
opens one ordinary `.xlsx` worksheet with typed values, column groups,
the applied measure order and totals calculated by Pretable. It works offline.
Changing a spreadsheet cell does not recalculate the exported totals.
An exported pivot contains no source records, interactive PivotTable,
cached detail data or link back to the application.

This is an opt-in local feature. Existing grids, CSV exports, remote jobs,
manual windows, selection, clipboard, undo and pivot settings keep their
behavior. Saved views remain deferred.

## A report worth testing

In the hosted comparison, Q1 contains one $100 order and Q2 contains three
$20 orders. Here is the entire pivot sheet. Each column carries its group
and measure in separate, unmerged cells. Repeated group names in the
workbook make the context available even when a reader selects one column.

|     | A           |     B |              C |     D |              E |     F |              G |
| --- | ----------- | ----: | -------------: | ----: | -------------: | ----: | -------------: |
| 1   | Quarter     |    Q1 |             Q1 |    Q2 |             Q2 | Total |          Total |
| 2   | Region      | Count | Average amount | Count | Average amount | Count | Average amount |
| 3   | West        |     1 |           $100 |     3 |            $20 |     4 |            $40 |
| 4   | All regions |     1 |           $100 |     3 |            $20 |     4 |            $40 |

The example uses short labels. Production uses the report's full localized
labels. G3 and G4 store numeric 40, with a currency format. The average
comes from four contributors across quarters. Adding a Q2 order with a
missing amount increases D3 and D4 to four and F3 and F4 to five.
The two Q2 averages remain $20 and both overall averages remain $40.
No spreadsheet formula, hidden sheet or copy of the five orders is required.

## Interaction

**Entry.** A host opts in and places a compact, labelled **Export Excel**
button at the trailing edge of its report toolbar. Supply a reusable action
and the same command for custom toolbars. The action always targets the
active Table or Pivot. Switching views happens in the grid. Opening the
dialog never switches the view, changes a draft, expands a group or selects
records. A selected range has no effect. With no configuration, render no
action and load no workbook code.

**Review.** Open one modal titled **Export to Excel**. Show the applied
view, matching record count for a table or dimensions and measures for a
pivot, one sheet, and a labelled preview. Show **All matching rows** even
when rows are selected. Use **Applied pivot · Values only** for a pivot.
Show **Unapplied settings excluded** when appropriate. Keep a single
editable filename with a fixed `.xlsx` suffix. The default is
`orders.xlsx` or `orders-pivot.xlsx` for the example. Use the configured
report name or a neutral fallback. Never derive filenames from data or
filter values. No format picker, selection toggle or style editor.

**Preview.** Use the same authorized cell projection as the writer. Include
up to eight columns and five body rows, the row label, every header tier
and the relevant totals. If truncated, label the sample and mark omitted
columns or rows visibly. Keep total columns together by reserving room for
them. A short preview never limits the file. Avoid listing raw filter
criteria or drill-through fields. Preview errors and unavailable states
replace the sample. Scrolling within a preview cannot move the source grid.

**Prepare.** The primary **Prepare workbook** button starts a cancellable
job. Show **Checking report**, **Writing rows** and **Finishing workbook**
with actual row progress where known. Retain the filename and scope.
Use a single **Cancel** action. Never give a partially written file to the
browser. If a warning is discovered after the preview, show it before
download. Warnings give counts and consequences without sensitive examples.

**Deliver.** A completed job shows the file size, sheet name, any conversion
notices and **Download**. This second explicit action provides a fresh
browser gesture and a final authority check. **Close** discards the result.
A successful browser handoff closes the modal and announces **Download
requested**. It cannot confirm filesystem persistence. A host may replace
delivery with a user-triggered callback. Once bytes have been handed to
the browser or host, revocation cannot recall them. Explain this boundary
in the API documentation.

**Layout and access.** Use the existing modal, focus ring and font scale.
Use 16 px gutters, 8 px control spacing, aligned labels, tabular numerals,
subtle group rules and a single emphasized action. On narrow screens use
the available width, keep actions reachable and scroll only the wide
preview horizontally. Respect RTL, theme, translation, reduced motion and
44 px touch targets. A short viewport allows vertical modal scrolling.
Do not stack the modal over a detail dialog or settings drawer.

Name the dialog and preview, associate both header tiers with data cells,
announce status once per phase and expose determinate progress separately.
Place initial focus on the filename or the unavailable explanation. During
work, focus Cancel. On completion focus Download after announcing warnings.
Escape cancels active work or closes an idle dialog. Return focus to the
trigger, or to the nearest surviving grid control if it disappeared.
Do not steal focus from another application surface after revocation.

## Exactly what reaches the file

| Source or state                                                                  | Decision                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local rows or explicit local model                                               | Require a ready model and an explicit complete, authorized population. Respect committed filters, stable sort, visible data columns, folds and pin order. Offscreen rows and columns are included.                                                                                                                   |
| Application window, managed remote data, external processing or unknown coverage | Unavailable even when a loaded count happens to equal a total. No hidden reads, fallback export or changes to existing CSV options.                                                                                                                                                                                  |
| Grouped local table                                                              | Include expanded group rows, their authorized aggregates and every matching leaf in model order. If any encountered group is collapsed, stop with **Expand all groups in the table and try again**. Never expand implicitly.                                                                                         |
| Table summaries                                                                  | Include each configured, complete engine summary once, filtered then all-input. Use the model's numbers and distinct scope labels. Show **Includes an all-input total** before preparation. That total requires a separate explicit grant. A partial, pending, denied or server-supplied summary blocks this export. |
| Applied local pivot                                                              | Require the current valid complete report and a separate pivot export grant. Use its axes, value order and totals, independent of source folds, expansion and selection. Applied settings win over a pending draft. A pending rebuild blocks export.                                                                 |
| Selection or inspection                                                          | No selected-only mode. Never add selection marks, inspection data, source metadata, row IDs, command history or tool UI. A user-visible ID column can be included only as an explicitly approved table field.                                                                                                        |
| Pending edits, paste, undo, redo or query transition                             | Wait for a committed state. Do not silently commit, discard or snapshot tentative values.                                                                                                                                                                                                                            |
| No matches                                                                       | A table may contain just its headings and eligible summaries. Label the empty result. A pivot without generated axes and a table without exportable data columns are unavailable.                                                                                                                                    |

**Group aggregate scope.** Only post-filter group aggregates can be
exported in this release. If a grouped table uses
[`aggregateFilteredRows: true`](../../../apps/website/content/docs/grid/grouping.mdx)
with aggregates, block both preview and preparation. The group may include
filtered-out records even though its displayed child count is filtered.
An all-input summary grant never covers group aggregates. Require explicit
models to establish the aggregation policy and revision. If either is
unknown, block the grouped export. Explain **Group totals must use matching
rows** without showing group labels or values.

**Table shape.** Use visual order across pinned and unpinned data columns.
Include only visible, approved data leaves. Exclude structural checkboxes
and action-only controls. Never resurrect hidden siblings. If a visible
data leaf is denied, block the report with a neutral explanation rather
than exporting a misleading subset. Repeat the visible ancestor labels
above every leaf, including split groups. Use a stable, readable fallback
for empty headings and disambiguate collisions without exposing internal
IDs. Use a leading **Scope** column whenever group or summary labels are
needed, with **Record** in leaf rows and labelled group paths or summary
scope on other rows. An aggregate must never replace the first number.
Fill unused ancestor positions with the nearest available label. Use
**Report** for an otherwise empty A1. Do not merge cells.

**Pivot shape.** A single measure keeps one header tier, with both the
row dimension and measure identified in A1. For several measures, emit
one column per applied pair of column key and measure key followed by
one total per measure. The second tier lists the measures. The last row
contains column and grand totals. Resolve by structural keys and typed
axis values. Quote a literal “Total” and distinguish empty, null and
lookalike axis labels using the report's naming rules. Use complete labels,
never ellipsized DOM text. Read `lookup(row, column)` for a single measure
or `lookup(row, column, key)` for several. Pass structural nulls for margins.
A missing lookup for a planned address invalidates the export.

**Appearance.** Freeze the header rows and the pivot row-label column.
Use restrained header bands, right-aligned numeric cells and heavier
rules for margins and summaries. Keep counts as integers. Estimate capped
widths from header labels and a bounded sample. Wrap long headings.
Keep the full cell value even when it exceeds the display width. Workbook
colors are print-friendly, independent of the source grid's dark theme.
Use fixed English sheet names **Table** and **Pivot** by default with
validated localized equivalents. No extra cover rows or hidden columns.

## Value fidelity

| Input                                                              | Worksheet behavior                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text, identifiers and headings                                     | Explicit inline string. Preserve leading zeros, punctuation, significant spaces, line breaks and literal formula-like text including leading `=`, `+`, `-` or `@`. Never prefix a visible apostrophe or create formulas, links or commands.                                                                                                 |
| Null or undefined                                                  | Empty cell. Keep empty strings as explicit text where supported. Some readers display both as blank.                                                                                                                                                                                                                                        |
| Boolean                                                            | Native boolean.                                                                                                                                                                                                                                                                                                                             |
| Finite number                                                      | Native numeric value within the policy below. Keep zero and negative values numeric. Normalize negative zero to zero.                                                                                                                                                                                                                       |
| Currency and percentage                                            | Numeric value and an allowlisted Excel number format. For example 0.125 with one decimal place displays as 12.5%. Never multiply the stored proportion by 100.                                                                                                                                                                              |
| Canonical date                                                     | A true date column uses an integer serial in the 1900 date system and a date style. Use calendar arithmetic without a time zone. January 1, 1900 maps to 1, February 28 to 59 and March 1 to 61. Never emit serial 60. Earlier valid years through 0000 use ISO text with a notice. A date-looking text column remains text.                |
| Bigint or long integer                                             | Preserve as decimal text with a notice. Use text for every bigint and integer with more than 15 decimal digits. Never reconstruct digits already lost in an unsafe JavaScript number. Reject unsafe integer numbers and request a string or bigint source.                                                                                  |
| Fractional numbers                                                 | Within Excel's magnitude range, round the shortest round-trip decimal to 15 significant digits only when required. Use decimal nearest with ties away from zero. Count changed values in a mandatory notice. Write totals independently from model values. For out-of-range magnitudes preserve the round-trip value as text with a notice. |
| Non-finite input                                                   | Preserve literal labels for NaN and signed infinities with a notice. Use **Indeterminate** for an indeterminate aggregate. Never emit invalid numeric XML.                                                                                                                                                                                  |
| Pivot holes                                                        | Zero matches produce a blank. Positive matches with no numeric contributors produce **No numeric values** for a numeric measure. A true zero remains numeric 0. Count includes every match and preserves the report's empty-cell behavior.                                                                                                  |
| Unsupported object, invalid date, accessor failure or invalid text | Fail atomically, with a safe explanation. Never stringify objects implicitly or truncate a field.                                                                                                                                                                                                                                           |

Use the approved accessor's committed primitive, independent of the
cell renderer, clipboard, CSV hook and display formatter. Explicit
column metadata may request text, integer, decimal, ISO date, percent
or ISO currency with 0–6 fractional digits. Translate supported number
formats only when unambiguous. For unsupported display options, use a
neutral typed style and report the difference. Arbitrary Excel format
strings and executable transformations are outside scope. A masked or
computed column must have an explicitly approved underlying value,
otherwise block export. Rendering a mask is insufficient authorization.

Keep all supplied strings in text nodes, escape XML and Office escape
sequences independently, preserve whitespace and handle CR, LF and tabs.
Reject malformed UTF-16, invalid XML control characters and overlong fields.
Reject empty filename stems, path separators, control characters and
reserved device names. Trim surrounding whitespace, avoid duplicate
extensions and limit the stem to 80 characters. Validate localized sheet
names against Excel's 31-character and reserved-name rules.

## Proposed developer contract

Names below are proposals. Keep Excel optional and tree-shakable through
`@pretable/react/excel` and a separate worker entry. Existing CSV callback
types, serialization, delivery, warnings and remote contracts stay intact.

- `createExcelExport({ scope, createWorker, deliver?, messages? })` creates
  a reusable adapter. The host opts a surface into it with `excelExport`.
  An exported `ExcelExportButton` or the surface handle's
  `openExcelExport()` opens the same workflow. Each surface owns one
  controller, even when the adapter is shared. The command reports
  unavailable, opened or already open. A host with a custom toolbar can
  invoke it without generating bytes itself.
- `scope.getSnapshot()` returns the same immutable object until
  `scope.subscribe()` synchronously publishes a new generation. Require
  source identity, monotonic generation, complete coverage, explicit
  permission for the view and approved field IDs. Include grants for
  filtered or all-input summaries and allowed pivot aggregations. Deny by
  default. Pivot export intersects these grants with the existing report's
  authority. Permission to inspect never implies permission to export.
- The host must approve the whole filtered population and each contributing
  field, including group keys, filter and sort inputs and computed
  dependencies. A structural count needs an explicit count grant.
  Table fields hidden by presentation can participate in a permitted
  query without their raw values appearing in the sheet. A pivot may
  expose an explicitly approved aggregate over a hidden field. Never
  use column visibility alone to authorize an export.
- The library owns the job. `cancel()` is idempotent, a progress
  subscription reports phase and completed rows, and `finished` resolves
  once to ready metadata, cancelled, stale, unavailable or failed. Ready
  metadata never contains workbook bytes. A one-shot `download()` on the
  live job rechecks authority immediately before delivery. The default
  hands off a Blob. The optional host callback receives the Blob, name
  and safe metadata only at that boundary. A throwing or rejected callback
  reports a delivery failure. Calling the host consumes the attempt even
  on rejection, since the host may retain the bytes. Retry requires
  preparing a new file.
- The first release has no public raw-snapshot serializer, server
  endpoint, worker-side access to the model, or general workbook hooks.
  An application that cannot provide a trusted worker or permission
  source receives a clear unavailable state.

## Consistency and data flow

1. **Capture.** Resolve the current view from the surface and capture
   the ready model identity and revision, snapshot, applied query, visual
   column layout, schema, summaries, formatting, locale, permission
   generation and pivot handle if active. Hosts must publish changes
   synchronously and supply immutable input for the revision. Reject a
   source without these guarantees. Do not create another pivot session.
2. **Project.** Build a bounded column description and an exact sheet
   extent. Walk model rows through `rowAt`, independently of DOM
   virtualization. Use the existing report handle for pivot cells.
   Resolve table group and summary values by column ID. Read only
   authorized values into a typed, bounded batch. The preview and full
   job share conversion rules. User accessors must be pure, stable and
   bounded. Arbitrary synchronous user code cannot be preempted.
3. **Encode.** A dedicated worker receives only approved primitives,
   descriptors, style references and a job token. Use transferable buffers
   and acknowledgements. Emit SpreadsheetML into a streaming ZIP writer.
   Include content types, package and workbook relationships, workbook,
   one worksheet and styles. Exclude shared-string dictionaries, macros,
   formulas, external targets, comments, document properties containing
   user data, connections, pivot caches and hidden worksheets.
4. **Hold.** Keep one bounded completed Blob or its byte chunks under job
   ownership until Download. No persistent cache or temporary server
   storage. A ready job expires after two minutes, checked against a
   monotonic deadline on every use even in a background tab.
5. **Retire.** Cancel and discard on close, unmount, supersession, expiry,
   worker error, access loss or relevant change. Release references,
   terminate the worker, ignore late messages and revoke temporary URLs
   after handoff. Never log raw values, field names, filter literals or
   filenames. Browser downloads outside the application cannot be revoked.

Subscribe before reading and recheck the token before and after every
batch, after any host callback, before painting a preview, upon completion
and synchronously at handoff. Track report validity as well as revision.
A data, query, applied layout, locale, formatting or model change makes
the file stale. Selection, scrolling and unapplied settings leave it
valid. A scope change clears both the preview and ready state immediately,
even when a new scope looks equivalent. No automatic retry or background
rebuild. A new review must recapture the source and grants.

### Recovery

| Condition                                    | Visible response                                                    | Action                                           |
| -------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| Data changed or ready file expired           | Review the latest report before exporting.                          | Review again                                     |
| Access withdrawn                             | Export is no longer available.                                      | Close, remove all file and preview content       |
| Pending edits or a collapsed group           | Finish the edit or expand all groups in the table.                  | Return to table                                  |
| Partial input, remote view or missing worker | Excel export needs a complete local report and an available worker. | Close, leave existing CSV actions unchanged      |
| Too large                                    | Reduce rows, columns or measures before exporting.                  | Return to report                                 |
| Unsupported value                            | A value cannot be represented safely.                               | Close, report a non-sensitive reason to the host |
| Worker or delivery failure                   | Workbook preparation or download failed.                            | Review again under a fresh token                 |

## Proposed budgets and compatibility

These are review targets, not measured export results. Excel's own limits
apply independently. Use checked arithmetic before allocating and stop
before any cap is exceeded. Never cut a report into an undisclosed subset.

- Limit a sheet to 100,000 rows, 512 columns and 1,200,000 rectangular
  positions, including headers and totals. Respect 32,767 UTF-16 units
  and 253 line feeds per cell. Limit the style catalog to 128 styles
  and 64 custom formats. Keep existing pivot build limits unchanged.
- Allow up to 96 MiB of uncompressed package content and 16 MiB of final
  ZIP bytes. Target at most 64 MiB of additional controlled live storage
  across both threads, including staging, ZIP state, transport, pending
  output and final Blob copies. Count each live backing allocation once
  and reserve space before concatenating. The uncompressed cap counts
  cumulative throughput. Browser and runtime overhead require separate
  peak-memory measurements.
- At most two 256 KiB input batches outstanding, with bounded output
  chunks and backpressure. Split wide rows at cell boundaries. Stream
  escaped text in segments. Never materialize a full rectangular matrix
  or full XML string. Check work between cells. Target 4 ms turns with
  an 8 ms maximum measured main-thread preparation slice and 8 ms p95
  command time, including finalization work on that thread. Measure
  worker throughput, elapsed time, delivery and cancellation separately.
  Keep the existing calibrated scroll gate and 8 ms model limits.
- Proposed browser support follows the existing Chromium, WebKit and
  Firefox fixtures. Verify worker asset loading under a restrictive host
  policy, React 18 and 19, server rendering without browser globals,
  and the website bundler. No workbook dependency in the default grid
  path. Compare shipped bundle sizes and worker startup cost.

## Acceptance evidence required before release

- Independently decode every worksheet cell, type, format, scope label
  and margin for representative tables, grouped tables and one to four
  measures. Include reordered leaves, duplicate labels, literal Total,
  an empty result, all-input and filtered totals and the $40 example.
  Verify that changing the viewport does not change the exported values.
- Inspect every package part and relationship, validate with the Open XML
  SDK, reopen with an independent reader, and check current Excel for
  Windows, Mac and web plus LibreOffice Calc. Record versions, visible
  formatting, exact values, date serials, freeze panes and any repair
  prompt. Test formula-like strings, whitespace, non-Latin scripts,
  escaped literals, zero, non-finite numbers, 15 and 16 digits, raw
  percentages, year 0000, the 1900 boundary and daylight-saving dates.
- With filters active, verify that full-population group aggregates and
  explicit models with unknown aggregate scope block preview and delivery,
  including with an all-input summary grant.
- Revoke while previewing, projecting, waiting on the worker, finishing,
  ready and immediately before Download. Verify zero handoffs on any
  pre-delivery failure and one handoff on callback rejection. Check that
  no stale content returns. Exercise duplicate clicks,
  repeated cancellation, suspended tabs, a throwing accessor, rejected
  delivery, unmount, worker failure and retention after repeated exports.
- Test keyboard-only use, narrow touch layouts, RTL, dark mode, 200% zoom,
  NVDA with Firefox and VoiceOver with Safari. Check sheet navigation
  with Excel and a screen reader separately.
- Profile a 50,000 × 12 table, a sparse 10,000 × 104 pivot plus labels,
  dense pivots, high-cardinality text and slow consumers. Exercise every
  cap at the boundary and one over. Record memory, startup, maximum slice,
  p95 command time and scroll cadence on isolated runners. Compare CSV,
  manual windows, remote jobs, pivot focus and history with the baseline.

## Review decision

Approve one worksheet per complete local view, static pivot results,
explicit export permissions, and a separate preparation and download
action. Confirm the proposed treatment of precision and collapsed groups.
The suggested worker writer and size limits remain conditional on evidence.
Remote workbooks, editable PivotTables, multi-sheet reports, formulas,
selected-only export, arbitrary templates and saved views remain deferred.
