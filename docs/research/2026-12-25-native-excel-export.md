# Excel export research for Pretable 0.27.0

Reviewed December 25, 2026 against [the released source and roadmap](https://github.com/cacheplane/pretable/tree/16196f531b5c34e2167cc519f420b37cd784415c).
This is design research. Limits proposed for Pretable need measurement. No
workbook writer or spreadsheet reader was benchmarked in this review.

## What can a recipient reconstruct?

Consider [the order comparison](https://pretable.ai/docs/grid/pretable-surface#local-pivots-and-drill-through).
One $100 order in Q1 and three $20 orders in Q2 yield $160 / 4 = $40.
An average across the two visible averages yields $60. An empty amount
raises the record count without changing the divisor for the average.
The same problem applies to repeated subtotals, filtered rows and
non-additive aggregations. Use values from the exact report revision,
including every margin. Never infer totals from displayed cells.

[Microsoft's PivotTable model](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/working-with-pivottables)
associates interactive pivots with cache definitions and potentially source
records. A user authorized to share a summary may have no authority to
distribute those records. Ship a static worksheet. An editable PivotTable
would require a separate data-sharing decision and a substantially larger
file contract.

## What other grids establish

| Reference                                                                                                                                                                                                                      | Useful precedent                                                                                          | Pretable decision                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| AG Grid [Excel export](https://www.ag-grid.com/react-data-grid/excel-export/), [columns](https://www.ag-grid.com/react-data-grid/excel-export-columns/) and [rows](https://www.ag-grid.com/react-data-grid/excel-export-rows/) | Visual column order, group headings, explicit row policies and an imperative entry point                  | Export the whole applied local report. Avoid selection-dependent defaults or hidden fields.                                      |
| AG Grid [cell data types](https://www.ag-grid.com/react-data-grid/excel-export-data-types/) and [formulas](https://www.ag-grid.com/react-data-grid/excel-export-formulas/)                                                     | Types, number formats and formulas can be independent choices                                             | Preserve types through explicit formats. Omit formulas, including inference from text.                                           |
| MUI X [Excel export](https://mui.com/x/react-data-grid/export/#excel-export)                                                                                                                                                   | ExcelJS, typed fields, formula handling and optional worker execution with a bundler-specific entry point | Isolate the file encoder. Keep user accessors on their owning thread. Surface an unavailable state when the worker cannot start. |
| KendoReact [Excel export](https://www.telerik.com/kendo-react-ui/components/grid/export/excel-export)                                                                                                                          | A separate exporter can receive columns and processed data                                                | Keep delivery customizable, but make the grid supply the applied report so a host need not duplicate query logic.                |

These sources establish precedents, not complete equivalence between products.
The design deliberately excludes multiple sheets, server workbooks and a
general workbook mutation hook.

## Evidence in this repository

- [CSV](../../packages/react/src/csv.ts) visits snapshot rows and supports
  visible group rows, selected records, hooks, formatted text and omission
  metadata. [Data scope](../../packages/react/src/data-scope.ts) can establish
  completeness for some externally filtered inputs. Neither establishes
  permission to export a workbook. A CSV string has already lost type
  information. Re-parsing it would turn identifiers, dates and currency
  into guesses.
- [The surface](../../packages/react/src/pretable-surface.tsx) exposes
  `exportCsv` and a CSV-specific delivery callback. [The pivot view](../../packages/react/src/pivot/use-pivot-view.tsx)
  owns its active session and renders the pivot beside a retained table.
  A generic table export invoked while the pivot is active could expose
  records the reader did not ask to share. Bind to the committed view
  explicitly. Creating a second pivot session can retire the first.
- [The core report](../../packages/core/core.api.md) exposes a snapshot
  revision, visible model rows, group expansion and summaries. Its visible
  traversal includes offscreen rows but skips collapsed descendants. A
  default expansion policy or override count alone cannot prove every
  group is open. Check actual group rows during a bounded traversal.
  [Grouping](../../apps/website/content/docs/grid/grouping.mdx) can
  deliberately aggregate all descendants while reporting filtered child
  counts. A count alone cannot establish the population behind a subtotal.
- [Summary descriptors](../../packages/react/react.api.md) distinguish
  filtered and all-input values, engine and server authority, and partial
  results. A summary over all input can reveal an aggregate outside the
  exported filter. Require its own grant and label.
- [Pivot types](../../packages/row-model/src/pivot-types.ts) distinguish
  matches from numeric contributors. [The session](../../packages/row-model/src/pivot.ts)
  gates inspection and invalidates reports. Its permissions do not authorize
  a file. Use the same valid handle and a narrower export policy.
- [The measured pivot workloads](../../status/milestones/2026-12-25-multi-measure-pivot/README.md)
  concern report construction and scrolling only. A 10,000-row pivot with
  25 column values and four measures has 104 numeric output columns
  including totals. Traversing that rectangle means 1,040,000 numeric
  positions before adding labels, headers or a footer. It may have only
  40,000 populated measure intersections. Budget for the rectangle even
  when XML skips empty cells.

## File and reader constraints

| Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Design consequence                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Excel specifications](https://support.microsoft.com/en-us/excel/excel-specifications-and-limits) give 1,048,576 rows, 16,384 columns, 32,767 characters and 253 line feeds per cell, 15 digits of precision and language-dependent format limits.                                                                                                                                                                                                                                                                                       | Count all generated rows and columns, cap styles, check numeric magnitude and precision, and reject overlong text before delivery. A JavaScript safe integer can still have 16 digits. |
| [Date systems](https://support.microsoft.com/en-us/excel/date-systems-in-excel) and the [1900 compatibility exception](https://learn.microsoft.com/en-us/office/troubleshoot/excel/wrongly-assumes-1900-is-leap-year) differ from [Pretable calendar dates](../../apps/website/content/docs/grid/date-formatting.mdx).                                                                                                                                                                                                                   | Encode Gregorian dates without a local-time conversion. The days around March 1900 map to serials 59 and 61. Preserve earlier dates as ISO text.                                       |
| [Worksheet names](https://support.microsoft.com/en-us/excel/rename-a-worksheet) have additional restrictions. [Excel accessibility guidance](https://support.microsoft.com/en-us/office/accessibility-best-practices-with-excel-spreadsheets-6cc05fc5-1314-48b5-8eb3-683e49b3e593) recommends meaningful names, text in A1 and simple structures.                                                                                                                                                                                        | Use fixed, meaningful sheet names. Repeat headings in unmerged cells and give each numeric column a complete reading path. Check the workbook itself with readers.                     |
| [ECMA-376](https://ecma-international.org/publications-and-standards/standards/ecma-376/) and [SpreadsheetML structure](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/structure-of-a-spreadsheetml-document) define a package of related parts. [Inline strings](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.inlinestring) and [shared strings](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/working-with-the-shared-string-table) have different allocation costs. | Prefer inline strings for bounded high-cardinality data. Restrict the part and relationship set. Validate XML and read values independently.                                           |
| [Office text escaping rules](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/d34ae755-c53f-4a44-a363-c6dd3ee018a4) apply in addition to XML escaping.                                                                                                                                                                                                                                                                                                                                                            | Preserve spaces, tabs, newlines and literal escape-looking strings. Reject malformed input. Never write formula elements, hyperlinks or user-controlled format instructions.           |

## Encoding decision

1. **Recommended candidate — a small SpreadsheetML writer in a dedicated worker.**
   Use a maintained streaming ZIP library such as [fflate](https://github.com/101arrowz/fflate#usage).
   Keep part names fixed and forward sheet XML in chunks. This provides
   explicit control over types, cancellation and temporary buffers. It also
   makes Pretable responsible for compatibility. Require a package review,
   version pin and independent reader evidence before adopting a dependency.
2. **ExcelJS in a worker.** Rich styles and established workbook APIs shrink
   the interoperability surface. Its [browser documentation](https://github.com/exceljs/exceljs#browser)
   limits browser use to document workbooks. An in-memory cell graph plus
   final output can exceed the intended bound. Retain this alternative if
   evidence shows it meets the same workloads and size limits.
3. **Application or server writer.** Appropriate for very large, remote or
   templated exports. It introduces transport, permissions, result retention
   and delivery dependencies for local grids. It does not address the first
   local use case as directly.

MDN documents [worker entry points](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers),
[transferable buffers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)
and [immediate worker termination](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate).
Transfer moves ownership. It does not remove output buffering, the cost of
[Blob construction](https://developer.mozilla.org/en-US/docs/Web/API/Blob/Blob)
or application projection work. Never promise that the [download attribute](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/download)
proves a file was saved.

Use the [Open XML validator](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.validation.openxmlvalidator.validate)
for package conformance and [openpyxl](https://openpyxl.readthedocs.io/en/stable/optimized.html)
as an independent reader. Neither can establish Excel rendering, absence of
repair prompts, or assistive technology behavior. Those require application tests.
