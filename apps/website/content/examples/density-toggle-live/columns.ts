import type { PretableColumn } from "@pretable/react";

import type { LogLine } from "./data";

export const columns: PretableColumn<LogLine>[] = [
  { id: "time", header: "Time", widthPx: 90 },
  { id: "service", header: "Service", widthPx: 110 },
  { id: "message", header: "Message", flex: 1, minWidthPx: 220 },
];
