import type { PretableColumn } from "@pretable/react";

import type { Metric } from "./data";

export const columns: PretableColumn<Metric>[] = [
  { id: "name", header: "Metric", flex: 1, minWidthPx: 150 },
  { id: "value", header: "Value", widthPx: 90 },
];
