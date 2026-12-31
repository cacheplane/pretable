"use client";

import { useMemo, useState } from "react";
import { PretableSurface, type PretableColumn } from "@pretable/react";

/**
 * Cells whose contents reach past their own box: the shape that lets a row's
 * measured height feed its next one. `Filled` takes its height from the cell
 * and paints its text below the bottom edge, so a grid that measures the
 * applied height back grows this row until the page hangs. The wrapped column
 * is the ordinary case, with a line height that is not a whole pixel.
 */
interface Row {
  id: string;
  pinned: string;
  filled: string;
  notes: string;
}

const NOTES =
  "A wrapped note long enough to take several lines at this column width.";
const ROWS: Row[] = [
  { id: "filled", pinned: "Pinned", filled: "Filled", notes: "Short" },
  { id: "wrapped", pinned: "Pinned", filled: "Filled", notes: NOTES },
];

function Filled({ text }: { text: string }) {
  return (
    <div
      data-filled=""
      style={{
        height: "100%",
        display: "flex",
        alignItems: "flex-end",
        lineHeight: "3.3px",
      }}
    >
      <span>{text}</span>
    </div>
  );
}

const COLUMNS: PretableColumn<Row>[] = [
  {
    id: "pinned",
    header: "Pinned",
    pinned: "left",
    widthPx: 120,
    render: ({ row }) => <Filled text={row.pinned} />,
  },
  {
    id: "filled",
    header: "Filled",
    widthPx: 120,
    render: ({ row }) => <Filled text={row.filled} />,
  },
  { id: "notes", header: "Notes", wrap: true, widthPx: 160 },
];
const getRowId = (row: Row) => row.id;

export default function RowHeightSettleFixture() {
  const [long, setLong] = useState(false);
  const rows = useMemo(
    () =>
      long
        ? ROWS.map((row) => ({ ...row, notes: `${NOTES} `.repeat(3) }))
        : ROWS,
    [long],
  );
  return (
    <main style={{ padding: 24 }}>
      <h1>Row height settles</h1>
      <style>{`[data-pretable-wrap="true"] { line-height: 17.3px; }`}</style>
      <button onClick={() => setLong(!long)}>Toggle long notes</button>
      <PretableSurface
        ariaLabel="Row height settles"
        rows={rows}
        columns={COLUMNS}
        getRowId={getRowId}
        viewportHeight={320}
      />
    </main>
  );
}
