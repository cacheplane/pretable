import { createColumnHelper } from "@pretable/core";

import type { EventRow } from "./data";

const column = createColumnHelper<EventRow>();

export const columns = [
  {
    ...column.accessor("timestamp", { type: "text", header: "Time" }),
    widthPx: 190,
  },
  column.accessor("message", {
    type: "text",
    header: "Message",
    flex: 1,
    minWidthPx: 320,
  }),
] as const;
