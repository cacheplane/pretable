import { expect, test, vi } from "vitest";
import {
  prepareWorkbook,
  unpack,
  type Request,
  type Response,
} from "../transport";
import type { ExcelSheet } from "../types";
import { workerSession } from "../writer";

function projection(rows = 4, columns = 12): ExcelSheet {
  return {
    layout: {
      name: "Table",
      view: "table",
      rows,
      columns,
      headerRows: 1,
      totalColumns: 0,
      totalRows: 0,
    },
    records: rows - 1,
    measures: ["private-key"],
    allInput: false,
    *validate() {
      throw Error("already validated");
    },
    cell(r, c, notices) {
      if (!r)
        return { kind: "text", value: "A long descriptive table heading" };
      if (notices) notices.rounded++;
      switch (c) {
        case 0:
          return { kind: "boolean", value: true };
        case 1:
          return { kind: "text", value: "\uFEFF01💡" };
        case 2:
          return { kind: "number", value: 1, format: { kind: "date" } };
        case 3:
          return {
            kind: "number",
            value: 0.5,
            format: { kind: "percent", digits: 0 },
          };
        case 4:
          return {
            kind: "number",
            value: 2,
            format: { kind: "currency", currency: "EUR", digits: 2 },
          };
        case 5:
          return { kind: "number", value: 10, format: { kind: "integer" } };
        case 6:
          return {
            kind: "number",
            value: 5.5,
            format: { kind: "decimal", digits: 1 },
          };
        case 7:
          return { kind: "blank", margin: true };
        default:
          return { kind: "number", value: r };
      }
    },
  };
}

function harness(automatic = true) {
  const abort = new AbortController();
  const pending: Request[] = [];
  const sent: Request[] = [];
  const events: string[] = [];
  const onProgress = vi.fn((rows: number, total: number) => {
    if (rows === total) events.push("finishing");
  });
  const onSlice = vi.fn();
  const worker = {
    terminate: vi.fn(),
    onmessage: null as null | ((event: { data: Response }) => void),
    onerror: null as null | (() => void),
    postMessage(message: Request, transfer?: Transferable[]) {
      sent.push(message);
      if (message.type === "batch") {
        expect(transfer).toEqual([message.buffer]);
        expect(message.buffer.byteLength).toBeLessThanOrEqual(256 * 1024);
      }
      pending.push(message);
      if (automatic) queueMicrotask(processNext);
    },
  };
  const handle = workerSession((data) => {
    if (data.type === "ready") events.push("ready");
    worker.onmessage?.({ data });
  });
  const processNext = () => handle(pending.shift()!);
  const options = {
    createWorker: () => worker as unknown as Worker,
    isCurrent: () => true,
    signal: abort.signal,
    onProgress,
    onSlice,
  };
  return { abort, options, worker, pending, sent, events, processNext };
}

test("runs through the real worker protocol, scopes the payload and reports finishing before ready", async () => {
  const h = harness();
  const result = await prepareWorkbook(projection(), h.options);
  expect(result.blob.type).toBe(
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  expect(result.blob.size).toBeGreaterThan(1000);
  expect(result.notices.rounded).toBe(36);
  expect(h.events).toEqual(["finishing", "ready"]);
  expect(h.options.onSlice.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(h.worker.terminate).toHaveBeenCalledOnce();
  expect(h.sent[0]).toMatchObject({
    type: "start",
    widths: Array(12).fill(34),
  });
  expect(JSON.stringify(h.sent)).not.toContain("private-key");
});

test("splits wide rows and stops reading while two buffers are outstanding", async ({
  onTestFinished,
}) => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => clock.mockRestore());
  const h = harness(false);
  const reads: number[] = [];
  const value = (column: number) => String(column).padEnd(32767, "漢");
  const cell: ExcelSheet["cell"] = (_row, column, notices) => {
    if (notices) reads.push(column); // Exclude width sampling.
    return { kind: "text", value: value(column) };
  };
  const result = prepareWorkbook({ ...projection(1, 512), cell }, h.options);
  onTestFinished(async () => {
    h.abort.abort();
    await result.catch(() => undefined);
  });
  const batches = () => h.pending.filter((p) => p.type === "batch");
  const waitForBatches = (...sequences: number[]) =>
    vi.waitFor(() =>
      expect(batches().map((p) => p.sequence)).toEqual(sequences),
    );
  await waitForBatches(1, 2);
  // Two cells fit per buffer. The fifth has been read but is still held.
  h.processNext(); // start
  expect(reads).toEqual([0, 1, 2, 3, 4]);

  // Expire the slice as soon as the held cell has been packed.
  let time = 0;
  clock.mockImplementation(() => (time += 3));
  h.processNext(); // ack 1
  await waitForBatches(2, 3);
  expect(reads).toEqual([0, 1, 2, 3, 4]);
  const accept = vi.fn();
  unpack(batches()[1]!, accept);
  expect(accept).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: "text", value: value(4) }),
  );

  h.processNext(); // ack 2
  await waitForBatches(3, 4);
  expect(reads).toEqual([0, 1, 2, 3, 4, 5]);
  h.abort.abort();
  h.abort.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  h.processNext();
  expect(reads).toEqual([0, 1, 2, 3, 4, 5]);
  expect(h.worker.terminate).toHaveBeenCalledOnce();
});

