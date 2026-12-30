import type { PretableRowId } from "../column-types";
import {
  batchAccess,
  guardReplacements,
  type BatchBridge,
  type BatchGuard,
  type BatchPrepare,
} from "./batch";
import {
  coalesce,
  checkIdentity,
  checkRangeValue,
  rangeFields,
  type RangeCapture,
  equal,
  normalized,
  prepareRows,
  state,
  type Command,
} from "./command";
import {
  Budget,
  Refusal,
  scalarBytes,
  commandBytes,
  MAX_COMMANDS,
  TOTAL_BYTES,
} from "./budget";
import type {
  PretableHistoryField,
  PretableHistoryLabel,
  PretableHistoryLease,
  PretableHistoryController,
  PretableRowsHistoryOptions,
  PretableHistoryResult,
  PretableHistorySnapshot,
  PretableHistoryDirection,
  PretableHistoryRefusal,
  PretableHistoryProposal,
  PretableHistoryRangeEdit,
} from "./types";

// The final write and publication cannot yield. Keep this ceiling separate
// from paste, which can accept a subset of a larger input.
const MAX_RANGE_TARGETS = 16;

function refused(reason: PretableHistoryRefusal): PretableHistoryResult {
  return Object.freeze({ status: "refused", reason });
}

function reason(error: unknown) {
  return error instanceof Refusal ? error.reason : "error";
}

/** Create a controller for one application-owned local store. @public */
export function createRowsHistory<Row extends object, Id extends PretableRowId>(
  options: PretableRowsHistoryOptions<Row, Id>,
): PretableHistoryController<Row, Id, "rows"> {
  return createHistory(options, "rows").controller;
}

export interface ExternalChange<Id> {
  track(rowId: Id, key: string): boolean;
  commit(): void;
}

export function createHistory<
  Row extends object,
  Id extends PretableRowId,
  Kind extends "model" | "rows",
