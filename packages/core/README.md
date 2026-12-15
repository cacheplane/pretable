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

## Full public surface

See **[`core.api.md`](./core.api.md)** for every exported type, interface, and function with their full signatures. The file is generated by [API Extractor](https://api-extractor.com/) and committed to the repo; CI fails if it drifts.

## License

MIT — see [LICENSE](../../LICENSE).
