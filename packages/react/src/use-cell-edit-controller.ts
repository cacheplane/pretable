import { useMemo } from "react";

import type {
  PretableFocusDirection,
  PretableHistoryController,
  PretableHistoryLease,
  PretableRow,
  PretableRowId,
} from "@pretable/core";

import type { BatchEditor, BatchSession } from "./batch-edit/session";
import type { PretableColumn, PretableEditInput } from "./types";

import { waitForLease } from "./history/wait";
import { warnOnce } from "./dev-warn";

import { enumDraftText } from "./editors/enum-draft";
import { parseDraftForType } from "./editors/type-parsing";

declare const cellEditAuthorizationBrand: unique symbol;
interface CellEditAuthorization {
  readonly [cellEditAuthorizationBrand]: true;
}

export interface CellEditController<TRowId extends PretableRowId = string> {
  begin(
    addr: { readonly rowId: TRowId; readonly columnId: string },
    initialDraft?: unknown,
    provenance?: { readonly seededFromTyping?: boolean },
  ): Promise<CellEditAuthorization | null>;
  commit(
    moveDirection?: PretableFocusDirection,
    authorization?: CellEditAuthorization,
  ): Promise<void>;
  cancel(): void;
  cancelHistoryEdit(): void;
  reconcile(): void;
  invalidate(): void;
}

export interface CellEditControllerOptions<
  TRow extends PretableRow,
  TRowId extends PretableRowId = string,
