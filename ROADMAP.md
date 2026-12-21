# Pretable roadmap

Last reviewed: 2026-12-20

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

The aligned public-package baseline is `0.24.0`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel and replaceable UI components.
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

## Future work — remote scale, analytics, and collaboration

Saved views are deferred. Their portable document, migration and storage
contracts can evolve independently of local editing.

These priorities replace the older financial field-schema and application UI
track. Applications continue to own domain schemas and policy.

1. Extend read-only browsing to continuous row updates with ordered replay and
   resynchronization. Keep rows, summaries and drill-through on the same
   result version.
2. Add revisioned mutations with command IDs, base revisions, optimistic and
   pessimistic execution, conflicts, rollback, retries, and resync.
3. Add grouped column headers, native Excel export and more expressive filter
   controls. Remote pivots and server drill-through require aggregates across
   the full result, including records outside the loaded ranges. Extend editing
   with context actions, range edits, fill and row creation or reordering.
   Applications own formulas and scenario semantics.
4. Add provider-backed durable audit/version history, history UI,
   revert-as-new-command, redaction, retention hooks, and collaborative updates.
5. Continue shared/personal configuration, capability-aware UI, tree data,
   localization, and accessibility hardening.

## Capability gaps to track

This is a gap inventory against broader grids such as AG Grid Community and
Enterprise, not a commitment to match every feature or a claim of performance
parity. The current prioritization above governs delivery.

| Area                     | Shipped foundation                                                                                                            | Remaining gap                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Remote datasets          | Flat windows, managed server grouping, bounded cache, request scheduling and cancellation, notifications and explicit refresh | Continuous row updates with replay and resynchronization, revisioned mutations                                              |
| Saved views              | Controlled query and presentation state                                                                                       | Portable versioned documents, migration/reconciliation, stores, view-management UI                                          |
| Editing and manipulation | Typed async editing, validated paste, multi-range selection, local undo and redo                                              | Fill, general multi-cell editing, cut, HTML paste, row drag/reorder                                                         |
| Analytics                | Local grouping, summaries, pivot tables and drill-through, server group aggregates and totals                                 | Remote pivots and server drill-through                                                                                      |
| Export                   | Loaded-row CSV with partial-result reporting and full-result server CSV jobs                                                  | Native Excel workbooks and summary export policy                                                                            |
| Filtering                | Typed query expressions and per-column filter controls                                                                        | Advanced cross-column expression-builder UI and remote capability-aware controls                                            |
| Layout and hierarchy     | Column pin/resize/reorder, variable-height rows, local groups                                                                 | Grouped column headers, spanning cells, arbitrary tree data, master/detail                                                  |
| Navigation and actions   | Keyboard navigation including unloaded remote targets, header menus, tool panels                                              | Built-in remote pagination controls and general context actions                                                             |
| Ecosystem and assurance  | React integration, headless primitives, locale formatting/messages, browser and accessibility tests                           | Packaged translations, broader assistive-technology evidence. Other framework renderers require a separate product decision |

CSV export, multi-range selection, grouping, clipboard paste, and tool panels
are already shipped and must not be listed as wholly missing. Integrated charts
and formula engines remain outside the current product scope; adding them would
require a deliberate scope change. Commercial support and ecosystem maturity are
not features that a source-code checklist can establish.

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
