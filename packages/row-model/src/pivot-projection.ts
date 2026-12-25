import type {
  PretableAggregator,
  PretableGroupKey,
  PretableRowId,
} from "./column-types";
import { describeValue } from "./distinct-values";
import { rowPassesFilter } from "./filter-membership";
import type { RevisionRoot } from "./internal-types";
import { aggregateTreeBuiltinAggregators } from "./persistent/aggregate-tree";
import type {
  PretableMultiPivotConfig,
  PretablePivotAxis,
  PretablePivotCell,
  PretablePivotConfig,
  PretablePivotFailure,
  PretablePivotMeasure,
  PretablePivotMeasureDescriptor,
  PretablePivotRecord,
  PretablePivotScopeSnapshot,
} from "./pivot-types";

export class PivotError extends Error {
  constructor(readonly reason: PretablePivotFailure["reason"]) {
    super(reason);
  }
}

// Estimate owned storage, including Map slots, array spare capacity, label/key
// text, working space and one page. The exact binary64 sum needs up to ~270
// bytes of BigInt payload in addition to its state object and counters.
const LIMIT = 32 * 1024 * 1024;
export class PivotBudget {
  private bytes = 0;
  private closed = false;
  constructor(private readonly owner?: PivotBudget) {}
  close() {
    this.release(this.bytes);
    this.closed = true;
  }
  reserve(bytes: number) {
    if (this.closed) throw new PivotError("stale");
    if (bytes > LIMIT - this.bytes) throw new PivotError("memory");
    this.owner?.reserve(bytes);
    this.bytes += bytes;
  }
  release(bytes: number) {
    this.owner?.release(bytes);
    this.bytes -= bytes;
  }
}

interface Column<TRow> {
  readonly id: string;
  readonly type: string;
  readonly accessor: (row: TRow) => unknown;
}
export type PivotInput =
  { single: PretablePivotConfig } | { multi: PretableMultiPivotConfig };

interface Plan<TRow> {
  readonly config: PretablePivotConfig | PretableMultiPivotConfig;
  readonly measures: readonly PretablePivotMeasureDescriptor[];
  readonly fields: readonly Column<TRow>[];
  /** Index into fields, or -1 for a fieldless count. */
  readonly fieldIndices: readonly number[];
  readonly rows: Column<TRow>;
  readonly columns: Column<TRow>;
  readonly details: readonly Column<TRow>[];
  readonly includeRowIds: boolean;
}

