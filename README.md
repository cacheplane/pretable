# pretable

[![CI](https://github.com/cacheplane/pretable/actions/workflows/ci.yml/badge.svg)](https://github.com/cacheplane/pretable/actions/workflows/ci.yml)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/14015/badge)](https://www.bestpractices.dev/projects/14015)
[![License: MIT](https://img.shields.io/badge/license-MIT-2563eb.svg)](./LICENSE)

pretable is the data grid for agents. It is a React grid for teams rendering
live, high-signal data: a portfolio cockpit where prices tick beside an AI
analyst's streaming commentary, agent transcripts, eval results, support queues,
and other workflows that mix dense numbers with wrapped, variable-height text
where fixed-height rows break down.

It focuses on wrapped text, variable row heights, column virtualization,
streaming-compatible updates, keyboard/selection primitives, and a small public
API that can grow without enterprise-grid ceremony.

## Status

pretable is pre-1.0. The public packages are intentionally narrow while the
engine hardens:

- `@pretable/react`: React components and hooks.
- `@pretable/core`: framework-agnostic grid state primitives.
- `@pretable/ui`: CSS themes, grid skin, tokens, and Tailwind helpers.
- `@pretable/stream-adapter`: streaming helpers for partial and element streams.

These four packages release together under one aligned version.

Packages named `@pretable-internal/*` are repo-local implementation details.
Do not build application code against them.

See the [roadmap](./ROADMAP.md) for current priorities and the financial-grade
product direction.

## Install

```bash
npm install @pretable/react @pretable/ui
```

Peer dependencies: matching React and ReactDOM 18 or 19 releases. React 18.0.0
is the supported floor; React 17 and earlier are unsupported.

Import a theme and the grid skin once in your app entry point:

```css
@import "@pretable/ui/themes/pretable.css";
@import "@pretable/ui/grid.css";
```

`pretable.css` is the house theme and the default. `@pretable/ui/themes/excel.css`
and `@pretable/ui/themes/material.css` are also available, as compatibility skins
for apps that already look like one of those. Tailwind v4 users can import
`@pretable/ui/tailwind.css` for token-backed utility aliases.

See [package compatibility](./docs/compatibility.md) for ESM and CommonJS
examples, legacy-resolver boundaries, runtime API requirements, and supported
public import paths.

## First Grid

```tsx
import {
  Pretable,
  type PretableColumn,
  type PretableRow,
} from "@pretable/react";

const columns: PretableColumn[] = [
  { id: "name", header: "Name", value: (row) => row.name },
  { id: "role", header: "Role", value: (row) => row.role },
  { id: "notes", header: "Notes", value: (row) => row.notes },
];

const rows: PretableRow[] = [
  {
    id: "1",
    name: "Ada",
    role: "Engineer",
    notes: "Investigating a long-running eval with wrapped explanation text.",
  },
  {
    id: "2",
    name: "Grace",
    role: "Operator",
    notes: "Triaging streamed tool-call output across several retries.",
  },
];

export function Queue() {
  return (
    <Pretable
      rows={rows}
      columns={columns}
      getRowId={(row) => String(row.id)}
    />
  );
}
```

For lower-level rendering, selection, keyboard navigation, custom cells, and
measured row heights, use `usePretable` from `@pretable/react`.

## Why pretable

Most grids are strongest when rows are compact, uniform, and human-entered.
AI products often have the opposite shape: long text, unstable row heights,
streaming responses, nested metadata, and high-frequency inspection workflows.

pretable is built around that shape:

- Live numbers and streaming AI narrative coexist in one grid: ticking prices
  beside wrapped, variable-height analyst text, with no content jump while
  scrolling in our benchmark.
- Variable-height rows and wrapped content are first-class.
- Column virtualization is part of the proof surface, not a later add-on.
- Sorting, filtering, focus, copy, and selection live in a framework-neutral
  core before React renders them.
- Streaming adapters are designed to preserve row stability instead of only
  chasing raw update throughput.
- Benchmarks are committed as repo artifacts so claims can be inspected.

## Evidence

Benchmark results are committed in `status/milestones/`, so they resolve in every
checkout. The most recent run with all four grids is from August 2026: 3,000 rows
and 40 columns with three columns of wrapped text, in Chromium on one 10-core
machine, with pretable 0.10.0, AG Grid Community 36.1.0, MUI X Data Grid 9.11.0
and TanStack Table 9.1.2.

- [`2026-08-16-s2-comparative-pinned.json`](./status/milestones/2026-08-16-s2-comparative-pinned.json):
  scrolling.
- [`2026-08-16-s2-mount-and-interaction.json`](./status/milestones/2026-08-16-s2-mount-and-interaction.json):
  first render, sorting and filtering.

Where pretable led:

- It had the lowest and steadiest scroll frame time, 16.7 ms at the 95th
  percentile in all 14 runs. TanStack Table matched that in 5 of its 14 runs.
- Its content did not jump while scrolling. TanStack's jumped 592 px.

Where it was level or behind:

- TanStack Table sorted and filtered in about half the time, and rendered first.
  MUI X was level with pretable or slightly ahead on sorting and filtering.
- pretable's row heights were off by 4 px at the 95th percentile. TanStack's were
  exact, and MUI X's were off by 1.1 px.
- Streaming updates ran level with AG Grid Community 33 in
  [May 2026](./status/milestones/2026-05-09-b2-s5-s7-cross-validation.hypotheses.json).
  Both held 9.2 ms frames at the 95th percentile. AG Grid had no frames over
  budget, and pretable had one in a typical run.

The scroll comparison with MUI X is not like for like. Its Community package shows
at most 100 rows to a page, so it scrolled 100 rows where the others scrolled
3,000, and it has no pinned columns.

The same tables, with the method and the older runs, are at
[pretable.ai/bench](https://pretable.ai/bench).

### Reading comparative evidence

A number measured against a competitor is a claim about a _version_ of that
competitor, so every artifact that names one carries an `adapterVersions` block
recording the resolved version of each package it measured through. The harness
writes it from the installed manifests; it is never typed by hand.

When a comparator moves on and a committed number has not been re-measured, the
artifact says so in `adapterVersions.superseded`. The numbers still stand for
the versions named in the same block. Every comparative file measured before
2026-08-11 is currently marked this way: they were taken against
`ag-grid-community` 33.3.2 and `@mui/x-data-grid` 7.29.13, and the tree has
since moved four and two majors past those. The August 2026 comparative files
are marked too: they were taken against `ag-grid-community` 36.1.0, one major
behind the tree. `pnpm test` fails if a committed comparative number disagrees
with the installed comparator and is not marked.

## Repository Layout

```text
ROADMAP.md                 Current product priorities and sequencing
apps/bench                 Benchmark lab and browser test target
apps/website               Documentation and marketing site
packages/core              Public framework-agnostic grid primitives
packages/react             Public React adapter
packages/ui                Public CSS themes and grid skin
packages/stream-adapter    Public streaming adapter package
packages/*-core            Internal text, layout, and grid engines
packages/renderer-dom      Internal DOM renderer planning layer
packages/scenario-data     Internal benchmark/demo datasets
packages/bench-runner      Internal benchmark artifact utilities
docs/                      Design notes, research, and implementation plans
status/milestones          Committed benchmark evidence
```

## Development

Use Node.js 24.19.0 and pnpm 10+.

```bash
pnpm install
pnpm --filter @pretable/app-website dev
pnpm dev:bench
```

Run validation from the repository root:

```bash
pnpm lint
pnpm test
pnpm typecheck
pnpm build
pnpm api:check
pnpm lint:packaging
```

Heavy workspace commands should run sequentially in one checkout. They build
shared packages and can contend with each other when launched in parallel.

## Documentation

- Product site and docs: [pretable.ai](https://pretable.ai)
- Getting started: [pretable.ai/docs/getting-started](https://pretable.ai/docs/getting-started)
- Grid API reference: [pretable.ai/docs/grid/api-reference](https://pretable.ai/docs/grid/api-reference)
- Number formatting: [locale-aware decimal, money, and accounting](https://pretable.ai/docs/grid/number-formatting) across cells, aggregates, and clipboard.
- Date formatting: [strict calendar dates with locale-aware display](https://pretable.ai/docs/grid/date-formatting) across cells, aggregates, copy, and CSV.
- [Remote datasets](https://pretable.ai/docs/server-data/remote) and [interactive grouped orders](https://pretable.ai/docs/server-data/remote-grouped) cover read-only browsing and full-result CSV export.
- Streaming docs: [pretable.ai/docs/streaming](https://pretable.ai/docs/streaming)

## Contributing

Public contributions are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md)
for setup, validation, issue, pull request, changeset, and CLA/DCO policy.

Please follow the [Code of Conduct](./CODE_OF_CONDUCT.md). For security issues,
do not open a public issue; follow [SECURITY.md](./SECURITY.md).

## License

MIT. See [LICENSE](./LICENSE).
