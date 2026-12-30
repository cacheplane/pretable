import type { PretableRowId } from "../column-types";
import { Budget, Refusal, scalarBytes } from "./budget";
import { checkIdentity, data, equal, state } from "./command";
import type {
  PretableHistoryField,
  PretableHistoryRangeEdit,
  PretableHistoryResult,
  PretableRowsHistoryOptions,
} from "./types";

// Private surface bridge. A token exposes no version, saved value or row.
export interface BatchToken {
  isCurrent(): boolean;
}
export interface BatchCell {
  readonly token: BatchToken;
  readonly value: unknown;
}
export interface BatchSave<Id extends PretableRowId> extends Pick<
  PretableHistoryRangeEdit<Id>,
  "isCurrent" | "validate"
> {
  readonly cells: readonly BatchCell[];
  readonly extraBytes?: number;
}
export interface BatchLease {
  readonly result: Promise<PretableHistoryResult>;
  cancel(): void;
  isCurrent(): boolean;
}
export interface BatchAccess<Row extends object, Id extends PretableRowId> {
  isCurrent(): boolean;
  row(id: Id): Row | undefined;
  capture(
    id: Id,
    row: Row,
    key: string,
    columnId: string,
  ): BatchToken | undefined;
  fits(cells: readonly BatchCell[], extraBytes?: number): boolean;
  save(input: BatchSave<Id>): BatchLease | undefined;
  matchesPublication(id: Id, snapshot: object): boolean;
}
export interface BatchBridge<Row extends object, Id extends PretableRowId> {
  ɵcaptureBatchAccess(owner: string | number): BatchAccess<Row, Id> | undefined;
}

type Capture<Row extends object, Id extends PretableRowId> = Pick<
  PretableHistoryField<Id>,
  "rowId" | "key" | "before"
> & {
  columnId: string;
  row: Row;
  version: unknown;
};

export type BatchGuard<Id extends PretableRowId> = Pick<
  BatchSave<Id>,
  "isCurrent" | "validate"
>;
export type BatchPrepare<Row extends object, Id extends PretableRowId> = (
  budget: Budget,
  rows: Map<Id, Row>,
  versions: Map<Id, unknown>,
) => readonly PretableHistoryField<Id>[];

function scalar(
  value: unknown,
): asserts value is string | boolean | number | null {
  if (
    value !== null &&
    typeof value !== "string" &&
    typeof value !== "boolean" &&
    !Number.isFinite(value)
  )
    throw new Refusal("unsupported");
}