> {
  /** Read the active session, including its checking and publishing phases. */
  getBatch?: () => BatchSession<TRowId> | undefined;
  batchEditError?: (reason: "invalid" | "limit" | "error") => string;
  onBatchStaged?: (
    addr: { readonly rowId: TRowId; readonly columnId: string },
    moveDirection?: PretableFocusDirection,
  ) => void;
  history?: Pick<
    PretableHistoryController<TRow, TRowId>,
    "begin" | "subscribe" | "getSnapshot"
  > & { editError: () => string };
  grid: {
    beginEdit(
      addr: { readonly rowId: TRowId; readonly columnId: string },
      edit?: {
        readonly draft?: unknown;
        readonly status?: "checking" | "editing";
        readonly seededFromTyping?: boolean;
      },
    ): void;
    getSnapshot(): {
      readonly editing: {
        readonly rowId: TRowId;
        readonly columnId: string;
        readonly draft: unknown;
      } | null;
    };
    getEditSessionToken(): unknown;
    markChecking(): void;
    markEditing(): void;
    markEditValidating(): void;
    markEditSaving(): void;
    markEditInvalid(message: string): void;
    markEditError(message: string): void;
    commitEditSucceeded(): void;
    cancelEdit(): void;
    moveFocus(direction: PretableFocusDirection): void;
  };
  getColumns: () => PretableColumn<TRow>[];
  getRowById: (rowId: TRowId) => TRow | null;
  onCommit?: (payload: {
    lease?: PretableHistoryLease<TRow, TRowId>;
    capturedColumn?: PretableColumn<TRow>;
    moveDirection?: PretableFocusDirection;
    rowId: TRowId;
    columnId: string;
    value: unknown;
    row: TRow;
  }) => void | "keep-open" | Promise<void | "keep-open">;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Stand-alone factory (tested directly). `useCellEditController` wraps it in useMemo.
export function createCellEditController<
  TRow extends PretableRow,
  TRowId extends PretableRowId = string,
>(opts: CellEditControllerOptions<TRow, TRowId>): CellEditController<TRowId> {
  const { grid, getColumns, getRowById, onCommit } = opts;
  type Session = {
    addr: { readonly rowId: TRowId; readonly columnId: string };
    generation: number;
    adapterToken: unknown;
    unsubscribe?: () => void;
    authorization: CellEditAuthorization;
    phase: "checking" | "editing" | "validating" | "saving" | "error";
    permitted: boolean;
    captured?: PretableEditInput<TRow>;
    batch?: {
      owner: BatchSession<TRowId>;
      ticket: BatchEditor;
      column: PretableColumn<TRow>;
      attempt?: { draft: unknown };
    };
    editGuard?: object;
    lease?: PretableHistoryLease<TRow, TRowId> & {
      ɵcaptureEdit?(id: TRowId, row: TRow, guard?: object): object | undefined;
    };
  };
  let generation = 0;
  let session: Session | null = null;
  const invalidate = () => {
    generation += 1;
    const prior = session;
    session = null;
    prior?.unsubscribe?.();
    prior?.batch?.ticket.cancel();
    prior?.lease?.cancel();
  };
  const current = (s: Session) => {
    const editing = grid.getSnapshot().editing;
    return (
      session === s &&
      generation === s.generation &&
      grid.getEditSessionToken() === s.adapterToken &&
      editing?.rowId === s.addr.rowId &&
      editing.columnId === s.addr.columnId
    );
  };
  // Consumer callbacks may synchronously cancel or replace this edit. Check
  // each lookup separately so no subsequent callback receives a stale input.
  const inputFor = (
    addr: Session["addr"],
    alive: () => boolean,
    batch?: BatchSession<TRowId>,
  ): PretableEditInput<TRow> | null => {
    if (!alive()) return null;
    const columns = getColumns();
    if (!alive()) return null;
    const column = columns.find((c) => c.id === addr.columnId);
    const row = getRowById(addr.rowId);
    if (!alive() || !column || !row) return null;
    // Only a granted ticket can supply the displayed value in a batch.
    const value = batch
      ? undefined
      : column.value
        ? column.value(row)
        : Reflect.get(row, addr.columnId);
    if (!alive()) return null;
    return {
      rowId: addr.rowId as unknown as string,
      columnId: addr.columnId,
      row,
      column,
      value,
    };
  };
  const close = (s: Session) => {
    if (session !== s) return;
    const ownsEditor = current(s);
    invalidate();
    if (ownsEditor) grid.cancelEdit();
  };
  const batchCurrent = (s: Session) => {
    const batch = s.batch!;
    const state = batch.ticket.state;
    const phase = batch.owner.getSnapshot().phase;
    if (
      (state === "current" || (state === "accepted" && batch.attempt)) &&
      current(s) &&
      opts.getBatch?.() === batch.owner &&
      (phase === "editing" || phase === "review")
    )
      return true;
    close(s);
    return false;
  };
  const batchMessage = (reason: "invalid" | "limit" | "error") =>
    opts.batchEditError?.(reason) ?? "Unable to stage this change";
  const stage = async (s: Session, moveDirection?: PretableFocusDirection) => {
    if (!batchCurrent(s)) return;
    const batch = s.batch!;
    const { ticket, column } = batch;
    // Keep the field writable. Reconciliation aborts this attempt if raw
    // input changes, even when the new draft would parse to the same value.
    const attempt = { draft: grid.getSnapshot().editing!.draft };
    batch.attempt = attempt;
    // Built-in editors supply "" for a deliberate clear. Keep an absent
    // seed distinct and let the ticket check ownership before navigating.
    const parsed =
      attempt.draft === undefined ||
      (column.type === "date" &&
        attempt.draft === null &&
        ticket.value === null)
        ? { ok: true as const, value: attempt.draft }
        : parseDraftForType(column, attempt.draft);
    if (!parsed.ok) ticket.invalidateReview();
    const result = parsed.ok ? await ticket.stage(parsed.value) : "invalid";
    if (!batchCurrent(s) || batch.attempt !== attempt) return;
    batch.attempt = undefined;
    if (result === "stale" || result === "locked") {
      close(s);
      return;
    }
    if (result !== true) {
      s.phase = "editing";
      grid.markEditInvalid(
        (parsed.ok && ticket.message) || batchMessage(result),
      );
      return;
    }
    invalidate();
    grid.commitEditSucceeded();
    if (generation === s.generation + 1 && opts.getBatch?.() === batch.owner)
      opts.onBatchStaged?.(s.addr, moveDirection);
  };
  const beginLease = (s: Session, input: PretableEditInput<TRow>) => {
    const lease = opts.history?.begin("edit") as Session["lease"];
    s.lease = lease;
    const { rowId, columnId } = s.addr;
    // A subscriber can cancel the request or replace the editor during begin.
    if (lease && current(s)) {
      let captured: boolean;
      if (lease.ɵcaptureEdit) {
        s.editGuard = lease.ɵcaptureEdit(rowId, input.row, s.editGuard);
        captured = !!s.editGuard;
      } else captured = lease.capture(rowId, input.row);
      if (captured && lease.reserve(96, columnId, input.value) && current(s))
        return true;
    }
    lease?.cancel();
    if (current(s)) {
      invalidate();
      grid.cancelEdit();
    }
    return false;
  };
  const editorMessage = (err: unknown) =>
    opts.history ? opts.history.editError() : errorMessage(err);
  const fail = (s: Session, err: unknown) => {
    if (!current(s)) return;
    if (s.batch) {
      s.batch.ticket.invalidateReview();
      if (!batchCurrent(s)) return;
    }
    s.lease?.cancel("refused");
    s.lease = undefined;
    s.phase = "error";
    grid.markEditError(s.batch ? batchMessage("error") : editorMessage(err));
  };
  const gate = <T>(s: Session, result: T | Promise<T>) =>
    opts.history && s.lease
      ? waitForLease(opts.history, s.lease, result)
      : result;
  const permit = async (s: Session, input: PretableEditInput<TRow>) => {
    if (!current(s)) return false;
    const editable = input.column.editable ?? false;
    const allowed =
      typeof editable === "function"
        ? await gate(s, editable(input))
        : editable;
    if (!current(s)) return false;
    if (!allowed) {
      invalidate();
      grid.cancelEdit();
      return false;
    }
    s.permitted = true;
    return true;
  };

  return {
    async begin(addr, initialDraft, provenance) {
      invalidate();
      const myGeneration = generation;
      if (grid.getSnapshot().editing) grid.cancelEdit();
      const priorAdapterToken = grid.getEditSessionToken();
      const batch = opts.getBatch?.();
      const identityGeneration = opts.history?.getSnapshot().identityGeneration;
      const alive = () =>
        generation === myGeneration &&
        identityGeneration === opts.history?.getSnapshot().identityGeneration &&
        grid.getEditSessionToken() === priorAdapterToken &&
        opts.getBatch?.() === batch;
      let started: Session | null = null;
      let ticket: BatchEditor | undefined;
      try {
        const input = inputFor(addr, alive, batch);
        if (!input || !alive()) return null;
        const editable = input.column.editable ?? false;
        if (editable === false) return null;
        if (batch) {
          ticket = batch.capture(addr.rowId, addr.columnId, input.row);
          if (!ticket || !alive()) return null;
        }
        const seed =
          initialDraft !== undefined
            ? initialDraft
            : ticket
              ? ticket.value
              : input.column.formatEditValue
                ? input.column.formatEditValue(input.value, input)
                : input.value;
        if (!alive()) return null;
        grid.beginEdit(addr, {
          draft: seed,
          status: editable === true ? "editing" : "checking",
          seededFromTyping: provenance?.seededFromTyping ?? false,
        });
        if (generation !== myGeneration) return null;
        // Even a statically editable field must await its ticket. An early
        // commit must not race admission and reopen a validating session.
        const permitted = !batch && editable === true;
        const s: Session = {
          addr: { ...addr },
          generation: myGeneration,
          adapterToken: grid.getEditSessionToken(),
          authorization: {} as CellEditAuthorization,
          phase: permitted ? "editing" : "checking",
          permitted,
          batch:
            batch && ticket
              ? { owner: batch, ticket, column: input.column }
              : undefined,
        };
        session = s;
        started = s;
        if (!current(s)) {
          invalidate();
          return null;
        }
        if (batch && ticket) {
          s.unsubscribe = batch.subscribe(() => batchCurrent(s));
          if (!batchCurrent(s)) return null;
          const allowed = await ticket.ready;
          if (!batchCurrent(s)) return null;
          if (!allowed) {
            close(s);
            return null;
          }
          s.permitted = true;
        } else if (opts.history) {
          // A failed validation releases the lease but keeps the draft and
          // permission for a retry. Watch identity for the entire edit.
          const history = opts.history;
          const checkIdentity = () => {
            if (
              session !== s ||
              identityGeneration === history.getSnapshot().identityGeneration
            )
              return;
            close(s);
          };
          s.unsubscribe = history.subscribe(checkIdentity);
          checkIdentity();
          if (!current(s)) return null;
          s.captured = input;
          if (!beginLease(s, input)) return null;
        }
        if (!s.permitted && !(await permit(s, input))) return null;
        if (!current(s)) return null;
        s.phase = "editing";
        if (editable !== true) grid.markEditing();
        return (s.batch ? batchCurrent(s) : current(s))
          ? s.authorization
          : null;
      } catch (err) {
        if (started) fail(started, err);
        else if (!batch && alive())
          warnOnce(
            "edit-begin-failed",
            `Unable to begin cell edit: ${errorMessage(err)}`,
          );
        return null;
      } finally {
        if (!started) ticket?.cancel();
      }
    },

    async commit(moveDirection, authorization) {
      const s = session;
      if (
        !s ||
        !current(s) ||
        (authorization !== undefined && authorization !== s.authorization)
      )
        return;
      if (s.phase !== "editing" && s.phase !== "error") return;
      // Close admission and protect the core draft before any consumer code.
      s.phase = s.permitted ? "validating" : "checking";
      try {
        if (s.batch) return await stage(s, moveDirection);
        if (s.permitted) grid.markEditValidating();
        else grid.markChecking();
        const editing = grid.getSnapshot().editing;
        if (!editing || !current(s)) return;
        const draft = editing.draft;
        const input = s.captured ?? inputFor(s.addr, () => current(s));
        if (!current(s)) return;
        if (!input)
          throw new Error("The edited row or column is no longer available");
        if (opts.history) {
          if (!s.lease) {
            if (!beginLease(s, input)) return;
          } else if (!s.lease.capture(s.addr.rowId, input.row))
            throw new Error("Edit is no longer current");
        }
        if (!s.permitted) {
          if (!(await permit(s, input)) || !current(s)) return;
          s.phase = "validating";
          grid.markEditValidating();
        }
        if (!current(s)) return;
        let value: unknown;
        if (input.column.parseEditValue) {
          value = await gate(
            s,
            input.column.parseEditValue(enumDraftText(draft), input),
          );
        } else if (
          input.column.type === "date" &&
          draft === null &&
          input.value === null
        ) {
          value = null;
        } else {
          const parsed = parseDraftForType(input.column, draft);
          if (!current(s)) return;
          if (!parsed.ok) {
            s.phase = "editing";
            s.lease?.cancel("refused");
            s.lease = undefined;
            grid.markEditInvalid(editorMessage(parsed.message));
            return;
          }
          value = parsed.value;
        }
        if (!current(s)) return;
        if (s.lease && !s.lease.reserve(32, value))
          throw new Error("Edit could not be saved");
        if (input.column.validate) {
          const result = await gate(s, input.column.validate(value, input));
          if (!current(s)) return;
          if (result !== true) {
            s.phase = "editing";
            s.lease?.cancel("refused");
            s.lease = undefined;
            grid.markEditInvalid(editorMessage(result));
            return;
          }
        }
        if (!current(s)) return;
        s.phase = "saving";
        grid.markEditSaving();
        if (!current(s)) return;
        // Validation can outlive the row that granted edit permission.
        if (s.lease && !s.lease.capture(s.addr.rowId, input.row))
          throw new Error("Edit is no longer current");
        if (!current(s)) return;
        const result = await onCommit?.({
          ...s.addr,
          ...(s.lease ? { lease: s.lease, capturedColumn: input.column } : {}),
          value,
          row: input.row,
          ...(moveDirection ? { moveDirection } : {}),
        });
        if (!current(s) || result === "keep-open") return;
        invalidate();
        grid.commitEditSucceeded();
        if (moveDirection && generation === s.generation + 1)
          grid.moveFocus(moveDirection);
      } catch (err) {
        fail(s, err);
      }
    },
    // Grid reconciliation can remove an editor without an editor event.
    // Release only this editor’s lease or ticket. Other surfaces may be editing.
    reconcile() {
      const s = session;
      if (s?.batch) {
        if (!batchCurrent(s)) return;
        const { attempt, ticket } = s.batch;
        if (
          attempt &&
          !Object.is(attempt.draft, grid.getSnapshot().editing?.draft) &&
          ticket.state !== "accepted"
        ) {
          s.batch.attempt = undefined;
          s.phase = "editing";
          ticket.inputChanged();
        }
      } else if (s?.captured && !current(s)) invalidate();
    },
    cancelHistoryEdit() {
      // A lease cancellation may be the result of invalidate() above. Never
      // close a different session that replaced the one being released.
      if (session?.lease && current(session)) {
        invalidate();
        grid.cancelEdit();
      }
    },
    cancel() {
      invalidate();
      grid.cancelEdit();
    },
    invalidate,
  };
}

export function useCellEditController<
  TRow extends PretableRow,
  TRowId extends PretableRowId = string,
>(opts: CellEditControllerOptions<TRow, TRowId>): CellEditController<TRowId> {
  // Replace on grid or history ownership changes. Other callbacks read live refs.
  return useMemo(
    () => createCellEditController(opts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.grid, opts.history],
  );
}
