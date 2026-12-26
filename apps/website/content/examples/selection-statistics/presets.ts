import type {
  PretableCellRangeFor,
  PretableSelectionFor,
} from "@pretable/react";
import type { columns } from "./orders";

export type Selection = PretableSelectionFor<typeof columns>;
type Range = PretableCellRangeFor<typeof columns>;

function range(
  column: "id" | "amount",
  startRowId: string,
  endRowId: string,
): Range {
  return { startRowId, endRowId, startColumnId: column, endColumnId: column };
}

function select(...ranges: Range[]): Selection {
  const last = ranges.at(-1);
  return {
    ranges,
    anchor: last
      ? { rowId: last.startRowId, columnId: last.startColumnId }
      : null,
  };
}

const amounts = range("amount", "0001", "0005");
const ids = range("id", "0001", "0005");

export const presets = [
  { label: "Five amounts", selection: select(amounts) },
  {
    label: "Three $20 orders",
    selection: select(range("amount", "0002", "0004")),
  },
  {
    label: "Overlapping ranges",
    selection: select(
      range("amount", "0001", "0003"),
      range("amount", "0003", "0004"),
    ),
  },
  {
    label: "Separate ranges",
    selection: select(
      range("amount", "0001", "0001"),
      range("amount", "0004", "0004"),
    ),
  },
  { label: "Mixed columns", selection: select(ids, amounts) },
  { label: "Zero instead of blank", selection: select(amounts), zero: true },
  { label: "Text IDs", selection: select(ids) },
  { label: "Restricted access", selection: select(amounts), restricted: true },
  { label: "No selection", selection: select() },
];
