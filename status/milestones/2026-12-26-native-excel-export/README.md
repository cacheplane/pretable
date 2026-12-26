# Native Excel export

## Workbook checks

Chromium generated one grouped table and four pivots under a same-origin worker policy. The fixtures used five matching orders, one with a missing amount, and one excluded order worth 999. The grouped sheet contained both an authorized matching total of 160 and an authorized all-input total of 1,159. The pivot included only the matching population.

| Workbook          | Size including headings | First unfrozen cell | Checked result                                      |
| ----------------- | ----------------------- | ------------------- | --------------------------------------------------- |
| Grouped table     | 10 × 9                  | A3                  | Group, records, matching and all-input totals       |
| Average           | 3 × 4                   | B2                  | 100, 20 and weighted average 40                     |
| Count and average | 4 × 7                   | B3                  | Five matches, four numeric contributors, average 40 |
| With minimum      | 4 × 10                  | B3                  | Minimum 20                                          |
| With maximum      | 4 × 13                  | B3                  | Maximum 100                                         |

The Open XML SDK 3.5.1 reported zero validation errors. Python openpyxl 3.1.5 and a separate ZIP/XML check covered 222 positions across the five sheets, including the two header tiers, exact numeric margins, cell types, file parts and relationships. Each package contained six parts. There were no formulas, external targets, hidden sheets or pivot caches. A string beginning with `=` stayed text. A leading-zero identifier and a 19-digit bigint retained their digits. The check also covered whitespace, XML characters, non-Latin text, boolean true, 0.125 as 12.5%, ISO year 0000 as text, and the calendar date of a daylight-saving transition.

### Reader differences

LibreOfficeDev 26.8.0.0.alpha0 opened all five workbooks headlessly. An initial failure isolated a mismatch in the ZIP descriptor flags emitted by fflate 0.8.4. The writer now makes the local and central flags agree. A regression test checks that contract. Calc showed the intended literal `_x0041_` while openpyxl returned its Office escape spelling. Excel serials 1, 59 and 61 decoded as January 1, February 28 and March 1, 1900 in openpyxl. This Calc build displayed the first two one day earlier. Pretable preserves Excel serials and skips serial 60.

### Excel for Mac verification

On December 26, 2026, **Excel for Mac 16.16.27 opened all five workbooks**
from the table above. The earlier automation attempt timed out. Each read-only
copy opened from Excel's file picker reached Ready without a repair,
recovery or conversion prompt. The only banner concerned Office updates.
The used ranges matched the expected sheet sizes. After closing without
saving, all five copies matched their sources byte for byte.

Visual spot checks at 100% zoom covered the grouped table and two-measure pivot.

- West and Matching rows each showed USD 160.00. All input rows showed
  USD 1,159.00. The missing amount stayed blank. Shares displayed as 12.5%.
- The order column displayed `=1+2`, `00017`, `_x0041_` and Japanese text.
  The 19-digit identifier retained all digits. Excel flagged numeric-looking
  text with green indicators.
- The first three dates displayed as `1/1/00`, `2/28/00` and `3/1/00`.
  A separate XML check confirmed serials 1, 59 and 61. The two early dates
  showed no one-day shift in this Excel build.
- The pivot showed one Q1 order at USD 100.00 and four Q2 orders averaging
  USD 20.00. West and All regions each showed five orders and an average
  of USD 40.00 across the four numeric amounts.

These checks cover one Mac build. The cell-by-cell and frozen-pane checks
above used independent readers and XML. Live cell inspection and scrolling
with frozen panes remain unverified in Excel. Repeat on current Microsoft 365
for Mac, Windows and the web. Assistive navigation in Excel and screen-reader
checks of the export dialog with NVDA/Firefox and VoiceOver/Safari remain open.

## Visual and browser checks

Open [Excel export](https://pretable.ai/docs/grid/excel-export) and choose **Export Excel**, then **Prepare workbook**. The second step presents the file size and any conversion notices. **Download** requests the file and returns focus to the toolbar.

![Table preview with text identifiers, calendar dates and formatted amounts](table.png)

Choose **Pivot** for the two-measure comparison. Adding a fifth order with a missing amount changes the counts but leaves both $40 averages intact.

![Applied pivot before adding an order](pivot.png)
![Pivot with five orders and the same averages in the dark theme](dark.png)

Chrome checks included 1440 × 950 desktop, 390 × 844 touch emulation, keyboard focus, Escape, 200% CSS zoom and RTL. At phone width all three action targets measured 44 px high. The preview scrolls horizontally within the modal.

![Narrow preview with the actions visible](phone.png)

Chromium 160, Firefox 162 and WebKit 27.2 produced matching values under a restrictive content security policy with same-origin scripts and workers. The website tests also read the downloaded archive independently in Chromium and WebKit. They check cancellation while a worker is delayed and access withdrawal during review and after preparation.

## Cost and reproducibility

The React root ESM bundle measured 273,282 bytes gzipped, compared with 272,310 on the 0.27.0 baseline. The optional Excel adapter measured 21,978 bytes gzipped and the separate worker 13,805. The root contains neither the writer nor compression code. Packed ESM, CommonJS and React 18 and 19 compatibility checks cover the added entry points.

```sh
pnpm --filter '@pretable/react...' build
pnpm exec playwright install chromium
node scripts/bench-excel.mjs
pnpm bench:e2e -- apps/bench/tests/pivot.spec.ts --workers=1
```

The browser benchmark builds real local tables and pivot reports. It times the synchronous controller command separately from projection. It cancels a preparation, then runs two complete jobs per fixture through a dedicated worker and real Playwright clicks. The command p95 and maximum preparation turn must each fit 8 ms. Timing excludes React painting and operating system file persistence. First reply includes worker startup and initial batch processing. Heap samples cover the page's JavaScript heap only. They exclude native Blob storage, worker allocations and other browser overhead.

### Local Chromium 160 sample

Two completed host handoffs per fixture. The table shows the slower first reply and completion of the two, in milliseconds. Values below the browser clock resolution display as <0.1 ms. The slow consumer holds each acknowledgement for 15 ms. The largest observed retained JS heap increase after collection was 1.16 MiB. These are local measurements and can vary with machine load.

| Fixture                   | Command p95 | Longest slice | First reply | Complete | Peak page heap increase |
| ------------------------- | ----------: | ------------: | ----------: | -------: | ----------------------: |
| 50,000 × 12 table         |         0.2 |           3.1 |        41.3 |      872 |                27.5 MiB |
| 10,000 × 104 sparse pivot |         0.1 |           3.1 |        19.0 |      505 |                32.9 MiB |
| 500 × 100 dense pivot     |        <0.1 |           3.0 |        21.1 |       68 |                25.4 MiB |
| 600,000 distinct strings  |         0.1 |           3.1 |        35.3 |    1,711 |                28.0 MiB |
| Slow consumer             |         0.1 |           3.1 |        48.6 |    1,213 |                27.1 MiB |
