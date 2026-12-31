# Feature check for pretable.ai/compare

Checked 30 December 2026. This is the source record for the feature table in
`apps/website/app/compare/page.tsx`. It does not cover benchmark numbers, which
have their own files in `status/milestones/`.

## Versions

Latest stable on the npm registry, matched to each project's GitHub releases.

| Package                 | Version | Published        | License |
| ----------------------- | ------- | ---------------- | ------- |
| `ag-grid-community`     | 37.0.0  | 9 December 2026  | MIT     |
| `@mui/x-data-grid`      | 9.20.0  | 18 December 2026 | MIT     |
| `@tanstack/react-table` | 9.3.8   | 25 December 2026 | MIT     |

The repository's bench installs AG Grid 37.0.0 and completes S1, S2, S5 and S7 on
it at smoke scale, but no published number was measured on 37. The August 2026 numbers are from
AG Grid 36.1.0 and the May 2026 numbers from 33.3.2.

## Claims about the other grids

| Row                          | Grid           | Verdict                                                                                                                                                    | Source                                                                                |
| ---------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| What you get                 | AG Grid        | Correct                                                                                                                                                    | [Community vs. Enterprise][ag-editions]                                               |
| What you get                 | MUI X          | Correct                                                                                                                                                    | [Overview][mui-overview]                                                              |
| What you get                 | TanStack       | Correct. Headless, with no markup or styles                                                                                                                | [Overview][ts-overview]                                                               |
| Sorting and filtering        | AG Grid        | Correct. See the note below                                                                                                                                | [Row Sorting][ag-sorting], [Column Filters][ag-filters]                               |
| Sorting and filtering        | MUI X          | Correct. One sort and one filter at a time; more need Pro                                                                                                  | [Sorting][mui-sorting], [Filtering][mui-filtering]                                    |
| Sorting and filtering        | TanStack       | Correct                                                                                                                                                    | [Sorting][ts-sorting], [Column filtering][ts-filtering]                               |
| Wrapped text                 | AG Grid        | Correct. `wrapText` and `autoHeight`; heights are set as rows render                                                                                       | [Row Height][ag-height]                                                               |
| Wrapped text                 | MUI X          | Made specific. `getRowHeight` returns `"auto"`; an estimate stands until the row renders                                                                   | [Row height][mui-height]                                                              |
| Wrapped text                 | TanStack       | Correct. `measureElement` in TanStack Virtual                                                                                                              | [Virtualizer][ts-virtualizer]                                                         |
| Drawing only what is visible | AG Grid        | Incomplete, fixed. Auto Height columns are always rendered                                                                                                 | [DOM Virtualisation][ag-virtual], [Row Height][ag-height]                             |
| Drawing only what is visible | MUI X          | Wrong, fixed. Community rows stop at 100 to a page; row virtualization beyond that is Pro. Automatic row height turns off column virtualization by default | [Virtualization][mui-virtual], [Pagination][mui-pagination], [Row height][mui-height] |
| Drawing only what is visible | TanStack       | Correct. Table ships no virtualization                                                                                                                     | [Virtualization][ts-virtual], [TanStack Virtual][ts-virtual-intro]                    |
| Pinned columns               | AG Grid        | Correct. Not marked Enterprise                                                                                                                             | [Column Pinning][ag-pinning]                                                          |
| Pinned columns               | MUI X          | Correct. Pro                                                                                                                                               | [Column pinning][mui-pinning]                                                         |
| Pinned columns               | TanStack       | Correct. State and APIs; you write the CSS                                                                                                                 | [Column pinning][ts-pinning]                                                          |
| Row grouping and totals      | AG Grid        | Correct. Both Enterprise                                                                                                                                   | [Row Grouping][ag-grouping], [Aggregation][ag-aggregation]                            |
| Row grouping and totals      | MUI X          | Correct. Both Premium                                                                                                                                      | [Row grouping][mui-grouping], [Aggregation][mui-aggregation]                          |
| Row grouping and totals      | TanStack       | Correct                                                                                                                                                    | [Grouping][ts-grouping], [Aggregation][ts-aggregation]                                |
| License                      | AG Grid, MUI X | Correct for the free editions                                                                                                                              | [AG Grid][ag-editions], [MUI X][mui-licensing]                                        |
| License                      | TanStack       | Correct                                                                                                                                                    | [npm][ts-npm]                                                                         |

AG Grid's own pages disagree on sorting by several columns. The Community vs.
Enterprise page lists "Row Grouping & Multi-Column Sorting" under Enterprise.
The Row Sorting page documents it with no Enterprise mark and only Community
modules, and the `ag-grid-community` 37.0.0 bundle implements it. The table says
"Included".

### TanStack Table, second check

Every TanStack cell was read again on 30 December 2026, against the docs at the
`@tanstack/react-table@9.3.8` tag and TanStack Virtual's docs on `main`. No cell
changed. The table paraphrases the pages.

