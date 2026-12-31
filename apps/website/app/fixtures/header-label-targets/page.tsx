"use client";

import { PretableSurface, type PretableColumn } from "@pretable/react";

/**
 * Fixture for the label and hit-area matrix in
 * `apps/website/e2e/header-end-align.spec.ts` and `grid-touch-targets.spec.ts`.
 *
 * One grid per column width and set of buttons, each with a start-, a centre-
 * and an end-aligned column. The label is too long for most of the widths, so
 * it fills whatever room the buttons leave it and shows any overlap.
 */
type Row = { id: string; start: string; center: string; end: string };

const ROWS: Row[] = [{ id: "r0", start: "a", center: "b", end: "c" }];
const WIDTHS = [40, 60, 96, 120, 164, 208];
const BUTTONS = ["filter", "menu", "both"] as const;

const columns = (
  widthPx: number,
  buttons: (typeof BUTTONS)[number],
): PretableColumn<Row>[] =>
  (["start", "center", "end"] as const).map((align) => ({
    id: align,
    header: "Quantity of units ordered",
    align,
    widthPx,
    filterable: buttons !== "menu",
  }));

export default function HeaderLabelTargetsFixture() {
  return (
    <main style={{ padding: 8 }}>
      {WIDTHS.flatMap((width) =>
        BUTTONS.map((buttons) => (
          <section
            id={`w${width}-${buttons}`}
            key={`${width}-${buttons}`}
            style={{ marginTop: 16, width: width * 3 + 60 }}
          >
            <PretableSurface<Row>
              ariaLabel={`${width}px, ${buttons}`}
              columns={columns(width, buttons)}
              getRowId={(row) => row.id}
              groupPanel={{ enabled: buttons !== "filter" }}
              rows={ROWS}
              viewportHeight={110}
            />
          </section>
        )),
      )}
    </main>
  );
}
