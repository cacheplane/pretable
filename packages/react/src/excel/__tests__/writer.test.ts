import { inflateRawSync } from "node:zlib";
import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { expect, test } from "vitest";
import { projectSheet } from "../projection";
import { workbookWriter, PackageBudget } from "../writer";
import type { ExcelCell, ExcelLayout } from "../types";

// Read the central directory ourselves so a matching bug in the ZIP library
// cannot make a broken package pass a round trip.
async function parts(blob: Blob) {
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
  expect(bytes.readUInt16LE(end + 10)).toBe(6);
  const files = new Map<string, Document>();
  let p = bytes.readUInt32LE(end + 16);
  while (p < end) {
    expect(bytes.readUInt32LE(p)).toBe(0x02014b50);
    const nameLength = bytes.readUInt16LE(p + 28);
    const name = bytes.toString("utf8", p + 46, p + 46 + nameLength);
    const local = bytes.readUInt32LE(p + 42);
    expect(bytes.readUInt16LE(p + 8)).toBe(bytes.readUInt16LE(local + 6));
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(start, start + bytes.readUInt32LE(p + 20));
    const xml = bytes.readUInt16LE(p + 10) === 8 ? inflateRawSync(raw) : raw;
    expect(xml.length).toBe(bytes.readUInt32LE(p + 24));
    const doc = new DOMParser().parseFromString(
      xml.toString(),
      "application/xml",
    );
    expect(
      doc.querySelector(
        "parsererror, f, hyperlink, externalReference, mergeCell, pivotCache, [hidden], [TargetMode]",
      ),
    ).toBeNull();
    expect(xml.toString()).not.toContain("private-key");
    files.set(name, doc);
    p +=
      46 + nameLength + bytes.readUInt16LE(p + 30) + bytes.readUInt16LE(p + 32);
  }
  expect([...files.keys()].sort()).toEqual([
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/workbook.xml",
    "xl/worksheets/sheet1.xml",
  ]);
  expect(
    files
      .get("_rels/.rels")!
      .querySelector("Relationship")!
      .getAttribute("Target"),
  ).toBe("xl/workbook.xml");
  expect(
    [
      ...files
        .get("xl/_rels/workbook.xml.rels")!
        .querySelectorAll("Relationship"),
    ]
      .map((r) => r.getAttribute("Target"))
      .sort(),
  ).toEqual(["styles.xml", "worksheets/sheet1.xml"]);
  return {
    sheet: files.get("xl/worksheets/sheet1.xml")!,
    styles: files.get("xl/styles.xml")!,
    book: files.get("xl/workbook.xml")!,
  };
}

test("publishes one static projected pivot with typed margins, styles and frozen headers", async () => {
  const rows = [100, 20, 20, 20].map((amount, id) => ({
    id,
    amount,
    region: "West",
    quarter: id ? "Q2" : "Q1",
    detail: "private-key",
  }));
  const h = createColumnHelper<(typeof rows)[number]>();
  const columns = [
    h.accessor("region", { type: "text", header: "Region" }),
    h.accessor("quarter", { type: "text", header: "Quarter" }),
    h.accessor("amount", {
      type: "number",
      header: "Amount",
      numberFormat: { style: "currency", currency: "USD" },
    }),
  ] as const;
  const fields = columns.map((c) => c.id);
  const model = createLocalRowModel({ columns, rows });
  const authority = {
    sourceId: "private-key",
    generation: 1,
    coverage: "complete",
    pivotFields: fields,
    canInspect: true,
    detailFields: ["region"],
  } as const;
  const session = model.createPivot!({
    getSnapshot: () => authority,
    subscribe: () => () => {},
  });
  const measures = [
    { kind: "count" },
    { kind: "avg", field: "amount" },
  ] as const;
  const report = await session.buildMulti({
    rows: "region",
    columns: "quarter",
    measures,
  }).finished;
  if (report.status !== "ready") throw Error(report.reason);
  const projection = projectSheet(
    {
      view: "pivot",
      model,
      columns,
      layout: columns,
      mode: "rows",
      complete: true,
      busy: false,
      report,
      authority,
      sourceId: "private-key",
    },
    {
      sourceId: "private-key",
      generation: 1,
      coverage: "complete",
      views: ["pivot"],
      measures,
      fields,
    },
  );
  const writer = workbookWriter(
    projection.layout,
    [13, 14, 15, 14, 15, 14, 15],
  );
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 7; c++) writer.cell(projection.cell(r, c));
  const { sheet, book, styles } = await parts(writer.finish());
  expect(book.querySelectorAll("sheet")).toHaveLength(1);
  expect(book.querySelector("sheet")!.getAttribute("name")).toBe("Pivot");
  expect(sheet.querySelector("pane")!.getAttribute("topLeftCell")).toBe("B3");
  expect(sheet.querySelectorAll("col")).toHaveLength(7);
  expect(sheet.querySelector('col[min="3"]')!.getAttribute("width")).toBe("15");
  expect(sheet.querySelectorAll("c")).toHaveLength(28);
  expect(sheet.querySelector('c[r="A3"] t')!.textContent).toBe("West");
  const formats = styles.querySelectorAll("cellXfs > xf");
  for (const addr of ["G3", "G4"]) {
    const cell = sheet.querySelector('c[r="' + addr + '"]')!;
    expect(cell.querySelector("v")!.textContent).toBe("40");
    const style = formats[Number(cell.getAttribute("s"))]!;
    expect(style.getAttribute("borderId")).not.toBe("0");
    expect(style.querySelector("alignment")!.getAttribute("horizontal")).toBe(
      "right",
    );
    expect(
      styles
        .querySelector(
          'numFmt[numFmtId="' + style.getAttribute("numFmtId") + '"]',
        )!
        .getAttribute("formatCode"),
    ).toContain("USD");
  }
  expect(styles.querySelectorAll("numFmt")).toHaveLength(1);
});

