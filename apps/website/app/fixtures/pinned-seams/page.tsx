"use client";

import {
  PretableSurface,
  type PretableColumn,
  type PretableColumnGroup,
} from "@pretable/react";

/** Fixture for `apps/website/e2e/scrolled-seam.spec.ts`; the rationale is there. */

type Row = Record<"id" | "a" | "b" | "c" | "d" | "e" | "f", string>;

const ROWS: Row[] = Array.from({ length: 12 }, (_, i) => ({
  id: `r${i}`,
  a: `a${i}`,
  b: `b${i}`,
  c: `c${i}`,
  d: `d${i}`,
  e: `e${i}`,
  f: `f${i}`,
}));

/** 80 + 40 pinned left, 50 + 40 pinned right: two columns a side, all unequal
 *  to the seam's own 8px, so a seam one column out is a different number. */
function columns(left: boolean, right: boolean): PretableColumn<Row>[] {
  const pin = (side: "left" | "right", on: boolean) =>
    on ? { pinned: side } : {};
  return [
    { id: "a", header: "A", widthPx: 80, ...pin("left", left) },
    { id: "b", header: "B", widthPx: 40, ...pin("left", left) },
    { id: "c", header: "C", widthPx: 220 },
    { id: "d", header: "D", widthPx: 220 },
    { id: "e", header: "E", widthPx: 50, ...pin("right", right) },
    { id: "f", header: "F", widthPx: 40, ...pin("right", right) },
  ];
}

const GROUPS: readonly PretableColumnGroup<keyof Row>[] = [
  { id: "ids", header: "Ids", children: ["a", "b"] },
  { id: "data", header: "Data", children: ["c", "d"] },
  { id: "ends", header: "Ends", children: ["e", "f"] },
];

const GRIDS = [
  { id: "left", left: true, right: false, groups: undefined },
  { id: "right", left: false, right: true, groups: undefined },
  { id: "both", left: true, right: true, groups: undefined },
  { id: "groups", left: true, right: true, groups: GROUPS },
].map((grid) => ({ ...grid, columns: columns(grid.left, grid.right) }));

export default function PinnedSeamsFixture() {
  return (
    <main style={{ padding: 16, width: 360 }}>
      {GRIDS.map((grid) => (
        <section id={grid.id} key={grid.id} style={{ marginBottom: 16 }}>
          <PretableSurface<Row>
            ariaLabel={`Pinned ${grid.id}`}
            columnGroups={grid.groups}
            columns={grid.columns}
            getRowId={(row) => row.id}
            rows={ROWS}
            viewportHeight={220}
          />
        </section>
      ))}
    </main>
  );
}
