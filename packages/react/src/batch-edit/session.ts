import type {
  PretableHistoryController,
  PretableHistoryRefusal,
  PretableHistoryResult,
  PretableRowId,
  PretableRowModel,
  PretableRowModelSnapshot,
} from "@pretable/core";
import type { BatchLease, BatchToken } from "@pretable-internal/row-model";
import type { PretableColumn } from "../types";
import type { HistoryCell } from "../history/patch";
import {
  assertBatchEdit,
  directFields,
  validValue,
  type Scalar,
} from "./grant";
import type { PretableBatchEdit, PretableBatchEditState } from "./types";

type Hidden = "column" | "filtered" | "group";
type Issue = "invalid" | "locked" | "conflict" | "missing" | "error";
type StageResult = true | "invalid" | "locked" | "limit" | "stale" | "error";
export interface BatchRequest<Row extends object, Id extends PretableRowId> {
  grant: PretableBatchEdit<Id>;
  columns: readonly PretableColumn<Row>[];
  history: PretableHistoryController<Row, Id>;
  model: Pick<
    PretableRowModel<Row, Id, unknown>,
    "ɵcolumnSources" | "ɵsubscribeColumnSources" | "getState"
  >;
  /** Guard the current controller, model, schema, complete local coverage and grant. */
  isCurrent: () => boolean;
  getView: () => {
    snapshot: Pick<PretableRowModelSnapshot<Row, Id, unknown>, "revision">;
    /** Stable across scrolling, changed when report state outside the snapshot changes. */
    key?: unknown;
    hidden?: (id: Id, columnId: string) => Hidden | undefined;
  };
  beforeRowChange?: (
    changes: (HistoryCell<Row, Id> & { readonly row: Row })[],
  ) => void | Promise<void>;
}
export interface BatchEntry<Id extends PretableRowId> {
  readonly rowId: Id;
  readonly columnId: string;
  readonly rowLabel: string;
  readonly present: boolean;
  readonly original: Scalar | undefined;
  readonly value: Scalar;
  readonly hidden?: Hidden;
  readonly issue?: Issue;
  /** Field-specific failure on the version being reviewed for reapplication. */
  readonly validationIssue?: Issue;
  readonly message?: string;
  readonly current?: Scalar;
}
export interface BatchEditor {
  readonly ready: Promise<boolean>;
  /** A successful stage releases its work before notifying subscribers. */
  readonly state: "current" | "accepted" | "stale";
  readonly value: Scalar | undefined;
  readonly message?: string;
  /** Invalidate pending validation as soon as the user changes even unparsed input. */
  inputChanged(): void;
  /** A parse error can arise in the editor before stage runs. */
  invalidateReview(): void;
  stage(parsedValue: unknown): Promise<StageResult>;
  cancel(): void;
}
export interface BatchSession<Id extends PretableRowId> {
  getSnapshot(): PretableBatchEditState;
  subscribe(listener: () => void): () => void;
  entries(): readonly BatchEntry<Id>[];
  readonly failure?: PretableHistoryRefusal;
  readonly acknowledged: boolean;
  readonly published: boolean;
  readonly waiting: boolean;
  extendPublication(ids: readonly Id[]): void;
  capture(
    rowId: Id,
    columnId: string,
    expectedRow?: object,
  ): BatchEditor | undefined;
  review(open?: boolean): boolean;
  revert(rowId: Id, columnId: string): boolean;
  useCurrent(rowId: Id): boolean;
  reapply(rowId: Id): Promise<boolean>;
  save(): Promise<PretableHistoryResult | { status: "review" }>;
  cancel(): boolean;
  discard(): boolean;
  refresh(): void;
  purge(): void;
}

type Draft<Id extends PretableRowId> = Pick<
  BatchEntry<Id>,
  "rowId" | "columnId" | "rowLabel" | "present" | "original" | "value"
> & { readonly token: BatchToken };

type Problem = { issue: Issue; message?: string };
type Work = {
  stop: AbortController;
  current: () => boolean;
  lease?: BatchLease;
  /** A single replaceable validation attempt inside a longer-lived editor. */
  input?: Work;
};

