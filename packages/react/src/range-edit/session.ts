import type {
  PretableHistoryController,
  PretableHistoryProposal,
  PretableHistoryResult,
  PretableRowId,
  PretableRowModelSnapshot,
} from "@pretable/core";
import { isValidDateValue } from "@pretable-internal/calendar-date";
import { enumChoice } from "../editors/enum-draft";
import { parseDraftForType } from "../editors/type-parsing";
import { stageCell, vetoChange, type HistoryCell } from "../history/patch";
import { waitForLease } from "../history/wait";
import type { PretableColumn, PretableEditInput } from "../types";
import type { RangeEditArea } from "./area";

export interface RangeEditReview<Id extends PretableRowId> {
  readonly ids: readonly Id[];
  readonly previousId: Id | undefined;
  readonly nextId: Id | undefined;
  readonly mixed: boolean;
  readonly value: unknown;
}

export type RangeEditResult<Id extends PretableRowId> =
  | PretableHistoryResult
  | { status: "locked"; rowId: Id }
  | { status: "invalid" };

export interface RangeEditSession<Id extends PretableRowId> {
  readonly ready: Promise<RangeEditReview<Id> | undefined>;
  isActive(): boolean;
  cancel(): void;
  submit(draft: string | boolean): Promise<RangeEditResult<Id>>;
}

export interface RangeEditRequest<
  Row extends object,
  Id extends PretableRowId,
> {
  readonly area: RangeEditArea<Row>;
  readonly snapshot: Pick<
    PretableRowModelSnapshot<Row, Id, unknown>,
    "dataRowAt"
  >;
  readonly history: Pick<
    PretableHistoryController<Row, Id>,
    "begin" | "getSnapshot" | "subscribe"
  >;
  readonly isCurrent: () => boolean;
  readonly beforeRowChange?: (
    changes: ReturnType<typeof vetoChange<Row, Id>>[],
  ) => void | Promise<void>;
}

function valid<Row extends object>(
  column: PretableColumn<Row>,
  value: unknown,
) {
  switch (column.type) {
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "date":
      return typeof value === "string" && isValidDateValue(value);
    case "enum":
      return (
        typeof value === "string" &&
        !!value.trim() &&
        column.options?.some((option) => option.value === value)
      );
    default:
      return typeof value === "string" && !!value.trim();
  }
}

// Yield across tasks, including when every validator completes synchronously.
function timeSlice() {
  let deadline = performance.now() + 3;
  let remaining = 128;
  return () => {
    if (--remaining > 0 && performance.now() < deadline) return;
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        remaining = 128;
        deadline = performance.now() + 3;
        resolve();
      }, 0),
    );
  };
}

