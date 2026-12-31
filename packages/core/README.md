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

## Preparing a large local dataset

Use `prepareLocalRowModel` when a large initial build would block interaction.
It accepts the same model options as `createLocalRowModel` and resolves once,
with a ready model at revision zero. Your app can show a loading state or
keep the previous grid visible while the new model is being prepared.

```ts
import { prepareLocalRowModel } from "@pretable/core";

const controller = new AbortController();
const pending = prepareLocalRowModel(
  { rows, columns },
  {
    signal: controller.signal,
    onPhaseChange: (phase) => console.log(phase),
  },
);

// A Cancel button or cleanup handler can call controller.abort().
try {
  const model = await pending;
  if (controller.signal.aborted) model.dispose();
  else showGrid(model);
} catch (error) {
  if (!controller.signal.aborted || error !== controller.signal.reason)
    throw error;
}
```

In React, start preparation in an effect or event handler. Pass the resolved
model to the `model` prop of `PretableSurface`. Abort a pending request when its
inputs change or the owner unmounts. Dispose of the old model when the grid
stops using it. Aborting after completion has no effect on the model.

Preparation reports `validating`, `evaluating`, `indexing` and `finalizing`
in order. Keep the input array, rows and configuration stable until the
promise settles. As with synchronous initialization, development builds can
freeze rows during validation. A failed accessor or phase callback rejects the
promise. Cancellation rejects with the signal's reason and discards partial work.

Work runs in short tasks on the calling thread. Individual callbacks and
garbage collection can still delay a frame. Yielding can increase total load
time. The synchronous constructor, the React `rows` prop and later `setRows`
calls retain their existing behavior.

## Remote datasets

Use `createRemoteModel(provider, options)` for read-only server groups with
exact child counts and versioned range access. A headless renderer calls
`setQuery`, subscribes to changes, and requests visible positions with
`demandViewport`. Read the current state with `getSnapshot()` and inspect
individual slots with `getSlot(index)`. Drive `checkExpiry()` even while
idle, unsubscribe and call `dispose()` when finished.

The [provider guide](https://pretable.ai/docs/server-data/remote) covers
version consistency, cache limits and authorization. The
[hosted orders grid](https://pretable.ai/docs/server-data/remote-grouped)
shows the React surface using an application-owned model.

## Local undo and redo

Bind one controller to one local dataset. Give every surface for that dataset
the **same controller**. The model owns the strict batch writer. Call
`applyTransaction` for external updates that should stay outside history.
To record a headless edit against the model above, submit the accepted fields
through the controller.

```ts
import { createModelHistory } from "@pretable/core";

const history = createModelHistory(rowModel, {
  owner: "people-v1",
  policy: "allow-all",
});

async function rename(name: string) {
  const edit = history.begin("edit");
  if (!edit || !edit.capture("1")) return;
  // Capture the authoritative version before awaiting any validation.
  if (!name.trim()) return edit.cancel("refused");
  return edit.submit([{ rowId: "1", columnId: "name", changes: { name } }]);
}
```

For a paste, begin once and call `lease.preflight(height, width)` on the
clipped rectangle before mapping targets. Reserve staging costs with
`lease.reserve(bytes, ...scalars)`, capture each row, and submit all accepted
cells in row-major order with `{ rejected, clipped }`. Stop on a false return.
Cancel an abandoned lease. The [React grids](../react/README.md#local-undo-and-redo)
handle this work for you and also support application-owned rows.

### What gets recorded

- One effective edit or paste creates one command. A setter may touch several
  fields. Only confirmed field transitions are stored. Overlapping writes keep
  the first before state and the final after state. Replay preserves unrelated
  updates and leaves view state alone, even when targets are hidden.
- Use immutable ordinary or null-prototype records with stable string or number
  IDs. Touched keys must be enumerable string data properties. Values can be
  strings, numbers, bigints, booleans, null or undefined. Presence is separate
  from value, so undo can remove a newly added key. Equality uses `Object.is`.
  Accessors, non-scalar changes and identity changes are refused.
- `normalize` can asynchronously adjust forward after states on the same fields
  in order or return false. Undo and redo use the confirmed values. For a
  protected dataset supply `policy: { generation, authorize }`. Check the entire
  proposed transition, including deletions, in every direction. Change the
  generation when permissions change. A changed target version or generation
  invalidates pending approval.
- Both stacks together hold at most 100 commands and an estimated 8 MiB.
  A single pending request has a 1 MiB reservation and a hard limit of 10,000
  addressed cells including rejections. Payloads may reach the byte limit sooner.
  These are deterministic accounting limits. The input matrix, source store and
  normal model transaction draft have separate memory costs.

### Recovery and lifetime

Observe `history.subscribe` and `history.getSnapshot()` for availability,
counts, next labels, pending direction, refusals and memory estimates. Await
`history.undo()` or `history.redo()` and check `status`. Only one request can
run at once. Use `cancelPending()` before synchronous commit. A refused or
unchanged edit preserves redo. A new effective edit clears redo and can evict
old commands. A conflict leaves the entire batch and both stacks untouched.
Correct the conflicting field and retry or explicitly `clear()` history.

Model removals and `setRows` invalidate history. Signal an identity or schema
break with `barrier()` before IDs or keys can be reused. Dispose the controller
and create a new owner generation when replacing the dataset or authorization
scope. History cannot reverse network writes or other external side effects.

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
