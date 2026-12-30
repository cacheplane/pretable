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
import { EligibilityError, type EligibilityRule } from "./eligibility";
import type { eligibilityLabels } from "../messages";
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
  /** Matching records that can be checked, including closed descendants. */
  readonly eligible: number;
  readonly busy: boolean;
  group(groupId: PretableGroupId): {
    readonly checked: number;
    readonly eligible: number;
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
  eligibility?: EligibilityRule<Id>;
  availability?: ReturnType<typeof eligibilityLabels>;
  unsettled?: boolean;
};
type Display<Id extends PretableRowId> = {
  report: Report<Id>;
  authority: object | undefined;
  snapshot?: PretableCheckedRows<Id>;
  decisions?: CheckedRows<Id>;
  failed: boolean;
  progress?: string;
  message?: string;
  speech?: string;
};
type Gesture<Id extends PretableRowId> = Exclude<
  CheckAction<Id>,
  { kind: "report" }
>;
type Feedback = {
  groupId?: PretableGroupId;
  total?: number;
  eligible?: number;
  name?: string;
  action?: "add" | "replace";
  remove?: boolean;
};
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
function* excluded<Id extends PretableRowId>(
  report: Report<Id>,
  rows: Request<Id>,
) {
  if ("excludedRowIds" in rows) yield* rows.excludedRowIds ?? [];
  if ("excludedRanges" in rows)
    for (const range of rows.excludedRanges ?? []) {
      const displayed = span(report, range.startRowId, range.endRowId);
      if (displayed) yield* displayed;
      else {
        yield range.startRowId;
        yield range.endRowId;
      }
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
  let failure: "rule" | "limit" | undefined;
  // React may coalesce model publications (for example Save then Undo).
  // Retain only distinct intervening saves until a new result is accepted.
  const saves: Report<Id>[] = [];
  let continuityLost = false;
  function observe(report: Report<Id>) {
    if (!input?.eligibility || continuityLost) return;
    if (
      anchor !== undefined &&
      report.dataIndexOf({ kind: "data", rowId: anchor }) < 0
    )
      anchor = undefined;
    const source = report.ɵgroupSelection;
    const last = (saves.at(-1) ?? bound)?.ɵgroupSelection;
    if (
      !source ||
      (source.model === last?.model &&
        source.savedRevision === last.savedRevision)
    )
      return;
    if (!accepted?.ids.size && anchor === undefined) return;
    if (saves.length === 16) {
      const previous = bound?.ɵgroupSelection;
      // Keep the last observed save as a checkpoint. On one model the
      // revision gap lets the engine prove continuity for unchanged records.
      // Revisions on different models cannot establish that proof.
      if (
        previous &&
        last &&
        last.savedRevision > previous.savedRevision + 1 &&
        source.model === previous.model &&
        saves.every((saved) => saved.ɵgroupSelection?.model === previous.model)
      ) {
        saves.splice(0, saves.length - 1);
      } else {
        saves.length = 0;
        anchor = undefined;
        continuityLost = true;
        return;
      }
    }
    saves.push(report);
  }
  function forgetSaves() {
    saves.length = 0;
    continuityLost = false;
  }
  let message: string | undefined;
  let speech: string | undefined;

  function publish() {
    const current =
      bound === input?.report && !input?.unsettled ? accepted : undefined;
    const busy = !!job || !!input?.busy;
    const previous = display?.snapshot;
    if (input && current && settled && !busy && bound === input.report) {
      const { groupId, ...feedback } = settled;
      const branch =
        input.eligibility && groupId !== undefined
          ? current.group(groupId)
          : undefined;
      speech = input.label({
        part: "settled",
        ...feedback,
        checked: branch?.checked ?? current.ids.size,
        matching: branch?.checked ?? current.matching,
        // A branch has no independent collapsed count. The global figure
        // remains available in the status strip.
        collapsed: branch ? undefined : current.collapsed,
      });
      settled = undefined;
    }
    if (!input?.allowed || input.suspended || !input.report.ɵgroupSelection) {
      if (!display) return;
      display = undefined;
    } else {
      const snapshot =
        !current || !bound
          ? undefined
          : previous &&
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
                eligible: current.eligible,
                group: (id: PretableGroupId) => current.group(id),
              });
      if (
        display?.report === input.report &&
        display.authority === input.authority &&
        display.failed === !!failure &&
        snapshot === previous &&
        display.progress === progress &&
        display?.message === message &&
        display?.speech === speech
      )
        return;
      display = {
        report: input.report,
        decisions: current,
        failed: !!failure,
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
    immediate = undefined;
    settled = undefined;
    message = speech = undefined;
  }
  function reset() {
    suspend();
    accepted = undefined;
    failure = undefined;
    forgetSaves();
    revision = 0;
    value = token();
  }
  function fail(error: unknown) {
    if (!input || !input.current()) return;
    if (!input.eligibility) {
      // An unrestricted recount can be retried against a narrower report.
      // Its accepted membership stays private until that succeeds.
      failure = "limit";
      message = speech = input.label({ part: "limit" });
      publish();
      return;
    }
    suspend();
    forgetSaves();
    if (accepted?.ids.size) revision++;
    accepted = undefined;
    value = token();
    failure = error instanceof EligibilityError ? "rule" : "limit";
    message = speech =
      failure === "rule" && input.availability
        ? input.availability.error()
        : input.label({ part: "limit" });
    publish();
  }
  function retry() {
    if (
      !failure ||
      !input?.allowed ||
      input.busy ||
      input.suspended ||
      !input.current() ||
      !input.ready()
    )
      return;
    failure = undefined;
    message = speech = undefined;
    reconcile();
    publish();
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
      } catch (error) {
        if (job !== work) return;
        stop();
        if (action.kind === "report" || error instanceof EligibilityError)
          return fail(error);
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
    const { report, eligibility } = input!;
    if (!eligibility && !accepted?.ids.size) {
      accepted = createCheckedRows(report);
      bound = report;
      return;
    }
    const prior = continuityLost ? undefined : accepted;
    const count = accepted?.ids.size ?? 0;
    const through = saves.filter(
      (saved) => saved.ɵgroupSelection !== report.ɵgroupSelection,
    );
    // The engine checks lifetime continuity for selected IDs. An unchecked
    // anchor needs its own proof when intermediate saves were superseded.
    if (
      eligibility &&
      anchor !== undefined &&
      !accepted?.ids.has(anchor) &&
      bound
    ) {
      const id = anchor;
      const previous = bound.ɵgroupSelection!;
      const source = report.ɵgroupSelection!;
      const original = previous.recordAt(previous.slotOf(id)!)!;
      if (
        (source.model === previous.model &&
          (source.joinedRevision(id) ?? 0) > previous.revision) ||
        through.some((saved) => {
          const intermediate = saved.ɵgroupSelection!;
          const slot = intermediate.slotOf(id);
          return slot === undefined || intermediate.recordAt(slot) !== original;
        })
      )
        anchor = undefined;
    }
    run(
      prior ?? createCheckedRows(report),
      {
        kind: "report",
        snapshot: report,
        eligibility: prior ? undefined : eligibility,
        through,
      },
      (next) => {
        const removed = count - next.ids.size;
        if (removed) {
          revision++;
          value = token();
          speech = input?.availability?.removed(removed);
        }
        if (
          anchor !== undefined &&
          (!next.isEligible(anchor) ||
            (accepted?.ids.has(anchor) && !next.ids.has(anchor)))
        )
          anchor = undefined;
        forgetSaves();
        accepted = next;
        bound = report;
        publish();
      },
    );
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
    const changed = previous?.report !== next.report;
    if (!next.eligibility && (changed || cleared || next.suspended))
      failure = undefined;
    if (cleared && !failure && (accepted?.ids.size || anchor !== undefined)) {
      suspend();
      forgetSaves();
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
    const disclosure =
      changed &&
      previous?.report.ɵgroupSelection?.identity ===
        next.report.ɵgroupSelection.identity;
    if (failure) {
      message =
        failure === "rule" && next.availability
          ? next.availability.error()
          : next.label({ part: "limit" });
      if (changed) speech = undefined;
      publish();
      return;
    }
    if (changed) {
      observe(next.report);
      settled = undefined;
      message = speech = undefined;
      if (!disclosure && !next.eligibility) anchor = undefined;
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
    if (!job && !next.unsettled && bound !== next.report && next.current())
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
      ? branch.checked === branch.eligible
      : action.kind === "leaf"
        ? current.ids.has(action.rowId)
        : current.eligible === current.matching;
    if (action.kind === "matching" && !(branch ?? current).eligible) {
      if (input.availability) {
        speech = (branch ?? current).total
          ? input.availability.none()
          : input.label({ part: "none" });
        publish();
      }
      return;
    }
    const branchName =
      name ?? (groupId !== undefined ? input.groupName(groupId) : undefined);
    const feedback: Feedback =
      action.kind === "add" || action.kind === "replace"
        ? { action: action.kind }
        : {
            ...(action.kind === "matching"
              ? {
                  groupId,
                  total: (branch ?? current).total,
                  eligible: (branch ?? current).eligible,
                }
              : {}),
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
        anchor =
          leafAnchor !== undefined && next.isEligible(leafAnchor)
            ? leafAnchor
            : undefined;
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
    observe,
    fail,
    retry,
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
    leaf(rowId: Id, shift = false, explain = false) {
      if (!accepted?.isEligible(rowId)) {
        if (
          explain &&
          input?.availability &&
          read()?.busy === false &&
          input.ready()
        ) {
          try {
            speech = accepted?.reason(rowId) ?? input.availability.reason();
            publish();
          } catch (error) {
            fail(error);
          }
        }
        return;
      }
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
          excludedIds: excluded(input.report, rows),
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
  drawn: readonly { ref: { kind: string; rowId?: PretableRowId } }[],
) {
  const display = useSyncExternalStore(
    store?.subscribe ?? emptySubscribe,
    store?.snapshot ?? emptySnapshot,
    emptySnapshot,
  );
  const compatible =
    input.allowed &&
    !input.suspended &&
    display &&
    display.authority === input.authority;
  const active =
    compatible &&
    display.report === input.report &&
    !input.unsettled &&
    input.current();
  let reasons: Map<Id, string> | undefined;
  let error: unknown;
  if (active && display.decisions && input.availability) {
    // Presence marks a denied leaf independently of the translated text.
    reasons = new Map();
    try {
      for (const { ref } of drawn) {
        const id = ref.rowId as Id;
        if (ref.kind === "data" && !display.decisions.isEligible(id))
          reasons.set(
            id,
            display.decisions.reason(id) ?? input.availability.reason(),
          );
      }
    } catch (cause) {
      error = cause;
    }
  }
  useInsertionEffect(() => () => store?.dispose(), [store]);
  useLayoutEffect(() => {
    if (error) store?.fail(error);
    else store?.update(input);
  });
  if (!compatible) return;
  if (!active || error)
    return {
      snapshot: undefined,
      failed: false,
      reasons: undefined,
      progress: undefined,
      message: undefined,
      speech: undefined,
    };
  return { ...display, reasons };
}