export function pivotPlan<TRow>(
  input: PivotInput,
  scope: PretablePivotScopeSnapshot,
  derivations: readonly unknown[],
  budget: PivotBudget,
): Plan<TRow> {
  const columns = derivations as readonly Column<TRow>[];
  const field = (id: string) => {
    const column = columns.find((c) => c.id === id);
    if (!column || !scope.pivotFields.includes(id))
      throw new PivotError("invalid-config");
    return column;
  };
  const { rows, columns: cols } =
    "single" in input ? input.single : input.multi;
  const requested =
    "single" in input ? [input.single.measure] : input.multi.measures;
  if (rows === cols || !Array.isArray(requested))
    throw new PivotError("invalid-config");
  // Snapshot the upper bound before any host-defined property reads.
  const width = requested.length;
  if (
    "multi" in input &&
    (!Number.isSafeInteger(width) || width < 2 || width > 4)
  )
    throw new PivotError("invalid-config");
  const row = field(rows),
    col = field(cols);
  budget.reserve(
    4096 +
      scope.detailFields.length * 64 +
      4 * (rows.length + cols.length) +
      512 * width,
  );
  const fields = [row, col];
  const fieldIndices: number[] = [];
  const definitions: PretablePivotMeasure[] = [];
  const measures: PretablePivotMeasureDescriptor[] = [];
  for (let i = 0; i < width; i++) {
    if (!Object.prototype.hasOwnProperty.call(requested, i))
      throw new PivotError("invalid-config");
    const measure: PretablePivotMeasure = requested[i];
    const kind = measure?.kind;
    if (!["count", "sum", "avg", "min", "max"].includes(kind))
      throw new PivotError("invalid-config");
    const value = kind === "count" ? undefined : field(measure.field);
    if (value && value.type !== "number")
      throw new PivotError("invalid-config");
    budget.reserve(6 * (value?.id.length ?? 0));
    const key = frame("M", kind) + frame("F", value?.id ?? "");
    if (measures.some((m) => m.key === key))
      throw new PivotError("invalid-config");
    const definition = Object.freeze(
      kind === "count" ? { kind } : { kind, field: value!.id },
    );
    definitions.push(definition);
    measures.push(Object.freeze({ ...definition, key }));
    if (value && !fields.includes(value)) fields.push(value);
    fieldIndices.push(value ? fields.indexOf(value) : -1);
  }
  // Resolve each approved field once, in allowlist order. Consuming entries
  // also rejects duplicates. Array iteration by index never skips holes.
  const indexBytes = 96 * columns.length;
  budget.reserve(indexBytes);
  const byId = new Map<string, Column<TRow>>();
  for (const column of columns) byId.set(column.id, column);
  const details: Column<TRow>[] = [];
  for (let i = 0; i < scope.detailFields.length; i++) {
    const id = scope.detailFields[i];
    if (
      !Object.prototype.hasOwnProperty.call(scope.detailFields, i) ||
      typeof id !== "string"
    )
      throw new PivotError("unavailable");
    const column = byId.get(id);
    if (!column) throw new PivotError("unavailable");
    byId.delete(id);
    budget.reserve(2 * id.length);
    details.push(column);
  }
  budget.release(indexBytes);
  const config =
    "single" in input
      ? Object.freeze({ rows, columns: cols, measure: definitions[0] })
      : Object.freeze({
          rows,
          columns: cols,
          // Length was checked before copying each definition.
          measures: Object.freeze(
            definitions,
          ) as PretableMultiPivotConfig["measures"],
        });
  return {
    config,
    rows: row,
    columns: col,
    measures: Object.freeze(measures),
    fields,
    fieldIndices,
    details,
    includeRowIds: scope.includeRowIds === true,
  };
}

// Avoid constructing decimal strings (or negating an unbounded input) to
// measure a bigint. Bound a single conversion to 4,096 digits plus its sign.
const BIGINT_DIGITS = 4096;
const BIGINT_LIMIT = BigInt(10) ** BigInt(BIGINT_DIGITS);
const BIGINT_MIN = -BIGINT_LIMIT;
const SMALL_BIGINT = BigInt(10) ** BigInt(20);
function scalar(value: unknown): PretableGroupKey {
  if (
    typeof value === "bigint" &&
    (value <= BIGINT_MIN || value >= BIGINT_LIMIT)
  )
    throw new PivotError("memory");
  if (
    value == null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string" ||
    typeof value === "bigint"
  )
    return value;
  throw new PivotError("unsupported-value");
}
function textBytes(value: PretableGroupKey) {
  if (typeof value === "string") return 2 * value.length;
  if (typeof value !== "bigint") return 0;
  const digits =
    value > -SMALL_BIGINT && value < SMALL_BIGINT ? 20 : BIGINT_DIGITS;
  return 2 * (digits + 1);
}
function numericValue(value: unknown) {
  return typeof value === "number" && !Number.isNaN(value) ? value : undefined;
}
function exclusion(value: unknown): PretablePivotRecord["reason"] {
  if (value == null) return "missing";
  if (typeof value !== "number") return "non-numeric";
  return numericValue(value) === undefined ? "nan" : null;
}

interface Bucket {
  matchCount: number;
  values: Accumulator[];
}
interface Accumulator {
  contributorCount: number;
  state: unknown;
  value: number | null;
}
interface Member {
  axis: PretablePivotAxis;
  total: Bucket;
}
function frame(tag: string, value: string) {
  return tag + value.length + ":" + value;
}
function coordinate(key: string | null) {
  return key === null ? "T" : frame("K", key);
}

