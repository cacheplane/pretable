import { createColumnHelper } from "@pretable/core";
import {
  PretableBadge,
  PretableDelta,
  PretableEntity,
  type PretableBadgeTone,
  type PretableColumn,
} from "@pretable/react";

import {
  fmtCompactUsd,
  fmtPct,
  fmtPrice,
  fmtSignedThousands,
  fmtSignedUsd,
} from "./format";
import { parseQty, sanityCheckQty, breachesGuardrail } from "./qty-edit";
import { computeNav } from "./positions-math";
import { QtyEditor } from "./QtyEditor";
import type { PositionFlag, PositionRow } from "./types";
import styles from "./cells.module.css";

/** What each analyst flag means in the shared semantic ramp. */
const FLAG_TONE: Record<PositionFlag, PretableBadgeTone> = {
  trim: "warning",
  watch: "warning",
  risk: "negative",
  hold: "positive",
};

/** The price, flashing in the direction it last moved. */
function LastPrice({ row }: { row: PositionRow }) {
  const dirClass =
    row.lastDir === "up"
      ? styles.flashUp
      : row.lastDir === "down"
        ? styles.flashDown
        : "";
  return (
    <span className={styles.num}>
      <span key={row.tickSeq ?? 0} className={`${styles.flash} ${dirClass}`}>
        {fmtPrice(row.last)}
      </span>
    </span>
  );
}

function DayPnl({
  row,
  format = fmtSignedUsd,
}: {
  row: PositionRow;
  format?: (value: number) => string;
}) {
  return (
    <span className={styles.pnl}>
      <PretableDelta value={row.dayPnl}>{format(row.dayPnl)}</PretableDelta>
      <span className={styles.subline}>{fmtPct(row.dayPnlPct)}</span>
    </span>
  );
}

function AnalystNote({ row }: { row: PositionRow }) {
  return (
    <span className={styles.analyst}>
      {/* A space and not a margin, so a flag that wraps starts at the edge. */}
      {row.analyst}{" "}
      {row.analyst.length > 0 && (
        <PretableBadge tone={FLAG_TONE[row.flag]}>{row.flag}</PretableBadge>
      )}
    </span>
  );
}

const COMPLIANCE_DELAY_MS = 400;
const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface PositionColumnsDeps {
  /** Live accessor to current rows, for NAV-aware guardrail validation. */
  getRows: () => readonly PositionRow[];
}

const column = createColumnHelper<PositionRow>();

export function makePositionColumns(deps: PositionColumnsDeps) {
  return [
    column.accessor("symbol", (row) => `${row.symbol} ${row.name}`, {
      header: "Symbol",
      widthPx: 140,
      pinned: "left",
      type: "text",
      render: ({ row }) => (
        <PretableEntity primary={row.symbol} secondary={row.name} />
      ),
    }),
    column.accessor("sector", {
      header: "Sector",
      // Keeps the label's middle clear of the menu button, so a drag can start.
      widthPx: 110,
      type: "enum",
    }),
    column.accessor("qty", {
      header: "Qty",
      widthPx: 92,
      aggregate: "sum",
      setValue: ({ row, value }) => ({
        qty: value,
        mktValue: Math.round(value * row.last),
      }),
      type: "number",
      format: ({ value }) => value.toLocaleString("en-US"),
      formatAggregate: ({ value }) =>
        value === null ? "" : value.toLocaleString("en-US"),
      editable: true,
      parseEditValue: (raw) => parseQty(raw),
      validate: async (value, input) => {
        const sanity = sanityCheckQty(value, input.row.qty);
        if (sanity !== true) return sanity;
        await sleep(COMPLIANCE_DELAY_MS);
        const rows = deps.getRows();
        const newMktValue = value * input.row.last;
        const otherMktValue = computeNav(rows) - input.row.mktValue;
        if (breachesGuardrail({ newMktValue, otherMktValue })) {
          return "Rejected: breaches 7% single-name guardrail";
        }
        return true;
      },
      renderEditor: (input) => <QtyEditor input={input} />,
    }),
    column.accessor("last", {
      header: "Last",
      widthPx: 92,
      type: "number",
      render: ({ row }) => <LastPrice row={row} />,
    }),
    column.accessor("mktValue", {
      header: "Mkt Val",
      widthPx: 112,
      type: "number",
      aggregate: "sum",
      format: ({ value }) => fmtCompactUsd(value),
      formatAggregate: ({ value }) =>
        value === null ? "" : fmtCompactUsd(value),
    }),
    column.accessor("dayPnl", {
      header: "Day P&L",
      widthPx: 118,
      type: "number",
      aggregate: "sum",
      formatAggregate: ({ value }) =>
        value === null ? "" : fmtSignedUsd(value),
      render: ({ row }) => <DayPnl row={row} />,
    }),
    column.accessor("weight", {
      header: "Wt",
      // Room for the sort arrow this column opens with, and both buttons.
      widthPx: 100,
      type: "number",
      format: ({ value }) => `${value.toFixed(1)}%`,
    }),
    {
      ...column.accessor("analyst", {
        header: "AI Analyst",
        // No widthPx: the renderer ignores flex when widthPx is set; the old width lives on as the floor.
        flex: 1,
        minWidthPx: 284,
        wrap: true,
        type: "text",
        render: ({ row }) => <AnalystNote row={row} />,
      }),
      sortable: false,
    },
  ] as const;
}

