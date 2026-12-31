"use client";

import { PretableSurface, type PretableColumn } from "@pretable/react";

/**
 * Fixture for the label and hit-area matrix in
 * `apps/website/e2e/header-end-align.spec.ts`, `grid-touch-targets.spec.ts` and
 * `header-fit.spec.ts`.
 *
 * One grid per column width and set of buttons, each with a start-, a centre-
 * and an end-aligned column. The label is too long for most of the widths, so
 * it fills whatever room the buttons leave it and shows any overlap. The last
 * column draws no rule, so one more grid ends in each of the other alignments.
 */
type Row = { id: string; start: string; center: string; end: string };

const ROWS: Row[] = [{ id: "r0", start: "a", center: "b", end: "c" }];
const WIDTHS = [40, 60, 96, 120, 164, 208];
const BUTTONS = ["filter", "menu", "both"] as const;

const ALIGNS = ["start", "center", "end"] as const;
const LAST = {
  start: ["end", "center", "start"],
  center: ["start", "end", "center"],
} as const;

const columns = (
  widthPx: number,
  buttons: (typeof BUTTONS)[number],
  order: readonly (typeof ALIGNS)[number][] = ALIGNS,
): PretableColumn<Row>[] =>
  order.map((align) => ({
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
      {(["start", "center"] as const).map((last) => (
        <section
          id={`last-${last}`}
          key={last}
          style={{ marginTop: 16, width: 420 }}
        >
          <PretableSurface<Row>
            ariaLabel={`${last}-aligned last column`}
            columns={columns(120, "both", LAST[last])}
            getRowId={(row) => row.id}
            groupPanel={{ enabled: true }}
            rows={ROWS}
            viewportHeight={110}
          />
        </section>
      ))}
    </main>
  );
}
