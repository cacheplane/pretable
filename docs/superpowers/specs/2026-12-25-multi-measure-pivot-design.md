# Compare measures in a local pivot

Design proposal for review · December 25, 2026

A reader wants to know whether average order value rose because the mix of
orders changed. Today they have to switch measures and remember the previous
numbers. Keep one row and one column dimension. Let the reader put two to
four measures side by side under each column value, with separate totals
and a path from each number back to its records.

## What the reader sees

For West, Q1 has one order for $100. Q2 has three at $20 each. The overall
average is $40. Averaging the two displayed quarter averages would give $60.

```text
           Q1                 Q2                 Total
Region     Orders    Average  Orders    Average  Orders    Average
West            1       $100       3        $20       4        $40
Total           1       $100       3        $20       4        $40
```

Keep the current single-tier layout for one measure. For several, the top
tier contains the axis label once per group. Underneath, repeat the ordered
measure labels, including under Total. Keep the row label fixed. Align
group boundaries, leaf headings, numbers and margins on the same pixel
edges in both directions. Scroll horizontally on small screens. Use the
existing type scale, spacing, rule colors and numeric alignment. Reserve
the height of both sticky tiers when computing the visible rows.

The [grouped header design](2026-12-24-grouped-column-headers-design.md)
supplies the visual conventions. The pivot report owns its synthetic axis
and row virtualization. Derive header spans and cells from one flattened
sequence of (column key, measure key) pairs. Reuse pure header geometry
where applicable. Source column groups, pins, folds and hidden fields
stay with the records view. No collapsing or dragging report columns in
this proposal.

## Configure and apply

Keep the right sidebar and its narrow-screen drawer. In **Values**, each
line pairs a field with its aggregation. Offer **Count records** without
a field. Show **Add measure**, **Move up**, **Move down** and **Remove**
with names that include the measure. Keep focus with a moved item. After
removal focus its successor or the preceding item. Require one measure,
disable adding a fifth and explain both limits in context.

Allow Sum and Average for the same numeric field. Reject exact duplicates,
including a second Count records. Disambiguate identical field labels.
Show the projected width when the current axis is known. Changes remain
a draft until **Apply**. Apply publishes the complete report and its settings
together. Cancel restores the last applied list, including order. A failed
build leaves a still-valid previous result in place and the draft available
to correct. Reopening the sidebar or switching between Pivot and Records
preserves the applied settings under the existing scope rules.

## Public contract and calculation

Preserve the existing single-measure configuration, report, lookup and
detail signatures, including the numeric third argument to details for
page size. Propose a separate typed multi-measure build on the same session.
It accepts rows, columns and an ordered list of two to four existing
PretablePivotMeasure definitions. A multi-measure report exposes immutable
measure descriptors with stable keys. Its lookup and detail methods require
a measure key before any optional page size. Reject unknown keys. Normalize
both paths to the same internal calculation. Keep single-measure addresses
stable. Review this API before implementation.

- Bind the measure key to aggregate kind and field ID with the existing
  typed address encoding. Order, display labels and formatting never
  determine identity. Total uses its existing structural tag.
- Read one authorized, filtered local revision. Visit each record once.
  Resolve the axis pair once and update the intersection, row margin,
  column margin and overall state for each measure. Share match counts.
  Track contributors independently. Count includes every match. Apply
  the existing numeric admission and indeterminate rules to each field.
  Format counts as integers and numeric results using their own field.
- Reuse the [P5 limits](2026-12-18-local-pivot-design.md#preparation-limits-and-invalidation).
  Count generated data leaves as distinct column keys times measures,
  capped at 100, plus one total leaf per measure. Allow at most 50,000
  populated measure intersections. Charge all accumulators, margins,
  indexes, labels, working buffers and retained results against 32 MiB.
  Check before allocation. Keep the 8 ms processing budget, a single
  cancellable build and one detail page of at most 100 records.
- Preserve scope, partial coverage and invalidation behavior. A restricted
  measure invalidates the entire candidate. On revocation clear inaccessible
  results synchronously. Never broaden detail-field or identifier access.
  Keep saved views, remote pivots and additional dimensions deferred.

## Navigate and verify

Arrow keys traverse adjacent measure cells in visual order, including
totals. Home and End move to the first and last leaf. Preserve page and
edge shortcuts. Include both tiers in ARIA indices and label each value
with row, column, measure and formatted result. A clipped group retains
its full name. Header labels have no extra tab stops.

Enter or Space opens the existing dialog for that exact address. Show the
measure, filters, matches and contributors. Opening West / Q2 / Average
shows three records. Opening West / Total / Orders shows four. Keep
non-contributors visible with the reason they were excluded from the
chosen measure. Escape returns to the same cell even after measure reorder.
When data changes, keep the existing reopen prompt. If an address disappears,
focus the nearest surviving cell and announce the change.

Before release, compare every cell and margin with independent filtered
reductions and single-measure results. Exercise blanks, zero contributors,
infinities, mixed formats, repeated labels, typed keys, empty results and
a literal “Total”. Test reorder, cancellation, rapid reapply, stale pages,
permission changes and limits at and over each boundary. Check the existing
one-measure API, focus restoration and source grid layout without changes.
Inspect light and dark themes, RTL, keyboard-only use, zoom, mobile and
both supported screen-reader combinations. Profile dense and sparse inputs
with one, two and four measures on an idle machine before raising any cap.
