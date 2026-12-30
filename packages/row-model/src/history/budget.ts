import type { PretableRowId } from "../column-types";
import type {
  PretableHistoryField,
  PretableHistoryRefusal,
  PretableHistoryState,
} from "./types";

export const MAX_COMMANDS = 100;
export const TOTAL_BYTES = 8 * 1024 * 1024;
const WORK_BYTES = Math.min(TOTAL_BYTES, 1024 * 1024);
const MAX_TARGETS = 10000;

export class Refusal {
  constructor(readonly reason: PretableHistoryRefusal) {}
}

// Deterministic accounting, not a JS heap measurement. Payloads are charged even
// if interned or shared. Fixed costs include array slots and container entries.
export function scalarBytes(value: unknown): number {
  if (value === null) return 8;
  switch (typeof value) {
    case "boolean":
    case "number":
    case "undefined":
      return 8;
    case "string":
      return 8 + value.length * 2;
    case "bigint": {
      // Refuse huge magnitudes before allocating a string proportional to them.
      if (BigInt.asIntN(8 * WORK_BYTES + 1, value) !== value)
        throw new Refusal("limit");
      const magnitude = value < BigInt(0) ? -value : value;
      return 16 + Math.ceil(magnitude.toString(16).length / 2);
    }
    default:
      throw new Refusal("unsupported");
  }
}

function stateBytes(state: PretableHistoryState) {
  return 16 + (state.present ? scalarBytes(state.value) : 0);
}

function header(gesture: string) {
  return 128 + scalarBytes(gesture);
}
function rowBytes(id: PretableRowId) {
  return 48 + scalarBytes(id);
}
function columnBytes(id: string) {
  return 8 + scalarBytes(id);
}

function fieldBytes(
  id: PretableRowId,
  key: string,
  before: PretableHistoryState,
  after: PretableHistoryState,
) {
  return (
    96 +
    scalarBytes(id) +
    scalarBytes(key) +
    stateBytes(before) +
    stateBytes(after)
  );
}

export function commandBytes(
  gesture: string,
  fields: readonly PretableHistoryField<PretableRowId>[],
) {
  let bytes = header(gesture);
  const rows = new Set<PretableRowId>();
  for (const { rowId, key, before, after, columnIds } of fields) {
    if (!rows.has(rowId)) bytes += rowBytes(rowId);
    rows.add(rowId);
    bytes += fieldBytes(rowId, key, before, after);
    for (const column of columnIds) bytes += columnBytes(column);
  }
  return bytes;
}

function count(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Refusal("limit");
  return n;
}

/** One monotonic reservation. No speculative credit for expired temporaries. */
export class Budget {
  private addressed?: number;
  private maxKeys = 0;

  // One reusable own-key list. Its strings belong to the source record.
  keys(count: number) {
    if (count > this.maxKeys) {
      this.charge(16 * (count - this.maxKeys));
      this.maxKeys = count;
    }
  }
  remaining = WORK_BYTES;
  constructor(gesture: string) {
    this.charge(header(gesture));
  }
  get used() {
    return WORK_BYTES - this.remaining;
  }

  charge(bytes: number) {
    if (count(bytes) > this.remaining) throw new Refusal("limit");
    this.remaining -= bytes;
  }

  preflight(height: number, width: number) {
    if (
      this.addressed !== undefined ||
      count(height) > MAX_TARGETS ||
      count(width) > MAX_TARGETS ||
      height * width > MAX_TARGETS
    )
      throw new Refusal("limit");
    this.addressed = height * width;
    this.charge(16 * this.addressed);
  }

  validateCounts(accepted: number, rejected: number, clipped: number) {
    count(clipped);
    const total = count(accepted) + count(rejected);
    if (total > (this.addressed ?? MAX_TARGETS)) throw new Refusal("limit");
    return total;
  }

  cells(accepted: number, rejected: number, clipped: number) {
    const total = this.validateCounts(accepted, rejected, clipped);
    if (this.addressed === undefined) this.preflight(total, 1);
    this.charge(8 * total);
  }

  candidates(row: object, patchSize: number) {
    const keys = Reflect.ownKeys(row);
    // Both candidate records and the final descriptor guard live alongside
    // the draft. Include the largest possible set of newly added keys.
    this.charge(192 + 32 * keys.length + 96 * (keys.length + patchSize));
    this.keys(keys.length + patchSize);
  }

  capture(id: PretableRowId) {
    // Version and source map slots, plus one eventual row draft entry.
    this.charge(48 + rowBytes(id));
  }

  patch(
    id: PretableRowId,
    key: string,
    column: string,
    before: PretableHistoryState,
    after: PretableHistoryState,
    overlap: boolean,
  ) {
    this.charge(
      columnBytes(column) +
        (overlap ? stateBytes(after) : fieldBytes(id, key, before, after)),
    );
  }

  normalized(
    field: PretableHistoryField<PretableRowId>,
    after: PretableHistoryState,
  ) {
    this.charge(fieldBytes(field.rowId, field.key, field.before, after));
    for (const id of field.columnIds) this.charge(columnBytes(id));
  }
}