const refused = (reason: PretableHistoryRefusal) =>
  ({ status: "refused", reason }) as const;
const same = (a: object, b: object) =>
  Reflect.ownKeys(a).length === Reflect.ownKeys(b).length &&
  Reflect.ownKeys(a).every((key) =>
    Object.is(Reflect.get(a, key), Reflect.get(b, key)),
  );

// Attach only the bridge resolution functions to consumer promises. An
// unresolved validator must not hold on to a discarded session or candidate.
async function wait<T>(work: Work, result: Promise<T>) {
  const { signal } = work.stop;
  let stop: () => void;
  const pending = new Promise<T>((resolve, reject) => {
    stop = () => reject(new Error("Batch check ended"));
    signal.addEventListener("abort", stop, { once: true });
    Promise.resolve(result).then(resolve, reject);
    if (signal.aborted || !work.current()) stop();
  });
  try {
    return await pending;
  } finally {
    signal.removeEventListener("abort", stop!);
  }
}

// One immutable candidate per touched row. Never invoke a source getter
// or let a validator modify either the candidate or the retained proposal.
function candidate<Row extends object, Id extends PretableRowId>(
  source: Row,
  cells: readonly Draft<Id>[],
) {
  const descriptors = Object.getOwnPropertyDescriptors(source);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (!("value" in Reflect.get(descriptors, key)))
      throw new TypeError("Unsupported record");
  }
  for (const { columnId, value } of cells)
    Object.defineProperty(descriptors, columnId, {
      value: { value, enumerable: true },
      enumerable: true,
      configurable: true,
    });
  return Object.freeze(
    Object.create(Object.getPrototypeOf(source), descriptors),
  ) as Row;
}

export function createBatchSession<
  Row extends object,
  Id extends PretableRowId,
