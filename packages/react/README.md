# @pretable/react

The React surface for [pretable](https://pretable.dev/). Ships three components and one hook on top of `@pretable/core`'s headless engine.

## When to reach for what

- **`<Pretable>`** — drop-in. Pass `columns` and `rows` and you're done. Best for quick wins.
- **`<PretableSurface>`** — controlled. Pass `state` to drive sort, filter, selection, focus, or column layout from the outside. Best for production apps.
- **`usePretable`** — the hook. Returns `{ grid, snapshot, renderSnapshot, telemetry }` for custom rendering. Best when you need more control than `<PretableSurface>` provides — e.g., a non-default DOM layout or a different framework.

`<LabeledGridSurface>` is a special-purpose surface tagged `@beta` — it works, but expect shape changes pre-1.0.

## Install

```sh
npm install @pretable/react @pretable/core @pretable/ui
# or pnpm add … / yarn add …
```

Requires matching React and ReactDOM 18 or 19 releases as peer dependencies.
React 18.0.0 is the supported floor; React 17 and earlier are unsupported.

`@pretable/ui` ships the CSS theme; import the stylesheet once at the root of your app.

See [package compatibility](../../docs/compatibility.md) for ESM and CommonJS
usage, legacy-resolver boundaries, runtime API requirements, and supported
public import paths.

## Minimal example

```tsx
import { Pretable } from "@pretable/react";
import "@pretable/ui/grid.css";

function App() {
  return (
    <Pretable
      columns={[
        { id: "name", header: "Name" },
        { id: "age", header: "Age", sortable: true },
      ]}
      rows={[
        { id: "1", name: "Ada", age: 36 },
        { id: "2", name: "Grace", age: 85 },
      ]}
    />
  );
}
```

## Local undo and redo

Run `pnpm --filter @pretable/app-bench dev` in the repository and open
`/?history=model` or `/?history=rows` on the printed URL. The
[working examples](../../apps/bench/src/history-example.tsx) trim input,
reject invalid cities, veto a whole batch, and simulate an external update.
Try pasting two rows, changing the last city externally, then pressing Undo.

Both `Pretable` and `PretableSurface` accept either local ownership mode.
Keep one controller for the dataset lifetime and share it across surfaces.
With no `history` prop, existing callbacks and editing behavior stay in place.
Manual windows, remote processing and irreversible side effects are outside
local history.

### Explicit model

Create the model and its controller together. Dispose both in the owner
component. `useDisposeOnUnmount` handles the StrictMode remount.

```tsx
import { useState } from "react";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  useDisposeOnUnmount,
} from "@pretable/react";

type Person = { id: number; name: string };
const initial: Person[] = [{ id: 1, name: "Ada" }];
const columns = [
  createColumnHelper<Person>().accessor("name", {
    type: "text",
    editable: true,
  }),
] as const;

function ModelGrid() {
  const [{ model, history }] = useState(() => {
    const model = createLocalRowModel({ rows: initial, columns });
    const history = createModelHistory(model, {
      owner: "people-v1",
      policy: "allow-all",
    });
    return { model, history };
  });
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  return (
    <PretableSurface
      ariaLabel="People"
      viewportHeight={240}
      model={model}
      history={history}
    />
  );
}
```

The model handles every direction. An existing `beforeRowChange` or `onPaste`
veto applies only to original gestures. Supply a direction-aware
`policy: { generation, authorize }` when using a pre-write veto. Reserve
`"allow-all"` for unrestricted data.

### Application-owned rows

Reuse the imports, rows and columns above. Keep all authoritative records,
including those hidden by a filter. Return the same immutable records from
`getRow` that you pass to React. The grid rejects an edit or paste if the
displayed record has already been replaced. A custom `getVersion` can also
detect changes during asynchronous validation. Verify every row before swapping any, then publish to React
only after synchronous confirmation succeeds.

```tsx
function RowsGrid() {
  const [rows, setRows] = useState(initial);
  const [history] = useState(() => {
    const records = new Map(initial.map((row) => [row.id, row]));
    return createRowsHistory<Person, number>({
      owner: "people-v1",
      policy: "allow-all",
      getRowId: (row) => row.id,
      getRow: (id) => records.get(id),
      compareAndSwap({ rows }) {
        if (
          rows.some(
            ({ rowId, previousRow }) => records.get(rowId) !== previousRow,
          )
        )
          return false;
        for (const { rowId, row } of rows) records.set(rowId, row);
        return true;
      },
      write(_proposal, confirm) {
        if (confirm()) setRows([...records.values()]);
      },
    });
  });
  useDisposeOnUnmount(history);
  return (
    <Pretable
      ariaLabel="People"
      columns={columns}
      rows={rows}
      history={history}
    />
  );
}
```

The application writer replaces legacy write callbacks. Keep `write` and
`compareAndSwap` synchronous. Use `normalize` for forward-only changes and
`policy.authorize` for asynchronous checks on every direction. Recheck any
custom version tokens and policy generation inside the swap. A React state
enqueue alone cannot confirm a write.

Report same-owner external updates with `history.externalChange([{ rowId, key }])`.
An overlapping change invalidates redo. Call `history.barrier()` before removing
or reusing an ID, changing schema or replacing records with unknown changes.
Replace and dispose the owner on dataset or authorization changes.

### Controls and recovery

Use Cmd/Ctrl+Z to undo and Cmd/Ctrl+Shift+Z or Ctrl+Y to redo in a focused grid.
Text editors keep native undo. Customize the buttons and polite announcements
with `messages.historyAction`, `historyAnnouncement` and `historyClearLabel`.
A paste records all accepted cells in a single command and reports skipped
cells separately. If a touched field changed, the whole replay is refused.
Correct the conflict and retry or clear the history. Filters and selection
stay in the current view.

See the [core contract](../core/README.md#local-undo-and-redo) for supported
scalar fields, custom controls and the 100-command, 8 MiB combined limit.
A request can be refused before writing if it exceeds 1 MiB of preparation
or 10,000 addressed cells.

## Full public surface

See **[`react.api.md`](./react.api.md)** for every exported component, hook, type, and function with their full signatures. The file is generated by [API Extractor](https://api-extractor.com/) and committed to the repo; CI fails if it drifts.

## License

MIT — see [LICENSE](../../LICENSE).