export interface Projection<TRow> {
  readonly revision: number;
  readonly plan: Plan<TRow>;
  readonly rows: readonly PretablePivotAxis[];
  readonly columns: readonly PretablePivotAxis[];
  lookup(
    row: string | null,
    column: string | null,
    measureIndex: number,
  ): PretablePivotCell | undefined;
}

export function* project<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: RevisionRoot<TRow, TRowId, TColumns>,
  plan: Plan<TRow>,
  budget: PivotBudget,
  check: () => void,
): Generator<void, Projection<TRow>> {
  const width = plan.measures.length;
  const aggregates = plan.measures.map(
    ({ kind }) =>
      aggregateTreeBuiltinAggregators[kind] as PretableAggregator<
        object,
        unknown,
        unknown,
        number | null
      >,
  );
  const stateBytes = plan.measures.reduce(
    (bytes, { kind }) => bytes + (kind === "avg" || kind === "sum" ? 352 : 64),
    0,
  );
  const buckets: Bucket[] = [];
  function bucket(): Bucket {
    // Retain the per-measure estimate after releasing aggregate states.
    // The shared match count and accumulator array cost extra per bucket.
    budget.reserve(48 + 192 * width + stateBytes);
    const b = {
      matchCount: 0,
      values: aggregates.map((aggregate) => ({
        contributorCount: 0,
        value: null,
        state: aggregate.init(),
      })),
    };
    buckets.push(b);
    return b;
  }
  const grand = bucket();
  const rows: PretablePivotAxis[] = [],
    columns: PretablePivotAxis[] = [];
  const byRow = new Map<string, Member>(),
    byColumn = new Map<string, Member>();
  const rowValues = new Map<PretableGroupKey, Member>(),
    columnValues = new Map<PretableGroupKey, Member>();
  const cells = new Map<number, Bucket>();
  function member(value: PretableGroupKey, isColumn: boolean) {
    const byValue = isColumn ? columnValues : rowValues;
    const found = byValue.get(value);
    if (found) return found;
    if (isColumn && (columns.length + 1) * width > 100)
      throw new PivotError("columns");
    const axis = isColumn ? columns : rows;
    // Value, typed key, temporary address and indexes including the margin.
    budget.reserve(352 + textBytes(value) * 3);
    const key = describeValue(value).id;
    const entry = {
      axis: Object.freeze({
        key,
        value: value === 0 ? 0 : value,
        index: axis.length,
      }),
      total: bucket(),
    };
    axis.push(entry.axis);
    byValue.set(value, entry);
    (isColumn ? byColumn : byRow).set(key, entry);
    return entry;
  }
  // Share reads without retaining excluded accessor results across yields.
  const values: (number | undefined)[] = [];
  for (const { rowId } of root.sourceOrder.entries()) {
    if (rowPassesFilter(root, rowId)) {
      const source = root.rows.get(rowId)!.row;
      const rowValue = scalar(plan.rows.accessor(source));
      const row = member(rowValue, false);
      check();
      const columnValue = scalar(plan.columns.accessor(source));
      const col = member(columnValue, true);
      check();
      values[0] = numericValue(rowValue);
      values[1] = numericValue(columnValue);
      for (let i = 2; i < plan.fields.length; i++) {
        values[i] = numericValue(plan.fields[i].accessor(source));
        check();
      }
      const pair = row.axis.index * 100 + col.axis.index;
      let cell = cells.get(pair);
      if (!cell) {
        if ((cells.size + 1) * width > 50000) throw new PivotError("pairs");
        cell = bucket();
        cells.set(pair, cell);
      }
      const targets = [cell, row.total, col.total, grand];
      for (const target of targets) target.matchCount++;
      for (let i = 0; i < width; i++) {
        const index = plan.fieldIndices[i];
        const value = index === -1 ? undefined : values[index];
        if (index !== -1 && value === undefined) continue;
        for (const target of targets) {
          const accumulator = target.values[i];
          accumulator.contributorCount++;
          accumulator.state = aggregates[i].accumulate(
            accumulator.state,
            value,
            source,
          );
        }
      }
    }
    yield;
  }
  for (const target of buckets) {
    for (let i = 0; i < width; i++) {
      const accumulator = target.values[i];
      accumulator.value = aggregates[i].finalize(accumulator.state);
      accumulator.state = undefined;
    }
    budget.release(stateBytes);
    yield;
  }
  const prefix = frame("R", plan.rows.id) + frame("C", plan.columns.id);
  return {
    revision: root.revision,
    plan,
    rows: Object.freeze(rows),
    columns: Object.freeze(columns),
    lookup(row, column, measureIndex) {
      if (measureIndex < 0) return undefined;
      const measure = plan.measures[measureIndex];
      const r = row === null ? undefined : byRow.get(row),
        c = column === null ? undefined : byColumn.get(column);
      if (!grand.matchCount || (row !== null && !r) || (column !== null && !c))
        return undefined;
      const b =
        r && c
          ? cells.get(r.axis.index * 100 + c.axis.index)
          : (r?.total ?? c?.total ?? grand);
      const accumulator = b?.values[measureIndex];
      return Object.freeze({
        address: prefix + measure.key + coordinate(row) + coordinate(column),
        matchCount: b?.matchCount ?? 0,
        contributorCount: accumulator?.contributorCount ?? 0,
        value: accumulator?.value ?? null,
      });
    },
  };
}

