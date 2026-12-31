import { afterEach, describe, expect, test, vi } from "vitest";

import {
  PretableRowModelError,
  createColumnHelper,
  createLocalRowModel,
  type PretableMutationResult,
  type PretableRowModel,
  type PretableRowIntegrityDiagnostic,
} from "../index";

interface Row {
  id: number;
  label: string;
}

const helper = createColumnHelper<Row>();
const columns = [helper.accessor("label", { type: "text" })] as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("local row integrity", () => {
  test.each([
    ["development", "frozen"],
    ["production", "unchecked"],
  ])("shares deeply frozen ordinary inspections in %s", async (env, kind) => {
    vi.stubEnv("NODE_ENV", env);
    vi.resetModules();
    const { inspectRowIntegrity } = await import("../row-integrity");
    const first = inspectRowIntegrity({}, 1, undefined, false);
    const second = inspectRowIntegrity(Object.freeze({}), 2, undefined, false);

    expect(first).toEqual({
      integrity: { kind },
      sameReferenceMutation: false,
    });
    expect(second).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.integrity)).toBe(true);
  });

  test("keeps fingerprints and mutation diagnostics local to each row", async () => {
    const { inspectRowIntegrity } = await import("../row-integrity");
    const inspect = (id: number) => {
      const row = Object.preventExtensions({ label: "before" });
      const before = inspectRowIntegrity(row, id, undefined, false);
      row.label = "after";
      return inspectRowIntegrity(row, id, before.integrity, true);
    };
    const first = inspect(1);
    const second = inspect(2);

    expect(first.integrity.fingerprint).not.toBe(second.integrity.fingerprint);
    expect(first.diagnostic?.rowId).toBe(1);
    expect(second.diagnostic?.rowId).toBe(2);
  });

  test("shallow-freezes ordinary extensible rows before publication in development", () => {
    const nested = { mutable: true };
    const row: Row & { nested: typeof nested } = {
      id: 1,
      label: "one",
      nested,
    };
    const input = [row];
    const model = createLocalRowModel({
      rows: input,
      columns,
      getRowId: (value) => value.id,
    });

    expect(Object.isFrozen(row)).toBe(true);
    expect(Object.isFrozen(nested)).toBe(false);
    expect(Object.isFrozen(input)).toBe(false);
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({ row });
  });

  test("shallow-freezes safely extensible class instances", () => {
    class ClassRow implements Row {
      constructor(
        readonly id: number,
        public label: string,
      ) {}
    }
    const row = new ClassRow(1, "one");
    const model = createLocalRowModel({ rows: [row], columns });

    expect(Object.isFrozen(row)).toBe(true);
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({ row });
  });

  test("falls back to fingerprints when an extensible proxy cannot be frozen", () => {
    const diagnostics: PretableRowIntegrityDiagnostic<number>[] = [];
    const target = { id: 1, label: "before" };
    const preventExtensions = vi.fn(() => {
      throw new Error("freeze refused");
    });
    const row = new Proxy(target, { preventExtensions });
    const model = createLocalRowModel({
      rows: [row],
      columns,
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({ row });
    expect(Object.isExtensible(target)).toBe(true);
    expect(preventExtensions).toHaveBeenCalledTimes(1);
    const previousSnapshot = model.getState().snapshot;
    const previousPublicRow = previousSnapshot.rowAt(0);

    target.label = "after";
    expect(model.setRows([row])).toMatchObject({ revision: 1, updated: 1 });
    expect(preventExtensions).toHaveBeenCalledTimes(3);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "same-reference-row-mutation",
        rowId: 1,
      }),
    ]);
    expect(model.getState().snapshot.rowAt(0)).not.toBe(previousPublicRow);
    expect(previousSnapshot.rowAt(0)).toBe(previousPublicRow);
    const capturedVisibleRow = previousSnapshot.rowAt(0);
    expect(capturedVisibleRow?.kind).toBe("data");
    if (capturedVisibleRow?.kind === "data") {
      expect(capturedVisibleRow.row.label).toBe("after");
    }
  });

  test("publishes before a diagnostic callback disposes the model", () => {
    const target = { id: 1, label: "before" };
    const row = new Proxy(target, {
      preventExtensions: () => {
        throw new Error("freeze refused");
      },
    });
    const diagnostic = vi.fn(() => model.dispose());
    const model: PretableRowModel<Row, number, typeof columns> =
      createLocalRowModel({
        rows: [row],
        columns,
        onDiagnostic: diagnostic,
      });
    expect(diagnostic).not.toHaveBeenCalled();

    target.label = "after";
    const result = model.setRows([row]);

    expect(result).toMatchObject({
      previousRevision: 0,
      revision: 1,
      updated: 1,
    });
    expect(diagnostic).toHaveBeenCalledTimes(1);
    expect(model.getState().status).toEqual({ kind: "disposed" });
    expect(model.getState().snapshot.revision).toBe(1);
    expect(() => model.setRows([row])).toThrowError(
      expect.objectContaining({ code: "disposed-model" }),
    );
  });

  test("orders a diagnostic callback's nested setRows after the outer commit", () => {
    const target = { id: 1, label: "before" };
    const row = new Proxy(target, {
      preventExtensions: () => {
        throw new Error("freeze refused");
      },
    });
    let nestedResult: PretableMutationResult<number> | undefined;
    const diagnostic = vi.fn(() => {
      nestedResult = model.setRows([{ id: 1, label: "nested" }]);
    });
    const model: PretableRowModel<Row, number, typeof columns> =
      createLocalRowModel({
        rows: [row],
        columns,
        onDiagnostic: diagnostic,
      });

    target.label = "outer";
    const outerResult = model.setRows([row]);

    expect(outerResult).toMatchObject({
      previousRevision: 0,
      revision: 1,
      updated: 1,
    });
    expect(nestedResult).toMatchObject({
      previousRevision: 1,
      revision: 2,
      updated: 1,
    });
    expect(diagnostic).toHaveBeenCalledTimes(1);
    expect(model.getState().snapshot.revision).toBe(2);
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({
      row: expect.objectContaining({ label: "nested" }),
    });
  });

  test("isolates a throwing diagnostic after committing it exactly once", () => {
    const target = { id: 1, label: "before" };
    const row = new Proxy(target, {
      preventExtensions: () => {
        throw new Error("freeze refused");
      },
    });
    const diagnostic = vi.fn(() => {
      throw new Error("diagnostic failed");
    });
    const model = createLocalRowModel({
      rows: [row],
      columns,
      onDiagnostic: diagnostic,
    });

    target.label = "after";
    expect(() => model.setRows([row])).not.toThrow();
    expect(diagnostic).toHaveBeenCalledTimes(1);
    expect(model.getState().snapshot.revision).toBe(1);
  });

  test("diagnoses same-reference mutation of a non-extensible row and reevaluates it", () => {
    const diagnostics: PretableRowIntegrityDiagnostic<number>[] = [];
    const accessor = vi.fn((row: Row) => row.label);
    const activeColumns = [
      helper.accessor("label", accessor, { type: "text" }),
    ] as const;
    const row = Object.preventExtensions({ id: 1, label: "before" });
    const model = createLocalRowModel({
      rows: [row],
      columns: activeColumns,
      getRowId: (value) => value.id,
      query: {
        filters: [{ columnId: "label", operator: "equals", value: "after" }],
        sort: [],
        rowGroups: [],
      },
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    expect(model.getState().snapshot.visibleRowCount).toBe(0);
    expect(accessor).toHaveBeenCalledTimes(1);

    row.label = "after";
    const result = model.setRows([row]);

    expect(result).toMatchObject({
      previousRevision: 0,
      revision: 1,
      updated: 1,
    });
    expect(model.getState().snapshot.visibleRowCount).toBe(1);
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({ row });
    expect(accessor).toHaveBeenCalledTimes(2);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "same-reference-row-mutation",
        rowId: 1,
      }),
    ]);
  });

  test("wraps hostile row introspection and getters as structured model errors", () => {
    const hostileOwnKeys = new Proxy(
      Object.preventExtensions({ id: 1, label: "x" }),
      {
        ownKeys: () => {
          throw new Error("ownKeys trap");
        },
      },
    );
    expect(() =>
      createLocalRowModel({
        rows: [hostileOwnKeys],
        columns,
        getRowId: (row) => row.id,
      }),
    ).toThrowError(PretableRowModelError);

    const getterRow = Object.preventExtensions(
      Object.defineProperties(
        {},
        {
          id: { enumerable: true, value: 2 },
          label: {
            enumerable: true,
            get: () => {
              throw new Error("getter");
            },
          },
        },
      ),
    ) as Row;
    expect(() =>
      createLocalRowModel({
        rows: [getterRow],
        columns,
        getRowId: (row) => row.id,
        query: {
          filters: [{ columnId: "label", operator: "equals", value: "x" }],
          sort: [],
          rowGroups: [],
        },
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "accessor-failed",
        rowId: 2,
        columnId: "label",
      }),
    );
  });

  test("does no row scan or freeze in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { createLocalRowModel: createProductionModel } =
      await import("../create-local-row-model");
    const row = { id: 1, label: "one" };
    const ownKeys = vi.fn(Reflect.ownKeys);
    const proxy = new Proxy<Row>(row, {
      ownKeys: (target) => ownKeys(target),
    });
    const model = createProductionModel({
      rows: [proxy],
      columns,
      getRowId: (value: Row) => value.id,
    });

    expect(Object.isFrozen(row)).toBe(false);
    expect(ownKeys).not.toHaveBeenCalled();
    expect(model.getState().snapshot.rowAt(0)).toMatchObject({ row: proxy });
  });
});
