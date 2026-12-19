import type {
  PretableRow,
  PretableRowId,
  PretableHistoryLease,
} from "@pretable/core";
import { parseDraftForType } from "../editors/type-parsing";
import { pasteArea, type MapPasteArgs, type PastePayload } from "../paste";
import { resolveCellValue } from "../rendering";
import type { PretableColumn, PretableEditInput } from "../types";
import { waitForLease, type HistorySource } from "./wait";
import { stageCell, vetoChange, type HistoryCell } from "./patch";

type GateResult =
  { value: unknown } | { reason: "not-editable" | "invalid"; message?: string };

// Only the predicate result may cross the async boundary for an unsupported
// display value. Never keep its input in a suspended validation frame.
async function checkDisplayPermission<
  Row extends PretableRow,
  Id extends PretableRowId,
>(
  lease: PretableHistoryLease<Row, Id>,
  history: HistorySource,
  permission: boolean | Promise<boolean>,
): Promise<GateResult | undefined> {
  try {
    const allowed = await waitForLease(history, lease, permission);
    if (!lease.reserve(0)) return;
    if (!allowed) return { reason: "not-editable" };
    lease.cancel("unsupported");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (lease.reserve(24, message)) return { reason: "invalid", message };
  }
}

async function gate<Row extends PretableRow, Id extends PretableRowId>(
  lease: PretableHistoryLease<Row, Id>,
  input: PretableEditInput<Row>,
  raw: string,
  history: HistorySource,
): Promise<GateResult | undefined> {
  const invalid = (message: string): GateResult | undefined =>
    lease.reserve(24, message) ? { reason: "invalid", message } : undefined;
  try {
    const { column, value: currentValue } = input;
    const editable = column.editable;
    if (!editable) return { reason: "not-editable" };
    // Charge scalars before an async predicate can retain them. A predicate
    // may inspect a non-scalar display value and mark the cell read-only.
    const deferValue =
      typeof editable === "function" &&
      ((typeof currentValue === "object" && currentValue !== null) ||
        typeof currentValue === "function" ||
        typeof currentValue === "symbol");
    if (deferValue)
      return checkDisplayPermission(lease, history, editable(input));
    if (!lease.reserve(0, currentValue)) return;
    if (typeof editable === "function") {
      const allowed = await waitForLease(history, lease, editable(input));
      if (!lease.reserve(0)) return;
      if (!allowed) return { reason: "not-editable" };
    }
    let value: unknown;
    if (column.parseEditValue) value = column.parseEditValue(raw, input);
    else {
      const parsed = parseDraftForType(column, raw);
      if (!parsed.ok) return invalid(parsed.message);
      value = parsed.value;
    }
    if (!lease.reserve(16, value)) return;
    if (column.validate) {
      const result = await waitForLease(
        history,
        lease,
        column.validate(value, input),
      );
      if (result !== true) return invalid(result);
    }
    return { value };
  } catch (error) {
    return invalid(error instanceof Error ? error.message : String(error));
  }
}

/** Validate in bounded batches while retaining only matrix offsets. */
export async function pasteWithHistory<
  Row extends PretableRow,
  Id extends PretableRowId,
  Columns,
>(
  lease: PretableHistoryLease<Row, Id>,
  args: MapPasteArgs<Row, Id, Columns>,
  before:
    | ((
        changes: ReturnType<typeof vetoChange<Row, Id>>[],
      ) => void | Promise<void>)
    | undefined,
  notify:
    ((payload: PastePayload<Row, Id>) => void | Promise<void>) | undefined,
  history: HistorySource,
) {
  const area = pasteArea(args);
  if (!area) {
    lease.cancel();
    return;
  }
  const {
    height,
    width,
    first,
    blockRows,
    blockCols,
    targetRows,
    targetCols,
    clipped,
  } = area;
  if (!lease.preflight(height, width)) return;
  const { matrix, rowModelSnapshot } = args;
  // A ragged source leaves holes. Only actual fields can be clipped.
  const targetCount =
    matrix.reduce((n, row) => n + row.length, 0) *
    (targetRows / blockRows) *
    (targetCols / blockCols);
  if (!Number.isSafeInteger(targetCount)) {
    lease.cancel("limit");
    return;
  }
  // Capture every row version before the first async cell gate. Snapshot
  // rows remain authoritative even if a later render reorders the grid.
  if (!lease.reserve(192 + height * 32)) return;
  const rows = [];
  for (let r = 0; r < height; r++) {
    const data = rowModelSnapshot.dataRowAt(first + r);
    if (!data) {
      lease.cancel("missing");
      return;
    }
    if (!lease.capture(data.rowId, data.row)) return;
    rows.push(data);
  }
  type Outcome = {
    rowId: Id;
    column: PretableColumn<Row>;
    row: Row;
    r: number;
    c: number;
    result: GateResult;
  };
  const outcomes: Outcome[] = [];
  const batchSize = 256;
  for (let start = 0; start < height * width; start += batchSize) {
    const batch: Promise<Outcome | undefined>[] = [];
    for (let i = start; i < Math.min(start + batchSize, height * width); i++) {
      const r = Math.floor(i / width),
        c = i % width;
      const raw = matrix[r % blockRows]![c % blockCols];
      if (raw === undefined) continue;
      const { rowId, row } = rows[r]!;
      const column = area.dataColumns[area.anchorCol + c]!;
      // Includes candidate, input, batch slots, outcome and diagnostic header.
      if (!lease.reserve(216, rowId, column.id)) return;
      // A display-only column can hold an arbitrary object. It consumes its
      // position but has no candidate value to read, validate or retain.
      const value = column.editable ? resolveCellValue(row, column) : undefined;
      if (!lease.reserve(0)) return;
      const input = {
        rowId: rowId as string,
        columnId: column.id,
        row,
        column,
        value,
      };
      batch.push(
        gate(lease, input, raw, history).then(
          (result) => result && { rowId, row, column, r, c, result },
        ),
      );
    }
    const settled = await Promise.all(batch);
    if (!lease.reserve(0)) return;
    for (const outcome of settled) {
      if (!outcome) return;
      outcomes.push(outcome);
    }
  }
  const changes: HistoryCell<Row, Id>[] = [];
  const payload: PastePayload<Row, Id> = {
    cells: [],
    rejected: [],
    source: { rows: blockRows, columns: blockCols },
    clipped,
  };
  // Keep the validated outcomes even if staging, a forward veto, or the final
  // compare-and-swap fails. Accepted cells have not been written yet.
  const rejected = outcomes.reduce(
    (count, { result }) => count + Number("reason" in result),
    0,
  );
  if (
    !lease.setPasteCounts(
      outcomes.length - rejected,
      rejected,
      targetCount - outcomes.length,
    )
  )
    return;
  for (const { rowId, row, column, r, c, result } of outcomes) {
    if (!("reason" in result)) {
      const cell = stageCell(lease, rowId, row, column, result.value);
      if (!cell) return;
      changes.push(cell);
    }
    if (notify) {
      const raw = matrix[r % blockRows]![c % blockCols]!;
      if (!lease.reserve(96, rowId, column.id, raw)) return;
      const target = { rowId, columnId: column.id, raw };
      if ("reason" in result) payload.rejected.push({ ...target, ...result });
      else payload.cells.push({ ...target, row, value: result.value });
    }
  }
  if (before) {
    if (!lease.reserve(160 * changes.length)) return;
    await waitForLease(history, lease, before(changes.map(vetoChange)));
  }
  if (notify && lease.reserve(0))
    await waitForLease(history, lease, notify(payload));
  await lease.submit(changes);
}
