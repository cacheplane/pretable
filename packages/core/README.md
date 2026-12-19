# @pretable/core

The framework-independent indexed row model and UI-state grid for [pretable](https://pretable.dev/).

## When to reach for this

Most users want **[`@pretable/react`](../react)** instead. It bundles `@pretable/core` with a React surface that handles rendering, layout, and keyboard interaction.

`@pretable/core` is for users building their own renderer, or for producers that need explicit row-model ownership. `createLocalRowModel` owns rows and query state. `createGrid` optionally layers focus, selection, editing, viewport, and visual column state over that model.

## Install

```sh
npm install @pretable/core
# or pnpm add @pretable/core, yarn add @pretable/core
```

## Minimal example

```ts
import {
  createColumnHelper,
  createGrid,
  createLocalRowModel,
} from "@pretable/core";

type Person = { id: string; name: string; age: number };
const column = createColumnHelper<Person>();
const columns = [
  column.accessor("name", { type: "text", header: "Name" }),
  column.accessor("age", { type: "number", header: "Age" }),
] as const;

const rowModel = createLocalRowModel({
  columns,
  rows: [
    { id: "1", name: "Ada", age: 36 },
    { id: "2", name: "Grace", age: 85 },
  ],
});

rowModel.subscribe(() => {
  const snapshot = rowModel.getState().snapshot;
  console.log(snapshot.range(0, Math.min(snapshot.visibleRowCount, 100)));
});

const grid = createGrid({ rowModel, columns });
grid.setFocus({ ref: { kind: "data", rowId: "1" }, columnId: "name" });

rowModel.applyTransaction({
  update: [{ id: "1", changes: { age: 37 } }],
});
```

## Local pivots and drill-through

Use one local model containing the complete, already authorized population.
The report groups matching rows by two distinct field IDs in first matching
source order. It follows committed filters, including records in collapsed
groups. Sorting, selection and viewport position do not limit the report.

```ts
// Given an orders model and a host-owned PretablePivotScope
const session = model.createPivot?.(scope);
if (session) {
  try {
    const request = session.build({
      rows: "region",
      columns: "quarter",
      measure: { kind: "avg", field: "amount" },
    });
    const report = await request.finished;
    if (report.status === "ready" && report.valid) {
      const row = report.rows[0];
      if (row) {
        const total = report.lookup(row.key, null);
        console.log(total?.value, total?.matchCount, total?.contributorCount);
        const page = await report.details(row.key, null, 50).finished;
        if (page.status === "ready" && page.valid) {
          console.log(page.records.map((record) => record.reason));
          page.close();
        }
      }
    }
  } finally {
    session.dispose();
  }
}
```

- **Scope.** Implement `getSnapshot()` and `subscribe(listener)` returning an
  unsubscribe function. Return the same immutable snapshot with `sourceId`,
  a nonnegative integer `generation`, `coverage: "complete"`, `canInspect: true`,
  `pivotFields` for axes and measures, and at least one approved entry in
  `detailFields`. Set `includeRowIds: true` only to authorize source IDs.
  On source, schema, coverage or access changes, increment the generation,
  publish synchronously and clear your cached data. Restrict source access
  before creating the model. This scope covers only pivot operations.
- **Measures.** Use `{ kind: "count" }` to count matches or specify a numeric
  field for `sum`, `avg`, `min` or `max`. Missing values, non-numbers and NaN
  do not contribute to numeric results. Every margin aggregates records
  directly. Use deterministic scalar accessors and commit data changes.
- **Lifetime.** One session per model. A replacement disposes the previous
  session. Build and detail requests have `cancel()` and `finished`. Handle
  `cancelled`, `stale`, `unavailable` and `error` using the result's `reason`.
  Check `valid` before reusing a report or page after a revision or permission
  change. Pass a typed axis entry's `key` to `lookup` or `details`, and `null`
  for each total dimension. Only one page is live. Optional `next()` and
  `previous()` start a new request and retire the old page.
- **Limits.** Up to 100 generated columns plus the total, 50,000 populated
  intersections, 32 MiB estimated storage across current and pending work,
  4,096 decimal digits per bigint key or detail value, and 100 records per
  page. Narrow the filter or reduce field cardinality on capacity errors.
  Partial or remote data, nested axes, concurrent measures, custom aggregators,
  pivot edits, saved reports and pivot exports are excluded.

React hosts can pass `pivot={{ scope, config, messages }}` to `Pretable` or
`PretableSurface` instead of opening a headless session. Messages are optional.
Omit `config` to start in Pivot settings, or supply it when using your own
controls. See the [orders example](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through).

## Full public surface

See **[`core.api.md`](./core.api.md)** for every exported type, interface, and function with their full signatures. The file is generated by [API Extractor](https://api-extractor.com/) and committed to the repo; CI fails if it drifts.

## License

MIT — see [LICENSE](../../LICENSE).
