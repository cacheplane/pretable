import type { PretableRowId } from "../column-types";
import type {
  PretableHistoryField,
  PretableHistoryLabel,
  PretableHistoryState,
} from "./types";
import { Refusal, type Budget } from "./budget";

export interface Command<Id extends PretableRowId> {
  readonly bytes: number;
  readonly commandId: number;
  readonly label: PretableHistoryLabel;
  readonly fields: readonly PretableHistoryField<Id>[];
}

function checkRecord(row: object) {
  const prototype = Object.getPrototypeOf(row);
  if (prototype !== null && prototype !== Object.prototype)
    throw new Refusal("unsupported");
}

function checkScalar(value: unknown) {
  if (
    value !== null &&
    !["string", "number", "bigint", "boolean", "undefined"].includes(
      typeof value,
    )
  )
    throw new Refusal("unsupported");
}

export function equal(a: PretableHistoryState, b: PretableHistoryState) {
  return a.present ? b.present && Object.is(a.value, b.value) : !b.present;
}

export function state(row: object, key: string): PretableHistoryState {
  const descriptor = Object.getOwnPropertyDescriptor(row, key);
  if (descriptor) {
    if (!descriptor.enumerable || !("value" in descriptor))
      throw new Refusal("unsupported");
    checkScalar(descriptor.value);
  }
  return descriptor
    ? Object.freeze({ present: true, value: descriptor.value })
    : Object.freeze({ present: false });
}

export function coalesce<Row extends object, Id extends PretableRowId>(
  budget: Budget,
  rows: Map<Id, Row>,
  cells: readonly { rowId: Id; columnId: string; changes: Partial<Row> }[],
) {
  const byRow = new Map<Id, Map<string, number>>();
  const fields: Array<{
    rowId: Id;
    key: string;
    before: PretableHistoryState;
    after: PretableHistoryState;
    columnIds: string[];
  }> = [];
  for (const { rowId, columnId, changes } of cells) {
    if (typeof columnId !== "string") throw new Refusal("unsupported");
    let positions = byRow.get(rowId);
    if (!positions) byRow.set(rowId, (positions = new Map()));
    checkRecord(changes);
    for (const key of Reflect.ownKeys(changes)) {
      if (typeof key !== "string") throw new Refusal("unsupported");
      const index = positions.get(key) ?? fields.length;
      const original = fields[index];
      const before = original?.before ?? state(rows.get(rowId)!, key);
      const after = state(changes, key);
      budget.patch(rowId, key, columnId, before, after, !!original);
      if (original) {
        original.columnIds.push(columnId);
        original.after = after;
      } else {
        positions.set(key, index);
        fields.push({ rowId, key, before, after, columnIds: [columnId] });
      }
    }
  }
  for (const field of fields) {
    Object.freeze(field.columnIds);
    Object.freeze(field);
  }
  return Object.freeze(fields);
}

export function prepareRows<Row extends object, Id extends PretableRowId>(
  rows: Map<Id, Row>,
  versions: Map<Id, unknown>,
  fields: readonly PretableHistoryField<Id>[],
  getRowId: (row: Row) => Id,
) {
  const drafts = new Map<Id, PropertyDescriptorMap>();
  for (const { rowId, key, after } of fields) {
    let descriptors = drafts.get(rowId);
    if (!descriptors) {
      const source = rows.get(rowId)!;
      checkRecord(source);
      descriptors = Object.getOwnPropertyDescriptors(source);
      // getRowId can read any source property. Reject accessors before invoking it.
      for (const name of Reflect.ownKeys(descriptors)) {
        if (!("value" in descriptors[name])) throw new Refusal("unsupported");
      }
      if (!Object.is(getRowId(source), rowId)) throw new Refusal("unsupported");
      drafts.set(rowId, descriptors);
    }
    // Change the descriptor map, so even frozen records can be replaced safely.
    if (after.present)
      Object.defineProperty(descriptors, key, {
        value: {
          value: after.value,
          writable: true,
          enumerable: true,
          configurable: true,
        },
        configurable: true,
        enumerable: true,
      });
    else Reflect.deleteProperty(descriptors, key);
  }
  return Object.freeze(
    Array.from(drafts, ([rowId, descriptors]) => {
      const previousRow = rows.get(rowId)!;
      const row = Object.create(
        Object.getPrototypeOf(previousRow),
        descriptors,
      ) as Row;
      if (!Object.is(getRowId(row), rowId)) throw new Refusal("unsupported");
      return Object.freeze({
        rowId,
        row,
        previousRow,
        version: versions.get(rowId),
      });
    }),
  );
}

// Copy only validated scalar data. Never retain the normalizer's objects or metadata.
function data(object: object, key: string) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor?.enumerable || !("value" in descriptor))
    throw new Refusal("unsupported");
  return descriptor.value;
}

function checkedState(input: PretableHistoryState): PretableHistoryState {
  checkRecord(input);
  const present = data(input, "present");
  if (present === false) return Object.freeze({ present: false });
  if (present !== true) throw new Refusal("unsupported");
  const value = data(input, "value");
  checkScalar(value);
  return Object.freeze({ present: true, value });
}

export function normalized<Id extends PretableRowId>(
  budget: Budget,
  requested: readonly PretableHistoryField<Id>[],
  actual: readonly PretableHistoryField<Id>[] | false,
) {
  if (!Array.isArray(actual) || actual.length !== requested.length)
    throw new Refusal("refused");
  return Object.freeze(
    requested.map((field, index) => {
      const candidate = data(actual, String(index));
      if (
        !Object.is(data(candidate, "rowId"), field.rowId) ||
        data(candidate, "key") !== field.key ||
        !equal(checkedState(data(candidate, "before")), field.before)
      )
        throw new Refusal("refused");
      const after = checkedState(data(candidate, "after"));
      budget.normalized(field, after);
      return Object.freeze({ ...field, after });
    }),
  );
}
