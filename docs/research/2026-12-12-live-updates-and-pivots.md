# Live remote updates and pivot drill-through

Date: 2026-12-12

Status: Design options for P4 and P5. No runtime change or release commitment.

The [roadmap](../../ROADMAP.md#active-design-priorities) separates these two
features. P4 builds on the [remote browsing contract](../superpowers/specs/2026-11-19-remote-datasets-design.md).
A local P5 implementation can stand alone. Both need to say exactly which records
contributed to the result a person sees.

## P4 — when a newer result exists

A reader has expanded Europe and selected two orders. One order moves to
Asia. A second order changes value. The reader needs to know whether the rows,
counts, selection and totals still describe the same point in time.

| Option                   | Reader experience                                                                     | Engineering consequence                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Notify and refresh       | The view stays stable and shows “Updates available”. The reader chooses when to move. | Works with the explicit Refresh contract. Requires a reliable change cursor.                                                    |
| Follow complete versions | An opt-in mode swaps to a fresh, coherent result automatically.                       | Needs a policy for selection, scroll anchoring and bursts of changes.                                                           |
| Apply individual changes | Affected rows can change immediately.                                                 | Requires authoritative positions, removals, ancestor counts, summaries and a common commit boundary even for unloaded branches. |

**Recommendation.** Start with ordered notifications and explicit Refresh.
This provides live awareness. Deliver automatic row changes separately as an
opt-in follow mode if the first target requires them. A notification alone
cannot supply the rest of an affected hierarchy.

### Protocol questions and proposed behavior

1. Open a result with an associated feed cursor at the same consistency point.
   Subscribe after that cursor. Require replay from that position or an explicit
   gap response to close the race between opening and subscribing.
2. Bind the feed to source, authorization scope, query identity and a feed
   generation. Keep the accepted result token separate from the feed cursor.
   A provider can supply a predecessor cursor with an opaque successor. Do not
   compare opaque tokens lexically or assume consecutive database revisions.
3. Recognize a duplicate of the last event and ignore obsolete subscriptions.
   On a predecessor mismatch or transport loss, stop advancing the cursor
   and request bounded replay from the last contiguous point. Coalesce a burst
   into one “Updates available” state. Avoid accumulating per-record payloads.
4. If replay retention expires or recovery fails, show “Refresh required”.
   Keep the old result readable only while authorized. Distinguish a dropped
   connection from an expired result. Authorization revocation must promptly
   purge affected content, snapshots owned by the grid and protected controls.
5. Refresh stages a new root with its own cursor under the same shared budgets.
   Cancel the old subscription when ownership transfers. Resume from the new
   cursor so an update during Refresh is still observable. Reject stale callbacks.
   Selection clears under the existing Refresh rule. Previously started exports
   keep their original captured version. P3 history never records feed events.

**Proof before implementation approval.** Use two deterministic versions where
a record crosses groups and a summary changes. Inject duplicates, a dropped
event, out-of-order delivery, a disconnected subscriber and expired replay.
Verify no mixed-version frame, no silent replacement, no growth with event count,
no update lost at handover and no revived content after revocation. Exercise
reconnect backoff and disposal with ignored cancellation.

**First product decision.** Is awareness sufficient for the first P4 milestone,
or must an operator be able to watch values update without pressing Refresh?
The latter needs the complete-version follow option and its interaction policy.

## P5 — what contributed to a pivot cell

Consider a grid filtered to fulfilled orders, grouped by region, with quarter
as the column dimension and average order value as the measure.

| Region               |  Q1 |  Q2 | All matching quarters |
| -------------------- | --: | --: | --------------------: |
| West                 |  10 |  30 |                    25 |
| East                 |   0 |   — |                     0 |
| All matching regions |   5 |  30 |                    20 |

West has one Q1 order worth 10 and three Q2 orders worth 20, 30 and 40.
East has one Q1 order worth zero. Opening West's total must reveal all four
West records. Its average is 100 / 4 = 25. The grand total is 100 / 5 = 20.
The dash means no matching records. Zero is an observed value with a contributing
record. Exclude any order outside the original filter, even in total cells.

| Option                               | Fit                                                                             | Constraint                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Local pivot over a complete dataset  | Reuses typed grouping, filtering and aggregation. Can ship independently of P4. | Needs bounds on distinct generated columns and populated cells.                           |
| Server pivot over a versioned result | Covers populations too large for local processing.                              | Requires server-owned axes, aggregate definitions and a same-version drill-through query. |
| Pivot over the remote cache          | Describes only loaded records and changes with eviction.                        | Unsuitable for full-result totals. Exclude this as an implicit fallback.                  |

**Recommendation.** Start locally with one row dimension, one column
dimension and one built-in measure. Support row, column and overall totals,
and read-only inspection of contributing records. Reuse the
[existing aggregate definitions](../../packages/row-model/src/persistent/aggregate-tree.ts)
and their value admission rules. Compute totals from source records or merged
aggregate state. Keep display formatting separate from typed keys.

- Derive stable generated column IDs from the dimension ID, typed key and
  measure definition. Distinguish a null key, an empty string, a real value
  labelled “Total” and the structural total. Retain typed identities across
  sorting and formatting changes.
- Build a sparse set of populated intersections. Check distinct columns,
  populated cells and estimated bytes during preparation. Reject over-limit
  configurations atomically with guidance to narrow the filter. Avoid allocating
  the Cartesian product or retaining a second full set of rows for each cell.
- Opening a detail view captures the source revision, original filter and
  selected cell's typed axes. Omit the corresponding axis for each total.
  Show source rows in deterministic order, include the measure definition
  and allow return to the originating cell. If the value excludes some rows,
  identify contributors and explain the difference from matching-row count.
- If an edit, Undo, Redo or feed handover changes the source revision while
  details are open, flag the details as stale and require reopening against
  the new result. Never pair a previous aggregate with current detail rows.
  Restore focus by typed identity, falling back to the pivot grid if the cell
  disappeared. Pivot navigation and configuration never enter P3 data history.
- A future server implementation needs a query bound to the same result token
  and authorization scope. Report expiry on unavailable versions. Recheck
  authorization on drill-through even when the aggregate is visible.

**Proof before implementation approval.** Recompute each cell and margin from an
independent filtered-record oracle. Cover the example above, unequal sample
sizes, nulls, key collisions, hidden groups, empty results, high cardinality,
filter changes, authorization loss and a source edit moving a record across
both dimensions. Verify keyboard activation and return focus.

**First product decision.** Is a single measure enough for the first working
pivot, or does the target report need multiple side-by-side measures? The
answer changes header hierarchy, generated-column budgets and the tool panel.
