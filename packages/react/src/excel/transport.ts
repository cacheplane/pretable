import {
  ExcelError,
  type ExcelCell,
  type ExcelFormat,
  type ExcelLayout,
  type ExcelNotices,
  type ExcelSheet,
} from "./types";
import { checkedFormat, checkedText, createNotices } from "./values";

const capacity = 256 * 1024;
export type Request =
  | { token: number; type: "start"; layout: ExcelLayout; widths: number[] }
  | {
      token: number;
      type: "batch";
      sequence: number;
      buffer: ArrayBuffer;
      used: number;
    }
  | { token: number; type: "finish" };
export type Response =
  | { token: number; type: "ack"; sequence: number; buffer: ArrayBuffer }
  | { token: number; type: "ready"; blob: Blob }
  | { token: number; type: "error"; reason: "too-large" | "value" | "worker" };

export function checkExtent({ rows, columns, headerRows }: ExcelLayout) {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows > 100000 ||
    columns > 512 ||
    rows * columns > 1200000 ||
    !Number.isInteger(headerRows) ||
    headerRows < 1 ||
    headerRows > rows
  )
    throw new ExcelError("too-large");
}

// Row-major cells. One tag byte (high bit marks a margin), then either
// a length-prefixed UTF-8 string, or a float64 and fixed format parameters.
// Never serialize host objects, unknown keys, accessors or arbitrary formats.
const kinds = [
  "blank",
  "false",
  "true",
  "text",
  "number",
  "integer",
  "date",
  "decimal",
  "percent",
  "currency",
] as const;

// Most labels and identifiers are short ASCII. Avoid allocating a typed
// array view and an encodeInto result per cell on that path. The caller
// reserves enough space for UTF-8 even if a prefix needs to be overwritten.
function writeString(
  view: DataView,
  offset: number,
  value: string,
  encoder: TextEncoder,
) {
  if (value.length <= 128) {
    let i = 0;
    for (; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code < 32 || code > 127) break;
      view.setUint8(offset + i, code);
    }
    if (i === value.length) return i;
  }
  return encoder.encodeInto(
    checkedText(value),
    new Uint8Array(view.buffer, offset),
  ).written;
}

function pack(
  view: DataView,
  offset: number,
  cell: ExcelCell,
  encoder: TextEncoder,
) {
  const tag = cell.margin ? 128 : 0;
  if (cell.kind === "text") {
    if (cell.value.length > 32767) throw new ExcelError("value");
    if (offset + 5 + cell.value.length * 3 > view.byteLength) return offset;
    const written = writeString(view, offset + 5, cell.value, encoder);
    view.setUint8(offset, tag + 3);
    view.setUint32(offset + 1, written);
    return offset + written + 5;
  }
  if (cell.kind === "number") {
    if (offset + 13 > view.byteLength) return offset;
    const format = cell.format && checkedFormat(cell.format);
    if (format?.kind === "text") throw new ExcelError("value");
    view.setUint8(offset++, tag + kinds.indexOf(format?.kind ?? "number"));
    view.setFloat64(offset, cell.value);
    offset += 8;
    if (format && "digits" in format) view.setUint8(offset++, format.digits);
    if (format?.kind === "currency")
      for (let i = 0; i < 3; i++)
        view.setUint8(offset++, format.currency.charCodeAt(i));
    return offset;
  }
  if (offset === view.byteLength) return offset;
  view.setUint8(offset, tag + (cell.kind === "blank" ? 0 : cell.value ? 2 : 1));
  return offset + 1;
}

export function unpack(
  batch: Extract<Request, { type: "batch" }>,
  accept: (cell: ExcelCell) => void,
) {
  if (
    batch.buffer.byteLength !== capacity ||
    batch.used <= 0 ||
    batch.used > capacity
  )
    throw new ExcelError("worker");
  const view = new DataView(batch.buffer, 0, batch.used);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let offset = 0;
  while (offset < batch.used) {
    const tag = view.getUint8(offset++);
    const margin = !!(tag & 128);
    const kind = kinds[tag & 127];
    if (!kind) throw new ExcelError("worker");
    if (kind === "blank") accept({ kind, margin });
    else if (kind === "false" || kind === "true")
      accept({ kind: "boolean", margin, value: kind === "true" });
    else if (kind === "text") {
      const length = view.getUint32(offset);
      offset += 4;
      if (offset + length > batch.used) throw new ExcelError("worker");
      accept({
        kind,
        margin,
        value: decoder.decode(new Uint8Array(batch.buffer, offset, length)),
      });
      offset += length;
    } else {
      const value = view.getFloat64(offset);
      offset += 8;
      let format: ExcelFormat | undefined;
      if (kind === "integer" || kind === "date") format = { kind };
      else if (kind !== "number") {
        const digits = view.getUint8(offset++);
        if (kind === "currency") {
          const currency = String.fromCharCode(
            view.getUint8(offset),
            view.getUint8(offset + 1),
            view.getUint8(offset + 2),
          );
          offset += 3;
          format = { kind, digits, currency };
        } else format = { kind, digits };
      }
      accept({ kind: "number", value, margin, format });
    }
  }
}

