import type { PretableColumn } from "@pretable/react";

import type { Ticket } from "./data";

export const columns: PretableColumn<Ticket>[] = [
  { id: "subject", header: "Subject", flex: 1, minWidthPx: 200 },
  { id: "assignee", header: "Assignee", widthPx: 120 },
  { id: "priority", header: "Priority", widthPx: 120 },
];