export interface DetailCursor {
  measureIndex: number;
  row: string | null;
  column: string | null;
  count: number;
  size: number;
  start: number;
  sourceIndex: number;
  backwards: boolean;
}
export interface DetailData {
  cursor: DetailCursor;
  first: number;
  last: number;
  records: readonly PretablePivotRecord[];
}

export function* inspect<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: RevisionRoot<TRow, TRowId, TColumns>,
  plan: Plan<TRow>,
  cursor: DetailCursor,
  budget: PivotBudget,
  check: () => void,
): Generator<void, DetailData> {
  const { row, column, size, start, count, backwards } = cursor;
  const index = plan.fieldIndices[cursor.measureIndex];
  const measure = index === -1 ? undefined : plan.fields[index];
  const length = Math.min(size, count - start);
  budget.reserve(2048 + length * (192 + plan.details.length * 64));
  const records: PretablePivotRecord[] = [];
  let first = cursor.sourceIndex,
    last = first;
  const matches = (source: TRow, field: Column<TRow>, key: string | null) => {
    if (key === null) return true;
    const value = scalar(field.accessor(source));
    check();
    return describeValue(value).id === key;
  };
  for (
    let i = cursor.sourceIndex;
    i >= 0 && i < root.sourceOrder.size;
    i += backwards ? -1 : 1
  ) {
    const { rowId } = root.sourceOrder.entryAt(i)!;
    if (rowPassesFilter(root, rowId)) {
      const source = root.rows.get(rowId)!.row;
      if (
        matches(source, plan.rows, row) &&
        matches(source, plan.columns, column)
      ) {
        const measured = measure?.accessor(source);
        check();
        const reason = measure ? exclusion(measured) : null;
        const values: Record<string, PretableGroupKey> = Object.create(null);
        for (const field of plan.details) {
          const value = scalar(
            field === measure ? measured : field.accessor(source),
          );
          check();
          budget.reserve(textBytes(value));
          values[field.id] = value;
          yield;
        }
        if (plan.includeRowIds) budget.reserve(textBytes(rowId));
        records.push(
          Object.freeze({
            ...(plan.includeRowIds ? { rowId } : {}),
            values: Object.freeze(values),
            contributes: reason === null,
            reason,
          }),
        );
        if (records.length === 1) first = last = i;
        if (backwards) first = i;
        else last = i;
        if (records.length === length) break;
      }
    }
    yield;
  }
  if (records.length !== length) throw new PivotError("accessor");
  return {
    cursor,
    first,
    last,
    records: Object.freeze(backwards ? records.reverse() : records),
  };
}