/** Below 1200px the headers have no controls, so pressing one only sorts. */
const PLAIN = {
  filterable: false,
  reorderable: false,
  resizable: false,
} as const;

/**
 * What fits a phone, and still tells the story: which position, how its day is
 * going, and the agent's note as it arrives.
 */
export function makePhoneColumns(): PretableColumn<PositionRow>[] {
  return [
    {
      ...PLAIN,
      id: "symbol",
      header: "Symbol",
      widthPx: 64,
      type: "text",
      value: (row) => row.symbol,
      render: ({ row }) => <PretableEntity primary={row.symbol} />,
    },
    {
      ...PLAIN,
      id: "dayPnl",
      header: "Day P&L",
      widthPx: 84,
      type: "number",
      value: (row) => row.dayPnl,
      render: ({ row }) => <DayPnl format={fmtSignedThousands} row={row} />,
    },
    {
      ...PLAIN,
      id: "analyst",
      header: "AI Analyst",
      // What 320px leaves for it.
      flex: 1,
      minWidthPx: 122,
      wrap: true,
      sortable: false,
      type: "text",
      value: (row) => row.analyst,
      render: ({ row }) => <AnalystNote row={row} />,
    },
  ];
}

/**
 * From 768px up to where the whole book fits. The note keeps enough width to
 * read and still wraps. `roomy` adds Sector and Mkt Val, from 1024px.
 */
export function makeTabletColumns({
  roomy,
}: {
  roomy: boolean;
}): PretableColumn<PositionRow>[] {
  return [
    {
      ...PLAIN,
      id: "symbol",
      header: "Symbol",
      widthPx: 140,
      type: "text",
      value: (row) => row.symbol,
      render: ({ row }) => (
        <PretableEntity primary={row.symbol} secondary={row.name} />
      ),
    },
    ...(roomy
      ? [
          {
            ...PLAIN,
            id: "sector",
            header: "Sector",
            widthPx: 116,
            type: "text",
            value: (row: PositionRow) => row.sector,
          } satisfies PretableColumn<PositionRow>,
        ]
      : []),
    {
      ...PLAIN,
      id: "last",
      header: "Last",
      widthPx: 92,
      type: "number",
      value: (row) => row.last,
      render: ({ row }) => <LastPrice row={row} />,
    },
    ...(roomy
      ? [
          {
            ...PLAIN,
            id: "mktValue",
            header: "Mkt Val",
            widthPx: 100,
            type: "number",
            value: (row: PositionRow) => row.mktValue,
            render: ({ row }: { row: PositionRow }) =>
              fmtCompactUsd(row.mktValue),
          } satisfies PretableColumn<PositionRow>,
        ]
      : []),
    {
      ...PLAIN,
      id: "dayPnl",
      header: "Day P&L",
      widthPx: 118,
      type: "number",
      value: (row) => row.dayPnl,
      render: ({ row }) => <DayPnl row={row} />,
    },
    {
      ...PLAIN,
      id: "analyst",
      header: "AI Analyst",
      flex: 1,
      // What 768px leaves for it, less room for a scrollbar.
      minWidthPx: 320,
      wrap: true,
      sortable: false,
      type: "text",
      value: (row) => row.analyst,
      render: ({ row }) => <AnalystNote row={row} />,
    },
  ];
}
