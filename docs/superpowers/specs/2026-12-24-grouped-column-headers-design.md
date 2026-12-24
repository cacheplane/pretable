# Grouped column headers

A reader compares regions or periods across a wide grid. A quiet band above
the leaf labels shows which numbers belong together. The entire labelled
area is the hit target. The down chevron turns right when collapsed.
Each tier follows the theme's typography, cell gutters and density. Dividers
meet the edges of the leaf cells. Long names truncate and keep a full name
for hover and assistive technology. Unassigned cells leave quiet space.

## Contract

Keep the flat schema. Add a tree of named groups referencing leaf IDs to
Pretable and PretableSurface. Group IDs and leaf assignments are unique.
Order comes from the current layout. Split a group at pin boundaries or
intervening columns, and operate all its fragments together. Groups with
collapsedColumns retain those descendants on collapse. Apply inner folds
first and keep one available leaf when all requested survivors are hidden.
Never restore a column hidden through the Columns panel. Expansion state
can belong to the grid or the application.

Leave query, aggregate membership, row grouping, exports' leaf field names
and row identity unchanged. Apply visibility to the grid layout so the body,
navigation, selected cells, copy, summaries and headings agree. The pivot
matrix owns its generated axis, while its source grid keeps the folds.
Managed remote grids have their own renderer and export schema. This API
targets the records surface including application-owned windows.

## Interaction and verification

Arrow Up from a leaf enters its nearest band. Up and Down travel the
ancestry, Left and Right move between peers, Escape returns to a leaf.
Enter and Space toggle a disclosure. Preserve one entry stop and focus
after a fragment disappears. Count all header tiers in ARIA and viewport
math, retaining unknown row counts.

Index the tree once per definition. Mask changes cost O(columns × depth)
with no row scan. Render at most one cell per mounted column per tier,
including pinned columns. Verify split spans, nested folds, hidden leaves,
order, resize, summary alignment, keyboard focus and window offsets.
Exercise the real example in Chrome at wide and narrow widths, scroll
both axes and inspect light and dark themes before commit.
