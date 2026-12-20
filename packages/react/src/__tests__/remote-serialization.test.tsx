import {
  createRemoteModel,
  GROUP_COLUMN_ID,
  remoteGroupId,
  type PretableRemoteModelSnapshot,
} from "@pretable/core";
import { expect, test, vi } from "vitest";
import { ROW_SELECT_COLUMN_ID } from "../constants";
import { remoteCopy, remoteCsv } from "../remote/remote-serialization";
import type { ReadColumn } from "../remote/remote-text";
import { loadedRectangle } from "../remote/selection";
import { compileValueFormatters } from "../value-formatting";
import { fixture, remoteColumns, type RemoteRow } from "./remote-fixture";

function options(
  snapshot: PretableRemoteModelSnapshot<RemoteRow>,
  columns: readonly ReadColumn<RemoteRow>[] = remoteColumns,
) {
  return {
    snapshot,
    columns,
    formatters: compileValueFormatters(columns, "en"),
    aggregateId: (id: string) => (id === "amount" ? "sum" : id),
  };
}

const focused = { row: 0, column: 0 };
const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 1 };

test("copies a formatted rectangle as escaped TSV and HTML or just the focused cell", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const args = options(model.getSnapshot(), [
    { id: "label", type: "text", accessor: (row) => "<" + row.amount + ">\t&" },
    { ...remoteColumns[0], numberFormat: { minimumFractionDigits: 2 } },
  ]);
  const result = remoteCopy({ ...args, range, focused });
  expect(result?.text).toBe('"<42>\t&"\t42.00\n"<43>\t&"\t43.00');
  expect(result?.html).toContain("mso-number-format");
  expect(result?.html).toContain("&lt;42&gt;\t&amp;</td><td>42.00</td>");
  expect(
    remoteCopy({ ...args, range: undefined, focused: { row: 2, column: 1 } })
      ?.text,
  ).toBe("44.00");
  expect(
    remoteCopy({ ...args, range: { ...range, endColumn: 2 }, focused }),
  ).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
  model.dispose();
});

test("eviction makes the entire range unavailable without fetching or falling back to focus", async () => {
  const f = fixture(false, 10);
  f.model.dispose();
  const model = createRemoteModel(f.provider, {
    blockSize: 2,
    limits: { payloadEntries: 2 },
  });
  await model.setQuery(f.query);
  const range = loadedRectangle(model.getSnapshot(), focused, {
    row: 1,
    column: 0,
  });
  expect(
    remoteCopy({ ...options(model.getSnapshot()), range, focused })?.text,
  ).toBe("42\n43");
  await model.demandViewport({ start: 8, end: 10 });
  const args = options(model.getSnapshot());
  expect(
    remoteCopy({ ...args, range, focused: { row: 8, column: 0 } }),
  ).toBeUndefined();
  expect(remoteCopy({ ...args, range: undefined, focused })).toBeUndefined();
  expect(remoteCsv({ ...args, selectedIds: [0, 9] })?.file.text).toBe(
    "\uFEFFAmount\r\n51",
  );
  expect(f.read).toHaveBeenCalledTimes(2);
  model.dispose();
});

test("loaded CSV traverses only materialized entries and copy refuses sparse ranges", async () => {
  const { model, query, read } = fixture(false, 1_000_000_000, 2);
  await model.setQuery(query);
  await model.demandViewport({ start: 8, end: 10 });
  const snapshot = model.getSnapshot();
  const readSlot = vi.fn(snapshot.readSlot);
  const args = options({ ...snapshot, readSlot });
  const result = remoteCsv(args);
  expect(result?.file).toEqual({
    text: "\uFEFFAmount\r\n42\r\n43\r\n50\r\n51",
    scope: "loaded",
    rowCount: 4,
    complete: false,
    omissions: [{ kind: "unloaded-rows", scope: "loaded" }],
  });
  expect(result?.filename).toMatch(/-PARTIAL\.csv$/);
  expect(result?.message).toMatch(/partial.*unloaded/i);
  expect(
    remoteCopy({
      ...args,
      range: { ...range, endRow: 9, endColumn: 0 },
      focused,
    }),
  ).toBeUndefined();
  expect(readSlot).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(2);
  model.dispose();
});

test("selected-loaded has no fallback, preserves wire ID distinctions and reports missing IDs", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const args = options(model.getSnapshot());
  expect(remoteCsv({ ...args, selectedIds: [] })).toBeUndefined();
  expect(remoteCsv({ ...args, selectedIds: [-0, "0"] })).toBeUndefined();
  const result = remoteCsv({ ...args, selectedIds: [2, -0, 1] });
  expect(result?.file.text).toBe("\uFEFFAmount\r\n43\r\n44");
  expect(result?.file.complete).toBe(false);
  expect(result?.message).toMatch(/1 .*selected/i);
  expect(result?.filename).toMatch(/-PARTIAL\.csv$/);
  expect(read).toHaveBeenCalledTimes(1);
  model.dispose();
});