>(
  options: PretableRowsHistoryOptions<Row, Id>,
  kind: Kind,
  access: Pick<
    PretableRowsHistoryOptions<Row, Id>,
    "owner" | "policy" | "normalize"
  > = options,
): {
  controller: PretableHistoryController<Row, Id, Kind>;
  prepareExternalChange: () => ExternalChange<Id> | undefined;
} {
  type Request = {
    budget: Budget;
    id: number;
    direction: PretableHistoryDirection;
    generation?: number | string;
    rows: Map<Id, Row>;
    versions: Map<Id, unknown>;
    label?: PretableHistoryLabel;
    command?: Command<Id>;
    range?: RangeCapture<Id>;
    batch?: BatchGuard<Id>;
    replayPolicy?: () => boolean;
    proposal?: PretableHistoryProposal<Id>;
    gesture: "edit" | "paste";
    branch: number;
    swapping?: boolean;
    promise: Promise<PretableHistoryResult>;
    resolve: (result: PretableHistoryResult) => void;
    submitted: boolean;
    confirming: boolean;
  };
  const { owner, policy, compareAndSwapRange } = options;
  const rangeOwner = compareAndSwapRange && {
    write: options.write,
    normalize: options.normalize,
    getRow: options.getRow,
    getVersion: options.getVersion,
    getRowId: options.getRowId,
  };
  const generation = () =>
    policy === "allow-all" ? undefined : policy.generation();
  const version = (row: Row, id: Id) =>
    options.getVersion ? options.getVersion(row, id) : row;
  const undo: Command<Id>[] = [];
  const redo: Command<Id>[] = [];
  let retainedBytes = 0;
  let evictions = 0;
  let active: Request | undefined;
  const listeners = new Set<() => void>();
  let publishing = false;
  let publishingBarrier = false;
  let writing = false;
  let disposed = false;
  let identityGeneration = 0;
  let branch = 0;
  let requestId = 0;
  let snapshot = status();

  function status(
    lastResult?: PretableHistorySnapshot["lastResult"],
  ): PretableHistorySnapshot {
    return Object.freeze({
      identityGeneration,
      retainedBytes,
      evictions,
      canUndo: !active && !!undo.length,
      canRedo: !active && !!redo.length,
      undoCount: undo.length,
      redoCount: redo.length,
      nextUndo: undo.at(-1)?.label,
      nextRedo: redo.at(-1)?.label,
      pending: active?.direction,
      lastResult,
      lastRefusal:
        lastResult?.status === "refused" ? lastResult.reason : undefined,
    });
  }

  function publish(lastResult?: PretableHistorySnapshot["lastResult"]) {
    snapshot = status(lastResult);
    if (publishing) return;
    publishing = true;
    try {
      // A listener may cancel or clear. Replay the resulting snapshot for
      // earlier listeners before accepting another gesture.
      let notifying: PretableHistorySnapshot;
      do {
        notifying = snapshot;
        for (const listener of [...listeners]) {
          try {
            listener();
          } catch {
            /* Observers cannot veto or roll back a commit. */
          }
        }
      } while (notifying !== snapshot);
    } finally {
      publishing = false;
      publishingBarrier = false;
      if (disposed) listeners.clear();
    }
  }

  function finish(req: Request, result: PretableHistoryResult) {
    if (active !== req) return;
    active = undefined;
    if (result.status === "refused") {
      result = Object.freeze({
        ...(req.command?.label ?? req.label),
        ...result,
      });
    }
    req.rows.clear();
    req.versions.clear();
    req.proposal = undefined;
    req.command = undefined;
    req.range = undefined;
    req.batch = undefined;
    req.replayPolicy = undefined;
    publish(
      Object.freeze({
        ...result,
        pendingBytes: req.budget.used,
        requestId: req.id,
        gesture: req.gesture,
        direction: req.direction,
      }),
    );
    req.resolve(result);
  }

  function pinPolicy() {
    const authorize = policy === "allow-all" ? undefined : policy.authorize;
    const readGeneration =
      policy === "allow-all" ? undefined : policy.generation;
    return () =>
      Object.is(owner, access.owner) &&
      policy === access.policy &&
      (policy === "allow-all" ||
        (policy.authorize === authorize &&
          policy.generation === readGeneration));
  }

  function start(
    direction: PretableHistoryDirection,
    gesture: "edit" | "paste",
    {
      range,
      batch,
      replayBatch,
    }: {
      range?: PretableHistoryRangeEdit<Id>;
      batch?: { guard: BatchGuard<Id>; prepare: BatchPrepare<Row, Id> };
      replayBatch?: boolean;
    },
  ) {
    let resolve!: Request["resolve"];
    const promise = new Promise<PretableHistoryResult>((done) => {
      resolve = done;
    });
    const req: Request = {
      budget: new Budget(gesture),
      branch,
      gesture,
      id: ++requestId,
      direction,
      rows: new Map(),
      versions: new Map(),
      submitted: false,
      confirming: false,
      promise,
      resolve,
    };
    active = req;
    try {
      if (replayBatch) req.replayPolicy = pinPolicy();
      if (range) {
        const { mode, key, columnId, isCurrent, validate } = range;
        if (
          (mode !== undefined && mode !== "fillDown") ||
          typeof key !== "string" ||
          typeof columnId !== "string" ||
          typeof isCurrent !== "function" ||
          typeof validate !== "function"
        )
          throw new Refusal("unsupported");
        req.budget.charge(64 + scalarBytes(key) + scalarBytes(columnId));
        req.range = {
          mode,
          key,
          columnId,
          isCurrent,
          validate,
          before: new Map(),
        };
      }
      if (batch) {
        req.batch = batch.guard;
        const fields = batch.prepare(req.budget, req.rows, req.versions);
        const label = Object.freeze({
          gesture,
          accepted: fields.length,
          batchCount: fields.length,
          rejected: 0,
          clipped: 0,
        });
        req.label = label;
        req.command = Object.freeze({
          commandId: req.id,
          fields,
          label,
          bytes: 0,
        });
      }
      req.generation = generation();
      req.budget.charge(scalarBytes(owner) + scalarBytes(req.generation));
      if (active === req) publish();
    } catch (error) {
      finish(req, refused(reason(error)));
    }
    return req;
  }

  function capture(req: Request, id: Id, expected?: Row) {
    if (typeof id !== "string" && typeof id !== "number")
      throw new Refusal("unsupported");
    if (req.range && req.range.before.size >= MAX_RANGE_TARGETS)
      throw new Refusal("limit");
    if (
      req.range?.mode === "fillDown" &&
      (req.range.count === undefined ||
        req.range.before.size >= req.range.count)
    )
      throw new Refusal("unsupported");
    if (!req.rows.has(id)) req.budget.capture(id);
    const row = options.getRow(id);
    if (!row) throw new Refusal("missing");
    const token = version(row, id);
    if (
      token === undefined ||
      // A live version lookup can return today's token even for a stale row.
      // Require the same displayed record before trusting the captured token.
      (expected !== undefined && !Object.is(expected, row)) ||
      (req.rows.has(id) && !Object.is(req.versions.get(id), token))
    )
      throw new Refusal("stale");
    if (active !== req) throw new Refusal("cancelled");
    if (!req.rows.has(id) && typeof token !== "object")
      req.budget.charge(scalarBytes(token));
    if (req.range) {
      if (req.range.before.has(id)) throw new Refusal("unsupported");
      const before = state(row, req.range.key);
      // Reserve the captured field state and the writer's version record.
      req.budget.charge(80 + (before.present ? scalarBytes(before.value) : 0));
      req.range.before.set(id, before);
      checkIdentity(row, id, options.getRowId, req.range.key);
      checkOrigin(req);
    }
    req.rows.set(id, row);
    req.versions.set(id, token);
  }

  function sameOwner() {
    return (
      options.compareAndSwapRange === compareAndSwapRange &&
      options.write === rangeOwner!.write &&
      options.normalize === rangeOwner!.normalize &&
      options.getRow === rangeOwner!.getRow &&
      options.getVersion === rangeOwner!.getVersion &&
      options.getRowId === rangeOwner!.getRowId
    );
  }

  function checkOrigin(req: Request) {
    const guard = req.range ?? req.batch;
    if (
      active !== req ||
      (guard &&
        (guard.isCurrent() !== true ||
          (req.range && !sameOwner()) ||
          active !== req))
    )
      throw new Refusal("stale");
  }

  function checkPolicy(req: Request) {
    if (
      !Object.is(generation(), req.generation) ||
      options.policy !== policy ||
      options.owner !== owner ||
      (req.replayPolicy && (!req.replayPolicy() || !sameOwner())) ||
      active !== req
    )
      throw new Refusal("stale");
  }

  function check(req: Request) {
    if (active !== req) throw new Refusal("cancelled");
    const { direction, command } = req;
    if (
      (direction === "undo" && undo.at(-1) !== command) ||
      (direction === "redo" &&
        (redo.at(-1) !== command || req.branch !== branch))
    )
      throw new Refusal("stale");
    // The generation callback can itself replace an unchanged target.
    // Keep the original callback order for ordinary edits and replay.
    if (req.range || req.batch) checkPolicy(req);
    for (const [id, expected] of req.versions) {
      const row = options.getRow(id);
      if (!row) throw new Refusal("missing");
      if (
        (req.batch && row !== req.rows.get(id)) ||
        !Object.is(version(row, id), expected) ||
        active !== req
      )
        throw new Refusal("stale");
      req.rows.set(id, row);
    }
    // A range retains every original state through confirmation, even after
    // unchanged fields have been pruned from the command.
    if (req.range) {
      for (const [id, before] of req.range.before) {
        if (!equal(state(req.rows.get(id)!, req.range.key), before))
          throw new Refusal("conflict");
      }
    } else {
      for (const { rowId, key, before, after } of command!.fields) {
        if (
          !equal(
            state(req.rows.get(rowId)!, key),
            direction === "undo" ? after : before,
          )
        )
          throw new Refusal("conflict");
      }
    }
    // An application lookup can also revoke authorization. The rows writer
    // checks versions without callbacks after this final policy check. A
    // local model has internal lookups and checks its own source above.
    if (!req.range || kind === "rows") checkPolicy(req);
    if (req.range || req.batch) checkOrigin(req);
  }

  // The closure handed to the store binds a request, never an arbitrary replacement batch.
  function confirm(req: Request): boolean {
    if (active !== req || req.confirming) return false;
    req.confirming = true;
    try {
      check(req);
      const proposal = req.proposal!;
      const rows = prepareRows(
        req.budget,
        req.rows,
        req.versions,
        proposal.fields,
        options.getRowId,
        !!req.batch || !!req.replayPolicy,
      );
      check(req);
      const batch = { proposal, rows, policyGeneration: req.generation };
      if (req.range || req.batch || req.replayPolicy) {
        const targets = Object.freeze(
          Array.from(req.versions, ([rowId, version]) =>
            Object.freeze({ rowId, version }),
          ),
        );
        // A batch replay needs the same final guard as Save. The model
        // freezes its replacements before running derivations.
        if (req.replayPolicy && kind === "rows")
          for (const { row } of rows) req.budget.candidates(row, 0);
        const verifyRows =
          (req.batch || req.replayPolicy) && kind === "rows"
            ? guardReplacements(rows)
            : undefined;
        let checking = false;
        const isCurrent = () => {
          if (active !== req || req.swapping || checking) return false;
          checking = true;
          try {
            check(req);
            verifyRows?.();
            req.swapping = true;
            return true;
          } catch (error) {
            finish(req, refused(reason(error)));
            return false;
          }
        };
        if (
          compareAndSwapRange!.call(
            options,
            Object.freeze({ ...batch, targets, isCurrent }),
          ) !== true ||
          !req.swapping
        )
          throw new Refusal("refused");
      } else {
        req.swapping = true;
        if (options.compareAndSwap(Object.freeze(batch)) !== true)
          throw new Refusal("refused");
      }
      const { direction, command } = req;
      if (direction === "undo") undo.pop();
      else if (direction === "redo") redo.pop();
      else {
        discardRedo();
        retainedBytes += command!.bytes;
        while (undo.length >= MAX_COMMANDS || retainedBytes > TOTAL_BYTES) {
          retainedBytes -= undo.shift()!.bytes;
          evictions++;
        }
      }
      (direction === "undo" ? redo : undo).push(command!);
      finish(
        req,
        Object.freeze({
          ...command!.label,
          status: "committed",
          commandId: command!.commandId,
          direction,
          changedFields: command!.fields.length,
        }),
      );
      return true;
    } catch (error) {
      finish(req, refused(reason(error)));
      return false;
    }
  }

  // A never-settling application promise can outlive the dataset. Keep payloads
  // on the request, where finish can release them, not in suspended async frames.
  function resume<T>(
    req: Request,
    pending: T | Promise<T>,
    step: (req: Request, value: T) => void,
  ) {
    const fail = (error: unknown) => finish(req, refused(reason(error)));
    void Promise.resolve(pending).then((value) => {
      try {
        if (active === req) step(req, value);
      } catch (error) {
        fail(error);
      }
    }, fail);
    // A synchronous callback can revoke the review before returning a
    // never-settling promise. Leave the rejection handler attached.
    if (req.range || req.batch || req.replayPolicy) check(req);
  }

  function prepare(req: Request) {
    check(req);
    const { direction } = req;
    const { commandId, label, fields } = req.command!;
    req.proposal = Object.freeze({
      ...label,
      owner,
      commandId,
      requestId: req.id,
      direction,
      fields,
    });
    if (
      options.normalize &&
      fields.length &&
      (direction === "edit" || direction === "paste")
    ) {
      if (req.range?.mode === "fillDown") checkRangeValue(req.range, fields);
      resume(req, options.normalize(req.proposal), afterNormalization);
    } else validate(req, fields);
  }

  function afterNormalization(
    req: Request,
    actual: readonly PretableHistoryField<Id>[] | false,
  ) {
    check(req);
    validate(
      req,
      normalized(
        req.budget,
        req.command!.fields,
        actual,
        !!req.range || !!req.batch,
      ),
    );
  }

  function validate(req: Request, fields: readonly PretableHistoryField<Id>[]) {
    const guard = req.batch ?? req.range;
    if (!guard) return prepareWrite(req, fields);
    if (req.range) checkRangeValue(req.range, fields);
    else if (
      fields.some(
        (field, index) =>
          !equal(field.after, req.command!.fields[index]!.after),
      )
    )
      throw new Refusal("refused");
    checkOrigin(req);
    req.proposal = Object.freeze({ ...req.proposal!, fields });
    resume(req, guard.validate(req.proposal), afterValidation);
  }

  function afterValidation(req: Request, valid: boolean) {
    if (valid !== true) throw new Refusal("refused");
    check(req);
    authorize(req);
  }

  function prepareWrite(
    req: Request,
    fields: readonly PretableHistoryField<Id>[],
  ) {
    const { direction } = req;
    const { commandId, label } = req.command!;
    if (direction === "edit" || direction === "paste") {
      fields = Object.freeze(fields.filter((f) => !equal(f.before, f.after)));
      req.command = Object.freeze({
        commandId,
        label,
        fields,
        bytes: commandBytes(label.gesture, fields),
      });
    } else if (direction === "undo") {
      fields = Object.freeze(
        fields.map((f) =>
          Object.freeze({ ...f, before: f.after, after: f.before }),
        ),
      );
    }
    if (!fields.length)
      return finish(
        req,
        Object.freeze({
          ...label,
          status: "noop",
          direction,
          changedFields: 0,
        }),
      );
    req.proposal = Object.freeze({ ...req.proposal!, fields });
    if (req.range || req.batch) write(req);
    else authorize(req);
  }

  function authorize(req: Request) {
    if (policy === "allow-all") approved(req);
    else resume(req, policy.authorize(req.proposal!), afterAuthorization);
  }

  function afterAuthorization(req: Request, allowed: boolean) {
    if (allowed !== true) throw new Refusal("refused");
    check(req);
    approved(req);
  }

  function approved(req: Request) {
    if (req.range || req.batch) prepareWrite(req, req.proposal!.fields);
    else write(req);
  }

  function write(req: Request) {
    if (!options.write) {
      confirm(req);
      return;
    }
    // Confirmation publishes history before the writer notifies its own
    // observers. Keep both sets of observers inside the reentrancy guard.
    let returned: unknown;
    writing = true;
    try {
      returned = options.write(req.proposal!, () => confirm(req));
    } finally {
      writing = false;
    }
    // Close the confirmation window before touching any untyped thenable.
    // A synchronous commit already finished this request and wins permanently.
    finish(req, refused("refused"));
    if (returned !== undefined) void Promise.resolve(returned).catch(() => {});
  }

  function replay(direction: "undo" | "redo") {
    if (disposed) return Promise.resolve(refused("disposed"));
    if (active || publishing || writing)
      return Promise.resolve(refused("busy"));
    const command = (direction === "undo" ? undo : redo).at(-1);
    if (!command) return Promise.resolve(refused("empty"));
    const req = start(direction, command.label.gesture, {
      replayBatch: command.label.batchCount !== undefined,
    });
    if (!Object.is(active, req)) return req.promise;
    try {
      req.command = command;
      // Replay borrows immutable scalar payloads. Only undo allocates swapped field records.
      if (direction === "undo") req.budget.charge(64 * command.fields.length);
      for (const { rowId } of command.fields)
        if (!req.rows.has(rowId)) capture(req, rowId);
      prepare(req);
    } catch (error) {
      finish(req, refused(reason(error)));
    }
    return req.promise;
  }

  function cancel(
    req: Request | undefined,
    why: PretableHistoryRefusal = "cancelled",
  ) {
    if (!req || active !== req || req.swapping) return false;
    finish(req, refused(why));
    return true;
  }
  function discardRedo() {
    branch++;
    for (const command of redo) retainedBytes -= command.bytes;
    redo.length = 0;
  }
  function clear(barrier = false) {
    if (active?.swapping) return;
    // A rejected draft can outlive every entry and the last result. Publish
    // even an empty barrier, coalescing repeated calls from its own listeners.
    const empty =
      !active && !undo.length && !redo.length && !snapshot.lastResult;
    if (empty && (!barrier || publishingBarrier)) return;
    publishingBarrier = true;
    identityGeneration++;
    undo.length = 0;
    discardRedo();
    retainedBytes = 0;
    if (!cancel(active, disposed ? "disposed" : "cancelled")) publish();
  }
  function prepareExternalChange(): ExternalChange<Id> | undefined {
    if (!redo.length || active?.swapping) return;
    // Index the bounded branch instead of copying an unbounded external batch.
    const keys = new Map<Id, Set<string>>();
    for (const { fields } of redo)
      for (const { rowId, key } of fields) {
        let set = keys.get(rowId);
        if (!set) keys.set(rowId, (set = new Set()));
        set.add(key);
      }
    const capturedBranch = branch;
    let conflict = false;
    return {
      track(rowId, key) {
        return (conflict ||= keys.get(rowId)?.has(key) === true);
      },
      commit() {
        if (!conflict || capturedBranch !== branch) return;
        discardRedo();
        if (active?.direction === "redo") cancel(active, "stale");
        else publish();
      },
    };
  }
  function probe(req: Request) {
    let probing = false;
    return () => {
      if (active !== req || req.confirming || probing) return false;
      probing = true;
      try {
        check(req);
        return true;
      } catch (error) {
        finish(req, refused(reason(error)));
        return false;
      } finally {
        probing = false;
      }
    };
  }

  function launch(guard: BatchGuard<Id>, build: BatchPrepare<Row, Id>) {
    if (active || disposed || publishing || writing) return;
    const req = start("edit", "edit", { batch: { guard, prepare: build } });
    if (active === req) {
      try {
        prepare(req);
      } catch (error) {
        finish(req, refused(reason(error)));
      }
    }
    return {
      result: req.promise,
      cancel: () => {
        cancel(req);
      },
      isCurrent: probe(req),
    };
  }

  const controller: PretableHistoryController<Row, Id, Kind> &
    BatchBridge<Row, Id> & {
      ɵcaptureFillDownAccess(): (() => boolean) | undefined;
      ɵbatchReplayRows(
        result: PretableHistoryResult,
      ): readonly Id[] | undefined;
      ɵmatchesPublication(
        id: Id,
        snapshot: { ɵmatchesSourceRow?(id: Id, expected: Row): boolean },
      ): boolean;
    } = {
    kind,
    supportsRangeEdit: typeof compareAndSwapRange === "function",
    supportsBatchEdit: typeof compareAndSwapRange === "function",
    ɵcaptureBatchAccess(expected) {
      if (
        disposed ||
        typeof compareAndSwapRange !== "function" ||
        !Object.is(owner, expected)
      )
        return;
      const identity = identityGeneration;
      try {
        const policyCurrent = pinPolicy();
        const epoch = generation();
        function isCurrent() {
          try {
            return (
              !disposed &&
              Object.is(epoch, generation()) &&
              policyCurrent() &&
              access.normalize === rangeOwner!.normalize &&
              sameOwner() &&
              identity === identityGeneration &&
              !disposed
            );
          } catch {
            return false;
          }
        }
        if (isCurrent())
          return batchAccess(
            options,
            epoch,
            isCurrent,
            version,
            (guard, build) =>
              identity === identityGeneration
                ? launch(guard, build)
                : undefined,
          );
      } catch {
        return;
      }
    },
    supportsFillDown: typeof compareAndSwapRange === "function",
    // A fresh review can outlive the rejected lease. Retain only authority
    // tokens here, never the old request, rows or proposed values.
    ɵcaptureFillDownAccess() {
      if (disposed || !compareAndSwapRange) return;
      const identity = identityGeneration;
      try {
        const epoch = generation();
        return () => {
          try {
            return (
              !disposed &&
              Object.is(epoch, generation()) &&
              Object.is(owner, access.owner) &&
              policy === access.policy &&
              identity === identityGeneration &&
              !disposed
            );
          } catch {
            return false;
          }
        };
      } catch {
        return;
      }
    },
    // Read only the command just moved between stacks. Public snapshots
    // stay value-free, and surfaces need no separate map of retained IDs.
    ɵbatchReplayRows(result) {
      if (
        result !== snapshot.lastResult ||
        result.status !== "committed" ||
        !result.batchCount ||
        (result.direction !== "undo" && result.direction !== "redo")
      )
        return;
      const command = (result.direction === "undo" ? redo : undo).at(-1);
      if (command && command.commandId === result.commandId)
        return [...new Set(command.fields.map((field) => field.rowId))];
    },
    ɵmatchesPublication(id, snapshot) {
      const expected = disposed ? undefined : options.getRow(id);
      return (
        expected !== undefined &&
        snapshot.ɵmatchesSourceRow?.(id, expected) === true
      );
    },
    hasPolicy: policy !== "allow-all",
    subscribe(listener) {
      if (!disposed) listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => clear(),
    barrier() {
      if (!disposed) clear(true);
    },
    cancelPending: () => cancel(active),
    dispose() {
      if (disposed || active?.swapping) return;
      disposed = true;
      clear(true);
      if (!publishing) listeners.clear();
    },
    externalChange(changes) {
      const pending = prepareExternalChange();
      if (!pending) return;
      for (const { rowId, key } of changes) {
        if (pending.track(rowId, key)) break;
      }
      pending.commit();
    },
    getSnapshot: () => snapshot,
    begin(gesture, range) {
      if (active || disposed || publishing || writing) return undefined;
      if (
        range &&
        (gesture !== "edit" || typeof compareAndSwapRange !== "function")
      )
        return undefined;
      const req = start(gesture, gesture, { range });
      function reserve(action: () => void) {
        if (active !== req || req.submitted) return false;
        try {
          action();
          return true;
        } catch (error) {
          finish(req, refused(reason(error)));
          return false;
        }
      }
      // Keep only the original token and policy generation on the editor.
      // A retry starts a new request, and getVersion may read a live store
      // even when passed the old immutable row.
      type EditGuard = { version: unknown; generation: Request["generation"] };
      const lease: PretableHistoryLease<Row, Id> & {
        ɵcaptureEdit(
          id: Id,
          row: Row,
          guard?: EditGuard,
        ): EditGuard | undefined;
      } = {
        get remainingBytes() {
          return req === active ? req.budget.remaining : 0;
        },
        preflight: (height, width) =>
          reserve(() => {
            req.budget.preflight(height, width);
            if (req.range) {
              if (height > MAX_RANGE_TARGETS) throw new Refusal("limit");
              if (width !== 1 || height < 2) throw new Refusal("unsupported");
              req.range.count = height;
            }
          }),
        setPasteCounts: (accepted, rejected, clipped) =>
          reserve(() => {
            if (gesture !== "paste" || req.label)
              throw new Refusal("unsupported");
            req.budget.validateCounts(accepted, rejected, clipped);
            req.label = Object.freeze({ gesture, accepted, rejected, clipped });
          }),
        reserve: (bytes, ...values) =>
          reserve(() => {
            req.budget.charge(bytes);
            for (const value of values) req.budget.charge(scalarBytes(value));
          }),
        cancel(why) {
          cancel(req, why);
        },
        capture: (id, expected) => reserve(() => capture(req, id, expected)),
        ɵcaptureEdit(id, row, guard) {
          const ok = reserve(() => {
            capture(req, id, row);
            if (
              guard &&
              (!Object.is(guard.version, req.versions.get(id)) ||
                !Object.is(guard.generation, req.generation))
            )
              throw new Refusal("stale");
          });
          if (!ok) return;
          return (
            guard ?? {
              version: req.versions.get(id),
              generation: req.generation,
            }
          );
        },
        submit(
          cells,
          { rejected, clipped } = req.label ?? { rejected: 0, clipped: 0 },
        ) {
          if (req.submitted)
            return Promise.resolve(refused(active === req ? "busy" : "stale"));
          if (active !== req) return req.promise;
          req.submitted = true;
          try {
            if (
              req.label &&
              (req.label.accepted !== cells.length ||
                req.label.rejected !== rejected ||
                req.label.clipped !== clipped)
            )
              throw new Refusal("unsupported");
            req.budget.cells(cells.length, rejected, clipped);
            const label =
              req.label ??
              Object.freeze({
                gesture,
                accepted: cells.length,
                rejected,
                clipped,
              });
            req.label = label;
            for (const { rowId } of cells)
              if (!req.rows.has(rowId)) throw new Refusal("stale");
            if (req.range && (rejected || clipped))
              throw new Refusal("unsupported");
            const fields = req.range
              ? rangeFields(req.budget, req.range, cells)
              : coalesce(req.budget, req.rows, cells);
            req.command = Object.freeze({
              commandId: req.id,
              label,
              fields,
              bytes: 0,
            });
            prepare(req);
          } catch (error) {
            finish(req, refused(reason(error)));
          }
          return req.promise;
        },
      };
      if (req.range?.mode === "fillDown") lease.isCurrent = probe(req);
      return lease;
    },
    undo: () => replay("undo"),
    redo: () => replay("redo"),
  };
  return { controller, prepareExternalChange };
}
