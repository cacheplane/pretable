# Find in complete local tables

Design for review · December 27, 2026 · Pretable 0.29.0

[Roadmap](../../../ROADMAP.md#recommended-next-feature) · [Orders example](https://pretable.ai/docs/grid/selection#selection-statistics) · [Keyboard contract](https://pretable.ai/docs/grid/keyboard)

## Reader outcome

In Orders, keep all five Amount cells selected. Find `$20`. Three values light
up. Next takes the reader from order 0002 to 0003, and the position reads
**2 of 3**. The selection still has five cells, four numbers, a $160 sum
and a $40 average. Matching rows stays at $160. Closing Find puts the keyboard
cursor on the visited cell. The reader can now continue working there.

The same interaction should reach an unmounted row or column in a large grid.
Find changes the view position. It leaves the report query, expansion,
selection, summaries, history, clipboard and export scope alone.
[Quick Filter](https://www.ag-grid.com/react-data-grid/filter-quick/) changes
membership and belongs to a later design. Saved views remain deferred.

## Placement

**Use a docked bar above the column headers.** It spans the table side of
the grid, below any grouping chips. The column headers, row viewport, totals
and selection statistics remain aligned. The reader sees the same controls
on a bare table and with the tool panel open.

| Placement               | Benefit                                                                   | Cost                                                             |
| ----------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Docked bar, recommended | Keeps the current cell and headers unobscured. Stays put while scrolling. | Reserves one compact line in an opted-in table.                  |
| Floating control        | Saves height.                                                             | Can cover the target or intercept drag and resize gestures.      |
| Right sidebar           | Leaves room for a result list.                                            | Hides columns on small screens and competes with existing tools. |

- Closed, show a magnifier and **Find** at the logical end of the line. Open,
  use a labelled text field with a clear action, a stable position readout,
  Previous, Next, a divider and Close. The example's Orders title and West
  context belong to the host. The grid adds no report title or second rail.
- Budget 52 px at ordinary density with 16 px inline insets, 8 px gaps,
  32 px controls and tabular counts. Keep the field, counter and controls
  on one baseline. Use the available table width, including changes caused
  by opening a tool panel. With insufficient space, give the field a full
  line, then put the count and actions on a second line. At coarse pointer
  sizes provide 44 px targets. Allow long translations to wrap.
- Measure the line once in viewport layout alongside grouping and summary
  reservations. Preserve the top visible data anchor across size changes,
  apart from an intentional reveal. Keep at least one row reachable with
  short hosts and allow outer vertical overflow. No floating layers,
  extra ARIA rows or changes to row or column indices. Keep the viewport
  node stable through opening, closing and eligibility changes.
- Preserve the existing blue selection tint and boundary. Mark matching
  text with a pale amber background and underline. Use a stronger amber
  fill and a distinct inset outline for the current match. Preserve the
  keyboard focus ring as a separate cue. No font weight, row height or
  column width changes. Use theme tokens, including dark and forced colors.

## Interaction

**Open.** A visible Find button works by pointer, touch, Enter and Space. It
is reachable by Tab just before the table. Open with an empty, focused field
labelled “Find in Orders” using the grid's accessible name. Do not claim
Cmd/Ctrl+F, slash, F3 or printable grid keys. The browser, editors and host
shortcuts keep their existing behavior. Opening cannot commit or discard a
draft. While editing or a blocking dialog is active, disable the opener.

**Type.** Keep focus and the insertion point in the field. As input changes,
clear the old result immediately. Start a fresh search after 120 ms of quiet.
Wait for IME composition to finish. Empty input has no matches or count.
Clear removes the query and highlights, cancels work and keeps input focus.
Never publish the transient text of an uncommitted edit.

**Visit.** A new query starts at the first matching cell in reading order.
Reveal that cell as soon as its address is verified. Next and Enter in the
field advance one matching cell. Previous and Shift+Enter go back. Wrap at
both ends, announce the wrap and retain the exact position. A single match
shows **1 of 1** with both step controls disabled. Enter in the field never
submits a surrounding form. Button activation keeps focus on the button.
Navigation never invokes the grid's range-changing arrow commands.

**Leave.** Escape within Find, or Close, clears the entire session and
returns focus to the current revealed match. If none exists, return to the
valid opening grid address, then the grid's normal focus fallback. Preserve
the current cell ranges, range anchor and checked rows. If data changes
while Find is open, respect the grid’s reconciled selection. An ensuing ordinary
grid gesture uses the existing selection rules. An explicitly controlled
focus is authoritative. Request the target once through the existing
callback and respect a declined or delayed update. Never keep trying to
move focus after the reader has left.

**Move elsewhere.** Tab and Shift+Tab follow the normal order, with no
focus trap. Moving focus out of the Find controls dismisses the session
without redirecting the reader or changing their scroll position. A click
on a cell keeps that cell's ordinary behavior. Transitions between the field,
Clear, Previous, Next and Close stay inside the session. Escape outside Find
retains the existing editor, menu and grid meanings. Reopening starts empty.
Each mounted surface owns its session, even with a shared model.

## What qualifies as a match

1. Start from the committed local snapshot. Visit visible **data ranks**
   in current sort, filter and expansion order. Within a row visit displayed
   data columns from logical start through center to end, including pinned
   columns exactly once. Use the same order in RTL as keyboard navigation.
   Virtualized cells count even when absent from the DOM.
2. Exclude group rows, collapsed descendants, placeholders, controls,
   headers, hidden or folded leaves, report totals and the statistics strip.
   Filtering and grouping precede Find. Searching cannot expand a group,
   reveal a hidden column or change a filter.
3. Match a literal substring within a single cell's full safe display text,
   before visual ellipsis. Spaces and punctuation are literal. No trimming,
   tokenization, regex, accent stripping or numeric parsing. Compare Unicode
   NFC text with locale-aware lowercasing of both strings using the grid's
   resolved locale. Preserve the original text and highlight whole graphemes
   covering the matching span. Never split an emoji or combining sequence.
4. Count **one result per matching cell**. Highlight every non-overlapping
   occurrence, left to right in string order. An empty value adds nothing.
   A numeric zero can match. Numeric formatting, percentages, accounting,
   dates and leading zeros use the same visible representation as the grid.
   No matches in invisible sort keys, editor buffers, tooltips or export text.
5. For ordinary text use the shared [display formatter](../../../packages/react/src/value-formatting.ts)
   and the same fallback as paint. For authorized custom content, a safe
   provider supplies its displayed text. Indicate a matching custom cell at
   the cell boundary without inspecting, replacing or injecting markup into
   the renderer. Native text highlights preserve accessible names and copy.

| Case                                   | Expected result                                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Five West orders, `$20`                | Three Amount cells in orders 0002–0004. The summary and statistics contribute zero hits.        |
| `0005` in Order                        | One cell even though its Amount is blank.                                                       |
| `q2` in Quarter                        | Four matches. Collapsing a group containing all four removes them.                              |
| `ana` in “Banana”                      | One cell, first non-overlapping occurrence highlighted.                                         |
| `café` in “CAFÉ”                       | One cell after normalization. The unaccented query `cafe` does not match.                       |
| `0.125` in a cell displaying `12.5%`   | No match. Searching for `12.5%` succeeds.                                                       |
| Masked account with an approved suffix | Only the approved displayed text can match. A concealed prefix produces no hit or announcement. |

## Consumer contract and access

Propose an optional `find` prop on local `Pretable` and `PretableSurface`
in both rows and explicit local model modes. The proposed contract is
declarative. No public result list, query logging, focus shortcut or
imperative selection API is required.

| Field        | Meaning                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `coverage`   | Literal `"complete"`. The host has supplied the entire authorized local input.                                  |
| `columns`    | Immutable list of unique data-column rules with inferred schema IDs. Each rule chooses exactly one text source. |
| `generation` | Nonnegative safe integer. Advance atomically with changes in access, masking or closed-over value semantics.    |

A rule such as `{ id: "amount", source: "display" }` permits the standard
formatted text for every supplied record. A rule with `id` and
`getText({ row, rowId, columnId })` instead supplies a synchronous, pure
string or null to skip. A custom renderer, application mask or custom body
presentation requires the latter source. The host must classify masks,
ensure the text is safe and enforce row authorization before loading data.
Never derive search permission from a selection statistics grant, a
clipboard setting or an export permission. Omitted columns contribute
nothing and Find never calls their readers.

Validate the complete configuration against the committed schema and
reader identities before reading a value. Duplicate, synthetic or unknown
IDs, ambiguous text sources, invalid generations, or a mismatch between
paint and model fail closed. A rejected model write, unavailable reader,
provider error or non-string result other than null discards highlights,
pending reveals, counts and live text. Do not expose the offending value
or exception. Search text and results stay transient and surface-local.

Use the existing local coverage boundaries. Suppress Find for manual windows
including offset zero, unknown or estimated totals, exact totals that imply
missing rows, explicit partial input, external sorting or filtering, managed
remote models, pivot output and drill-through. Exclude it from managed remote
typings. With no prop or unsupported input, allocate no search index, read
no values, add no controls or listeners and reserve no space. Never fetch
rows on behalf of Find.

## Feedback and recovery

| State                                                          | Visible behavior                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Open, empty                                                    | “Find in table” placeholder. No count, disabled step controls.                                                      |
| Waiting for input or scan                                      | Clear old matches immediately. Show “Searching…” only after 150 ms of work.                                         |
| First hit during a scan                                        | Reveal it once and show “1 of …”. Reserve the final count until the scan completes.                                 |
| Ready                                                          | Exact position and total, highlights for mounted matches, current match distinct.                                   |
| Empty result                                                   | “No matches”. No highlight or automatic scroll.                                                                     |
| No searchable visible fields                                   | “No searchable columns”. Do not imply that the report is empty.                                                     |
| Invalid configuration or failed scan                           | “Find unavailable”. No partial result. Clear and Close remain available. Retry on the next query or valid revision. |
| Access or model replacement, disable, leaving Table or unmount | Cancel work, erase query and all derived data, remove highlights and clear live text immediately.                   |

While the count is pending, keep step buttons disabled. Enter or Shift+Enter
may request one step when the answer settles. Keep only the latest direction
and discard it on any query or snapshot change. A queued step is relative
to the first result. No step runs for zero or one match.

Use the existing surface message overrides for labels, plurals, position,
errors and a localized announcement. Provide a named search region, an
explicit input label and clear names for icon buttons. Announce one atomic
polite result after 300 ms of quiet, for example “2 of 3, Amount, row 3”.
Announce “No matches” once for a settled miss. Clearing the field stays
silent. Use the visible data ordinal. Never read a hidden ID or repeat the report
totals. Coalesce rapid stepping, cancel stale speech and avoid a second
announcement from the grid while the field owns focus. Respect reduced
motion and support high contrast, zoom and keyboard-only operation.

## Model, navigation and cost

**Ownership.** A session binds the query to surface and model identity,
committed revision, effective data and column order, visibility, expansion,
formatters, locale, safe text sources and access generation. Use the same
accepted model as [selection paint](../../../packages/react/src/pretable-surface.tsx).
Keep the Find cursor separate from engine focus and selection. Work against
data ranks and stable column IDs, never mounted text or row positions
cached across revisions.

**Reveal.** Resolve the current address against the same revision. Reuse the
grid's two-axis reveal geometry, including pinned widths, grouped headers,
variable row heights, summaries and the statistics strip. Move the minimum
distance required. Wait for the correct cell to mount before applying any
requested focus return. Discard stale callbacks and abandon focus transfer
if outside focus has moved. During a scan, manual scrolling wins over a late
automatic reveal. A deliberate Next or Previous can reveal a match again.
Scrolling alone never restarts the search.

**Change.** On a committed edit, undo, redo, local stream revision, sort,
filter, grouping, visibility, column order or display-text change, retire the
old count and marks before paint. Retain the query within the same authorized
session and scan the reconciled view. Keep the current row ID and column if
still matched, otherwise choose the first match. Withhold automatic reveals
during this recheck to avoid moving a streaming report under the reader.
If the model rebuilds, wait for a coherent snapshot. Resize, scroll, density,
hover, focus and selection alone do not rescan. A change in generation,
authorized fields or model identity always ends the session. A delayed
answer must never recreate a revoked match.

**Scale.** Scan lazily with bounded, cancellable turns across configuration,
text extraction, comparison and address lookup. Keep one active job and one
latest replacement per surface. Check identity before resuming, revealing,
publishing and announcing. Treat formatting and custom readers as synchronous
work in the budget. Document the requirement for fast, bounded, pure host
callbacks. One slow callback cannot be preempted. Never silently truncate a
cell or cap a count.

Aim for linear work in eligible cells plus text length and bounded working
memory independent of hit count. One candidate keeps cumulative hit counts
in at most 4,096 consecutive blocks, with a small cache of nearby addresses.
Locate a requested ordinal by block and rescan only that block in slices.
Reconstruct text spans only for mounted cells and discard them on eviction.
Allow space for the current text and query, visible cells, column rules and
bounded navigation metadata. Avoid a full string index, a list per hit,
permanent row copies or an unbounded queue. Searching and stepping must
preserve the existing **8 ms** command p95 and maximum processing slice
budgets on isolated runners. Report end-to-end latency separately.

## Evidence required for release

- Compare addresses, ordinal counts and highlighted spans to an independent
  reference over randomized row layouts and column orders. Include repeated
  substrings, accents, emoji, localized dates, numbers, nulls, masked custom
  cells, denied fields and throwing providers. Prove zero unauthorized
  reads, network requests and stale announcements.
- Cover both React surfaces, controlled focus and ranges, independent
  sessions on shared models, immutable replacements, same-revision reader
  changes, Strict Mode, hydration and disposal. Assert no search work when
  disabled, unsupported, empty or closed. Check public types and packed
  consumers on supported React versions.
- In Chromium, Firefox and WebKit, cross both virtualization axes with
  grouped headers, pinned columns, variable heights, RTL, short hosts and
  a docked tool panel. Verify focus through close, Tab, pointer and touch,
  composition, rapid typing, collapse, permission loss and deleted targets.
  Verify one polite “No matches” announcement and silence on Clear.
  Verify copy, paste, editing, selection statistics, summaries, undo, Excel,
  CSV and pivot entry still use their own scopes.
- Audit light, dark, forced colors and 200% zoom. Listen with VoiceOver and
  Safari and NVDA and Firefox. Record untested combinations explicitly.
- Measure 100,000 and one million cells with no hits, a last-cell hit,
  every cell matching, long strings and expensive native formats. Test
  repeated wrap, reverse steps and revision cancellation. Separate command
  p95, worst processing slice, first verified hit, final count, step latency,
  paint, retained heap and reader calls. Compare closed and disabled scroll
  behavior to 0.29.0, including gaps and anchor drift.

## Review boundary

The companion demonstrates the proposed Find interaction on the five
West orders. The Amount range stays selected. The sample drops Region and
then Date on narrow screens. Those are host layout choices. The product
uses the application's displayed columns.

Review the docked placement, one result per cell, focus return, search
permissions and first-release scope together. Remote search, pivot search,
regular expressions, replacements, query history, Quick Filter, a results
sidebar and saved views are outside this design.
