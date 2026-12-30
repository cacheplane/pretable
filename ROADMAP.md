# Pretable roadmap

Last reviewed on 2026-12-30 (UTC)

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

The aligned public-package baseline is `0.37.0`. The shipped grid includes local
sorting and typed filtering, selection, keyboard navigation, copy and validated
bulk paste, typed asynchronous editing, column virtualization and layout,
configurable row grouping and aggregation, variable-height rows, and batched
streaming transactions. It also includes native number and canonical calendar-date
formatting, a configurable tool panel and replaceable UI components.
Local grids support [undo and redo][history], summaries, and pivots with up to four
measures and drill-through for each value and total. Complete local tables
can show selection statistics independently of report totals and use
[Find](https://pretable.ai/docs/grid/find) to visit matching cells without
changing the report. [Quick Filter][quick-guide] narrows the report to rows
matching every search term across approved columns. Opt-in [group selection][group-guide]
checks matching records even inside closed branches. Checks follow record
IDs across filter changes and stay independent of cell ranges. An optional
[eligibility rule][eligibility-guide] limits which matching rows a reader can
check while keeping every readable record in the report. With history enabled,
a reader can [apply a value][range-guide] to 2–16 cells in one local column
or use [Fill Down][down-guide] to copy the top value to the cells below.
An optional [vertical fill handle][handle-guide] opens the same review
when a reader drags one cell down. Each operation takes one Undo.
[Local batch editing][batch-guide] lets readers review up to 16 individual
cell changes and save or discard them together. Complete tables and applied
pivots can be exported to a single typed Excel worksheet.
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
- **0.31.0** added [Quick Filter][quick-guide] in
  [#689](https://github.com/cacheplane/pretable/pull/689).
  [#690](https://github.com/cacheplane/pretable/pull/690) released all four
  packages. Complete local tables start filtering 200 ms after the last
  keystroke. Enter starts the update immediately. Terms match authorized
  display text across columns and combine with existing column filters before
  grouping. In Orders, `Q2 $20` keeps orders 0002–0004. Matching rows total
  $60 and all five orders still total $160. Clear leaves column filters intact.
  Find visits cells in the resulting report. Excel export checks every active
  filter dependency. Manual windows, managed remote grids, applied pivots and
  drill-through remain outside this scope.
  The [isolated Chromium rerun][quick-bench] passed all four flat and grouped
  workloads at 100,000 and one million cells. Command p95 peaked at 3.475 ms
  and the longest slice took 5.865 ms against the 8 ms limit. The
  [first attempt on the same code][quick-variance] reached 18.07 ms in the
  flat million-cell case. Keep measuring that variability.
- **0.32.0** added [Apply to selection][range-guide] in
  [#692](https://github.com/cacheplane/pretable/pull/692).
  [#693](https://github.com/cacheplane/pretable/pull/693) released all four
  packages. On complete local tables, one contiguous selection of 2–16 cells
  in a permitted column can receive a single nonempty value. A locked, invalid
  or stale target stops the whole edit. Model history handles the write.
  Application-owned rows require an atomic `compareAndSwapRange` callback.
  In Orders, setting 0002–0004 to Ready drops the Pending total from $160
  to $100. All rows still total $160. One Undo restores the orders and selection.
  The [isolated browser run][range-bench] covered both owners on flat and
  grouped reports of 10,002 records. The longest measured warm turn was
  6.26 ms against the 8 ms budget. Larger attempts through 10,000 cells
  tested refusal. The existing 1 MiB preparation budget still applies.
- **0.33.0** added [Fill Down][down-guide] in
  [#697](https://github.com/cacheplane/pretable/pull/697).
  [#698](https://github.com/cacheplane/pretable/pull/698) released all four
  packages. Enable `rangeEdit.fillDown` on a complete local table with
  history. The top selected cell supplies the typed value, even when the
  reader selects upward. Review 1–15 destinations in display order. In
  Orders, 0002 supplies High, 0004 already matches and only 0003 and 0005
  change. One Undo restores both. A lock on 0004 blocks the whole change.
  If the source changes before confirmation, a fresh review is required.
  The [isolated Chromium run][down-bench] covered flat and grouped reports
  of 10,002 rows with both history owners. After [two performance fixes][down-fixes],
  the longest measured Fill Down turn was 4.75 ms and Apply peaked at
  6.01 ms. Both stayed within 8 ms. All 21 range-editing checks passed
  against the release deployment across Chromium, WebKit and Firefox.
- **0.34.0** added the [vertical fill handle][handle-guide] in
  [#700](https://github.com/cacheplane/pretable/pull/700).
  [#701](https://github.com/cacheplane/pretable/pull/701) released all four
  packages. Enable `rangeEdit.fillHandle` alongside `rangeEdit.fillDown`.
  Drag the corner of one focused cell down over 1–15 displayed records.
  Edge scrolling keeps the source fixed. Release to review, then confirm
  to write. Dragging the cell body still [selects a range][marquee].
  In Orders, choose **Try dragging**. Drag from 0002 to 0018 to see the
  limit, then move back to 0017 to review all 15 destinations.
  On the [isolated Chromium runner][handle-bench], the highest handle
  command p95 was 1.50 ms and the longest measured processing turn was
  2.55 ms across flat and grouped reports of 10,002 rows with both history
  owners. Both limits remain 8 ms. In the separate mounted grid, p95 time
  to the first preview was 18.4 ms. All 42 browser checks passed on the
  release deployment across Chromium, WebKit and Firefox.
- **0.35.0** added [group selection][group-guide] in
  [#703](https://github.com/cacheplane/pretable/pull/703).
  [#704](https://github.com/cacheplane/pretable/pull/704) released all four
  packages. Enable `rowSelectionColumn.groupSelection` on complete local
  tables supplied through rows or a local model. In Orders, filter to
  Pending and press **Shift+Space** on closed West to check all 12 matches.
  Open West and Seattle, uncheck 0003, then choose **All statuses**.
  West shows **11 of 16**. The four newly matching orders stay unchecked.
  [Selected CSV][checked-csv] and row copy require every checked record
  to pass the filter and have all ancestors expanded. A cell range still
  takes precedence for Copy.
  The [isolated run][group-bench] covered 10,002 to one million records.
  The highest command p95 was 3.004 ms and the longest CPU turn was
  4.382 ms, both within the 8 ms limits. At one million records the first
  correct frame took about 750–787 ms across both ownership modes. All 15
  [example checks][group-checks] passed locally in Chromium, Firefox and
  WebKit. All 10 Chromium and WebKit checks passed on the release deployment.
- **0.36.0** added [local batch editing][batch-guide] in
  [#707](https://github.com/cacheplane/pretable/pull/707).
  [#708](https://github.com/cacheplane/pretable/pull/708) released all four
  packages. Enable `batchEdit` with compatible history on a complete local
  table using application-owned rows or a local model. Review up to 16
  changed cells, confirm hidden edits and resolve conflicts before saving.
  A failed check blocks the entire write. One Undo or Redo covers the batch.
  In Orders, stage Ready on 0002, $55 on 0003 and High on 0005. All five
  Pending orders and both $160 totals remain unchanged during review.
  Save once to see four Pending orders, $175 matching and $195 overall.
  The [isolated run][batch-bench] passed all 12 flat and grouped cases
  from 10,002 to one million records across both ownership modes. The
  highest command p95 was 4.023 ms and the longest uninterrupted CPU turn
  was 4.006 ms, both within 8 ms. These include grid publication. Host
  array creation and [time to the correct frame][batch-checks] were
  measured separately. All eight Chromium and WebKit checks passed on
  the [release deployment][batch-release].
- **0.37.0** added [per-row selection eligibility][eligibility-guide] in
  [#711](https://github.com/cacheplane/pretable/pull/711).
  [#713](https://github.com/cacheplane/pretable/pull/713) released all four
  packages. Set `rowSelectionColumn.eligibility` alongside matching group
  selection on a complete local table, flat or grouped. The rule uses saved
  records and applies to individual checks, spans, groups, the header and
  API commands. In Orders, checking closed West selects ten orders. The two
  on hold still count toward the $7,330 total. Putting Meridian on hold
  removes its check. Releasing it leaves West mixed at **9 of 10 eligible**.
  The [isolated run][eligibility-bench] passed 48 engine cases, both retention
  probes and 24 mounted cases through one million rows. The highest command
  p95 was 3.006 ms and the longest CPU turn was 4.108 ms. Estimated peak
  checking storage was 1,107,808 bytes, including 45,056 transient bytes.
  The [engine measurements][eligibility-method] start after model construction
  and a two-second pause. The browser measurements include cold startup.
  All 27 group selection and eligibility checks passed in Chromium, Firefox
  and WebKit on the [release deployment][eligibility-release].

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

**First, reduce the time to open large grouped tables.** In the
[0.37.0 browser run][eligibility-bench], one million orders grouped by
region and desk with scattered holds took 119.8 seconds to show the first
correct frame with application-owned rows and 111.1 seconds with an
explicit model. Synchronous setup accounted for 118.2 and 109.5 seconds
respectively. The remaining work took about 1.6 seconds in each case.
A later group check took 0.94–0.98 seconds. These are individual observations
on an isolated runner. The 8 ms limits cover command-start p95 and the longest
selection CPU turn on a prepared model. Cold startup needs its own budget.

Repeat cold opens with the same records and grouping, with and without
eligibility. Compare flat tables, a few large groups and many small groups.
Measure model construction, indexing, aggregation, rule evaluation, memory
and time to the first usable frame separately. Use both ownership modes.
Identify the dominant cost before choosing a fix. Require equivalent group
order, counts, totals and drill-through records, and keep both selection
CPU limits at 8 ms. Keep [manual windows and managed remote browsing](#grouped-remote-browsing)
independent of this work.

**Then add a second row dimension to local pivots.** A reader comparing
West with East by quarter should be able to expand West into cities, see
which city explains the difference and inspect the orders behind either
level. Today switching the row field to City loses the region breakdown.
The [existing pivot and details view][local-pivot] already supplies the
measures, record access rules and keyboard navigation. This is a read-only
extension with no new write or server contract. AG Grid supports
[ordered row groups][row-groups] with [pivoting][pivot-mode] and
[multiple pivot columns][pivot].

### Proposed scope for design review

1. Add an optional second row field in Pivot settings. Start with Region
   then City, one column field such as Quarter, and the existing one to four
   measures. Preserve single-level reports. Keep a region subtotal visible
   when its cities are expanded or collapsed.
2. Compute each subtotal from the matching records. For an average, use
   the sum and contributor count across those records. Averaging city
   averages can give the wrong result when cities have different counts.
   Use the full parent and child keys so cities with the same name stay
   distinct. Keep zero, no matches and no numeric contributors distinct.
3. Let readers open the filtered records behind a city value, region
   subtotal or grand total. Preserve the existing field permissions, stale
   detail handling and keyboard focus return. Keep Excel output consistent
   with the applied report and label subtotals explicitly.
4. Test uneven groups, repeated labels, filters, collapsed branches and
   revoked access. Include subtotals in the [pivot limits][pivot-limits].
   Reject oversized results before replacing the current report. Measure
   cold build, expansion, cancellation and detail lookup independently.

### What follows

1. **Batch paste.** Let readers [stage a pasted block][batch] for review.
   Decide how to handle overlap, invalid values and the 16-cell cap before
   extending the batch to fill operations. Keep ordinary paste available
   outside a batch.
2. **Deeper analysis and filtering.** Consider [percent of parent or grand
   total][relative-values] once subtotal semantics are settled. Evaluate
   a second column field and [type-ahead filter expressions][advanced-filter]
   separately from the row hierarchy.
3. **Remote selection and updates.** Selecting [unloaded records][remote-selection]
   requires the server to interpret group rules and exceptions against one
   result version. Profile live responses before adding structural updates.
   Remote writes also need conflict handling, retry and resynchronization.

Treat selecting filtered-out descendants and wider [drag fill][fill] as
separate decisions. Numeric series, horizontal fill and clearing on shrink
each change the gesture. Preserve the current guarantee that a lock blocks
the whole fill, even when the locked cell already matches.

**Saved views remain deferred.** Portable documents, migrations, storage and
view management are outside this sequence.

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
  Escape returns focus to the visited cell. For [Quick Filter][quick-review],
  listen for one settled row count and silence after access changes. Check
  focus after Clear and the narrow layout with Find open on physical touch
  hardware. Browser tests simulated touch and composition.
- **Finish [range editing accessibility checks][range-checks].** Verify one
  result announcement, silence after revocation and focus recovery with
  VoiceOver and NVDA. Repeat with native IME and physical touch. The hosted
  example passed keyboard Apply and Undo at 200% and 400% Chromium zoom.
  For [Fill Down][down-checks], check the spoken source, changed and
  matching counts, scrolling through 15 destinations and focus after
  **Review again**. For the [vertical handle][handle-checks], verify the
  source hint, silence during drag and a single settled result. Check pen
  targeting, touch scrolling and native IME cancellation on real devices.
  The browser audit covered emulated pen and touch, RTL, forced colors
  and 200% and 400% zoom.
- **Verify [group selection][group-checks] on real devices.** Check mixed
  states, hidden counts, cancellation and one settled announcement in
  NVDA with Firefox and VoiceOver with Safari. Repeat disclosure, checking
  and scrolling on touch hardware. Verify native IME input cannot toggle
  a branch accidentally. For [eligibility][eligibility-checks], verify
  that the disabled checkbox and focused cell both explain the hold.
  Listen for one announcement when a saved change removes a check.
  Releasing the hold must leave the row unchecked.
- **Verify [batch review and recovery][batch-checks] on real devices.**
  Check announcements for hidden edits and conflicts, focus after a saved
  row leaves the filter and cancellation during validation with NVDA and
  VoiceOver. Repeat staging with native IME input and review on touch hardware.
- **Stabilize the [Excel transport test][transport-test].** The first
  [0.35.0 release preparation run][release-retry] failed while waiting for
  another cell read after a worker acknowledgement. The same commit passed
  on retry. Verify that the worker receives the next batch even if writing
  a buffered cell takes the whole processing turn. Keep the two-buffer
  limit and cancellation checks.
- **Profile larger live responses before expanding remote updates.** In
  [single observations of the mounted grid](status/remote-datasets/live-validation.md#mounted-grid),
  a visible update took about 80 ms for 100-row blocks and about one second
  for 1,000-row blocks. Measure repeated runs and separate validation, layout
  and time spent yielding. Keep the 8 ms processing limits.

## Future work — remote scale, analytics, and collaboration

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

| Area                           | Pretable 0.37.0                                                                                                | Remaining gap                                                                                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Find                           | Local Find with highlights, counts and keyboard navigation across offscreen rows and columns                   | [Case-sensitive search, direct jumps by match number and API events][find]                                                                                                |
| Quick Filter                   | All terms across approved visible columns before grouping on complete local tables                             | [Custom parsing, matching and filtering before or after pivot aggregation][quick-filter]. Hidden fields stay excluded by design.                                          |
| Column filters                 | Typed column menus, a nested AND/OR builder and pivot filter descriptions                                      | [Type-ahead expressions][advanced-filter], [filters below headers][floating-filter] and provider-specific operator controls                                               |
| Selection statistics           | Distinct cell and numeric counts across authorized local ranges, plus four metrics for a single numeric column | [Configurable aggregate lists and custom status panels][status]. Remote and pivot statistics need separate scope and access rules.                                        |
| Range editing                  | [Apply][range-guide], [Fill Down][down-guide] and optional downward drag in one column, plus tiled paste       | [Horizontal fill, multiple sources and series][fill], [clearing ranges and multi-column edits][cells] and larger atomic selections                                        |
| Batch editing                  | [Review][batch-guide] up to 16 changes. Field checks use the proposed row. Copy and exports use saved values.  | [Staged paste and draft-aware clipboard and fill operations][batch]. Pretable pauses grid paste and fill during a batch.                                                  |
| Other editing                  | Typed cell saves, atomic range writes, validated paste and local undo/redo                                     | [Full-row editors][full-row], [row-level validation errors][row-validation], [cut][clipboard], [row reordering][row-drag] and [group edits][group-edit]                   |
| Local row selection            | Matching checks skip ineligible saved rows, include closed groups and survive filters.                         | [Eligibility outside matching mode][row-eligibility], [all descendants regardless of filter, group-only selection and selection through totals][group-selection]          |
| Remote selection               | Select all covers loaded leaves in expanded groups. Full-result CSV is independent of selection.               | [Selection of unloaded rows and groups][remote-selection] with explicit exceptions, server interpretation and a stable result version                                     |
| Remote updates                 | Bounded ranges, explicit Refresh and verified live values over resident ranges                                 | [Visible-row subscriptions][view-subscription], [group refresh][refresh] and [server-side transactions][transactions] for inserts, moves and removals                     |
| Local analytics                | One row field, one column field and up to four measures with totals and drill-through                          | [Nested row groups][row-groups] in pivots, [multiple pivot columns][pivot], [custom pivot aggregates][custom-aggregation] and [relative values][relative-values]          |
| Remote analytics               | Server aggregates and totals for grouped browsing                                                              | [Server pivots][remote-pivot] and drill-through tied to the same result version                                                                                           |
| Export                         | Local and remote CSV, plus a typed single-sheet workbook for complete local tables and applied pivots          | [Multiple worksheets][excel-sheets], [Excel tables][excel-tables] and [PDF export][pdf]. Server-generated workbooks need a separate provider contract.                    |
| Layout                         | Grouped headers on record grids, column pinning, resizing, reordering and variable row heights                 | [Row numbers][row-numbers], [row pinning][row-pinning], spanning [rows][row-spanning] or [columns][spanning] and [grouped headers][column-groups] in managed remote grids |
| Hierarchy                      | Grouping by field values and pivot record inspection                                                           | [Parent-child trees][tree] and [embedded detail grids][detail]                                                                                                            |
| Controls                       | Built-in grid actions, header menus, tool panels, cell renderers and keyboard navigation to unloaded targets   | [Custom toolbar items and menus][toolbar], [cell context menus][context], [cell and header tooltips][tooltips] and [server pagination][pagination]                        |
| Localization and accessibility | Locale formatting, customizable messages and keyboard tests                                                    | [Packaged translations][locales] and broader assistive-technology evidence                                                                                                |

Integrated charts and formula engines remain outside the current product
scope. Additional framework renderers require a separate product decision.

[eligibility-guide]: https://pretable.ai/docs/grid/selection#row-selection-eligibility
[eligibility-bench]: https://github.com/cacheplane/pretable/actions/runs/52822994709
[eligibility-release]: https://github.com/cacheplane/pretable/actions/runs/52832916794
[eligibility-method]: status/milestones/2026-12-30-row-selection-eligibility/README.md#isolated-measurements
[eligibility-checks]: status/milestones/2026-12-30-row-selection-eligibility/README.md#local-checks
[local-pivot]: https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through
[pivot-limits]: apps/website/content/docs/grid/pretable-surface.mdx#headless-access-and-limits
[row-groups]: https://www.ag-grid.com/react-data-grid/grouping-data/
[pivot-mode]: https://www.ag-grid.com/react-data-grid/pivoting/
[view-subscription]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-view-subscription/
[statistics-bench]: status/milestones/2026-12-26-selection-statistics/README.md#isolated-chromium-measurements
[statistics-review]: status/milestones/2026-12-26-selection-statistics/README.md#visual-and-browser-review
[find-bench]: status/milestones/2026-12-27-find/README.md#isolated-runner-results
[find-review]: status/milestones/2026-12-27-find/README.md#orders-walkthrough
[batch-guide]: https://pretable.ai/docs/grid/editing#batch-editing
[batch-bench]: https://github.com/cacheplane/pretable/actions/runs/52708929356
[batch-checks]: status/milestones/2026-12-29-local-batch-editing/README.md#mounted-grid
[batch-release]: https://github.com/cacheplane/pretable/actions/runs/52717313136
[relative-values]: https://www.ag-grid.com/react-data-grid/aggregation-show-values-as/
[group-guide]: https://pretable.ai/docs/grid/selection#group-selection
[checked-csv]: https://pretable.ai/docs/grid/export#selected-csv-with-group-selection
[group-bench]: https://github.com/cacheplane/pretable/actions/runs/52648473963
[group-checks]: status/milestones/2026-12-29-group-selection/README.md#browser-review
[marquee]: https://pretable.ai/docs/grid/selection
[history]: https://pretable.ai/docs/grid/undo-redo
[transport-test]: packages/react/src/excel/__tests__/transport.test.ts
[release-retry]: https://github.com/cacheplane/pretable/actions/runs/52651635185/attempts/1
[full-row]: https://www.ag-grid.com/react-data-grid/cell-editing-full-row/
[row-validation]: https://www.ag-grid.com/react-data-grid/cell-editing-validation/
[handle-guide]: https://pretable.ai/docs/grid/editing#drag-to-review
[handle-bench]: https://github.com/cacheplane/pretable/actions/runs/52616052937
[handle-checks]: status/milestones/2026-12-29-vertical-fill-handle/README.md#precommit-verification
[row-eligibility]: https://www.ag-grid.com/react-data-grid/row-selection-multi-row/
[group-edit]: https://www.ag-grid.com/react-data-grid/grouping-edit/
[down-guide]: https://pretable.ai/docs/grid/editing#fill-down
[down-bench]: https://github.com/cacheplane/pretable/actions/runs/52575663254
[down-fixes]: status/milestones/2026-12-29-fill-down/README.md#grouped-results-and-follow-up
[down-checks]: status/milestones/2026-12-29-fill-down/README.md#local-checks-before-commit
[range-guide]: https://pretable.ai/docs/grid/editing#apply-to-selection
[range-bench]: status/milestones/2026-12-28-range-editing/README.md#browser-measurements
[range-checks]: status/milestones/2026-12-28-range-editing/README.md#interaction-checks
[quick-guide]: https://pretable.ai/docs/grid/quick-filter
[quick-review]: status/milestones/2026-12-27-quick-filter/README.md#orders-and-interactions
[quick-bench]: status/milestones/2026-12-27-quick-filter/README.md#isolated-runner-results
[quick-variance]: status/milestones/2026-12-27-quick-filter/README.md#timing-variability-and-fixes
[refresh]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-refresh/
[transactions]: https://www.ag-grid.com/react-data-grid/server-side-model-updating-transactions/
[remote-selection]: https://www.ag-grid.com/react-data-grid/server-side-model-selection/
[pivot]: https://www.ag-grid.com/react-data-grid/pivoting-column-groups/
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
[floating-filter]: https://www.ag-grid.com/react-data-grid/floating-filters/
[group-selection]: https://www.ag-grid.com/react-data-grid/grouping-row-selection/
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
