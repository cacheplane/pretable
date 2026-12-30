import type { PretableRowId } from "../column-types";
import type {
  PretableHistoryField,
  PretableHistoryLabel,
  PretableHistoryRangeEdit,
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

export interface RangeCapture<
  Id extends PretableRowId,
> extends PretableHistoryRangeEdit<Id> {
  readonly before: Map<Id, PretableHistoryState>;
  count?: number;
}

export function rangeFields<Row extends object, Id extends PretableRowId>(
  budget: Budget,
  range: RangeCapture<Id>,
  cells: readonly { rowId: Id; columnId: string; changes: Partial<Row> }[],
) {
  const { key, columnId, before: captured, mode } = range;
  if (
    captured.size < 2 ||
    cells.length !== captured.size - (mode === "fillDown" ? 1 : 0) ||
    (range.count !== undefined && captured.size !== range.count)
  )
    throw new Refusal("unsupported");
  const columnIds = Object.freeze([columnId]);
  const fields: PretableHistoryField<Id>[] = [];
  const destinations = captured.entries();
  if (mode === "fillDown") destinations.next();
  for (const [rowId, before] of destinations) {
    const cell = cells[fields.length]!;
    if (!Object.is(rowId, cell.rowId) || cell.columnId !== columnId)
      throw new Refusal("unsupported");
    const { changes } = cell;
    checkRecord(changes);
    const keys = Reflect.ownKeys(changes);
    budget.keys(keys.length);
    if (keys.length !== 1 || keys[0] !== key) throw new Refusal("unsupported");
    const after = state(changes, key);
    budget.patch(rowId, key, columnId, before, after, false);
    fields.push(Object.freeze({ rowId, key, columnIds, before, after }));
  }
  return Object.freeze(fields);
}

export function checkRangeValue<Id extends PretableRowId>(
  range: RangeCapture<Id>,
  fields: readonly PretableHistoryField<Id>[],
) {
  const first =
    range.mode === "fillDown"
      ? range.before.values().next().value!
      : fields[0]!.after;
  if (
    !first.present ||
    first.value == null ||
    (typeof first.value === "string" && !first.value.trim()) ||
    (typeof first.value === "number" && !Number.isFinite(first.value)) ||
    fields.some(({ after }) => !equal(first, after))
  )
    throw new Refusal("refused");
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
    const keys = Reflect.ownKeys(changes);
    budget.keys(keys.length);
    for (const key of keys) {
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

function denyMutation(): never {
  throw new Refusal("unsupported");
}

// A getter supplied by the owner must neither modify a staged record nor
// retain a mutable reference to it. Preserve the real record's descriptors.
export function checkIdentity<Row extends object, Id extends PretableRowId>(
  row: Row,
  rowId: Id,
  getRowId: (row: Row) => Id,
  rangeKey?: string | { has(key: string): boolean },
) {
  let consulted = false;
  const handler: ProxyHandler<Row> = {
    set: denyMutation,
    deleteProperty: denyMutation,
    defineProperty: denyMutation,
    preventExtensions: denyMutation,
    setPrototypeOf: denyMutation,
  };
  if (rangeKey !== undefined) {
    // Discover identity dependencies before revealing a range. The owner
    // can derive an ID from a value, a descriptor or the key's presence.
    const tracked = (key: PropertyKey) =>
      typeof rangeKey === "string"
        ? key === rangeKey
        : typeof key === "string" && rangeKey.has(key);
    if (typeof rangeKey !== "string") {
      // Enumerating names can depend on even a currently absent batch key.
      handler.ownKeys = () => {
        consulted = true;
        return Reflect.ownKeys(row);
      };
    }
    handler.get = (target, key, receiver) => {
      if (tracked(key)) consulted = true;
      return Reflect.get(target, key, receiver);
    };
    handler.getOwnPropertyDescriptor = (target, key) => {
      if (tracked(key)) consulted = true;
      return Reflect.getOwnPropertyDescriptor(target, key);
    };
    handler.has = (target, key) => {
      if (tracked(key)) consulted = true;
      return Reflect.has(target, key);
    };
  }
  const view = Proxy.revocable(row, handler);
  try {
    if (!Object.is(getRowId(view.proxy), rowId) || consulted)
      throw new Refusal("unsupported");
  } finally {
    view.revoke();
  }
}

function defineField(row: object, key: string, state: PretableHistoryState) {
  if (state.present)
    Object.defineProperty(row, key, {
      value: state.value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
}

export function prepareRows<Row extends object, Id extends PretableRowId>(
  budget: Budget,
  rows: Map<Id, Row>,
  versions: Map<Id, unknown>,
  fields: readonly PretableHistoryField<Id>[],
  getRowId: (row: Row) => Id,
  guardKeys = false,
) {
  const updates = new Map<Id, Map<string, PretableHistoryState>>();
  for (const { rowId, key, after } of fields) {
    let patch = updates.get(rowId);
    if (!patch) updates.set(rowId, (patch = new Map()));
    patch.set(key, after);
  }
  return Object.freeze(
    Array.from(updates, ([rowId, patch]) => {
      const previousRow = rows.get(rowId)!;
      checkRecord(previousRow);
      const keys = Reflect.ownKeys(previousRow);
      // Reserve for the inverse as well, including any added properties.
      budget.keys(keys.length + patch.size);
      const row = Object.create(Object.getPrototypeOf(previousRow)) as Row;
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(previousRow, key);
        if (!descriptor || !("value" in descriptor))
          throw new Refusal("unsupported");
        if (typeof key === "string" && patch.has(key))
          defineField(row, key, patch.get(key)!);
        else Object.defineProperty(row, key, descriptor);
      }
      for (const [key, after] of patch) {
        if (!Object.hasOwn(previousRow, key)) defineField(row, key, after);
      }
      const keysToGuard = guardKeys ? patch : undefined;
      checkIdentity(previousRow, rowId, getRowId, keysToGuard);
      checkIdentity(row, rowId, getRowId, keysToGuard);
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
export function data(object: object, key: string) {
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
  range = false,
) {
  if (!Array.isArray(actual) || actual.length !== requested.length)
    throw new Refusal("refused");
  return Object.freeze(
    requested.map((field, index) => {
      const candidate = data(actual, String(index));
      if (range) {
        const ids = data(candidate, "columnIds");
        if (
          !Array.isArray(ids) ||
          ids.length !== 1 ||
          data(ids, "0") !== field.columnIds[0]
        )
          throw new Refusal("refused");
      }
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
