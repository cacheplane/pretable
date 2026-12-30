import type { PretableColumn } from "@pretable/react";

import type { Ticket } from "./data";

/** Key and Status are fixed. Summary and Owner split what is left 2:1. */
export const columns: PretableColumn<Ticket>[] = [
  { id: "key", header: "Key", widthPx: 104 },
  { id: "status", header: "Status", widthPx: 104 },
  // [!focus:start]
  { id: "summary", header: "Summary", flex: 2, minWidthPx: 160, wrap: true },
  { id: "owner", header: "Owner", flex: 1, minWidthPx: 110 },
  // [!focus:end]
];
