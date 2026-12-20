# Pretable roadmap

Last reviewed: 2026-12-19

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

The aligned public-package baseline is `0.23.0`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel, replaceable UI components, and external
processing/window metadata for application-owned server data.

Canonical calendar dates shipped in `0.14.0` via
[#480](https://github.com/cacheplane/pretable/pull/480); the calendar-date design
is not pending implementation. The S8 PMS benchmark profile is implemented;
financial-planning workloads remain deferred. Package changelogs and generated
API reports are the source of truth for shipped behavior. The external-data
primitives do not yet constitute the complete remote/live row-model protocol
listed below.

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

## Next — grouped remote browsing

The first remote release targets read-only server-side groups with range access,
exact child counts and server aggregates. Browsing stays on one result version
until explicit refresh. Selection survives scrolling and collapse within that
version and clears on refresh or a query change. Select all covers loaded leaves
in expanded groups. Full-result CSV includes every matching leaf in the same
version, even in collapsed or unloaded groups.

[Grouped browsing](https://github.com/cacheplane/pretable/pull/631) includes
the headless model and shared layout adapter. Opt-in
[change notifications](https://github.com/cacheplane/pretable/pull/638)
signal when a newer version exists or a gap requires refresh. They leave the
current rows, group counts and summaries together until a replacement root
is available. An [export job](https://github.com/cacheplane/pretable/pull/639)
keeps its captured version across refresh within the same access scope.

[Publication timing](status/remote-datasets/publication-budget.md) at full
residency must pass for both block sizes before React grid integration.
Keep application-managed windows independent and preserve their scrolling,
eviction and accessibility behavior.

See the [research](docs/research/2026-11-19-remote-datasets-research.md),
[grouped browsing design](docs/superpowers/specs/2026-11-19-remote-datasets-design.md)
and [implementation plan](docs/superpowers/plans/2026-11-19-remote-datasets.md).

Saved views are deferred. Their portable document, migration and storage
contracts can evolve independently of local editing.

These priorities replace the older financial field-schema and application UI
track. Applications continue to own domain schemas and policy.

## Later — remote scale, analytics, and collaboration

1. Extend read-only browsing to continuous updates with ordered replay and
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

| Area                     | Shipped foundation                                                                                   | Remaining gap                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote datasets          | External sort/filter ownership, lifecycle UI, window metadata, eviction continuity, server summaries | Managed datasource, hierarchical branch cache, scheduling/cancellation, snapshot-aware refresh, server grouping; later live resynchronization |
| Saved views              | Controlled query and presentation state                                                              | Portable versioned documents, migration/reconciliation, stores, view-management UI                                                            |
| Editing and manipulation | Typed async editing, validated paste, multi-range selection, local undo and redo                     | Fill, general multi-cell editing, cut, HTML paste, row drag/reorder                                                                           |
| Analytics                | Local grouping, summaries, pivot tables and drill-through                                            | Server group aggregates, remote pivots and server drill-through                                                                               |
| Export                   | CSV serialization and delivery with partial-result reporting                                         | Native Excel workbooks; explicit remote full-result export integration; summary export policy                                                 |
| Filtering                | Typed query expressions and per-column filter controls                                               | Advanced cross-column expression-builder UI and remote capability-aware controls                                                              |
| Layout and hierarchy     | Column pin/resize/reorder, variable-height rows, local groups                                        | Grouped column headers, spanning cells, arbitrary tree data, master/detail                                                                    |
| Navigation and actions   | Keyboard navigation, header menus, tool panels                                                       | Built-in remote pagination/navigation UI and general context actions                                                                          |
| Ecosystem and assurance  | React integration, headless primitives, locale formatting/messages, browser and accessibility tests  | Packaged translations, broader assistive-technology evidence; other framework renderers require a separate product decision                   |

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
