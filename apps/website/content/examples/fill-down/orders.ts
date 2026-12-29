import { createColumnHelper, numberFormats } from "@pretable/core";

const column = createColumnHelper<Order>();
const layout = {
  flex: 1,
  sortable: false,
  reorderable: false,
  resizable: false,
  filterable: false,
};

// [!focus:start]
const priority = {
  ...column.accessor("priority", {
    ...layout,
    type: "enum",
    header: "Priority",
    flex: 1.6,
    minWidthPx: 108,
    editable: ({ row }) => !row.locked,
  }),
  options: [{ value: "Low" }, { value: "Normal" }, { value: "High" }],
} as const;
// [!focus:end]

export const columns = [
  column.accessor("id", {
    ...layout,
    type: "text",
    header: "Order",
    minWidthPx: 60,
  }),
  priority,
  column.accessor("date", {
    ...layout,
    type: "date",
    header: "Date",
    dateFormat: { dateStyle: "medium" },
    flex: 1.35,
    minWidthPx: 124,
  }),
  column.accessor("region", { ...layout, type: "text", header: "Region" }),
  column.accessor("amount", {
    ...layout,
    flex: 1.2,
    type: "number",
    header: "Amount",
    minWidthPx: 74,
    numberFormat: numberFormats.money({
      currency: "USD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }),
  }),
] as const;

export const scenarios = {
  "Four cells": "Fill from order 0002, then undo both changes in one step.",
  "16 cells":
    "Scroll to order 0017 in the review to check the last destination.",
  "Locked match":
    "Order 0004 already matches. Try filling with that order locked.",
  "Source changes":
    "Order 0002 changes during the first fill. Review the new priority before confirming again.",
  "Blank source":
    "Order 0002 has no priority. A blank source cannot clear other cells.",
  "All match":
    "All three destinations already match. Close the review without adding an edit.",
};
export type Scenario = keyof typeof scenarios | "Try dragging";

export interface Order {
  id: string;
  priority: string;
  locked: boolean;
  date: string;
  region: string;
  amount: number | null;
}

export function orders(scenario: Scenario): Order[] {
  const dates = ["03-14", "04-12", "05-08", "06-24", "06-30"];
  const length =
    scenario === "Try dragging" ? 18 : scenario === "16 cells" ? 17 : 5;
  return Array.from({ length }, (_, i) => {
    let priority = i % 3 === 1 ? "Low" : "Normal";
    if (i === 1 || i === 3 || (scenario === "All match" && i > 0))
      priority = "High";
    if (scenario === "Blank source" && i === 1) priority = "";
    return {
      id: String(i + 1).padStart(4, "0"),
      priority,
      locked: scenario === "Locked match" && i === 3,
      date: "2026-" + dates[i % dates.length],
      region: "West",
      amount: [100, 20, 20, 20][i % 5] ?? null,
    };
  });
}
