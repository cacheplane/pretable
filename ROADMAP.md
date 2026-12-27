# Pretable roadmap

Last reviewed on 2026-12-27 (UTC)

Pretable is a batteries-included, domain-neutral React data grid. Correctness,
performance, and developer experience govern its roadmap. Financial-grade
applications are a proving ground, not the product boundary.

## Governing principles

- Performance and correctness are product features: every major capability gets
  an explicit complexity/memory budget, deterministic workload, and committed
  evidence.
- Pretable ships working grid behavior and UI, not interfaces alone.
- One canonical derived model governs rendering, focus, selection, editing,
  clipboard, accessibility, and virtualization.
- The grid remains finance-capable but domain-agnostic; applications own
  valuation, formulas, permissions, storage endpoints, and retention policy.
- Public state and protocols are versioned and migration-aware.

## Current baseline

The aligned public-package baseline is `0.30.0`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel and replaceable UI components.
Local grids support undo and redo, summaries, and pivot tables with up to four
measures and drill-through for each value and total. Complete local tables
can show selection statistics independently of report totals and use
[Find](https://pretable.ai/docs/grid/find) to visit matching cells without
changing the report. Both complete tables and applied pivots can be exported
to a single typed Excel worksheet.
For server data, applications can supply a flat window of rows or use a
managed remote model for read-only grouped browsing with optional live values.

Canonical calendar dates shipped in `0.14.0` via
[#480](https://github.com/cacheplane/pretable/pull/480). The S8 PMS benchmark
profile is implemented. Financial-planning workloads remain deferred. Package
changelogs and generated API reports are the source of truth for shipped behavior.

See the current [core changelog](packages/core/CHANGELOG.md),
[React changelog](packages/react/CHANGELOG.md),
[core API report](packages/core/core.api.md),
[React API report](packages/react/react.api.md), and
[committed comparative benchmark evidence](status/milestones/2026-05-12-comparator-aware-evaluators.hypotheses.json).

## Recent releases

- **0.21.0** shipped [grand totals and summary rows](docs/superpowers/specs/2026-11-13-grand-totals-and-summary-rows-design.md)
  with filtered and all-input scopes and support for server-supplied values.
- **0.22.0** shipped [local pivot tables](docs/superpowers/specs/2026-12-18-local-pivot-design.md)
  with a settings sidebar, one measure, totals and read-only drill-through over
  complete, authorized local data.
- **0.23.0** shipped [local undo and redo](https://pretable.ai/docs/grid/undo-redo)
  for confirmed edits and multi-cell pastes. [#636](https://github.com/cacheplane/pretable/pull/636)
  added conflict detection, keyboard shortcuts and controls for both local
  models and application-owned rows. [#643](https://github.com/cacheplane/pretable/pull/643)
  released all four public packages.
- **0.24.0** shipped read-only grouped remote browsing in React.
  [#646](https://github.com/cacheplane/pretable/pull/646) integrated the remote
  model, optional change notifications and server CSV jobs.
  [#647](https://github.com/cacheplane/pretable/pull/647) released all four
  public packages. [#648](https://github.com/cacheplane/pretable/pull/648)
  added the [hosted orders example](https://pretable.ai/docs/server-data/remote-grouped).
- **0.24.1** improved [local pivots and drill-through](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through).
  With [#650](https://github.com/cacheplane/pretable/pull/650), paging keeps
  keyboard focus inside the dialog and announces the new record range.
  The toolbar and details distinguish a single value such as `"East,West"`
  from the two values `"East", "West"`. Returning from Table
  rebuilds the last applied axes and measure using current data and filters.
  This memory ends on unmount or a change in model, column IDs or types,
  or access scope. [#652](https://github.com/cacheplane/pretable/pull/652)
  released all four public packages.
- **0.24.2** reduced the work needed to start a large remote viewport.
  [#666](https://github.com/cacheplane/pretable/pull/666) prepares reads in
  batches, prioritizes the keyboard target and shares work across overlapping
  requests. Scrolling away or collapsing a group cancels obsolete reads before
  dispatch. [#667](https://github.com/cacheplane/pretable/pull/667) released
  all four public packages.
- **0.24.3** keeps keyboard focus in the remote grid after Retry on a failed
  open or child range. [#670](https://github.com/cacheplane/pretable/pull/670)
  preserves scroll position and leaves outside focus alone.
  [#671](https://github.com/cacheplane/pretable/pull/671) released all four packages.
- **0.25.0** added [verified live updates](#live-remote-values-for-0250)
  with Pause, Resume and Refresh in [#672](https://github.com/cacheplane/pretable/pull/672).
  [#673](https://github.com/cacheplane/pretable/pull/673) released all four packages.
- **0.26.0** added [grouped column headers](docs/superpowers/specs/2026-12-24-grouped-column-headers-design.md)
  to record grids, including application-owned windows. Groups follow pinned
  and reordered columns and support keyboard navigation and optional collapse.
  [#674](https://github.com/cacheplane/pretable/pull/674) shipped the feature and
  [#675](https://github.com/cacheplane/pretable/pull/675) released all four packages.
- **0.27.0** added [multi-measure local pivots](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through).
  Readers can compare two to four measures under each column value, reorder
  them in Pivot settings and inspect the records behind each total. Averages
  use the contributing records across groups. The single-measure API remains
  available alongside `buildMulti`. [#677](https://github.com/cacheplane/pretable/pull/677)
  shipped the feature and [#678](https://github.com/cacheplane/pretable/pull/678)
  released all four packages. [All eight workloads](status/milestones/2026-12-25-multi-measure-pivot/README.md#isolated-measurements)
  passed the unchanged 8 ms processing limits.
- **0.28.0** shipped [native Excel export](https://pretable.ai/docs/grid/excel-export).
  [#680](https://github.com/cacheplane/pretable/pull/680) added the optional
  `@pretable/react/excel` adapter and dedicated `@pretable/react/excel-worker`.
  Readers preview one authorized report, prepare it and download a static
  `.xlsx` worksheet. Tables include offscreen matches, grouped headings and
  eligible summaries. Pivots keep the applied measures and totals without
  embedding source records. Remote jobs and selected-row exports still use CSV.
  [#681](https://github.com/cacheplane/pretable/pull/681) released all four
  packages. [Excel for Mac 16.16.27](status/milestones/2026-12-26-native-excel-export/README.md#excel-for-mac-verification)
  opened the grouped table and all four pivots without repair prompts.
  Spot checks confirmed the $160 matching total, $1,159 all-input total,
  $40 average and early-1900 date boundaries.
- **0.29.0** added [selection statistics](https://pretable.ai/docs/grid/selection#selection-statistics)
  in [#683](https://github.com/cacheplane/pretable/pull/683).
  Complete local tables can opt in with an explicit column allowlist and
  access generation. Overlapping ranges count each cell once. A single
  numeric column can show Sum, Average, Min and Max. In the Orders example,
  replacing a blank with zero changes the average from $40 to $32 while the
  sum stays $160. [#684](https://github.com/cacheplane/pretable/pull/684)
  released all four packages. The [isolated Chromium run][statistics-bench]
  kept both processing measures under 8 ms across seven workloads. Starting
  or replacing a request took at most 0.080 ms at p95. The longest slice took
  5.980 ms. One million cells took 1.33 seconds overall, excluding rendering.
- **0.30.0** added [Find](https://pretable.ai/docs/grid/find) in
  [#686](https://github.com/cacheplane/pretable/pull/686).
  [#687](https://github.com/cacheplane/pretable/pull/687) released all four
  packages. Complete local tables can opt in per column. Find highlights
  formatted text and visits each matching cell once, including cells outside
  the viewport. It skips collapsed descendants and requires a safe text
  provider for custom or masked cells. Escape returns focus to the visited
  cell. Filters, selection, totals and export scope stay intact.
  The [isolated Chromium run][find-bench] passed 12 workloads at 100,000
  and one million cells. Command time at p95 peaked at 0.025 ms and the
  longest processing slice took 3.055 ms against the 8 ms budget. Counting
  matches across one million long values took 2.45 seconds, including debounce.
  See the [Orders walkthrough and screenshots][find-review].

## Grouped remote browsing

The grid requests visible ranges within groups and prioritizes keyboard
targets. By default, rows, exact child counts and server aggregates stay on one
version until readers refresh or change the query. Optional ordered notifications
signal when updates are available or a gap requires refresh.

Row selection survives scrolling and collapse. Refreshing or changing the
query clears it. Select all covers loaded leaves in expanded groups.
Readers can copy loaded cells and export loaded rows. With an export adapter,
a server CSV job includes every matching leaf, even in collapsed or unloaded
groups. It keeps the original version across refreshes within the same access
scope.

At 5,000 resident entries, the [hosted probes](https://github.com/cacheplane/pretable/actions/runs/50955629073)
passed both [8 ms limits](status/remote-datasets/publication-budget.md) on
two runners with 100-row and 1,000-row blocks. The highest command p95 was
5.793 ms and the longest preparation slice was 5.000 ms across 11,241 samples.
These measurements cover the headless model. Browser behavior and assistive
technology have separate checks in the [validation record](status/remote-datasets/acceptance.md).

At 1 million and 100 million logical rows, calibrated scrolling passed
and the mounted grid retained its anchor through 10,000 eviction cycles
per scale. The published 0.24.3 packages passed the grouped suite in
Chromium, WebKit and Firefox.

See the [research](docs/research/2026-11-19-remote-datasets-research.md) and
[grouped browsing design](docs/superpowers/specs/2026-11-19-remote-datasets-design.md).

## Live remote values for 0.25.0

[Live values](status/remote-datasets/live-values.md) let readers follow an order
without losing their place. [#672](https://github.com/cacheplane/pretable/pull/672)
adds a separate opt-in alongside ordered notifications. The server must confirm
that identities, membership, order and counts stayed fixed across the whole
authorized result. Otherwise readers use Refresh.

- One model starts at most one automatic pull per second. Pause and Resume
  apply to every view that shares it.
- Rows, ancestor aggregates and requested totals change together. Verified
  updates preserve selected row IDs, focus and scroll position. They clear
  cell ranges. An export already in progress keeps its original version.
- Manual windows, notification-only providers and existing grids keep their
  behavior. See the [design](docs/superpowers/specs/2026-12-22-live-remote-values-design.md)
  and [validation record](status/remote-datasets/live-validation.md).

Try [live parcel rates](https://pretable.ai/docs/server-data/remote#follow-live-values).
The hosted example updates six simulated stations, three subtotals and the
overall rate together. The grouped orders example still uses manual Refresh.

## Recommended next feature

**Build Quick Filter for complete local tables.** In the
[Orders example](https://pretable.ai/docs/grid/find), Find visits three
`$20` cells while the five orders still total $160. A proposed Quick Filter
of `Q2 $20` would keep orders 0002–0004. The matching total would be $60
and the all-input total would stay $160. Clearing the text would restore
the rows that pass the other filters.

[AG Grid Quick Filter][quick-filter] combines words across columns alongside
column filters. Pretable already has typed filters, display formatting and
cancellable text scans. Connecting them would help readers narrow a report
without first identifying which column contains each term. The main risk is
keeping every count and download consistent as the query changes. Range
editing adds write and rollback decisions, and remote selection needs a new
server agreement. Both can follow independently.

### Proposed scope for design review

1. **Filter records before grouping.** Split on whitespace. Keep a record when
   every term matches at least one approved cell. Different terms may match
   different columns. Use Find’s locale-aware literal matching. Combine
   the result with the existing [typed filter tree](https://pretable.ai/docs/grid/filtering)
   using AND. Include offscreen records and collapsed descendants. Keep
   expansion state and the configured group aggregate policy.
2. **Keep access explicit.** Require complete local data, a separate column
   allowlist and safe text for masked or custom values. Skip hidden and
   folded fields. Find permission alone grants nothing. On revocation,
   discard affected results and cached text immediately. A failed text
   provider must never silently widen the result.
3. **Keep one committed result.** Show an active filter, row count and Clear.
   Update rows, matching summaries, selection statistics and Find together.
   Preserve selection by ID and the all-input total. Apply existing CSV and
   Excel scope and permission rules to that same result. Block stale exports.
   Leave manual windows, remote datasets, pivots and drill-through out of
   the first release. Make any incompatible view switch explicit.
4. **Measure the full change.** Test rapid typing, clearing, edits, access
   changes and regrouping at 100,000 and one million cells. Compare with
   an eager reference. Keep the 8 ms command and processing limits, bound
   retained memory and measure time until rows and totals agree. The Find
   benchmark measures scanning. Rebuilding a filtered report needs its own test.

### What follows Quick Filter

1. **Range editing, then drag fill.** Start with one validated value across
   a range and a single undo step. Settle read-only cells and failed
   validation before adding pointer gestures or series generation.
2. **Remote selection.** Define a version-bound selection of matching rows
   and groups, including unloaded records, with explicit exceptions. Specify
   how refresh and access changes invalidate it before adding bulk actions.
3. **Deeper analysis.** Add a second local pivot dimension with bounded
   column growth, totals and drill-through. Server pivots and structural
   live updates each need separate provider contracts.

## Validation still open

- **Extend [Excel verification](status/milestones/2026-12-26-native-excel-export/README.md#excel-for-mac-verification).**
  Repeat on current Microsoft 365 for Mac, Windows and the web. Check frozen
  panes while scrolling, cell types in Excel and assistive navigation.
- **Check screen readers.** Complete the [remote grid scenarios](status/remote-datasets/accessibility.md#human-checks-still-required)
  and [live controls](status/remote-datasets/live-validation.md#human-checks-still-open)
  in NVDA with Firefox and VoiceOver with Safari. Check pivot group and
  measure announcements, drill-through, the Excel dialog and focus return.
  For [selection statistics][statistics-review], verify that dragging stays
  quiet until release, superseded answers stay silent and revocation clears
  the live region. For [Find][find-review], listen for position, column,
  row, wrap and zero matches. Check that Clear silences pending speech and
  Escape returns focus to the visited cell. Repeat the narrow layout on
  physical touch hardware. Browser tests simulated touch and composition.
- **Profile larger live responses before expanding remote updates.** In
  [single observations of the mounted grid](status/remote-datasets/live-validation.md#mounted-grid),
  a visible update took about 80 ms for 100-row blocks and about one second
  for 1,000-row blocks. Measure repeated runs and separate validation, layout
  and time spent yielding. Keep the 8 ms processing limits.

## Future work — remote scale, analytics, and collaboration

**Saved views remain deferred.** Portable documents, migrations, storage and
view management are outside this sequence.

1. Extend live updates to inserts, deletes and moves with server-supplied
   membership, positions and group counts. Reconcile missed changes on reconnect.
2. Add revisioned mutations with command IDs, base revisions, optimistic and
   pessimistic execution, conflicts, rollback, retries, and resync.
3. Extend local analysis with additional pivot dimensions and more
   expressive filters. Remote pivots and server drill-through require
   aggregates across the full result, including records outside loaded ranges.
   Extend editing with context actions and row creation or reordering.
   Applications own formulas and scenario semantics.
4. Add provider-backed durable audit/version history, history UI,
   revert-as-new-command, redaction, retention hooks, and collaborative updates.
5. Continue capability-aware controls, tree data, localization and accessibility
   improvements.

## Capability gaps to track

This comparison covers AG Grid Community and Enterprise. Links in the last
column describe AG Grid capabilities. The order below groups related gaps.
The [recommended sequence](#recommended-next-feature) sets the priorities.

| Area                           | Pretable 0.30.0                                                                                                | Remaining gap                                                                                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Find                           | Local Find with highlights, counts and keyboard navigation across offscreen rows and columns                   | [Case-sensitive search, direct jumps by match number and API events][find]                                                                                                |
| Filtering                      | Typed column menus, a nested AND/OR builder and pivot filter descriptions                                      | [Quick Filter][quick-filter] across columns, [type-ahead expressions][advanced-filter] and provider-specific operator controls                                            |
| Selection statistics           | Distinct cell and numeric counts across authorized local ranges, plus four metrics for a single numeric column | [Configurable aggregate lists and custom status panels][status]. Remote and pivot statistics need separate scope and access rules.                                        |
| Editing                        | Typed async edits, multi-range selection, validated paste with tiling and local undo/redo                      | [Apply one edit across a range][cells], [drag fill][fill], [staged batch edits][batch], [cut][clipboard], HTML paste and [row reordering][row-drag]                       |
| Remote selection               | Select all covers loaded leaves in expanded groups. Full-result CSV is independent of selection.               | [Select unloaded rows and groups][remote-selection] with explicit exceptions and clear scope                                                                              |
| Remote updates                 | Bounded ranges, server grouping, explicit Refresh and opt-in verified value updates                            | [Refresh individual groups][refresh] and [apply server-side transactions][transactions] without reopening the entire result                                               |
| Analytics                      | One local row dimension, one column dimension and one to four measures with totals and drill-through           | Multiple [pivot dimensions][pivot], [custom pivot aggregations][custom-aggregation], [server pivots][remote-pivot] and version-bound server drill-through                 |
| Export                         | Local and remote CSV, plus a typed single-sheet workbook for complete local tables and applied pivots          | [Multiple worksheets][excel-sheets], [Excel tables][excel-tables] and [PDF export][pdf]. Server-generated workbooks need a separate provider contract.                    |
| Layout                         | Grouped headers on record grids, column pinning, resizing, reordering and variable row heights                 | [Row numbers][row-numbers], [row pinning][row-pinning], spanning [rows][row-spanning] or [columns][spanning] and [grouped headers][column-groups] in managed remote grids |
| Hierarchy                      | Grouping by field values and pivot record inspection                                                           | [Parent-child trees][tree] and [embedded detail grids][detail]                                                                                                            |
| Controls                       | Header menus, tool panels, cell renderers and keyboard navigation to unloaded targets                          | [Toolbar actions][toolbar], [cell context menus][context], [cell and header tooltips][tooltips] and [server pagination][pagination]                                       |
| Localization and accessibility | Locale formatting, customizable messages and keyboard tests                                                    | [Packaged translations][locales] and broader assistive-technology evidence                                                                                                |

Integrated charts and formula engines remain outside the current product
scope. Additional framework renderers require a separate product decision.

[statistics-bench]: status/milestones/2026-12-26-selection-statistics/README.md#isolated-chromium-measurements
[statistics-review]: status/milestones/2026-12-26-selection-statistics/README.md#visual-and-browser-review
[find-bench]: status/milestones/2026-12-27-find/README.md#isolated-runner-results
[find-review]: status/milestones/2026-12-27-find/README.md#orders-walkthrough
[refresh]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-refresh/
[transactions]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-transactions/
[remote-selection]: https://www.ag-grid.com/react-data-grid/server-side-model-selection/
[pivot]: https://www.ag-grid.com/react-data-grid/pivoting-totals/
[custom-aggregation]: https://www.ag-grid.com/react-data-grid/aggregation-custom-functions/
[remote-pivot]: https://www.ag-grid.com/react-data-grid/server-side-model-pivoting/
[fill]: https://www.ag-grid.com/react-data-grid/cell-selection-fill-handle/
[batch]: https://www.ag-grid.com/react-data-grid/cell-editing-batch/
[row-drag]: https://www.ag-grid.com/react-data-grid/row-dragging/
[excel-sheets]: https://www.ag-grid.com/react-data-grid/excel-export-multiple-sheets/
[excel-tables]: https://www.ag-grid.com/react-data-grid/excel-export-tables/
[pdf]: https://www.ag-grid.com/react-data-grid/pdf-export/
[cells]: https://www.ag-grid.com/react-data-grid/cell-selection/
[clipboard]: https://www.ag-grid.com/react-data-grid/clipboard/
[toolbar]: https://www.ag-grid.com/react-data-grid/toolbar/
[find]: https://www.ag-grid.com/react-data-grid/find/
[status]: https://www.ag-grid.com/react-data-grid/status-bar/
[quick-filter]: https://www.ag-grid.com/react-data-grid/filter-quick/
[advanced-filter]: https://www.ag-grid.com/react-data-grid/filter-advanced/
[column-groups]: https://www.ag-grid.com/react-data-grid/column-groups/
[spanning]: https://www.ag-grid.com/react-data-grid/column-spanning/
[row-spanning]: https://www.ag-grid.com/react-data-grid/row-spanning/
[row-numbers]: https://www.ag-grid.com/react-data-grid/row-numbers/
[row-pinning]: https://www.ag-grid.com/react-data-grid/row-pinning/
[tree]: https://www.ag-grid.com/react-data-grid/tree-data/
[detail]: https://www.ag-grid.com/react-data-grid/master-detail/
[pagination]: https://www.ag-grid.com/react-data-grid/server-side-model-pagination/
[tooltips]: https://www.ag-grid.com/react-data-grid/tooltips/
[context]: https://www.ag-grid.com/react-data-grid/context-menu/
[locales]: https://www.ag-grid.com/react-data-grid/localisation/

## Not planned

- A hosted Pretable backend or authentication system.
- Finance-domain valuation, formula, scenario, or permission policy.
- A chart, page-layout, or financial-application platform.
- Persistence of complete runtime grid snapshots.

## Persistence and history sequence

Command foundation and local undo/redo → revisioned mutations →
durable audit/version history.

See the approved [persistence and history design](docs/superpowers/specs/2026-08-09-persistence-and-history-design.md)
and its [documentation implementation plan](docs/superpowers/plans/2026-08-09-persistence-and-history-documentation.md).

## How roadmap items ship

An item moves into implementation only after an approved focused design and
implementation plan. It is complete only when public API reports, consumer
documentation, correctness tests, and relevant benchmark evidence agree with the
released behavior. The roadmap tracks outcomes; changelogs track shipped work,
and dated plans remain historical execution recipes.