// Each surface holds only its own captures. Reverting the last field on a
// row releases its source and version without keeping a history lease open.
export function batchAccess<Row extends object, Id extends PretableRowId>(
  options: PretableRowsHistoryOptions<Row, Id>,
  generation: string | number | undefined,
  isCurrent: () => boolean,
  version: (row: Row, id: Id) => unknown,
  launch: (
    guard: BatchGuard<Id>,
    prepare: BatchPrepare<Row, Id>,
  ) => BatchLease | undefined,
): BatchAccess<Row, Id> {
  const captures = new WeakMap<BatchToken, Capture<Row, Id>>();
  function row(id: Id) {
    try {
      if (!isCurrent()) return;
      const value = options.getRow(id);
      if (isCurrent()) return value;
    } catch {
      return;
    }
  }

  function capture(rowId: Id, source: Row, key: string, columnId: string) {
    try {
      if (
        (typeof rowId !== "string" && typeof rowId !== "number") ||
        typeof key !== "string" ||
        typeof columnId !== "string" ||
        !source ||
        row(rowId) !== source
      )
        return;
      const original = version(source, rowId);
      if (original === undefined) return;
      checkIdentity(source, rowId, options.getRowId, new Set([key]));
      const before = state(source, key);
      if (before.present) scalar(before.value);
      const token = Object.freeze({
        isCurrent() {
          try {
            return (
              isCurrent() &&
              options.getRow(rowId) === source &&
              Object.is(version(source, rowId), original) &&
              equal(state(source, key), before) &&
              isCurrent()
            );
          } catch {
            return false;
          }
        },
      });
      if (!token.isCurrent()) return;
      captures.set(token, {
        rowId,
        row: source,
        version: original,
        key,
        columnId,
        before,
      });
      return token;
    } catch {
      return;
    }
  }

  function fields(
    budget: Budget,
    rows: Map<Id, Row>,
    versions: Map<Id, unknown>,
    cells: readonly BatchCell[],
    extraBytes = 0,
  ) {
    if (!Array.isArray(cells) || !cells.length) throw new Refusal("empty");
    const count = cells.length;
    if (count > 16) throw new Refusal("limit");
    budget.cells(count, 0, 0);
    budget.charge(extraBytes);
    const seen = new Map<Id, Set<string>>();
    const columns = new Map<string, string>();
    const keys = new Map<string, string>();
    const result: PretableHistoryField<Id>[] = [];
    for (let index = 0; index < count; index++) {
      const cell = data(cells, String(index));
      const value = data(cell, "value");
      const draft = captures.get(data(cell, "token"));
      if (!draft) throw new Refusal("unsupported");
      const { rowId, row, version, key, columnId, before } = draft;
      scalar(value);
      const after = Object.freeze({ present: true, value } as const);
      if (
        equal(after, before) ||
        seen.get(rowId)?.has(key) ||
        (columns.has(columnId) && columns.get(columnId) !== key) ||
        (keys.has(key) && keys.get(key) !== columnId)
      )
        throw new Refusal("unsupported");
      columns.set(columnId, key);
      keys.set(key, columnId);
      if (!rows.has(rowId)) {
        budget.capture(rowId);
        budget.charge(
          80 + (typeof version === "object" ? 0 : scalarBytes(version)),
        );
        rows.set(rowId, row);
        versions.set(rowId, version);
        seen.set(rowId, new Set());
      } else if (
        rows.get(rowId) !== row ||
        !Object.is(versions.get(rowId), version)
      )
        throw new Refusal("stale");
      seen.get(rowId)!.add(key);
      // Charge both the retained review and the frozen history field, plus
      // the scalar held on the validator's candidate.
      budget.patch(rowId, key, columnId, before, after, false);
      budget.patch(rowId, key, columnId, before, after, false);
      budget.charge(64 + scalarBytes(value));
      result.push(
        Object.freeze({
          rowId,
          key,
          columnIds: Object.freeze([columnId]),
          before,
          after,
        }),
      );
    }
    for (const [id, patch] of seen)
      budget.candidates(rows.get(id)!, patch.size);
    return Object.freeze(result);
  }

  const access: BatchAccess<Row, Id> = {
    row,
    isCurrent,
    capture,
    fits(cells, extraBytes) {
      try {
        const budget = new Budget("edit");
        budget.charge(scalarBytes(options.owner) + scalarBytes(generation));
        const review = fields(budget, new Map(), new Map(), cells, extraBytes);
        if (options.normalize)
          for (const field of review) budget.normalized(field, field.after);
        return true;
      } catch {
        return false;
      }
    },
    save({ cells, isCurrent: origin, validate, extraBytes }) {
      // Launch snapshots every field before invoking any owner callbacks.
      return launch(
        { isCurrent: () => isCurrent() && origin() === true, validate },
        (budget, rows, versions) =>
          fields(budget, rows, versions, cells, extraBytes),
      );
    },
    matchesPublication(id, snapshot) {
      const view = snapshot as {
        ɵmatchesSourceRow?(id: Id, expected: Row | undefined): boolean;
      };
      try {
        return (
          isCurrent() &&
          view.ɵmatchesSourceRow?.(id, options.getRow(id)) === true &&
          isCurrent()
        );
      } catch {
        return false;
      }
    },
  };
  return Object.freeze(access);
}

// Prepared records are initially exact copies of the original descriptors
// with the reviewed patch applied. Preserve that image across writer callbacks
// without freezing application-owned rows or invoking a substituted getter.
export function guardReplacements(rows: readonly { row: object }[]) {
  const expected = rows.map(({ row }) => ({
    row,
    prototype: Object.getPrototypeOf(row),
    fields: Reflect.ownKeys(row).map((key) => ({
      key,
      descriptor: Object.getOwnPropertyDescriptor(row, key)!,
    })),
  }));
  return () => {
    for (const { row, prototype, fields } of expected) {
      const keys = Reflect.ownKeys(row);
      if (
        keys.length !== fields.length ||
        Object.getPrototypeOf(row) !== prototype ||
        !Object.isExtensible(row)
      )
        throw new Refusal("conflict");
      for (let index = 0; index < fields.length; index++) {
        const { key, descriptor } = fields[index]!;
        const actual = Object.getOwnPropertyDescriptor(row, key);
        if (
          keys[index] !== key ||
          !actual ||
          !("value" in actual) ||
          !Object.is(actual.value, descriptor.value) ||
          actual.enumerable !== descriptor.enumerable ||
          actual.writable !== descriptor.writable ||
          actual.configurable !== descriptor.configurable
        )
          throw new Refusal("conflict");
      }
    }
  };
}