function layout(columns: number): ExcelLayout {
  return {
    name: 'A & "B"',
    view: "table",
    rows: 1,
    columns,
    headerRows: 1,
    totalRows: 0,
    totalColumns: 0,
  };
}
test("keeps text literal across escape and surrogate boundaries and stores native values", async () => {
  const text =
    " =HYPERLINK(1)\r\n\t<&>💡 " + " ".repeat(4092) + "_x000D_x005F_";
  const cells: ExcelCell[] = [
    { kind: "text", value: text },
    { kind: "text", value: "" },
    { kind: "blank" },
    { kind: "boolean", value: false },
    { kind: "number", value: 0 },
    { kind: "number", value: 0.125, format: { kind: "percent", digits: 1 } },
    { kind: "number", value: 61, format: { kind: "date" } },
    ...["=1", "+1", "-1", "@cmd", "💡".repeat(16383)].map((value) => ({
      kind: "text" as const,
      value,
    })),
  ];
  const writer = workbookWriter(
    { ...layout(cells.length), rows: 2 },
    cells.map(() => 20),
  );
  cells.forEach(() => writer.cell({ kind: "text", value: "label" }));
  cells.forEach((c) => writer.cell(c));
  const { book, sheet, styles } = await parts(writer.finish());
  expect(book.querySelector("sheet")!.getAttribute("name")).toBe('A & "B"');
  expect(sheet.querySelector("pane")!.getAttribute("topLeftCell")).toBe("A2");
  const cell = (col: string) => sheet.querySelector('c[r="' + col + '2"]');
  expect(cell("A")!.querySelector("t")!.textContent).toBe(
    text.replace("_x000D_x005F_", "_x005F_x000D_x005F_x005F_"),
  );
  expect(cell("A")!.querySelector("t")!.getAttribute("xml:space")).toBe(
    "preserve",
  );
  expect(cell("B")!.getAttribute("t")).toBe("inlineStr");
  expect(cell("C")?.textContent ?? "").toBe("");
  expect(cell("D")!.getAttribute("t")).toBe("b");
  expect(cell("D")!.textContent).toBe("0");
  expect(cell("E")!.textContent).toBe("0");
  expect(cell("F")!.textContent).toBe("0.125");
  expect(styles.querySelector('numFmt[formatCode="0.0%"]')).not.toBeNull();
  expect(cell("G")!.textContent).toBe("61");
  for (const [i, col] of ["H", "I", "J", "K", "L"].entries()) {
    expect(cell(col)!.getAttribute("t")).toBe("inlineStr");
    expect(cell(col)!.textContent).toBe(
      (cells[i + 7] as { value: string }).value,
    );
  }
});

test("rejects partial sheets and over-budget content without returning a file", () => {
  expect(() => workbookWriter(layout(1), [12]).finish()).toThrow("worker");
  const budget = new PackageBudget();
  budget.xml(96 * 1024 * 1024);
  budget.zip(16 * 1024 * 1024);
  expect(() => budget.xml(1)).toThrow("too-large");
  expect(() => budget.zip(1)).toThrow("too-large");
});

test("limits distinct style and custom format counts including default styles", () => {
  const writer = workbookWriter({ ...layout(65), rows: 3 }, Array(65).fill(12));
  const currency = (i: number, margin = false): ExcelCell => ({
    kind: "number",
    value: 1,
    format: {
      kind: "currency",
      currency:
        "A" + String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)),
      digits: 2,
    },
    margin,
  });
  for (let i = 0; i < 65; i++) writer.cell({ kind: "text", value: "Heading" });
  for (let i = 0; i < 64; i++) writer.cell(currency(i));
  expect(() => writer.cell(currency(64))).toThrow("too-large");
  const styles = workbookWriter({ ...layout(64), rows: 3 }, Array(64).fill(12));
  for (let i = 0; i < 64; i++) styles.cell({ kind: "text", value: "Heading" });
  for (let i = 0; i < 64; i++) styles.cell(currency(i));
  for (let i = 0; i < 62; i++) styles.cell(currency(i, true));
  expect(() => styles.cell(currency(62, true))).toThrow("too-large");
});

test("omits an empty number format collection and writes the last allowed column correctly", async () => {
  const writer = workbookWriter(layout(512), Array(512).fill(12));
  for (let i = 1; i <= 512; i++)
    writer.cell({ kind: "text", value: String(i) });
  const { sheet, styles } = await parts(writer.finish());
  expect(styles.querySelector("numFmts")).toBeNull();
  expect(sheet.querySelector('c[r="SR1"] t')!.textContent).toBe("512");
});
