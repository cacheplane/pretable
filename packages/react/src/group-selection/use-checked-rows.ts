import {
  useInsertionEffect,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import type {
  PretableGroupId,
  PretableRowId,
  PretableRowModelSnapshot,
  PretableRowSelectionState,
  PretableIndexedRowSelection,
} from "@pretable/core";
import type { PretableSurfaceMessages } from "../pretable-surface";
import {
  createCheckedRows,
  prepareChecks,
  type CheckAction,
  type CheckedRows,
  type CheckPreparation,
} from "./engine";

/** Identifies one complete, authorized local population. Rotate before changing access. @public */
export interface PretableGroupSelection {
  readonly scope: "matching";
  readonly coverage: "complete";
  readonly owner: string;
  readonly generation: number;
}

/** Opaque echo token. Only the originating grid can accept its current proposal. @public */
export interface PretableCheckedRowsValue {
  readonly __pretableCheckedRows: never;
}

/** Accepted membership. Counts refer to records, including descendants of closed groups. @public */
export interface PretableCheckedRows<Id extends PretableRowId> {
  readonly scope: PretableGroupSelection;
  readonly value: PretableCheckedRowsValue;
  readonly revision: number;
  readonly reportRevision: number;
  readonly ids: ReadonlySet<Id>;
  readonly checked: number;
  /** Checked records in the current result before expansion. */
  readonly matching: number;
  /** Matching checks in closed groups. */
  readonly collapsed: number;
  /** All records in the current result before expansion. */
  readonly total: number;
  readonly busy: boolean;
  group(groupId: PretableGroupId): {
    readonly checked: number;
    readonly total: number;
  };
}

/** One proposal per effective gesture. Echo value through state.checkedRows to accept. @public */
export interface PretableCheckedRowsChange<Id extends PretableRowId> {
  readonly scope: PretableGroupSelection;
  readonly value: PretableCheckedRowsValue;
  readonly previousRevision: number;
  readonly reportRevision: number;
  readonly action:
    | { readonly kind: "matching"; readonly groupId?: PretableGroupId }
    | { readonly kind: "leaf"; readonly rowId: Id }
    | { readonly kind: "replace" | "add" | "clear" };
}

export type CheckLabel = NonNullable<
  PretableSurfaceMessages["groupSelectionLabel"]
>;
type Report<Id extends PretableRowId> = Pick<
  PretableRowModelSnapshot<object, Id, never>,
  | "ɵgroupSelection"
  | "revision"
  | "dataIndexOf"
  | "dataRowAt"
  | "visibleDataRowCount"
>;
type Input<Id extends PretableRowId> = {
  groupName: (groupId: PretableGroupId) => string | undefined;
  report: Report<Id>;
  authority: object | undefined;
  allowed: boolean;
  suspended: boolean;
  busy: boolean;
  current: () => boolean;
  ready: () => boolean;
  value: PretableCheckedRowsValue | undefined | null;
  change: ((proposal: PretableCheckedRowsChange<Id>) => void) | undefined;
  label: CheckLabel;
};
type Display<Id extends PretableRowId> = {
  identity: object;
  authority: object | undefined;
  snapshot: PretableCheckedRows<Id>;
  progress?: string;
  message?: string;
  speech?: string;
};
type Gesture<Id extends PretableRowId> = Exclude<
  CheckAction<Id>,
  { kind: "report" }
>;
type Feedback = { name?: string; action?: "add" | "replace"; remove?: boolean };
type Proposal<Id extends PretableRowId> = {
  next: CheckedRows<Id>;
  change: PretableCheckedRowsChange<Id>;
  feedback: Feedback;
  report: Report<Id>;
};
const token = () => Object.freeze({}) as PretableCheckedRowsValue;

export function validateGroupSelection(
  grant: PretableGroupSelection,
  legacy: boolean,
) {
  if (
    !grant ||
    grant.scope !== "matching" ||
    grant.coverage !== "complete" ||
    typeof grant.owner !== "string" ||
    !grant.owner.trim() ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0
  )
    throw new TypeError(
      "groupSelection requires matching scope, complete coverage, a nonempty owner and a nonnegative safe integer generation.",
    );
  if (legacy)
    throw new TypeError(
      "Use state.checkedRows and onCheckedRowsChange instead of state.rowSelection or onRowSelectionChange with groupSelection.",
    );
}

function* visible<Id extends PretableRowId>(
  report: Report<Id>,
  from = 0,
  to = report.visibleDataRowCount - 1,
) {
  for (let i = from; i <= to; i++) {
    const item = report.dataRowAt(i);
    if (item) yield item.rowId;
  }
}
function span<Id extends PretableRowId>(report: Report<Id>, a: Id, b: Id) {
  const start = report.dataIndexOf({ kind: "data", rowId: a });
  const end = report.dataIndexOf({ kind: "data", rowId: b });
  return start < 0 || end < 0
    ? undefined
    : visible(report, Math.min(start, end), Math.max(start, end));
}

type Request<Id extends PretableRowId> =
  PretableRowSelectionState<Id> | PretableIndexedRowSelection<Id>;
function* excluded<Id extends PretableRowId>(rows: Request<Id>) {
  if ("excludedRowIds" in rows) yield* rows.excludedRowIds ?? [];
  if ("excludedRanges" in rows)
    for (const range of rows.excludedRanges ?? []) {
      yield range.startRowId;
      yield range.endRowId;
    }
}
function* requested<Id extends PretableRowId>(
  report: Report<Id>,
  rows: Request<Id>,
) {
  if (rows.kind === "all") {
    const source = report.ɵgroupSelection!;
    for (const slot of source.matchingSlots()) yield source.idAt(slot)!;
  } else {
    yield* rows.rowIds;
    for (const range of rows.ranges ?? [])
      yield* span(report, range.startRowId, range.endRowId) ?? [];
  }
}

// The store is owned by one grant and explicit model. Only the active value
// and (at most) the latest proposal live here. Host tokens carry no row data.
export function createCheckStore<Id extends PretableRowId>(
  grant: PretableGroupSelection,
) {
  const scope = Object.freeze({ ...grant });
  const listeners = new Set<() => void>();
  let input: Input<Id> | undefined;
  let display: Display<Id> | undefined;
  let accepted: CheckedRows<Id> | undefined;
  let bound: Report<Id> | undefined;
  let proposal: Proposal<Id> | undefined;
  let revision = 0;
  let value = token();
  let anchor: Id | undefined;
  let job: CheckPreparation<Id> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let progress: string | undefined;
  let immediate: PretableCheckedRowsValue | undefined;
  let settled: Feedback | undefined;
  let failedReport: Report<Id> | undefined;
  let message: string | undefined;
  let speech: string | undefined;

  function publish() {
    const current = accepted;
    const busy = !!job || !!input?.busy;
    const previous = display?.snapshot;
    if (input && current && settled && !busy && bound === input.report) {
      speech = input.label({
        part: "settled",
        ...settled,
        checked: current.ids.size,
        matching: current.matching,
        collapsed: current.collapsed,
      });
      settled = undefined;
    }
    if (!input || !current || !bound) {
      if (!display) return;
      display = undefined;
    } else {
      const snapshot =
        previous &&
        previous.ids === current.ids &&
        previous.value === value &&
        previous.busy === busy
          ? previous
          : Object.freeze({
              scope,
              revision,
              value,
              busy,
              reportRevision: bound.revision,
              ids: current.ids,
              checked: current.ids.size,
              matching: current.matching,
              collapsed: current.collapsed,
              total: current.total,
              group: (id: PretableGroupId) => current.group(id),
            });
      if (
        snapshot === previous &&
        display?.progress === progress &&
        display?.message === message &&
        display?.speech === speech
      )
        return;
      display = {
        identity: bound.ɵgroupSelection!.identity,
        authority: input.authority,
        snapshot,
        progress,
        message,
        speech,
      };
    }
    for (const fn of listeners) fn();
  }
  function stop() {
    job?.cancel();
    job = undefined;
    clearTimeout(timer);
    timer = undefined;
    progress = undefined;
  }
  function suspend() {
    stop();
    proposal = undefined;
    anchor = undefined;
    bound = undefined;
    failedReport = undefined;
    immediate = undefined;
    settled = undefined;
    message = speech = undefined;
  }
  function reset() {
    suspend();
    accepted = undefined;
    revision = 0;
    value = token();
  }
  function cancel() {
    if (!progress || !input) return false;
    stop();
    message = speech = input.label({ part: "cancelled" });
    publish();
    return true;
  }
  function run(
    base: CheckedRows<Id>,
    action: CheckAction<Id>,
    done: (next: CheckedRows<Id>) => void,
    target?: Feedback,
  ) {
    const work = prepareChecks(base, action);
    job = work;
    function step() {
      if (job !== work || !input) return;
      if (!input.current() || (action.kind !== "report" && !input.ready())) {
        stop();
        publish();
        return;
      }
      let next;
      try {
        next = work.step();
      } catch {
        stop();
        if (action.kind === "report") failedReport = input.report;
        message = speech = input.label({ part: "limit" });
        publish();
        return;
      }
      if (job !== work) return;
      if (next) {
        stop();
        if (input.current()) done(next);
      } else {
        if (target) progress = input.label({ part: "progress", ...target });
        timer = setTimeout(step, 0);
        publish();
      }
    }
    step();
  }
  function reconcile() {
    const report = input!.report;
    if (!accepted || !accepted.ids.size) {
      accepted = createCheckedRows(report);
      bound = report;
    } else if (bound !== report) {
      run(accepted, { kind: "report", snapshot: report }, (next) => {
        if (next.ids.size !== accepted!.ids.size) revision++;
        accepted = next;
        bound = report;
        publish();
      });
    }
  }
  function accept(p: Proposal<Id>, announce: boolean) {
    proposal = undefined;
    accepted = p.next;
    value = p.change.value;
    revision++;
    bound = p.report;
    message = speech = undefined;
    settled = announce ? p.feedback : undefined;
    if (bound !== input!.report) reconcile();
    publish();
  }
  function update(next: Input<Id>) {
    const previous = input;
    input = next;
    if (previous && previous.authority !== next.authority) reset();
    const cleared = next.value === null && previous?.value !== null;
    if (cleared && accepted?.ids.size) {
      suspend();
      accepted = undefined;
      revision++;
      value = token();
    }
    // Binding a new Quick Filter presentation can briefly withhold even the
    // membership index. Preserve only committed membership under the same
    // authorization and intersect it with the next readable report.
    if (next.allowed && next.suspended) {
      suspend();
      publish();
      return;
    }
    if (!next.allowed || !next.report.ɵgroupSelection) {
      reset();
      publish();
      return;
    }
    const changed = previous?.report !== next.report;
    const disclosure =
      changed &&
      previous?.report.ɵgroupSelection?.identity ===
        next.report.ɵgroupSelection.identity;
    if (changed) {
      failedReport = undefined;
      settled = undefined;
      message = speech = undefined;
      if (!disclosure) anchor = undefined;
    }
    if ((changed && !disclosure) || next.busy || cleared) {
      proposal = undefined;
      if (progress) stop();
    }
    if (
      proposal &&
      next.value === proposal.change.value &&
      proposal.change.previousRevision === revision &&
      next.current() &&
      next.ready()
    ) {
      stop();
      accept(proposal, proposal.change.value === immediate);
      return;
    }
    if (changed && !progress) stop();
    if (
      !job &&
      failedReport !== next.report &&
      bound !== next.report &&
      next.current()
    )
      reconcile();
    publish();
  }
  function read() {
    if (!input?.current() || input.suspended || !display) return;
    // Never publish a removed ID while the replacement is being intersected.
    if (
      bound?.ɵgroupSelection?.identity !==
      input.report.ɵgroupSelection?.identity
    )
      return;
    return display.snapshot;
  }
  function act(action: Gesture<Id>, name?: string, leafAnchor?: Id) {
    const before = read();
    if (!input || !before || before.busy || !input.ready() || !accepted) return;
    const report = input.report;
    const current = accepted;
    const groupId = action.kind === "matching" ? action.groupId : undefined;
    const branch = groupId !== undefined ? current.group(groupId) : undefined;
    const remove = branch
      ? branch.checked === branch.total
      : action.kind === "leaf"
        ? current.ids.has(action.rowId)
        : current.total === current.matching;
    const branchName =
      name ?? (groupId !== undefined ? input.groupName(groupId) : undefined);
    const feedback: Feedback =
      action.kind === "add" || action.kind === "replace"
        ? { action: action.kind }
        : {
            name:
              branchName ??
              input.label({
                part:
                  action.kind === "clear"
                    ? "clear"
                    : action.kind === "leaf"
                      ? "leaf"
                      : "all",
                name: action.kind === "leaf" ? String(action.rowId) : undefined,
                remove,
              }),
          };
    proposal = undefined;
    anchor = leafAnchor;
    message = speech = undefined;
    run(
      current,
      action,
      (next) => {
        if (!input || !input.ready() || current !== accepted) return;
        if (next === current) {
          publish();
          return;
        }
        const change: PretableCheckedRowsChange<Id> = Object.freeze({
          scope,
          previousRevision: revision,
          reportRevision: report.revision,
          value: token(),
          action: Object.freeze(
            action.kind === "replace" || action.kind === "add"
              ? { kind: action.kind }
              : action,
          ),
        });
        const p = { change, next, feedback, report };
        const notify = input.change;
        if (input.value === undefined) accept(p, true);
        else {
          proposal = p;
          immediate = change.value;
          publish();
        }
        if (
          input?.current() &&
          input.report.ɵgroupSelection?.identity ===
            report.ɵgroupSelection?.identity
        )
          notify?.(change);
        // A later host echo may update membership, but cannot replay speech.
        if (immediate === change.value)
          queueMicrotask(() => {
            if (immediate === change.value) immediate = undefined;
          });
      },
      {
        name: branchName,
        remove: action.kind === "matching" && remove,
        action: feedback.action,
      },
    );
  }
  function output() {
    const current = read();
    if (!current || current.busy || !input?.ready()) return;
    if (
      !current.checked ||
      current.checked !== current.matching ||
      current.collapsed
    ) {
      message = speech = input.label({
        part: current.checked ? "omitted" : "empty",
        checked: current.checked,
        matching: current.matching,
        collapsed: current.collapsed,
      });
      publish();
      return;
    }
    message = speech = undefined;
    publish();
    const valid = () => read() === current && !!input?.ready();
    return {
      ids: current.ids,
      current: valid,
      announce(text: string) {
        if (!valid()) return;
        speech = text;
        publish();
      },
    };
  }
  return {
    update,
    read,
    output,
    cancel,
    snapshot: () => display,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    dispose() {
      reset();
      display = undefined;
      input = undefined;
    },
    matching(groupId?: PretableGroupId, name?: string) {
      act({ kind: "matching", groupId }, name);
    },
    clear() {
      act({ kind: "clear" });
    },
    leaf(rowId: Id, shift = false) {
      const ids =
        shift && anchor !== undefined && input
          ? span(input.report, anchor, rowId)
          : undefined;
      act(
        ids ? { kind: "add", ids } : { kind: "leaf", rowId },
        undefined,
        rowId,
      );
    },
    add(start: Id, end: Id) {
      const ids = input && span(input.report, start, end);
      if (ids) act({ kind: "add", ids }, undefined, end);
    },
    visible() {
      if (input) act({ kind: "add", ids: visible(input.report) });
    },
    replace(rows: Request<Id>) {
      if (input)
        act({
          kind: "replace",
          ids: requested(input.report, rows),
          excludedIds: excluded(rows),
        });
    },
  };
}

type CheckStore<Id extends PretableRowId> = ReturnType<
  typeof createCheckStore<Id>
>;
const emptySubscribe = () => () => {};
const emptySnapshot = () => undefined;
export function useCheckedRows<Id extends PretableRowId>(
  store: CheckStore<Id> | undefined,
  input: Input<Id>,
) {
  const display = useSyncExternalStore(
    store?.subscribe ?? emptySubscribe,
    store?.snapshot ?? emptySnapshot,
    emptySnapshot,
  );
  useInsertionEffect(() => () => store?.dispose(), [store]);
  useLayoutEffect(() => {
    store?.update(input);
  });
  if (
    !input.allowed ||
    input.suspended ||
    !display ||
    display.authority !== input.authority
  )
    return;
  // A new report can take several turns to intersect. The old counts and
  // checked paint must never be paired with a replacement population.
  if (display.identity !== input.report.ɵgroupSelection?.identity)
    return {
      ...display,
      snapshot: undefined,
      speech: undefined,
      progress: undefined,
    };
  return display;
}