export function beginRangeEdit<Row extends object, Id extends PretableRowId>({
  area: { column, key, first, count, firstId, lastId },
  snapshot,
  history,
  isCurrent,
  beforeRowChange,
}: RangeEditRequest<Row, Id>): RangeEditSession<Id> | undefined {
  if (!isCurrent()) return;
  const claimed = history.begin("edit", {
    columnId: column.id,
    key,
    isCurrent,
    validate: normalized,
  });
  if (!claimed) return;
  const lease = claimed;
  const inputs: PretableEditInput<Row>[] = [];
  let staged: HistoryCell<Row, Id>[] = [];
  let busy = false;
  // reserve() stops accepting probes after submit, and an active lease can
  // have exactly zero remaining bytes. Observe its first terminal publication.
  let active = lease.reserve(0);
  const isActive = () => active;
  if (active) {
    const unsubscribe = history.subscribe(() => {
      if (history.getSnapshot().pending === "edit") return;
      active = false;
      inputs.length = 0;
      unsubscribe();
    });
  }
  const current = () => {
    if (!isActive()) return false;
    if (isCurrent()) return true;
    lease.cancel("stale");
    return false;
  };
  // Check synchronous revocation even when the callback never settles.
  const wait = <T>(result: Promise<T>) =>
    waitForLease(history, { reserve: current }, result);

  async function capture(): Promise<RangeEditReview<Id> | undefined> {
    if (!lease.preflight(count, 1) || !lease.reserve(256 + count * 80)) return;
    const slice = timeSlice();
    const ids: Id[] = [];
    let mixed = false;
    for (let index = 0; index < count; index++) {
      const pause = slice();
      if (pause) await pause;
      if (!current()) return;
      const target = snapshot.dataRowAt(first + index);
      if (!target) {
        lease.cancel("missing");
        return;
      }
      const { rowId, row } = target;
      if (
        (index === 0 && !Object.is(rowId, firstId)) ||
        (index === count - 1 && !Object.is(rowId, lastId))
      ) {
        lease.cancel("stale");
        return;
      }
      if (!lease.capture(rowId, row)) return;
      const value = Object.getOwnPropertyDescriptor(row, key)?.value;
      if (index && !Object.is(inputs[0]!.value, value)) mixed = true;
      inputs.push({
        rowId: rowId as string,
        columnId: column.id,
        column,
        row,
        value,
      });
      ids.push(rowId);
    }
    const previousId = snapshot.dataRowAt(first - 1)?.rowId;
    const nextId = snapshot.dataRowAt(first + count)?.rowId;
    if (!current() || !lease.reserve(0, previousId, nextId)) return;
    return {
      ids: Object.freeze(ids),
      previousId,
      nextId,
      mixed,
      value: mixed ? undefined : inputs[0]!.value,
    };
  }

  async function normalized({ fields }: PretableHistoryProposal<Id>) {
    const slice = timeSlice();
    const changes: ReturnType<typeof vetoChange<Row, Id>>[] = [];
    for (let i = 0; i < fields.length; i++) {
      const pause = slice();
      if (pause) await pause;
      const { after } = fields[i]!;
      if (!current() || !after.present || !valid(column, after.value))
        return false;
      const cell = staged[i]!;
      if (!Object.is(cell.value, after.value) && column.validate) {
        const result = column.validate(after.value, inputs[i]!);
        if (
          (typeof result === "object" ? await wait(result) : result) !== true ||
          !current()
        )
          return false;
      }
      if (beforeRowChange)
        changes.push(
          vetoChange({
            ...cell,
            value: after.value,
            changes: Object.freeze({ [key]: after.value }) as Partial<Row>,
          }),
        );
    }
    if (beforeRowChange && current()) {
      const result = beforeRowChange(changes);
      if (result) await wait(result);
    }
    return current();
  }

  const ready = capture().catch(() => {
    lease.cancel("error");
    return undefined;
  });
  // One reusable pair of scalar slots. Charge only growth across retries.
  let draftBytes = 0;
  let valueBytes = 0;
  const bytes = (value: unknown) =>
    typeof value === "string" ? 8 + 2 * value.length : 8;
  const invalid = { status: "invalid" } as const;
  return {
    ready,
    isActive,
    cancel: () => lease.cancel(),
    async submit(draft) {
      if (busy) return { status: "refused", reason: "busy" };
      busy = true;
      try {
        const review = await ready;
        if (!review || !current()) return lease.submit([]);
        if (
          typeof draft === "string"
            ? !draft.trim() || column.type === "boolean"
            : column.type !== "boolean"
        )
          return invalid;
        if (bytes(draft) > draftBytes) {
          if (!lease.reserve(bytes(draft) - draftBytes))
            return lease.submit([]);
          draftBytes = bytes(draft);
        }
        let shared: unknown;
        const slice = timeSlice();
        for (let i = 0; i < count; i++) {
          const pause = slice();
          if (pause) await pause;
          if (!current()) return lease.submit([]);
          const input = inputs[i]!;
          const rowId = review.ids[i]!;
          const editable =
            typeof column.editable === "function"
              ? column.editable(input)
              : column.editable;
          const allowed =
            typeof editable === "object" ? await wait(editable) : editable;
          if (!current()) return lease.submit([]);
          if (allowed !== true) {
            lease.cancel("refused");
            return { status: "locked", rowId };
          }
          const parsed = column.parseEditValue
            ? ({
                ok: true,
                value: column.parseEditValue(String(draft), input),
              } as const)
            : parseDraftForType(
                column,
                column.type === "enum" ? enumChoice(String(draft)) : draft,
              );
          if (!current()) return lease.submit([]);
          if (!parsed.ok || !valid(column, parsed.value)) return invalid;
          if (i !== 0 && !Object.is(shared, parsed.value)) return invalid;
          shared = parsed.value;
          if (bytes(shared) > valueBytes) {
            if (!lease.reserve(bytes(shared) - valueBytes))
              return lease.submit([]);
            valueBytes = bytes(shared);
          }
          if (column.validate) {
            const result = column.validate(parsed.value, input);
            const accepted =
              typeof result === "object" ? await wait(result) : result;
            if (!current()) return lease.submit([]);
            if (accepted !== true) return invalid;
          }
        }
        // Only stage after every predicate and validator has accepted. This
        // keeps the original capture usable for a corrected draft.
        for (let i = 0; i < count; i++) {
          const pause = slice();
          if (pause) await pause;
          if (!current()) return lease.submit([]);
          const cell = stageCell(
            lease,
            review.ids[i]!,
            inputs[i]!.row,
            column,
            shared,
          );
          if (!cell) return lease.submit([]);
          staged.push(cell);
        }
        if (beforeRowChange && !lease.reserve(224 * count))
          return lease.submit([]);
        return await lease.submit(staged);
      } catch {
        return current() ? invalid : lease.submit([]);
      } finally {
        staged = [];
        busy = false;
      }
    },
  };
}