test("ignores other tokens, checks freshness on ack and drops late replies", async () => {
  const h = harness(false);
  let current = true;
  const result = prepareWorkbook(projection(), {
    ...h.options,
    isCurrent: () => current,
  });
  await vi.waitFor(() => expect(h.pending.length).toBeGreaterThan(1));
  const listener = h.worker.onmessage!;
  listener({
    data: { type: "ready", token: -1, blob: new Blob(["private-key"]) },
  });
  expect(h.worker.terminate).not.toHaveBeenCalled();
  current = false;
  h.processNext();
  h.processNext();
  await expect(result).rejects.toMatchObject({ reason: "stale" });
  listener({
    data: {
      type: "ready",
      token: h.sent[0]!.token,
      blob: new Blob(["private-key"]),
    },
  });
  expect(h.worker.terminate).toHaveBeenCalledOnce();
});

test("handles worker startup failure, crash, accessor failure, progress revocation and pre-abort", async () => {
  const h = harness(false);
  await expect(
    prepareWorkbook(projection(), {
      ...h.options,
      createWorker() {
        throw Error("private-key");
      },
    }),
  ).rejects.toMatchObject({ reason: "worker" });
  const result = prepareWorkbook(projection(), h.options);
  h.worker.onerror!();
  await expect(result).rejects.toMatchObject({ reason: "worker" });
  expect(h.worker.terminate).toHaveBeenCalledOnce();
  const bad = harness();
  await expect(
    prepareWorkbook(
      {
        ...projection(),
        cell() {
          throw Error("private-key");
        },
      },
      bad.options,
    ),
  ).rejects.toMatchObject({ reason: "value" });
  const stale = harness();
  let current = true;
  await expect(
    prepareWorkbook(projection(), {
      ...stale.options,
      isCurrent: () => current,
      onProgress() {
        current = false;
      },
    }),
  ).rejects.toMatchObject({ reason: "stale" });
  expect(stale.sent.some((message) => message.type === "finish")).toBe(false);
  const early = harness();
  early.abort.abort();
  await expect(
    prepareWorkbook(projection(), early.options),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(early.sent).toHaveLength(0);
});

test.each([
  [100001, 1],
  [1, 513],
  [100000, 13],
])(
  "rejects invalid extent %i × %i before reading or allocating",
  async (rows, columns) => {
    const h = harness();
    const cell = vi.fn(() => ({ kind: "blank" as const }));
    await expect(
      prepareWorkbook({ ...projection(rows, columns), cell }, h.options),
    ).rejects.toMatchObject({ reason: "too-large" });
    expect(cell).not.toHaveBeenCalled();
    expect(h.sent).toHaveLength(0);
  },
);

test("rejects malformed UTF-16 before TextEncoder can substitute replacement characters", async () => {
  const h = harness();
  await expect(
    prepareWorkbook(
      {
        ...projection(),
        cell() {
          return { kind: "text", value: "\ud800" };
        },
      },
      h.options,
    ),
  ).rejects.toMatchObject({ reason: "value" });
  expect(h.sent.some((p) => p.type === "batch")).toBe(false);
});

test("limits worker errors to known reason codes and discards a late file after a finishing abort", async () => {
  const bad = harness(false);
  const failure = prepareWorkbook(projection(), bad.options);
  await vi.waitFor(() => expect(bad.pending.length).toBeGreaterThan(1));
  bad.worker.onmessage!({
    data: {
      type: "error",
      token: bad.sent[0]!.token,
      reason: "private-key",
    } as unknown as Response,
  });
  await expect(failure).rejects.toMatchObject({
    reason: "worker",
    message: "worker",
  });
  const h = harness(false);
  const result = prepareWorkbook(projection(1, 1), h.options);
  await vi.waitFor(() => expect(h.pending.length).toBe(2));
  h.processNext();
  h.processNext();
  expect(h.pending[0]?.type).toBe("finish");
  const late = h.worker.onmessage!;
  h.abort.abort();
  late({
    data: {
      type: "ready",
      token: h.sent[0]!.token,
      blob: new Blob(["private-key"]),
    },
  });
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(h.worker.terminate).toHaveBeenCalledOnce();
});

test("writes short ASCII without an encoding allocation and round trips UTF-8 fallbacks", async () => {
  const h = harness(false);
  const strings = [
    "",
    "ABC-0123",
    "x".repeat(64),
    "\uFEFF01💡",
    "ascii prefix 漢",
    "a".repeat(256),
  ];
  const sheet = {
    ...projection(1, strings.length),
    cell: (_r: number, c: number) => ({
      kind: "text" as const,
      value: strings[c]!,
    }),
  };
  const encode = vi.spyOn(TextEncoder.prototype, "encodeInto");
  const result = prepareWorkbook(sheet, h.options);
  try {
    await vi.waitFor(() => expect(h.pending.length).toBeGreaterThan(1));
    const values: string[] = [];
    for (const p of h.sent)
      if (p.type === "batch")
        unpack(p, (cell) => {
          if (cell.kind === "text") values.push(cell.value);
        });
    expect(values).toEqual(strings);
    expect(encode.mock.calls.map(([value]) => value)).toEqual(strings.slice(3));
  } finally {
    encode.mockRestore();
    h.abort.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  }
});