>(request: BatchRequest<Row, Id>, replayIds?: readonly Id[]): BatchSession<Id> {
  const { grant, columns, history, model, getView } = request;
  const { access, fields, current } = assertBatchEdit(grant, columns, history);
  const identity = history.getSnapshot().identityGeneration;
  const initial = getView();
  // A rows owner can confirm while the report is rebuilding. The readers
  // are unavailable until the next ready root, but the publication wait
  // must start immediately and use the displayed revision as its baseline.
  const source = replayIds && model.getState();
  let verifySchema = source?.status.kind === "rebuilding";
  const schemaRevision = source?.snapshot.revision ?? initial.snapshot.revision;
  if (
    !request.isCurrent() ||
    (!verifySchema && !directFields(model, schemaRevision, fields)) ||
    (history.kind === "model" &&
      !(
        history as typeof history & { isForModel(model: object): boolean }
      ).isForModel(model))
  )
    throw new TypeError(
      "batchEdit requires direct fields on the current complete local model.",
    );
  const permissions = new Map([...fields].map(([id, c]) => [id, c.editable]));
  const listeners = new Set<() => void>();
  let phase: PretableBatchEditState["phase"] = replayIds
    ? "publishing"
    : "editing";
  let snapshot: PretableBatchEditState = Object.freeze({
    phase,
    draftCount: 0,
    hiddenCount: 0,
    issueCount: 0,
    dirty: false,
  });
  let drafts: readonly Draft<Id>[] = [];
  let entries: readonly BatchEntry<Id>[] = Object.freeze([]);
  let problems = new Map<Draft<Id>, Problem>();
  type Conflict = { row: Row; token: BatchToken } | "limit" | "missing";
  let conflicts = new Map<Id, Conflict>();
  let revision = initial.snapshot.revision;
  let viewKey = initial.key;
  let acknowledged = false;
  let failure: PretableHistoryRefusal | undefined;
  let active: Work | undefined;
  let publication = replayIds;
  let publicationRevision = revision;
  let published = false;
  let closed = false;
  let refreshing = false;
  let unsubscribe = () => {};
  function authorized() {
    try {
      return (
        !closed &&
        access.isCurrent() &&
        request.history === history &&
        request.model === model &&
        request.grant === grant &&
        request.columns === columns &&
        current() &&
        request.isCurrent() &&
        !closed
      );
    } catch {
      return false;
    }
  }
  const editable = () => !closed && (phase === "editing" || phase === "review");
  function emit(force = false) {
    const next = {
      phase,
      draftCount: drafts.length,
      hiddenCount: entries.filter((e) => e.hidden).length,
      issueCount: entries.filter((e) => e.issue).length,
      dirty: drafts.length > 0,
    };
    if (!force && same(snapshot, next)) return;
    snapshot = Object.freeze(next);
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* An observer cannot interrupt an active write. */
      }
    }
  }
  function release() {
    const work = active;
    active = undefined;
    work?.stop.abort();
    work?.lease?.cancel();
  }
  function purge() {
    if (closed) return;
    closed = true;
    unsubscribe();
    drafts = [];
    entries = Object.freeze([]);
    problems.clear();
    conflicts.clear();
    publication = undefined;
    failure = undefined;
    acknowledged = false;
    phase = "idle";
    release();
    emit();
    listeners.clear();
  }
  function sameView() {
    const view = getView();
    return (
      view.snapshot.revision === revision &&
      Object.is(view.key, viewKey) &&
      entries.every((e) => view.hidden?.(e.rowId, e.columnId) === e.hidden)
    );
  }
  function reconcile(force = false) {
    const view = getView();
    const changed =
      view.snapshot.revision !== revision || !Object.is(view.key, viewKey);
    revision = view.snapshot.revision;
    viewKey = view.key;
    let permissionChanged = false;
    for (const [id, column] of fields) {
      if (permissions.get(id) !== column.editable) {
        permissionChanged = true;
        permissions.set(id, column.editable);
      }
    }
    // Pin the version actually shown for conflict review. A second change
    // needs a new review, even when the owner's row reference is unchanged.
    const stale = new Map<Id, Conflict>();
    let extra = bytes(drafts);
    for (const d of drafts) {
      const { rowId, columnId } = d;
      const previous = conflicts.get(rowId);
      if (previous === "missing") {
        stale.set(rowId, "missing");
        continue;
      }
      if (d.token.isCurrent()) continue;
      const row = access.row(rowId);
      if (!row) {
        stale.set(rowId, "missing");
        continue;
      }
      const raw = Object.getOwnPropertyDescriptor(row, columnId)?.value;
      if (typeof raw === "string") {
        extra += 2 * raw.length;
        if (!access.fits(drafts, extra)) {
          stale.set(rowId, "limit");
          force ||= failure !== "limit";
          failure = "limit";
          continue;
        }
      }
      if (stale.has(rowId)) continue;
      if (previous && previous !== "limit" && previous.token.isCurrent()) {
        stale.set(rowId, previous);
        continue;
      }
      const token = access.capture(rowId, row, columnId, columnId);
      stale.set(rowId, token ? { row, token } : "missing");
    }
    const next = drafts.map((d) => {
      const { rowId, columnId, rowLabel, present, original, value } = d;
      const hidden = view.hidden?.(rowId, columnId);
      let problem = problems.get(d);
      let current: Scalar | undefined;
      let validationIssue: Issue | undefined;
      const conflict = stale.get(rowId);
      if (conflict) {
        const raw =
          typeof conflict === "object"
            ? Object.getOwnPropertyDescriptor(conflict.row, columnId)?.value
            : undefined;
        if (raw === null || validValue(fields.get(columnId)!, raw))
          current = raw;
        if (conflicts.get(rowId) !== conflict) {
          problems.delete(d);
          problem = undefined;
        }
        validationIssue = problem?.issue;
        problem = {
          ...problem,
          issue: conflict === "missing" ? "missing" : "conflict",
        };
      }
      return Object.freeze({
        rowId,
        columnId,
        rowLabel,
        present,
        original,
        value,
        hidden,
        ...problem,
        validationIssue,
        current,
      });
    });
    if (!authorized()) return purge();
    const updated =
      next.length !== entries.length ||
      next.some((e, i) => !same(e, entries[i]!)) ||
      [...stale].some(([id, row]) => conflicts.get(id) !== row);
    conflicts = stale;
    if (updated) entries = Object.freeze(next);
    if (updated || changed || permissionChanged) {
      force ||= acknowledged;
      acknowledged = false;
    }
    emit(force || updated);
  }
  function refresh() {
    if (closed || refreshing) return;
    refreshing = true;
    try {
      if (!authorized()) return purge();
      if (publication) {
        // A synchronous Undo can confirm before the Save continuation has
        // moved its drafts to publication. Settle both together after that.
        if (phase === "checking" && active?.lease) return;
        if (verifySchema) {
          const root = model.getState();
          if (root.status.kind === "rebuilding") return;
          if (!directFields(model, root.snapshot.revision, fields))
            return purge();
          verifySchema = false;
        }
        const { snapshot } = getView();
        const matches =
          snapshot.revision > publicationRevision &&
          publication.every((id) => access.matchesPublication(id, snapshot));
        // A host lookup can itself revoke the grant or issue a barrier.
        if (!authorized()) return purge();
        if (matches) {
          publication = undefined;
          published = true;
          if (phase === "publishing") return purge();
          emit(true);
          published = false;
        }
        if (phase === "publishing") return;
      }
      const work = active;
      const input = work?.input;
      if (input && !input.current()) input.stop.abort();
      if (work && !work.current() && active === work) {
        // A terminal history notification precedes resolution of the lease.
        // Only the result decides success once confirmation has started.
        if (
          phase === "checking" &&
          work.lease &&
          !history.getSnapshot().pending
        )
          return;
        release();
      }
      if (editable()) reconcile();
    } finally {
      refreshing = false;
    }
  }
  function fail(reason: PretableHistoryRefusal) {
    if (closed) return;
    const changed = failure !== reason || acknowledged;
    failure = reason;
    acknowledged = false;
    reconcile(changed);
  }
  function update(next: readonly Draft<Id>[]) {
    const force = failure !== undefined || acknowledged;
    acknowledged = false;
    failure = undefined;
    problems.clear();
    drafts = next;
    reconcile(force);
  }

  function begin(check: () => boolean): Work {
    const work: Work = {
      stop: new AbortController(),
      current: () =>
        active === work && check() && authorized() && active === work,
    };
    active = work;
    return work;
  }
  function contains(d: Draft<Id>, id: Id, column: string) {
    return d.rowId === id && d.columnId === column;
  }
  // Includes bounded diagnostic text, labels, and the per-cell veto wrappers.
  function bytes(cells: readonly Draft<Id>[]) {
    return cells.reduce((n, d) => n + 1536 + 2 * d.rowLabel.length, 0);
  }
  function fits(cells: readonly Draft<Id>[]) {
    return !cells.length || access.fits(cells, bytes(cells));
  }
  function base(rowId: Id, columnId: string, row: Row) {
    const token = access.capture(rowId, row, columnId, columnId);
    if (!token) return;
    const descriptor = Object.getOwnPropertyDescriptor(row, columnId);
    const original: unknown = descriptor?.value;
    if (
      descriptor &&
      original !== null &&
      !validValue(fields.get(columnId)!, original)
    )
      return;
    return {
      rowId,
      columnId,
      token,
      present: !!descriptor,
      original: original as Scalar | undefined,
    };
  }
  type Base = NonNullable<ReturnType<typeof base>>;
  function input(d: Base, row: Row, value: unknown) {
    return {
      rowId: d.rowId as string,
      columnId: d.columnId,
      column: fields.get(d.columnId)!,
      row,
      value,
    };
  }
  function permission(d: Base, row: Row) {
    const args = input(d, row, d.original);
    const editable = args.column.editable;
    return typeof editable === "function"
      ? editable.call(args.column, args)
      : editable;
  }
  async function validate(
    work: Work,
    d: Draft<Id>,
    row: Row,
    checkPermission: boolean,
  ): Promise<Problem | undefined> {
    try {
      if (checkPermission) {
        const saved = access.row(d.rowId);
        if (!saved || !work.current()) return { issue: "conflict" };
        const permitted = permission(d, saved);
        if (
          (typeof permitted === "object"
            ? await wait(work, permitted)
            : permitted) !== true
        )
          return { issue: "locked" };
      }
      if (!work.current()) return { issue: "conflict" };
      const args = input(d, row, d.value);
      if (!validValue(args.column, d.value)) return { issue: "invalid" };
      if (args.column.validate) {
        const answer = args.column.validate(d.value, args);
        const result =
          typeof answer === "object" ? await wait(work, answer) : answer;
        if (result !== true)
          return {
            issue: "invalid",
            message:
              typeof result === "string" && result.length <= 512
                ? result
                : undefined,
          };
      }
    } catch {
      return { issue: "error" };
    }
  }
  function capture(
    rowId: Id,
    columnId: string,
    expectedRow?: object,
  ): BatchEditor | undefined {
    refresh();
    if (
      publication ||
      !editable() ||
      !fields.has(columnId) ||
      conflicts.has(rowId)
    )
      return;
    const previous = drafts.find((d) => contains(d, rowId, columnId));
    if (!previous && drafts.length >= 16) {
      fail("limit");
      return;
    }
    release();
    const row = access.row(rowId);
    if (!row || (expectedRow && row !== expectedRow)) return;
    const source = previous ?? base(rowId, columnId, row);
    if (!source || !authorized()) return;
    const column = fields.get(columnId)!;
    const allowedBy = column.editable;
    const work = begin(
      () => source.token.isCurrent() && column.editable === allowedBy,
    );
    let message: string | undefined;
    let accepted = false;
    function accept(next: readonly Draft<Id>[]) {
      accepted = true;
      release();
      if (next !== drafts) update(next);
      return true as const;
    }
    function inputChanged() {
      message = undefined;
      work.input?.stop.abort();
      work.input = undefined;
    }
    function invalidateReview() {
      if (active !== work || !acknowledged) return;
      acknowledged = false;
      emit(true);
    }
    work.stop.signal.addEventListener("abort", inputChanged, { once: true });
    const ready = (async () => {
      try {
        const checked = permission(source, row);
        const allowed =
          typeof checked === "object" ? await wait(work, checked) : checked;
        if (allowed !== true) invalidateReview();
        return allowed === true && work.current();
      } catch {
        invalidateReview();
        return false;
      } finally {
        if (!authorized()) purge();
      }
    })();
    return {
      ready,
      get state() {
        return accepted ? "accepted" : work.current() ? "current" : "stale";
      },
      get value() {
        return work.current()
          ? previous
            ? previous.value
            : source.original
          : undefined;
      },
      get message() {
        return work.current() ? message : undefined;
      },
      cancel() {
        if (active === work) release();
      },
      inputChanged,
      invalidateReview,
      async stage(value) {
        if (!work.current()) {
          if (!authorized()) purge();
          return "stale";
        }
        inputChanged();
        const validator = column.validate;
        const attempt: Work = {
          stop: new AbortController(),
          current: () =>
            work.current() &&
            work.input === attempt &&
            !attempt.stop.signal.aborted &&
            validator === column.validate,
        };
        work.input = attempt;
        try {
          const allowed = await wait(attempt, ready);
          if (!attempt.current()) return "stale";
          if (!allowed) return "locked";
          // Undefined can only finish an untouched absent field. It never
          // becomes a proposal, even when another draft exists on this row.
          if (
            (source.present && Object.is(source.original, value)) ||
            (!source.present && !previous && value === undefined)
          ) {
            return accept(
              previous ? drafts.filter((d) => d !== previous) : drafts,
            );
          }
          if (!validValue(fields.get(columnId)!, value)) return "invalid";
          const rowLabel = previous?.rowLabel ?? grant.rowLabel(rowId);
          if (!attempt.current()) return "stale";
          if (typeof rowLabel !== "string" || !rowLabel.trim()) return "error";
          const draft = Object.freeze({ ...source, rowLabel, value });
          const next = previous
            ? drafts.map((d) => (d === previous ? draft : d))
            : [...drafts, draft];
          if (!fits(next)) return "limit";
          const proposed = candidate(
            row,
            next.filter((d) => d.rowId === rowId),
          );
          const problem = await validate(attempt, draft, proposed, false);
          if (!attempt.current()) return "stale";
          if (problem) {
            message = problem.message;
            return problem.issue === "error" ? "error" : "invalid";
          }
          return accept(next);
        } catch {
          return attempt.current() ? "error" : "stale";
        } finally {
          // Success releases the ticket and cancellation detaches the
          // attempt. A still-current attempt here has reported an error.
          if (acknowledged && attempt.current()) invalidateReview();
          if (work.input === attempt) work.input = undefined;
          if (!authorized()) purge();
        }
      },
    };
  }

  async function validateAll(
    work: Work,
    cells: readonly Draft<Id>[],
    issues: Map<Draft<Id>, Problem>,
    saving: boolean,
  ) {
    const rows = new Map<Id, Row>();
    const changes: (HistoryCell<Row, Id> & { row: Row })[] = [];
    try {
      for (const cell of cells) {
        if (!work.current()) return false;
        const { rowId, columnId, value } = cell;
        const previousRow = access.row(rowId);
        if (!previousRow) return false;
        let row = rows.get(rowId);
        if (!row) {
          row = candidate(
            previousRow,
            cells.filter((d) => d.rowId === rowId),
          );
          rows.set(rowId, row);
        }
        const problem = await validate(work, cell, row, true);
        if (!work.current()) return false;
        if (problem) issues.set(cell, problem);
        if (saving && request.beforeRowChange)
          changes.push(
            Object.freeze({
              rowId,
              columnId,
              previousRow,
              row,
              value,
              changes: Object.freeze({ [columnId]: value }) as Partial<Row>,
            }),
          );
      }
      if (issues.size || !work.current()) return false;
      if (saving && request.beforeRowChange) {
        const result = request.beforeRowChange(changes);
        if (result) await wait(work, result);
      }
      return work.current();
    } catch {
      return false;
    }
  }

  function checking(cells: readonly Draft<Id>[], reviewed?: BatchToken) {
    const veto = request.beforeRowChange;
    const checks = cells.map(({ columnId, token }) => {
      const column = fields.get(columnId)!;
      const { editable, validate } = column;
      return () =>
        token.isCurrent() &&
        column.editable === editable &&
        column.validate === validate;
    });
    const work = begin(
      () =>
        (!reviewed || reviewed.isCurrent()) &&
        checks.every((check) => check()) &&
        request.beforeRowChange === veto &&
        sameView(),
    );
    phase = "checking";
    acknowledged = false;
    failure = undefined;
    emit();
    return work;
  }
  function failed(
    work: Work,
    reason: PretableHistoryRefusal,
    issues: Map<Draft<Id>, Problem>,
  ) {
    if (!authorized()) return purge();
    if (active === work) release();
    phase = "review";
    problems = issues;
    fail(reason);
  }

  async function save(): ReturnType<BatchSession<Id>["save"]> {
    refresh();
    if (publication || !editable()) return refused("busy");
    published = false;
    if (!drafts.length) return refused("empty");
    release();
    if (conflicts.size) {
      phase = "review";
      fail("conflict");
      return refused("conflict");
    }
    if (snapshot.hiddenCount && !acknowledged) {
      phase = "review";
      acknowledged = true;
      emit(true);
      return { status: "review" };
    }
    const cells = Object.freeze([...drafts]);
    const issues = new Map<Draft<Id>, Problem>();
    const work = checking(cells);
    const lease = work.current()
      ? access.save({
          cells,
          extraBytes: bytes(cells),
          isCurrent: work.current,
          validate: () => validateAll(work, cells, issues, true),
        })
      : undefined;
    work.lease = lease;
    if (lease && !work.current()) lease.cancel();
    const result = lease
      ? await lease.result
      : refused(work.current() ? "busy" : "stale");
    if (!authorized()) {
      purge();
      return result;
    }
    if (result.status !== "committed") {
      failed(
        work,
        result.status === "refused" ? result.reason : "empty",
        issues,
      );
      return result;
    }
    if (!publication) publicationRevision = revision;
    publication = [
      ...new Set([...(publication ?? []), ...cells.map((d) => d.rowId)]),
    ];
    finishDraft();
    return result;
  }
  function finishDraft() {
    release();
    phase = "publishing";
    drafts = [];
    entries = Object.freeze([]);
    problems.clear();
    conflicts.clear();
    failure = undefined;
    acknowledged = false;
    refresh();
    if (!closed) emit();
  }
  async function reapply(id: Id) {
    const reviewed = conflicts.get(id);
    refresh();
    if (
      !editable() ||
      typeof reviewed !== "object" ||
      reviewed !== conflicts.get(id)
    )
      return false;
    release();
    const cells: Draft<Id>[] = [];
    const next: Draft<Id>[] = [];
    for (const d of drafts) {
      if (d.rowId !== id) {
        next.push(d);
        continue;
      }
      const source = base(id, d.columnId, reviewed.row);
      if (!source) return false;
      if (source.present && Object.is(source.original, d.value)) continue;
      const fresh = Object.freeze({ ...d, ...source });
      cells.push(fresh);
      next.push(fresh);
    }
    if (!fits(next)) {
      fail("limit");
      return false;
    }
    const work = checking(cells, reviewed.token);
    const issues = new Map<Draft<Id>, Problem>();
    const valid = await validateAll(work, cells, issues, false);
    const stillCurrent = work.current();
    if (!valid || !stillCurrent) {
      // Validation used fresh tokens. Keep the original drafts and associate
      // diagnostics with the same cells while that version is under review.
      const rejected = new Map(problems);
      for (const draft of drafts) {
        if (draft.rowId !== id) continue;
        rejected.delete(draft);
        const cell = cells.find((c) => c.columnId === draft.columnId);
        const issue = cell && issues.get(cell);
        if (stillCurrent && issue) rejected.set(draft, issue);
      }
      failed(work, stillCurrent ? "refused" : "cancelled", rejected);
      return false;
    }
    release();
    phase = "review";
    update(next);
    return true;
  }
  function remove(id: Id, column?: string) {
    refresh();
    if (!editable()) return false;
    const next = drafts.filter(
      (d) => d.rowId !== id || (column !== undefined && column !== d.columnId),
    );
    if (next.length === drafts.length) return false;
    release();
    update(next);
    return true;
  }
  const detachHistory = history.subscribe(() => {
    // Barriers must take effect even when a refresh listener caused one.
    // Check identity without reentering policy or row callbacks.
    if (history.getSnapshot().identityGeneration !== identity) purge();
    else refresh();
  });
  const detachSchema = model.ɵsubscribeColumnSources?.(() => {
    if (!directFields(model, model.getState().snapshot.revision, fields))
      purge();
  });
  unsubscribe = () => {
    detachHistory();
    detachSchema?.();
  };
  return {
    capture,
    refresh,
    purge,
    save,
    reapply,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!closed) listeners.add(listener);
      return () => listeners.delete(listener);
    },
    entries: () => entries,
    get published() {
      return published;
    },
    get waiting() {
      return !!publication;
    },
    extendPublication(ids) {
      // A toolbar can replay while another draft is open. Keep the draft,
      // but block its Save until every affected row has been displayed.
      if (!publication) publicationRevision = getView().snapshot.revision;
      publication = publication ? [...new Set([...publication, ...ids])] : ids;
      published = false;
    },
    get acknowledged() {
      return acknowledged;
    },
    get failure() {
      return failure;
    },
    revert: remove,
    useCurrent: (id) => remove(id),
    review(open = true) {
      refresh();
      if (!editable()) return false;
      phase = open ? "review" : "editing";
      const valid = open && snapshot.hiddenCount > 0;
      const changed = valid !== acknowledged;
      acknowledged = valid;
      emit(changed);
      return true;
    },
    cancel() {
      if (
        !active ||
        phase !== "checking" ||
        (active.lease && !history.getSnapshot().pending)
      )
        return false;
      release();
      return true;
    },
    discard() {
      if (!editable()) return false;
      if (publication) finishDraft();
      else purge();
      return true;
    },
  };
}