interface ProducerOptions {
  createWorker: () => Worker;
  signal: AbortSignal;
  isCurrent: () => boolean;
  /** Full host checks at turn and transfer boundaries. isCurrent stays cheap per cell. */
  checkBatch?: () => void;
  onProgress?: (completedRows: number, totalRows: number) => void;
  /** Internal benchmark hook. Includes startup, acknowledgments and teardown. */
  onSlice?: (milliseconds: number) => void;
}

let nextToken = 0;

export function prepareWorkbook(
  sheet: ExcelSheet,
  options: ProducerOptions,
): Promise<{ blob: Blob; notices: ExcelNotices }> {
  return new Promise((resolve, reject) => {
    const token = ++nextToken;
    const { signal } = options;
    const notices = createNotices();
    const { layout } = sheet;
    const { columns, rows, headerRows } = layout;
    const total = rows * columns;
    const sample = Math.min(rows, headerRows + 5) * columns;
    const widths: number[] = [];
    const pool: ArrayBuffer[] = [];
    const pending = new Map<number, number>();
    let encoder: TextEncoder;
    let worker: Worker | undefined, channel: MessageChannel | undefined;
    let index = 0,
      measured = 0,
      sequence = 0,
      completed = 0;
    let closed = false,
      started = false,
      queued = false,
      finishing = false;
    let held: ExcelCell | undefined;

    function close() {
      closed = true;
      signal.removeEventListener("abort", abort);
      channel?.port1.close();
      channel?.port2.close();
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
      }
    }
    function abort() {
      if (closed) return;
      close();
      reject(new DOMException("Cancelled", "AbortError"));
    }
    function guard() {
      if (!options.isCurrent() || signal.aborted || closed)
        throw new ExcelError("stale");
    }
    function slice(run: (deadline: number) => void) {
      if (closed) return;
      const start = performance.now();
      try {
        guard();
        options.checkBatch?.();
        run(start + 3);
      } catch (error) {
        if (!closed) {
          close();
          reject(
            error instanceof ExcelError ? error : new ExcelError("worker"),
          );
        }
      } finally {
        options.onSlice?.(performance.now() - start);
      }
    }
    function post(message: Request) {
      options.checkBatch?.();
      guard();
      worker!.postMessage(
        message,
        message.type === "batch" ? [message.buffer] : [],
      );
      guard();
      options.checkBatch?.();
    }
    function schedule() {
      if (!queued && index < total && pending.size < 2) {
        queued = true;
        channel!.port2.postMessage(null);
      }
    }
    function read(i: number, count: boolean) {
      try {
        const value = sheet.cell(
          Math.floor(i / columns),
          i % columns,
          count ? notices : undefined,
        );
        guard();
        return value;
      } catch (error) {
        throw error instanceof ExcelError ? error : new ExcelError("value");
      }
    }
    function produce(deadline: number) {
      queued = false;
      // Widths must precede sheetData. Re-read only headers and five rows,
      // without updating notices or retaining the sampled cells.
      while (measured < sample) {
        const cell = read(measured, false);
        const col = measured++ % columns;
        const width =
          cell.kind === "blank"
            ? 0
            : String(cell.value).length +
              (cell.kind === "number" && cell.format?.kind === "currency"
                ? 8
                : 2);
        widths[col] = Math.min(48, Math.max(widths[col] ?? 12, width));
        if (performance.now() >= deadline) return schedule();
      }
      if (!started) {
        started = true;
        post({ type: "start", token, layout, widths });
      }
      const buffer = pool.pop() ?? new ArrayBuffer(capacity);
      const view = new DataView(buffer);
      let used = 0;
      do {
        const cell = held ?? read(index, true);
        const end = pack(view, used, cell, encoder);
        if (end === used) {
          held = cell;
          break;
        }
        held = undefined;
        used = end;
        index++;
      } while (index < total && performance.now() < deadline);
      pending.set(++sequence, index);
      post({ type: "batch", token, buffer, used, sequence });
      schedule();
    }
    function receive(reply: Response) {
      if (reply.token !== token) return;
      if (reply.type === "error")
        throw new ExcelError(
          reply.reason === "too-large" || reply.reason === "value"
            ? reply.reason
            : "worker",
        );
      if (reply.type === "ready") {
        if (
          !finishing ||
          !(reply.blob instanceof Blob) ||
          !reply.blob.size ||
          reply.blob.size > 16 * 1024 * 1024
        )
          throw new ExcelError("worker");
        guard();
        close();
        resolve({ blob: reply.blob, notices });
        return;
      }
      const through = pending.get(reply.sequence);
      if (
        !through ||
        pending.keys().next().value !== reply.sequence ||
        reply.buffer.byteLength !== capacity
      )
        throw new ExcelError("worker");
      pending.delete(reply.sequence);
      pool.push(reply.buffer);
      const done = Math.floor(through / columns);
      if (done > completed) {
        completed = done;
        options.onProgress?.(done, rows);
        guard();
      }
      if (through === total) {
        finishing = true;
        post({ type: "finish", token });
      } else schedule();
    }
    if (signal.aborted) return abort();
    slice(() => {
      checkExtent(layout);
      encoder = new TextEncoder();
      worker = options.createWorker();
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) return abort();
      guard();
      options.checkBatch?.();
      worker.onmessage = (event) => slice(() => receive(event.data));
      worker.onerror = worker.onmessageerror = () =>
        slice(() => {
          throw new ExcelError("worker");
        });
      channel = new MessageChannel();
      channel.port1.onmessage = () => slice(produce);
      schedule();
    });
  });
}
