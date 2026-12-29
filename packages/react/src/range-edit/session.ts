import type {
  PretableHistoryController,
  PretableHistoryProposal,
  PretableHistoryResult,
  PretableHistoryState,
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

type CapturedValue = Extract<PretableHistoryState, { present: true }>["value"];
interface ReviewCell<Id extends PretableRowId> {
  readonly rowId: Id;
  readonly value: CapturedValue;
}

interface Destination<Id extends PretableRowId> extends ReviewCell<Id> {
  readonly matches: boolean;
}

export interface FillDownReview<Id extends PretableRowId> {
  readonly source: ReviewCell<Id>;
  readonly sourceError?: "blank" | "invalid";
  readonly destinations: readonly Destination<Id>[];
  readonly changed: number;
  readonly matched: number;
}

export interface RangeEditReview<Id extends PretableRowId> {
  readonly fillDown?: FillDownReview<Id>;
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
  /** May end a stale lease. Only call outside render. */
  isCurrent(): boolean;
  cancel(): void;
  submit(draft?: string | boolean): Promise<RangeEditResult<Id>>;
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
  area: { operation, column, key, first, count, firstId, lastId },
  snapshot,
  history,
  isCurrent,
  beforeRowChange,
}: RangeEditRequest<Row, Id>): RangeEditSession<Id> | undefined {
  if (!isCurrent()) return;
  const fillDown = operation === "fillDown";
  const offset = fillDown ? 1 : 0;
  const claimed = history.begin("edit", {
    ...(fillDown && { mode: operation }),
    columnId: column.id,
    key,
    isCurrent,
    validate: normalized,
  });
  if (!claimed) return;
  const lease = claimed;
  if (fillDown && !lease.isCurrent) {
    lease.cancel("unsupported");
    return;
  }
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
  // Recheck the whole capture at disclosure and host callback boundaries.
  // Keep isCurrent (the origin guard called by history) non-recursive.
  const fresh = () => (fillDown ? lease.isCurrent!() : current());
  // Check synchronous revocation even when the callback never settles.
  const wait = <T>(result: Promise<T>) =>
    waitForLease(history, { reserve: fresh }, result);

  async function capture(): Promise<RangeEditReview<Id> | undefined> {
    if (!lease.preflight(count, 1) || !lease.reserve(256 + count * 80)) return;
    const slice = timeSlice();
    const ids: Id[] = [];
    const destinations: Destination<Id>[] = [];
    let source: ReviewCell<Id> | undefined;
    let matched = 0;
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
      // History just verified the direct own descriptor and scalar payload.
      const value: CapturedValue = Object.getOwnPropertyDescriptor(
        row,
        key,
      )?.value;
      const matches = index > 0 && Object.is(inputs[0]!.value, value);
      if (index && !matches) mixed = true;
      if (fillDown) {
        if (!lease.reserve(64, rowId, value)) return;
        if (index === 0) source = Object.freeze({ rowId, value });
        else {
          if (matches) matched++;
          destinations.push(Object.freeze({ rowId, value, matches }));
        }
      }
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
    let preview: FillDownReview<Id> | undefined;
    if (source) {
      const { value } = source;
      preview = Object.freeze({
        source,
        sourceError:
          value == null || (typeof value === "string" && !value.trim())
            ? "blank"
            : valid(column, value)
              ? undefined
              : "invalid",
        destinations: Object.freeze(destinations),
        matched,
        changed: destinations.length - matched,
      });
    }
    return Object.freeze({
      fillDown: preview,
      ids: Object.freeze(ids),
      previousId,
      nextId,
      mixed,
      value: mixed ? undefined : inputs[0]!.value,
    });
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
      const changed = !Object.is(cell.value, after.value);
      if (fillDown && changed) return false;
      if (changed && column.validate) {
        const result = column.validate(after.value, inputs[i + offset]!);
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
    if (beforeRowChange) {
      if (!fresh()) return false;
      const result = beforeRowChange(changes);
      if (result) await wait(result);
      return fresh();
    }
    return current();
  }

  // Even a synchronous capture is delivered in a later microtask. Access
  // can change or the source can be replaced before that handoff.
  const ready = capture().then(
    (review) => (review?.fillDown && !fresh() ? undefined : review),
    () => {
      lease.cancel("error");
      return undefined;
    },
  );
  // One reusable pair of scalar slots. Charge only growth across retries.
  let draftBytes = 0;
  let valueBytes = 0;
  const bytes = (value: unknown) =>
    typeof value === "string" ? 8 + 2 * value.length : 8;
  const invalid = { status: "invalid" } as const;
  return {
    ready,
    isActive,
    isCurrent: fresh,
    cancel: () => lease.cancel(),
    async submit(draft) {
      if (busy) return { status: "refused", reason: "busy" };
      busy = true;
      try {
        const review = await ready;
        if (!review || !fresh()) return lease.submit([]);
        const fill = review.fillDown;
        if (fill) {
          if (fill.sourceError || !fill.changed || draft !== undefined)
            return invalid;
        } else {
          if (
            draft === undefined ||
            (typeof draft === "string"
              ? !draft.trim() || column.type === "boolean"
              : column.type !== "boolean")
          )
            return invalid;
          if (bytes(draft) > draftBytes) {
            if (!lease.reserve(bytes(draft) - draftBytes))
              return lease.submit([]);
            draftBytes = bytes(draft);
          }
        }
        let shared: unknown;
        const slice = timeSlice();
        for (let i = offset; i < count; i++) {
          const pause = slice();
          if (pause) await pause;
          if (!current() || (pause && fillDown && !fresh()))
            return lease.submit([]);
          const input = inputs[i]!;
          const rowId = review.ids[i]!;
          const checkEditable = column.editable;
          const editable =
            typeof checkEditable === "function"
              ? checkEditable.call(column, input)
              : checkEditable;
          const allowed =
            typeof editable === "object" ? await wait(editable) : editable;
          if (typeof checkEditable === "function" && !fresh())
            return lease.submit([]);
          if (allowed !== true) {
            lease.cancel("refused");
            return { status: "locked", rowId };
          }
          const parsed = fill
            ? { ok: true, value: fill.source.value }
            : column.parseEditValue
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
          if (i !== offset && !Object.is(shared, parsed.value)) return invalid;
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
            if (!fresh()) return lease.submit([]);
            if (accepted !== true) return invalid;
          }
        }
        // Only stage after every predicate and validator has accepted. This
        // keeps the original capture usable for a corrected draft.
        for (let i = offset; i < count; i++) {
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
        if (beforeRowChange && !lease.reserve(224 * (count - offset)))
          return lease.submit([]);
        return await lease.submit(staged);
      } catch {
        return fresh() ? invalid : lease.submit([]);
      } finally {
        staged = [];
        busy = false;
      }
    },
  };
}
