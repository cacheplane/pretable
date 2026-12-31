import type { PretableColumn } from "@pretable/react";

import type { Product } from "./data";

export const columns: PretableColumn<Product>[] = [
  { id: "name", header: "Product", flex: 1, minWidthPx: 160 },
  { id: "category", header: "Category", widthPx: 130 },
  { id: "price", header: "Price ($)", widthPx: 100, type: "number" },
];