test("CSV escapes untrusted raw and formatted values, preserves negative numbers and omits synthetic columns", async () => {
  const { model, query } = fixture(false, 1);
  await model.setQuery(query);
  const accessor = vi.fn((row: RemoteRow) => -row.amount);
  const args = options(model.getSnapshot(), [
    { id: ROW_SELECT_COLUMN_ID },
    { ...remoteColumns[0], accessor },
    {
      id: "computed",
      header: "Formatted",
      value: (row) => row.amount,
      format: () => "=SUM(1,2)",
    },
    { id: "raw", type: "number", accessor: () => "+1" },
    { id: GROUP_COLUMN_ID },
  ]);
  const result = remoteCsv(args);
  expect(result?.file.text).toBe(
    `\uFEFFAmount,Formatted,raw\r\n-42,"'=SUM(1,2)",'+1`,
  );
  expect(accessor).toHaveBeenCalledTimes(1);
  expect(result?.file.complete).toBe(true);
  expect(result?.filename).not.toContain("PARTIAL");
  model.dispose();
});

test("group totals do not prove leaf coverage and collapsed descendants stay out of both CSV scopes", async () => {
  const { model, query, read } = fixture(true, 2, 10, true);
  await model.setQuery(query);
  const args = () =>
    options(model.getSnapshot(), [
      { id: "team", header: "Team", value: () => "member" },
      remoteColumns[0],
    ]);
  const group = (key: number) => remoteGroupId([{ columnId: "amount", key }]);
  model.setExpanded(group(0), true);
  model.setExpanded(group(1), true);
  expect(remoteCsv(args())?.file.complete).toBe(false);
  await model.demandViewport({ start: 0, end: 6 });
  const full = remoteCsv(args());
  expect(full?.file.complete).toBe(true);
  expect(full?.file.text).toBe(
    "\uFEFFTeam,Amount\r\nTeam 0,85\r\nmember,42\r\nmember,43\r\nTeam 1,85\r\nmember,44\r\nmember,45",
  );
  expect(remoteCopy({ ...args(), range, focused })?.text).toBe(
    "Team 0\t85\nmember\t42",
  );
  expect(
    remoteCopy({ ...args(), range: undefined, focused: { row: 0, column: 1 } })
      ?.text,
  ).toBe("85");
  expect(
    remoteCopy({ ...args(), range: { ...range, startColumn: 1 }, focused })
      ?.text,
  ).toBe("85\n42");
  model.setExpanded(group(0), false);
  read.mockClear();
  const partial = remoteCsv(args());
  expect(partial?.file.text).toBe(
    "\uFEFFTeam,Amount\r\nTeam 0,85\r\nTeam 1,85\r\nmember,44\r\nmember,45",
  );
  expect(partial?.file.omissions).toContainEqual(
    expect.objectContaining({ kind: "collapsed-groups" }),
  );
  expect(partial?.message).toMatch(/collapsed/i);
  expect(partial?.filename).toMatch(/-PARTIAL\.csv$/);
  const selected = remoteCsv({ ...args(), selectedIds: [0, 2] });
  expect(selected?.file.text).toBe("\uFEFFTeam,Amount\r\nmember,44");
  expect(selected?.message).toMatch(/1 .*selected/i);
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});

test("an error slot in the middle of a range prevents copy and never appears in loaded CSV", async () => {
  const { model, query, read } = fixture(false, 4, 1);
  await model.setQuery(query);
  await model.demandViewport({ start: 2, end: 4 });
  read.mockResolvedValueOnce({ ok: false, error: { code: "timeout" } });
  await model.demandViewport({ start: 1, end: 2 });
  const snapshot = model.getSnapshot();
  expect(snapshot.readSlot(1)?.kind).toBe("error");
  const args = options(snapshot);
  read.mockClear();
  expect(
    remoteCopy({
      ...args,
      range: { ...range, endRow: 2, endColumn: 0 },
      focused,
    }),
  ).toBeUndefined();
  expect(remoteCsv(args)?.file.text).toBe("\uFEFFAmount\r\n42\r\n44\r\n45");
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});

test("stale publications cannot supply copy or loaded export", async () => {
  const { model, query, provider } = fixture();
  await model.setQuery(query);
  vi.spyOn(provider, "open").mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await model.refresh();
  const snapshot = model.getSnapshot();
  expect(snapshot.readSlot(0)?.kind).toBe("loaded");
  const args = options(snapshot);
  expect(remoteCopy({ ...args, range: undefined, focused })).toBeUndefined();
  expect(remoteCsv(args)).toBeUndefined();
  model.dispose();
});

test("includes aggregates in a column shared with the group label", async () => {
  const { model, query } = fixture(true, 1, 10, true);
  await model.setQuery(query);
  const source = options(model.getSnapshot());
  expect(remoteCopy({ ...source, focused, range: undefined })?.text).toBe(
    "Team 0 · 85",
  );
  expect(remoteCsv(source)?.file.text).toContain("Team 0 · 85");
  model.dispose();
});
