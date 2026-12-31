"use client";

import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { PretableSurface, type PretableColumn } from "@pretable/react";
import { useState } from "react";

/** Fixture for `apps/website/e2e/header-end-align.spec.ts`; the rationale is there. */

type Row = {
  id: string;
  name: string;
  wide: number;
  qty: number;
  narrow: number;
  tiny: number;
  only: number;
};

const ROWS: Row[] = Array.from({ length: 12 }, (_, i) => ({
  id: `r${i}`,
  name: `Name ${i}`,
  wide: i * 1000,
  qty: i,
  narrow: i,
  tiny: i,
  only: i,
}));

const COLUMNS: PretableColumn<Row>[] = [
  { id: "name", header: "Name", widthPx: 100 },
  { id: "wide", header: "Wide", type: "number", widthPx: 160 },
  { id: "qty", header: "Qty", type: "number", widthPx: 90 },
  { id: "narrow", header: "Quantity", type: "number", widthPx: 96 },
  { id: "tiny", header: "Tiny", type: "number", widthPx: 60 },
  {
    id: "only",
    header: "Only",
    type: "number",
    widthPx: 90,
    filterable: false,
  },
];

// Without the group panel there is no menu, so `only` would carry no control.
const FILTER_COLUMNS = COLUMNS.filter((column) => column.id !== "only");

// 40px is the narrowest a column can be. Two buttons and the resize strip only
// just fit, and neither may reach into the next header.
const NARROW: PretableColumn<Row>[] = [
  { id: "name", header: "Quantity", widthPx: 96 },
  { id: "wide", header: "Quantity", align: "center", widthPx: 96 },
  { id: "qty", header: "Qty", type: "number", widthPx: 40 },
  { id: "narrow", header: "Qty", align: "start", widthPx: 40 },
  { id: "tiny", header: "Tiny", type: "number", widthPx: 90 },
];

const getRowId = (row: Row) => row.id;

// Group checkboxes are what make a grid position its columns logically, so this
// is the one whose header mirrors in right-to-left text.
const CHECKS = {
  enabled: true,
  groupSelection: {
    scope: "matching",
    coverage: "complete",
    owner: "header-end-align",
    generation: 0,
  },
} as const;
const column = createColumnHelper<Row>();
const MIRRORED = [
  column.accessor("name", { header: "Name", type: "text" }),
  column.accessor("wide", { header: "Wide", type: "number", widthPx: 160 }),
  column.accessor("qty", { header: "Qty", type: "number", widthPx: 90 }),
  column.accessor("narrow", {
    header: "Quantity",
    type: "number",
    widthPx: 96,
  }),
] as const;
const createModel = () =>
  createLocalRowModel({
    rows: ROWS,
    columns: MIRRORED,
    query: { filters: [], sort: [], rowGroups: [{ columnId: "name" }] },
    getRowId,
  });

export default function HeaderEndAlignFixture() {
  const [model] = useState(createModel);
  return (
    <main style={{ padding: 8 }}>
      <section id="menu-and-filter" style={{ marginBottom: 16, width: 640 }}>
        <PretableSurface<Row>
          ariaLabel="Menu and filter"
          columns={COLUMNS}
          getRowId={getRowId}
          groupPanel={{ enabled: true }}
          rows={ROWS}
          viewportHeight={180}
        />
      </section>
      <section dir="rtl" id="mirrored" style={{ marginBottom: 16, width: 900 }}>
        <PretableSurface
          ariaLabel="Mirrored"
          groupPanel={{ enabled: true }}
          model={model}
          rowSelectionColumn={CHECKS}
          viewportHeight={180}
        />
      </section>
      <section id="filter-only" style={{ width: 640 }}>
        <PretableSurface<Row>
          ariaLabel="Filter only"
          columns={FILTER_COLUMNS}
          getRowId={getRowId}
          rows={ROWS}
          viewportHeight={180}
        />
      </section>
      {[true, false].map((panel) => (
        <section
          id={panel ? "narrow-both" : "narrow-filter"}
          key={String(panel)}
          style={{ marginTop: 16, width: 366 }}
        >
          <PretableSurface<Row>
            ariaLabel={panel ? "Narrow, menu and filter" : "Narrow, filter"}
            columns={NARROW}
            getRowId={getRowId}
            groupPanel={{ enabled: panel }}
            rows={ROWS}
            viewportHeight={120}
          />
        </section>
      ))}
    </main>
  );
}
