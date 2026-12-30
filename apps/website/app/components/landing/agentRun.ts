import type { PretableColumn } from "@pretable/react";

/**
 * A scripted agent run over a table of invoices. Every row is a pure function
 * of (invoice, step), so the demo, its still state and its tests share one
 * source.
 */
export interface Invoice extends Record<string, unknown> {
  id: string;
  supplier: string;
  amount: number;
  status: "Queued" | "Reading" | "Matched" | "Needs you";
  note: string;
}

interface Script {
  id: string;
  supplier: string;
  /** What the invoice says. */
  amount: number;
  /** What the agent writes back, when it corrects the amount. */
  corrected?: number;
  status: "Matched" | "Needs you";
  note: string;
}

const SCRIPTS: readonly Script[] = [
  {
    id: "INV-2041",
    supplier: "Cascade Freight",
    amount: 4180,
    status: "Matched",
    note: "Found purchase order 7719. Quantity, price and delivery date all agree.",
  },
  {
    id: "INV-2042",
    supplier: "Alder Paper",
    amount: 1265.5,
    corrected: 1256.5,
    status: "Matched",
    note: "The scan reads 1,265.50. The order and the packing slip both say 1,256.50, so I corrected the amount.",
  },
  {
    id: "INV-2043",
    supplier: "Juniper Labs",
    amount: 9900,
    status: "Needs you",
    note: "No purchase order, and the bank details changed last week. Please call them before you approve this.",
  },
  {
    id: "INV-2044",
    supplier: "Tumalo Catering",
    amount: 612,
    status: "Matched",
    note: "Matches the booking for 14 May.",
  },
  {
    id: "INV-2045",
    supplier: "Redmond Signs",
    amount: 2340,
    status: "Needs you",
    note: "Order 7702 matches the amount. Order 7731 matches the address.",
  },
];

/** Steps between one invoice starting and the next. */
const STAGGER = 18;

const words = SCRIPTS.map(({ note }) => note.split(" "));

/** The step at which every row is finished. */
export const LAST_STEP = Math.max(
  ...words.map((list, index) => index * STAGGER + list.length + 1),
);

/** Playback opens here: one invoice matched and the second well under way. */
export const FIRST_STEP = STAGGER + 10;

export function invoicesAt(step: number): Invoice[] {
  return SCRIPTS.map((script, index) => {
    const age = step - index * STAGGER;
    const noteWords = words[index]!;
    const done = age > noteWords.length;
    return {
      id: script.id,
      supplier: script.supplier,
      amount:
        done && script.corrected !== undefined
          ? script.corrected
          : script.amount,
      status: age <= 0 ? "Queued" : done ? script.status : "Reading",
      note: noteWords.slice(0, Math.max(0, age)).join(" "),
    };
  });
}

/** The same rows with one id written twice, which no grid can key. */
export function withDuplicateId(rows: readonly Invoice[]): Invoice[] {
  return rows.map((row, index) =>
    index === 1
      ? { ...row, id: rows[0]!.id, note: "Overwritten by a bad batch." }
      : row,
  );
}

const DOLLARS = { style: "currency", currency: "USD" } as const;

export const INVOICE_COLUMNS: PretableColumn<Invoice>[] = [
  {
    id: "invoice",
    header: "Invoice",
    value: (row) => row.id,
    widthPx: 100,
  },
  {
    id: "note",
    header: "Agent note",
    value: (row) => row.note,
    flex: 1,
    minWidthPx: 220,
    wrap: true,
  },
  {
    id: "status",
    header: "Status",
    value: (row) => row.status,
    widthPx: 112,
  },
  {
    id: "supplier",
    header: "Supplier",
    value: (row) => row.supplier,
    widthPx: 144,
  },
  {
    id: "amount",
    header: "Amount",
    type: "number",
    value: (row) => row.amount,
    numberFormat: DOLLARS,
    widthPx: 110,
  },
];
