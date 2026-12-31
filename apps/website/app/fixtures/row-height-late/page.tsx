"use client";

import { PretableSurface, type PretableColumn } from "@pretable/react";

/**
 * Wrapped text in a column that follows the page width. The spec adds the CSS
 * that makes layout move after the grid has measured: transitions on every
 * element, or a font that loads late.
 */
interface Row {
  id: string;
  name: string;
  notes: string;
}

const NOTES =
  "A wrapped note long enough to take several lines in a narrow column.";
const ROWS: Row[] = ["a", "b", "c"].map((id) => ({
  id,
  name: `Row ${id}`,
  notes: NOTES,
}));
const COLUMNS: PretableColumn<Row>[] = [
  { id: "name", header: "Name", widthPx: 120 },
  { id: "notes", header: "Notes", wrap: true, flex: 1, minWidthPx: 120 },
];
const getRowId = (row: Row) => row.id;

export default function RowHeightLateFixture() {
  return (
    <main style={{ padding: 24 }}>
      <h1>Row height after late layout</h1>
      <PretableSurface
        ariaLabel="Row height after late layout"
        rows={ROWS}
        columns={COLUMNS}
        getRowId={getRowId}
        viewportHeight={420}
      />
    </main>
  );
}
