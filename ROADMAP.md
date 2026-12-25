# Pretable roadmap

Last reviewed on 2026-12-25 (UTC)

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

The aligned public-package baseline is `0.27.0`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel and replaceable UI components.
Local grids support undo and redo, summaries, and pivot tables with up to four
measures and drill-through for each value and total.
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

**Design native Excel export for complete local reports.** A reader can now
compare orders and average amounts, inspect the $40 total and explain why
it differs from the average of the quarters. Today the [CSV exporter](https://pretable.ai/docs/grid/export)
works from records. Sharing the pivot in a spreadsheet still requires
rebuilding the report. An Excel workbook could preserve the applied layout
and numeric values without requiring a new server protocol.

### Proposed scope for design review

1. Export the current filtered table or applied pivot to a single worksheet.
   Use one authorized snapshot, including rows outside the viewport. Respect
   visible column order, grouped headings, measure order and labelled totals.
   Keep drill-through records out of pivot files.
2. Write typed numbers and dates with display formats. Preserve blanks,
   zeros and literal text. Write the model's calculated totals as values.
   In the hosted comparison, opening the file should show four orders and a
   numeric $40 average. Adding a missing amount should change only the count.
3. Bound memory and processing time, support cancellation and stop on loss
   of access. Test large sparse pivots and verify the workbook in independent
   readers. Keep existing CSV behavior. Leave partial windows, server-generated
   workbooks, formulas and multi-sheet composition for separate decisions.

### Validation still open

- **Check screen readers.** Complete the [remote grid scenarios](status/remote-datasets/accessibility.md#human-checks-still-required)
  and [live controls](status/remote-datasets/live-validation.md#human-checks-still-open)
  in NVDA with Firefox and VoiceOver with Safari. Check pivot group and
  measure announcements, drill-through and focus return in both combinations.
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
3. Extend local analysis with search, additional pivot dimensions and more
   expressive filters. Remote pivots and server drill-through require
   aggregates across the full result, including records outside loaded ranges.
   Extend editing with context actions, range edits, fill and row creation
   or reordering. Applications own formulas and scenario semantics.
4. Add provider-backed durable audit/version history, history UI,
   revert-as-new-command, redaction, retention hooks, and collaborative updates.
5. Continue capability-aware controls, tree data, localization and accessibility
   improvements.

## Capability gaps to track

The comparison spans AG Grid Community and Enterprise. AG Grid offers
[server-side transactions][transactions], [advanced filtering][advanced-filter]
and [Excel export][excel] in Enterprise. The links document AG Grid behavior.
The remaining work reflects Pretable's own priorities.

| Area                           | Pretable 0.27.0                                                                                                 | Remaining gap                                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote updates                 | Bounded ranges, server grouping, explicit Refresh and opt-in verified value updates                             | [Refresh individual groups][refresh] and [apply server-side transactions][transactions] without reopening the entire result                               |
| Remote selection               | Select all covers loaded leaves in expanded groups. Full-result CSV is independent of selection.                | [Select unloaded rows and groups][remote-selection] with explicit exceptions and clear scope                                                              |
| Analytics                      | One local row dimension, one column dimension and one to four measures with totals and drill-through            | Multiple [pivot dimensions][pivot], [custom pivot aggregations][custom-aggregation], [server pivots][remote-pivot] and version-bound server drill-through |
| Selection statistics           | Filtered and all-input summaries plus cell-range selection                                                      | [Status bar aggregates][status] for the current selection, with clear handling of overlapping ranges and unloaded values                                  |
| Editing                        | Typed async editing, multi-range selection, validated paste and local undo/redo                                 | [Fill handle][fill], [staged batch edits][batch], range editing, cut, HTML paste and [row reordering][row-drag]                                           |
| Export                         | Local and loaded-row CSV, plus full-result server CSV jobs                                                      | [Excel workbooks][excel] with [typed cells][excel-types], [grouped headers][excel-columns], summaries and pivot reports                                   |
| Filtering                      | Column menus, a visual builder for nested AND/OR groups and pivot filter descriptions                           | [Quick filtering across columns][quick-filter], [expression autocomplete][advanced-filter] and controls limited to server-supported operators             |
| Layout                         | [Grouped headers][column-groups] on record grids, column pinning, resizing, reordering and variable row heights | [Row pinning][row-pinning], spanning [rows][row-spanning] or [columns][spanning] and grouped headers in managed remote grids                              |
| Hierarchy                      | Grouping by field values and pivot record inspection                                                            | [Parent-child trees][tree] and [embedded detail grids][detail]                                                                                            |
| Navigation and actions         | Keyboard navigation to unloaded targets, header menus and tool panels                                           | [Find and navigate matches][find] without filtering, [server pagination][pagination] and [cell context menus][context]                                    |
| Localization and accessibility | Locale formatting, customizable messages and keyboard tests                                                     | [Packaged translations][locales] and broader assistive-technology evidence                                                                                |

Integrated charts and formula engines remain outside the current product
scope. Additional framework renderers require a separate product decision.

[refresh]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-refresh/
[transactions]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-transactions/
[remote-selection]: https://www.ag-grid.com/react-data-grid/server-side-model-selection/
[pivot]: https://www.ag-grid.com/react-data-grid/pivoting-column-groups/
[custom-aggregation]: https://www.ag-grid.com/react-data-grid/aggregation-custom-functions/
[remote-pivot]: https://www.ag-grid.com/react-data-grid/server-side-model-pivoting/
[fill]: https://www.ag-grid.com/react-data-grid/cell-selection-fill-handle/
[batch]: https://www.ag-grid.com/react-data-grid/cell-editing-batch/
[row-drag]: https://www.ag-grid.com/react-data-grid/row-dragging/
[excel]: https://www.ag-grid.com/react-data-grid/excel-export/
[excel-types]: https://www.ag-grid.com/react-data-grid/excel-export-data-types/
[excel-columns]: https://www.ag-grid.com/react-data-grid/excel-export-columns/
[find]: https://www.ag-grid.com/react-data-grid/find/
[status]: https://www.ag-grid.com/react-data-grid/status-bar/
[quick-filter]: https://www.ag-grid.com/react-data-grid/filter-quick/
[advanced-filter]: https://www.ag-grid.com/react-data-grid/filter-advanced/
[column-groups]: https://www.ag-grid.com/react-data-grid/column-groups/
[spanning]: https://www.ag-grid.com/react-data-grid/column-spanning/
[row-spanning]: https://www.ag-grid.com/react-data-grid/row-spanning/
[row-pinning]: https://www.ag-grid.com/react-data-grid/row-pinning/
[tree]: https://www.ag-grid.com/react-data-grid/tree-data/
[detail]: https://www.ag-grid.com/react-data-grid/master-detail/
[pagination]: https://www.ag-grid.com/react-data-grid/server-side-model-pagination/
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
