import { checkExtent, unpack, type Request, type Response } from "./transport";
import { Zip, ZipDeflate } from "fflate/browser";
import {
  ExcelError,
  type ExcelCell,
  type ExcelFormat,
  type ExcelLayout,
} from "./types";
import { checkedFormat, checkedText, sheetName } from "./values";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relations =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const relRoot =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const MiB = 1024 * 1024;

export class PackageBudget {
  private xmlLeft = 96 * MiB;
  private zipLeft = 16 * MiB;
  xml(bytes: number) {
    if (bytes > this.xmlLeft) throw new ExcelError("too-large");
    this.xmlLeft -= bytes;
  }
  zip(bytes: number) {
    if (bytes > this.zipLeft) throw new ExcelError("too-large");
    this.zipLeft -= bytes;
  }
}

// fflate 0.8.4 marks the trailing data descriptor in each local header but
// omits that flag from the central directory. Calc rejects mismatched flags.
// Zip.end emits just the central directory and the 22-byte ZIP32 footer in
// the final chunk. No file data needs to be buffered again or recompressed.
function markDescriptors(bytes: Uint8Array) {
  const directory = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  );
  const footer = bytes.length - 22;
  let offset = 0;
  while (offset < footer) {
    if (directory.getUint32(offset, true) !== 0x02014b50)
      throw new ExcelError("worker");
    bytes[offset + 8] |= 8;
    const name = directory.getUint16(offset + 28, true);
    const extra = directory.getUint16(offset + 30, true);
    const comment = directory.getUint16(offset + 32, true);
    offset += 46 + name + extra + comment;
  }
  if (offset !== footer || directory.getUint32(footer, true) !== 0x06054b50)
    throw new ExcelError("worker");
}

// Synchronous compression on the worker provides backpressure. Keep exact
// copies only (a short view can retain a much bigger DEFLATE buffer). Reserve
// 16 MiB each for these chunks, Blob construction and a possible clone at
// handoff. Of the remaining 16 MiB, two input buffers take 512 KiB. Only one
// deflater is active, with 64 KiB writes, a 32 KiB window and bounded tables.
function archive() {
  const budget = new PackageBudget();
  const encoder = new TextEncoder();
  const output: Uint8Array<ArrayBuffer>[] = [];
  let done = false;
  const zip = new Zip((error, bytes, final) => {
    if (error) throw error;
    budget.zip(bytes.byteLength);
    if (final) markDescriptors(bytes);
    output.push(bytes.slice());
    done = final;
  });
  const buffer = new Uint8Array(64 * 1024);
  function part(path: string) {
    const file = new ZipDeflate(path, { level: 3, mem: 7 });
    zip.add(file);
    let offset = 0;
    function flush(last: boolean) {
      file.push(buffer.subarray(0, offset), last);
      offset = 0;
    }
    function write(xml: string) {
      while (xml.length) {
        const { read, written } = encoder.encodeInto(
          xml,
          buffer.subarray(offset),
        );
        budget.xml(written);
        offset += written;
        if (read === xml.length) return;
        flush(false);
        xml = xml.slice(read);
      }
    }
    return {
      write,
      end(xml: string) {
        write(xml);
        flush(true);
      },
    };
  }
  return {
    part,
    finish() {
      zip.end();
      if (!done) throw new ExcelError("worker");
      const blob = new Blob(output, { type: mime + ".sheet" });
      output.length = 0;
      return blob;
    },
  };
}

// Escape each literal Office sequence at its initial underscore, including
// overlapping sequences. Look ahead in the original even at segment edges.
function escaped(value: string, start = 0, end = value.length) {
  return value
    .slice(start, end)
    .replace(/[&<>"\r_]/g, (char: string, index: number) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "\r":
          return "&#13;";
        default:
          return /^_x[\da-f]{4}_/i.test(
            value.slice(start + index, start + index + 7),
          )
            ? "_x005F_"
            : "_";
      }
    });
}

function writeText(value: string, write: (xml: string) => void) {
  checkedText(value);
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + 4096, value.length);
    if ((value.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--;
    write(escaped(value, start, end));
    start = end;
  }
}

function styleCatalog() {
  const formats = new Map<string, number>();
  const styles = new Map<number, number>();
  const base = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"';
  const xf = [base + ' xfId="0"/>'];

  function numberFormat(format?: ExcelFormat) {
    if (!format) return 0;
    const fmt = checkedFormat(format);
    if (fmt.kind === "date") return 14;
    if (fmt.kind === "integer") return 1;
    if (!("digits" in fmt)) throw new ExcelError("value");
    const zeros = fmt.digits ? "." + "0".repeat(fmt.digits) : "";
    const code =
      fmt.kind === "currency"
        ? `"${fmt.currency}" #,##0${zeros}`
        : "0" + zeros + (fmt.kind === "percent" ? "%" : "");
    let id = formats.get(code);
    if (id === undefined) {
      if (formats.size >= 64) throw new ExcelError("too-large");
      id = 164 + formats.size;
      formats.set(code, id);
    }
    return id;
  }

  function index(cell: ExcelCell, header: boolean) {
    const numeric = cell.kind === "number";
    const fmt = numeric ? numberFormat(cell.format) : 0;
    if (!numeric && !header && !cell.margin) return 0;
    const key =
      fmt * 8 +
      Number(numeric) * 4 +
      Number(header) * 2 +
      Number(!!cell.margin);
    const known = styles.get(key);
    if (known !== undefined) return known;
    const id = xf.length;
    if (id >= 128) throw new ExcelError("too-large");
    styles.set(key, id);
    xf.push(
      `<xf numFmtId="${fmt}" fontId="${Number(!!cell.margin || header)}" fillId="${header ? 2 : 0}" borderId="${Number(!!cell.margin)}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${numeric ? "right" : "general"}" vertical="center" wrapText="${Number(header)}"/></xf>`,
    );
    return id;
  }

  function xml() {
    const custom = Array.from(
      formats,
      ([code, id]) =>
        `<numFmt numFmtId="${id}" formatCode="${escaped(code)}"/>`,
    ).join("");
    return `<styleSheet xmlns="${main}">
    ${formats.size ? `<numFmts count="${formats.size}">${custom}</numFmts>` : ""}
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2EDF3"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="2"><border/><border><left style="medium"><color rgb="FF859CAA"/></left><top style="medium"><color rgb="FF859CAA"/></top></border></borders>
    <cellStyleXfs count="1">${base}/></cellStyleXfs>
    <cellXfs count="${xf.length}">${xf.join("")}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`;
  }
  return { index, xml };
}

