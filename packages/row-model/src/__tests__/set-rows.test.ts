import { describe, expect, test, vi } from "vitest";

import {
  PretableDisposedModelError,
  createColumnHelper,
  createLocalRowModel,
} from "../index";

interface Row {
  id: number;
  value: number;
  label: string;
}
const helper = createColumnHelper<Row>();

describe("setRows incremental replacement", () => {
  test("checks late duplicates and reorders after an unchanged slot prefix", () => {
    const rows = Array.from({ length: 1026 }, (_, id) => ({
      id,
      label: String(id),
      value: id,
    }));
    const getRowId = vi.fn((row: Row) => row.id);
    const model = createLocalRowModel({
      columns: [helper.accessor("value", { type: "number" })],
      rows,
      getRowId,
    });
    getRowId.mockClear();
    expect(() => model.setRows([...rows.slice(0, -1), rows[0]!])).toThrow(
      /Duplicate row ID 0/,
    );
    expect(getRowId).toHaveBeenCalledTimes(rows.length);
    expect(model.getState().snapshot.revision).toBe(0);
    const swapped = [...rows.slice(0, -2), rows[1025]!, rows[1024]!];
    model.setRows(swapped);
    expect(model.getState().snapshot.dataRowAt(1024)?.rowId).toBe(1025);
    expect(model.setRows(swapped)).toMatchObject({ unchanged: rows.length });
    expect(model.setRows(rows.slice(0, -1))).toMatchObject({ removed: 1 });
    expect(model.getState().snapshot.dataRowAt(1024)?.rowId).toBe(1024);
    model.dispose();
  });

  test("rejects nested setRows from getRowId while allowing caught outer work", () => {
    let armed = false;
    let nestedError: unknown;
    const getRowId = (row: Row) => {
      if (armed) {
        try {
          model.setRows([]);
        } catch (error) {
          nestedError = error;
        }
      }
      return row.id;
    };
    const columns = [helper.accessor("value", { type: "number" })] as const;
    const model = createLocalRowModel({
      rows: [{ id: 1, value: 1, label: "one" }],
      columns,
      getRowId,
    });
    armed = true;

    expect(
      model.setRows([{ id: 1, value: 2, label: "changed" }]),
    ).toMatchObject({ revision: 1, updated: 1 });
    expect(nestedError).toMatchObject({
      code: "reentrant-mutation",
      operation: "set-rows",
      activeOperation: "set-rows",
    });
    expect(model.getState().snapshot.sourceRowCount).toBe(1);
  });
  test("scans IDs once, reuses unchanged references, and reevaluates changed references", () => {
    const value = vi.fn((row: Row) => row.value);
    const getRowId = vi.fn((row: Row) => row.id);
    const columns = [
      helper.accessor("value", value, { type: "number" }),
    ] as const;
    const first = { id: 1, value: 1, label: "one" };
    const second = { id: 2, value: 2, label: "two" };
    const model = createLocalRowModel({
      rows: [first, second],
      columns,
      getRowId,
      query: {
        filters: [],
        sort: [{ columnId: "value", direction: "asc" }],
        rowGroups: [],
      },
    });
    const firstPublic = model.getState().snapshot.rowAt(0);
    getRowId.mockClear();
    value.mockClear();

    expect(model.setRows([first, { ...second, label: "TWO" }])).toMatchObject({
      updated: 1,
      unchanged: 1,
      revision: 1,
    });
    expect(getRowId).toHaveBeenCalledTimes(2);
    expect(value).toHaveBeenCalledTimes(1);
    expect(model.getState().snapshot.rowAt(0)).toBe(firstPublic);
  });

  test("treats incoming order as authoritative for stable ties", () => {
    const columns = [helper.accessor("value", { type: "number" })] as const;
    const one = { id: 1, value: 0, label: "one" };
    const two = { id: 2, value: 0, label: "two" };
    const model = createLocalRowModel({ rows: [one, two], columns });

    model.setRows([two, one]);

    expect(model.getState().snapshot.range(0, 2)).toMatchObject([
      { rowId: 2, sourceIndex: 0 },
      { rowId: 1, sourceIndex: 1 },
    ]);
  });

  test("reorders same references by source tie without reevaluating dependencies", () => {
    const value = vi.fn((row: Row) => row.value);
    const columns = [
      helper.accessor("value", value, { type: "number" }),
    ] as const;
    const one = { id: 1, value: 0, label: "one" };
    const two = { id: 2, value: 0, label: "two" };
    const model = createLocalRowModel({
      rows: [one, two],
      columns,
      query: {
        filters: [{ columnId: "value", operator: "gte", value: 0 }],
        sort: [{ columnId: "value", direction: "asc" }],
        rowGroups: [],
      },
    });
    value.mockClear();

    model.setRows([two, one]);

    expect(value).not.toHaveBeenCalled();
    expect(model.getState().snapshot.range(0, 2)).toMatchObject([
      { rowId: 2, sourceIndex: 0 },
      { rowId: 1, sourceIndex: 1 },
    ]);
  });

  test("reevaluates each row once when same-reference mutation invalidates the plan cache", () => {
    const value = vi.fn((row: Row) => row.value);
    const columns = [
      helper.accessor("value", value, { type: "number" }),
    ] as const;
    const mutable = Object.preventExtensions({
      id: 1,
      value: 1,
      label: "one",
    });
    const other = { id: 2, value: 2, label: "two" };
    const model = createLocalRowModel({
      rows: [mutable, other],
      columns,
      query: {
        filters: [],
        sort: [{ columnId: "value", direction: "asc" }],
        rowGroups: [],
      },
    });
    mutable.value = 3;
    value.mockClear();

    expect(model.setRows([mutable, { ...other, label: "TWO" }])).toMatchObject({
      revision: 1,
      updated: 2,
    });
    expect(value).toHaveBeenCalledTimes(2);
  });

  test("rejects duplicates before freezing or publishing and guards disposal", () => {
    const columns = [helper.accessor("value", { type: "number" })] as const;
    const model = createLocalRowModel({ rows: [], columns });
    const duplicate = [
      { id: 1, value: 1, label: "one" },
      { id: 1, value: 2, label: "duplicate" },
    ];
    const before = model.getState();
    expect(() => model.setRows(duplicate)).toThrowError(
      expect.objectContaining({ code: "duplicate-row-id" }),
    );
    expect(duplicate.every(Object.isExtensible)).toBe(true);
    expect(model.getState()).toBe(before);
    model.dispose();
    expect(() => model.setRows([])).toThrowError(PretableDisposedModelError);
  });
});
