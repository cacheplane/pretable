import { createColumnHelper } from "@pretable/core";

export interface Invoice {
  id: string;
  status: string;
  note: string;
}

const column = createColumnHelper<Invoice>();

export const columns = [
  column.accessor("status", { type: "text", header: "Status" }),
  column.accessor("note", { type: "text", header: "Note", wrap: true }),
] as const;