function address(column: number) {
  return column < 26
    ? String.fromCharCode(65 + column)
    : String.fromCharCode(64 + Math.floor(column / 26), 65 + (column % 26));
}

export function workbookWriter(layout: ExcelLayout, widths: readonly number[]) {
  const { columns, rows, headerRows, view, name } = layout;
  if (
    widths.length !== columns ||
    widths.some((w) => !Number.isInteger(w) || w < 1 || w > 64)
  )
    throw new ExcelError("worker");
  const pkg = archive();
  pkg.part("[Content_Types].xml")
    .end(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/></Types>`);
  pkg
    .part("_rels/.rels")
    .end(
      `${relRoot}<Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    );
  pkg
    .part("xl/_rels/workbook.xml.rels")
    .end(
      `${relRoot}<Relationship Id="rId1" Type="${relations}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relations}/styles" Target="styles.xml"/></Relationships>`,
    );
  pkg
    .part("xl/workbook.xml")
    .end(
      `<workbook xmlns="${main}" xmlns:r="${relations}"><bookViews><workbookView/></bookViews><sheets><sheet name="${escaped(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
  const styles = styleCatalog();
  const sheet = pkg.part("xl/worksheets/sheet1.xml");
  const { write } = sheet;
  const pivot = view === "pivot";
  const labels = widths.map((_, i) => address(i));
  write(
    `<worksheet xmlns="${main}"><dimension ref="A1:${labels[columns - 1]}${rows}"/><sheetViews><sheetView workbookViewId="0"><pane ${pivot ? 'xSplit="1" ' : ""}ySplit="${headerRows}" topLeftCell="${pivot ? "B" : "A"}${headerRows + 1}" activePane="${pivot ? "bottomRight" : "bottomLeft"}" state="frozen"/></sheetView></sheetViews><cols>`,
  );
  widths.forEach((width, i) =>
    write(
      `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`,
    ),
  );
  write("</cols><sheetData>");
  let row = 0,
    column = 0;
  function cell(value: ExcelCell) {
    if (row >= rows) throw new ExcelError("worker");
    if (!column) write(`<row r="${row + 1}">`);
    const style = styles.index(value, row < headerRows);
    if (value.kind !== "blank" || style) {
      const start = `<c r="${labels[column]}${row + 1}" s="${style}"`;
      switch (value.kind) {
        case "text":
          write(start + ' t="inlineStr"><is><t xml:space="preserve">');
          writeText(value.value, write);
          write("</t></is></c>");
          break;
        case "boolean":
          write(`${start} t="b"><v>${Number(value.value)}</v></c>`);
          break;
        case "number":
          if (!Number.isFinite(value.value)) throw new ExcelError("value");
          write(`${start}><v>${value.value}</v></c>`);
          break;
        case "blank":
          write(start + "/>");
          break;
      }
    }
    if (++column === columns) {
      write("</row>");
      row++;
      column = 0;
    }
  }
  function finish() {
    if (row !== rows) throw new ExcelError("worker");
    sheet.end("</sheetData></worksheet>");
    pkg.part("xl/styles.xml").end(styles.xml());
    return pkg.finish();
  }
  return { cell, finish };
}

export function workerSession(
  reply: (response: Response, transfer: Transferable[]) => void,
) {
  let writer: ReturnType<typeof workbookWriter> | undefined;
  let token: number | undefined,
    sequence = 0;
  return (message: Request) => {
    if (token !== undefined && message.token !== token) return;
    token = message.token;
    try {
      if (message.type === "start") {
        if (writer) throw new ExcelError("worker");
        checkExtent(message.layout);
        writer = workbookWriter(message.layout, message.widths);
        return;
      }
      if (!writer) throw new ExcelError("worker");
      if (message.type === "batch") {
        if (message.sequence !== ++sequence) throw new ExcelError("worker");
        unpack(message, writer.cell);
        const { buffer } = message;
        reply({ token, type: "ack", sequence, buffer }, [buffer]);
      } else {
        const blob = writer.finish();
        writer = undefined;
        reply({ token, type: "ready", blob }, []);
      }
    } catch (error) {
      writer = undefined;
      const reason = error instanceof ExcelError ? error.reason : "worker";
      reply(
        {
          token,
          type: "error",
          reason:
            reason === "too-large" || reason === "value" ? reason : "worker",
        },
        [],
      );
    }
  };
}
