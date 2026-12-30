import { createColumnHelper } from "@pretable/core";

export interface ChatRow {
  id: string;
  role: "user" | "assistant";
  content: string;
  tokens: number;
  latencyMs: number;
}

const column = createColumnHelper<ChatRow>();

export const columns = [
  column.accessor("role", { type: "enum", header: "Role" }),
  column.accessor("content", {
    type: "text",
    header: "Content",
    flex: 1,
    minWidthPx: 260,
    wrap: true,
  }),
  column.accessor("tokens", { type: "number", header: "Tokens", widthPx: 90 }),
  column.accessor("latencyMs", {
    type: "number",
    header: "Latency",
    widthPx: 100,
  }),
] as const;