| Cell                                                                       | What the source says                                                                                                                               | Source                                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| A headless library. You write the markup                                   | It is not a pre-built table component and ships no markup or styles                                                                                | [Overview][ts-overview]                                             |
| Logic included. You build the controls                                     | Sort functions, multi-column sorting and a filtered row model are built in. You attach the handlers to your own header cells and inputs            | [Sorting][ts-sorting], [Column filtering][ts-filtering]             |
| Rows measured by TanStack Virtual, a second package                        | `estimateSize` is the first guess and `measureElement` refines it after render. Table has no virtualization API of its own                         | [Virtualization][ts-virtual], [Virtualizer][ts-virtualizer]         |
| Rows and columns, with TanStack Virtual. Our adapter uses it for rows only | The guide covers row and column virtualization, both through TanStack Virtual. The adapter makes one row virtualizer                               | [Virtualization][ts-virtual], `apps/bench/src/tanstack-adapter.tsx` |
| Logic included. You write the styles                                       | Pinning state plus offsets from `getStart` and `getAfter`. You apply the sticky CSS                                                                | [Column pinning][ts-pinning]                                        |
| Logic included. You build the rows                                         | Grouped row model, built-in aggregation functions, and totals from `getAggregationValue()`. Your `aggregatedCell` and `footer` renderers show them | [Grouping][ts-grouping], [Aggregation][ts-aggregation]              |
| MIT                                                                        | MIT License                                                                                                                                        | [LICENSE][ts-license]                                               |

## Claims in the grid docs

Read from the source of AG Grid 37.0.0 and MUI X 9.20.0. None were run.

| Page         | Claim                                               | Verdict                                                                                                | Source                                                        |
| ------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `export.mdx` | Every mainstream grid ships a partial file silently | Too broad to verify. Now names two grids                                                               |                                                               |
| `export.mdx` | AG Grid's exporter skips unloaded server-side rows  | Correct                                                                                                | [`gridSerializer.ts`][ag-serializer]                          |
| `export.mdx` | MUI X writes a blank row for each unloaded row      | Correct. The export filters out footers only                                                           | [`export/utils.ts`][mui-export], [`useGridRows.ts`][mui-rows] |
| `export.mdx` | MUI X prefixes negative numbers in CSV              | Correct by default                                                                                     | [`csvSerializer.ts`][mui-csv]                                 |
| `paste.mdx`  | AG Grid pastes into every active range              | Correct                                                                                                | [`clipboardService.ts`][ag-clipboard]                         |
| `paste.mdx`  | AG Grid clips overflow silently                     | Correct                                                                                                | [`clipboardService.ts`][ag-clipboard]                         |
| `paste.mdx`  | AG Grid shifts the block past skipped rows          | Misleading, removed. It shifts past group, detail and footer rows; a refused data cell keeps its place | [`clipboardService.ts`][ag-clipboard]                         |

[ag-serializer]: https://github.com/ag-grid/ag-grid/blob/release-37.0.0/packages/ag-grid-community/src/export/gridSerializer.ts
[ag-clipboard]: https://github.com/ag-grid/ag-grid/blob/release-37.0.0/packages/ag-grid-enterprise/src/clipboard/clipboardService.ts
[mui-export]: https://github.com/mui/mui-x/blob/v9.20.0/packages/x-data-grid/src/hooks/features/export/utils.ts
[mui-rows]: https://github.com/mui/mui-x/blob/v9.20.0/packages/x-data-grid/src/hooks/features/rows/useGridRows.ts
[mui-csv]: https://github.com/mui/mui-x/blob/v9.20.0/packages/x-data-grid/src/hooks/features/export/serializers/csvSerializer.ts
[ag-editions]: https://www.ag-grid.com/react-data-grid/community-vs-enterprise/
[ag-sorting]: https://www.ag-grid.com/react-data-grid/row-sorting/
[ag-filters]: https://www.ag-grid.com/react-data-grid/filtering/
[ag-height]: https://www.ag-grid.com/react-data-grid/row-height/
[ag-virtual]: https://www.ag-grid.com/react-data-grid/dom-virtualisation/
[ag-pinning]: https://www.ag-grid.com/react-data-grid/column-pinning/
[ag-grouping]: https://www.ag-grid.com/react-data-grid/grouping/
[ag-aggregation]: https://www.ag-grid.com/react-data-grid/aggregation/
[mui-overview]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/overview/overview.md
[mui-sorting]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/sorting/sorting.md
[mui-filtering]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/filtering/index.md
[mui-height]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/row-height/row-height.md
[mui-virtual]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/virtualization/virtualization.md
[mui-pagination]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/pagination/pagination.md
[mui-pinning]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/column-pinning/column-pinning.md
[mui-grouping]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/row-grouping/row-grouping.md
[mui-aggregation]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/data-grid/aggregation/aggregation.md
[mui-licensing]: https://github.com/mui/mui-x/blob/v9.20.0/docs/data/introduction/licensing/licensing.md
[ts-overview]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/overview.md
[ts-sorting]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/sorting.md
[ts-filtering]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/column-filtering.md
[ts-pinning]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/column-pinning.md
[ts-grouping]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/grouping.md
[ts-aggregation]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/aggregation.md
[ts-virtual]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/docs/framework/react/guide/virtualization.md
[ts-virtual-intro]: https://github.com/TanStack/virtual/blob/main/docs/introduction.md
[ts-virtualizer]: https://github.com/TanStack/virtual/blob/main/docs/api/virtualizer.md
[ts-npm]: https://www.npmjs.com/package/@tanstack/react-table
[ts-license]: https://github.com/TanStack/table/blob/%40tanstack%2Freact-table%409.3.8/LICENSE
