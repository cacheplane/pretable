# Pretable roadmap

Last reviewed: 2026-12-21 (UTC)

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

The aligned public-package baseline is `0.24.1`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel and replaceable UI components.
Local grids support undo and redo, summaries, and pivot tables with drill-through.
For server data, applications can supply a flat window of rows or use a
managed remote model for read-only grouped browsing.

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

## Grouped remote browsing

The grid requests visible ranges within groups and prioritizes keyboard
targets. Rows, exact child counts and server aggregates stay on one version
until readers refresh or change the query. Optional ordered notifications
signal when updates are available or a gap requires refresh.

Row selection survives scrolling and collapse. Refreshing or changing the
query clears it. Select all covers loaded leaves in expanded groups.
Readers can copy loaded cells and export loaded rows. With an export adapter,
a server CSV job includes every matching leaf, even in collapsed or unloaded
groups. It keeps the original version across refreshes within the same access
scope.

Both 100-row and 1,000-row blocks passed the [8 ms processing budget](status/remote-datasets/publication-budget.md)
at full cache residency in the headless model. Browser frame timing, memory
and screen-reader checks remain open in the
[implementation plan](docs/superpowers/plans/2026-11-19-remote-datasets.md).

See the [research](docs/research/2026-11-19-remote-datasets-research.md) and
[grouped browsing design](docs/superpowers/specs/2026-11-19-remote-datasets-design.md).

## Recommended next step

**Finish remote browser validation, then design opt-in live updates for
read-only grouped data.** A user watching an order should be able to see its
amount change without losing their place or seeing a total from a different
version. Today's [notifications](status/remote-datasets/notifications.md)
already signal changes and detect gaps. They leave the displayed data alone.

1. **Establish the baseline.** Run the [remote acceptance workloads](docs/superpowers/specs/2026-11-19-remote-datasets-design.md)
   at 1 million and 100 million logical leaves with fixed cache limits. Record
   frame cadence, memory, requests and scroll position through 10,000 expansion
   and eviction cycles. Keep the 8 ms processing limits. Check loading, retry
   and focus restoration with NVDA/Firefox and VoiceOver/Safari.
2. **Start with a value change at a stable position.** Require the server to
   confirm that membership and order are unchanged. Publish the row, affected
   group aggregates and both summary scopes together at one version. Preserve
   focus and the scroll anchor. Keep existing exports on their original version.
3. **Prove recovery.** Compare the updated view with a fresh query at the same
   version. Test duplicates, missed changes, disconnects, eviction and access
   revocation. Keep explicit Refresh as the default and the fallback for gaps
   or structural changes. Clear inaccessible data immediately on revocation.

This tests the version checks needed for future remote edits before adding
write conflicts or rollback. Existing flat windows retain their current
behavior. Grouped column headers are the next independent UI candidate. They
would help wide tables now and give multi-measure pivots a place to show
related values together.

## Future work — remote scale, analytics, and collaboration

**Saved views remain deferred.** Portable documents, migrations, storage and
view management are outside this sequence.

1. Extend live updates to inserts, deletes and moves with server-supplied
   membership, positions and group counts. Reconcile missed changes on reconnect.
2. Add revisioned mutations with command IDs, base revisions, optimistic and
   pessimistic execution, conflicts, rollback, retries, and resync.
3. Add grouped column headers, native Excel export and more expressive filter
   controls. Remote pivots and server drill-through require aggregates across
   the full result, including records outside the loaded ranges. Extend editing
   with context actions, range edits, fill and row creation or reordering.
   Applications own formulas and scenario semantics.
4. Add provider-backed durable audit/version history, history UI,
   revert-as-new-command, redaction, retention hooks, and collaborative updates.
5. Continue capability-aware controls, tree data, localization and accessibility
   improvements.

## Capability gaps to track

The comparison spans AG Grid Community and Enterprise. AG Grid offers
[server-side transactions][transactions], [advanced filtering][advanced-filter]
and [Excel export][excel] in Enterprise. The links document AG Grid behavior.
The remaining work reflects Pretable's own priorities.

| Area                           | Pretable 0.24.1                                                                                  | Remaining gap                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Remote updates                 | Bounded ranges, server grouping, notifications and explicit refresh                              | [Refresh individual groups][refresh] and [apply server-side transactions][transactions] without reopening the entire result          |
| Remote selection               | Select all covers loaded leaves in expanded groups. Full-result CSV is independent of selection. | [Select unloaded rows and groups][remote-selection] with explicit exceptions and clear scope                                         |
| Analytics                      | One local row dimension, one column dimension and one measure, with totals and drill-through     | Multiple [pivot dimensions and measures][pivot], [server-computed pivots][remote-pivot] and version-bound server drill-through       |
| Editing                        | Typed async editing, multi-range selection, validated paste and local undo/redo                  | [Fill handle][fill], range editing, cut, HTML paste and [row reordering][row-drag]                                                   |
| Export                         | Local and loaded-row CSV, plus full-result server CSV jobs                                       | [Excel workbooks][excel] with typed cells, formatting and explicit rules for summaries and pivots                                    |
| Filtering                      | Typed, nested expressions, column menus and readable pivot filter descriptions                   | [Quick text search][quick-filter], a [visual expression builder][advanced-filter] and controls limited to server-supported operators |
| Layout                         | Pinned, resizable and reorderable columns, variable row heights                                  | [Grouped column headers][column-groups] and [spanning cells][spanning]                                                               |
| Hierarchy                      | Grouping by field values and pivot record inspection                                             | [Parent-child trees][tree] and [embedded detail grids][detail]                                                                       |
| Navigation and actions         | Keyboard navigation to unloaded targets, header menus and tool panels                            | Built-in [server pagination][pagination] and [cell context menus][context]                                                           |
| Localization and accessibility | Locale formatting, customizable messages and keyboard tests                                      | [Packaged translations][locales] and broader assistive-technology evidence                                                           |

Integrated charts and formula engines remain outside the current product
scope. Additional framework renderers require a separate product decision.

[refresh]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-refresh/
[transactions]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-transactions/
[remote-selection]: https://www.ag-grid.com/react-data-grid/server-side-model-selection/
[pivot]: https://www.ag-grid.com/react-data-grid/pivoting/
[remote-pivot]: https://www.ag-grid.com/react-data-grid/server-side-model-pivoting/
[fill]: https://www.ag-grid.com/react-data-grid/cell-selection-fill-handle/
[row-drag]: https://www.ag-grid.com/react-data-grid/row-dragging/
[excel]: https://www.ag-grid.com/react-data-grid/excel-export/
[quick-filter]: https://www.ag-grid.com/react-data-grid/filter-quick/
[advanced-filter]: https://www.ag-grid.com/react-data-grid/filter-advanced/
[column-groups]: https://www.ag-grid.com/react-data-grid/column-groups/
[spanning]: https://www.ag-grid.com/react-data-grid/column-spanning/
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
