import { prepareRemoteQuery } from "@pretable/core";
import { demoOrders, type DemoOrder } from "./dataset";
import { filterOrders } from "./evaluate";
import {
  hostedCapabilities,
  hostedQuery,
  regions,
} from "../../content/examples/remote-grouped/contract";

// One immutable fixture per deployment. The browser never imports this module.
export const resultToken = "demo-orders@1";
const customers = [
  "Alder Studio",
  "Beacon Labs",
  "Cedar Supply",
  "Delta Works",
  "Ember Foods",
  "Field House",
];
const fixture: readonly DemoOrder[] = [
  ...Array.from({ length: 240 }, (_, index) => {
    const customer = customers[Math.floor(index / 10) % customers.length]!;
    return {
      tenant: "demo",
      id: "ORD-" + (1001 + index),
      region: regions[Math.floor(index / 60)]!,
      customer,
      customerLabel: customer,
      amount: 50 + ((index * 137) % 2300),
    };
  }),
  ...demoOrders.filter((row) => row.tenant !== "demo"),
];
export const base = Object.freeze(
  fixture
    .filter((row) => row.tenant === "demo")
    .map((row) => Object.freeze(row)),
);

// Only ten queries are supported. Rebuild each on the server, and execute
// only the registry entry whose canonical identity matches the submitted query.
export const variants = Object.freeze(
  ["", ...regions].flatMap((region) =>
    (["asc", "desc"] as const).map((direction) => {
      const query = hostedQuery(region, direction);
      const prepared = prepareRemoteQuery(query, hostedCapabilities);
      if (!prepared.ok) throw new Error("Invalid orders registry");
      const rows = Object.freeze(filterOrders(base, query));
      return Object.freeze({
        query,
        queryKey: prepared.queryKey,
        rows,
        rootCount: new Set(rows.map((row) => row.region)).size,
      });
    }),
  ),
);
