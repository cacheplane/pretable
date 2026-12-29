import {
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  PretableHistoryController,
  PretableHistorySnapshot,
  PretableRowId as Id,
  PretableRowModelSnapshot,
} from "@pretable/core";
import type { PretableSurfaceMessages } from "../pretable-surface";
import { fillEndpoint, resolveFillSource } from "./fill-handle";
import {
  resolveRangeEdit,
  type RangeEditInput,
  type RangeEditArea,
} from "./area";
import {
  beginRangeEdit,
  type RangeEditRequest,
  type RangeEditReview,
  type RangeEditSession,
} from "./session";
import {
  restore,
  sameAddress,
  sameCells,
  sameTargets,
  sameView,
  type Address,
  type Bookmark,
  type Cells,
} from "./bookmark";

interface HandlePress {
  valid(): boolean;
  proposed?: Cells;
}

type Completion = NonNullable<PretableHistorySnapshot["lastResult"]>;
type Label = Required<PretableSurfaceMessages>["rangeEditLabel"];
type Snapshot<Row extends object> = PretableRowModelSnapshot<Row, Id, unknown>;
type History<Row extends object> = PretableHistoryController<Row, Id>;
interface Context<Row extends object> extends Omit<
  RangeEditInput<Row, Id>,
  "ranges"
> {
  snapshot: Snapshot<Row>;
  history?: History<Row>;
  actions?: RangeEditRequest<Row, Id>["history"] & {
    rememberRange(id: number, ids: readonly Id[]): void;
    rangeRows(id: number): readonly Id[] | undefined;
    forgetRanges(): void;
    retireRangeOwner(replaced: boolean): void;
    onRangeCompletion(handler: (result: Completion) => boolean): () => void;
  };
  status?: PretableHistorySnapshot;
  beforeRowChange?: RangeEditRequest<Row, Id>["beforeRowChange"];
  rows: readonly Row[];
  selected: Cells;
  controlled: boolean;
  readSelection: () => Cells;
  current: Address | null;
  isCurrent: () => boolean;
  isHandleFocusCurrent: () => boolean;
  revealHandleSource: () => void;
  publish: (selection: Cells) => void;
  returnFocus: (focus: Address | null, park: boolean) => void;
  announce: (message: string) => void;
  label: Label;
  fillLabel: Required<PretableSurfaceMessages>["fillDownLabel"];
  composing: boolean;
  publishingRows: boolean;
  formatHistory: (result: Completion) => string;
  track: () => () => void;
}
interface Request<Row extends object> {
  context: Context<Row>;
  session?: RangeEditSession<Id>;
  review?: RangeEditReview<Id>;
  key: string;
  fillDown: boolean;
  access?: () => boolean;
  retryIds?: readonly Id[];
  awaitingRows?: readonly Id[];
  submitted?: boolean;
  finished?: boolean;
}
type Scope<Row extends object> = Pick<
  Context<Row>,
  "model" | "history" | "grant"
>;
export interface RangeDialog<Row extends object> {
  scope: Scope<Row>;
  identity?: number;
  column: RangeEditInput<Row, Id>["displayed"][number];
  fillDown: boolean;
  first: number;
  count: number;
  firstId: Id;
  lastId: Id;
  review?: RangeEditReview<Id>;
  checking?: boolean;
  error?: "invalid" | "locked" | "stale" | "limit" | "conflict";
  rowId?: Id;
  rowLabels?: readonly string[];
  lockMessage?: string;
}
type Publication = {
  result: Completion;
  access?: () => boolean;
  fill?: { column: string; matched: number };
  ids: readonly Id[];
  park: boolean;
  revision: number;
  release: () => void;
};
function sameScope<Row extends object>(a: Scope<Row>, b: Scope<Row>) {
  return (
    a.history === b.history &&
    a.model === b.model &&
    a.grant?.generation === b.grant?.generation &&
    a.grant?.columnIds.length === b.grant?.columnIds.length &&
    !!a.grant?.columnIds.every((id, i) => id === b.grant?.columnIds[i])
  );
}

// A policy can change independently of the grid's access grant. Only the
// original owner can prove that a new review is still authorized.
function captureAccess<Row extends object>(history?: History<Row>) {
  const owner = history as
    | (History<Row> & {
        ɵcaptureFillDownAccess?(): (() => boolean) | undefined;
      })
    | undefined;
  const verify = owner?.ɵcaptureFillDownAccess?.();
  if (!verify) return;
  // Once a check fails, cancellation must not revive the old authority.
  let allowed = true;
  return () => (allowed &&= verify());
}

function retryArea<Row extends object>(
  req: Request<Row>,
  now: Context<Row>,
  ids: readonly Id[],
) {
  const start = req.context;
  if (
    !req.access?.() ||
    !sameScope(start, now) ||
    now.composing ||
    start.beforeRowChange !== now.beforeRowChange ||
    start.controlled !== now.controlled ||
    !sameCells(start.selected, now.readSelection()) ||
    !sameView(start.snapshot, now.snapshot) ||
    !now.isCurrent()
  )
    return;
  const area = resolveRangeEdit({
    ...now,
    operation: "fillDown",
    ranges: now.selected.ranges,
  });
  if (
    area &&
    area.column === start.displayed.find((c) => c.id === req.key) &&
    ids.length === area.count &&
    ids.every(
      (id, i) =>
        now.snapshot.dataIndexOf({ kind: "data", rowId: id }) ===
        area.first + i,
    )
  )
    return area;
}

function acknowledged<Row extends object>(
  ctx: Context<Row>,
  pending: Publication,
) {
  if (
    !ctx.ready ||
    !ctx.isCurrent() ||
    ctx.snapshot.revision === pending.revision
  )
    return false;
  if (ctx.history?.kind === "model") return true;
  const history = ctx.history as History<Row> & {
    ɵmatchesPublication(id: Id, snapshot: Snapshot<Row>): boolean;
  };
  try {
    return (
      pending.ids.every((id) =>
        history.ɵmatchesPublication(id, ctx.snapshot),
      ) && ctx.isCurrent()
    );
  } catch {
    return false;
  }
}

export function useRangeEdit<Row extends object>(ctx: Context<Row>) {
  const {
    grant,
    history,
    actions,
    status,
    snapshot,
    selected,
    current,
    label,
    fillLabel,
  } = ctx;
  const scope = useRef(ctx);
  const live = useRef(ctx);
  const request = useRef<Request<Row> | null>(null);
  // Keep only one selection bookmark. Publication guards follow the history
  // stack independently, even after navigation retires this bookmark.
  const bookmark = useRef<{
    commandId: number;
    fillDown: boolean;
    access?: () => boolean;
    mark: Bookmark;
    selected: Cells;
    current: Address | null;
  } | null>(null);
  const waiting = useRef<Publication | null>(null);
  const [pending, setPending] = useState<Publication | null>(null);
  const [refusal, setRefusal] = useState<Completion>();
  const [dialog, setDialog] = useState<RangeDialog<Row>>();
  const [stale, setStale] = useState<Cells>();
  const [focusSequence, rearm] = useState(0);
  const busy = !!pending || !!dialog;
  const staleSelection = !!stale && !!sameTargets(stale, selected);
  if (stale && !staleSelection) setStale(undefined);
  const area =
    grant && !busy && !status?.pending && !staleSelection
      ? resolveRangeEdit({ ...ctx, ranges: selected.ranges })
      : undefined;
  const fillArea =
    grant?.fillDown && area && !ctx.composing
      ? resolveRangeEdit({
          ...ctx,
          ranges: selected.ranges,
          operation: "fillDown",
        })
      : undefined;
  const handleSource =
    grant?.fillHandle &&
    actions &&
    !busy &&
    !status?.pending &&
    !ctx.composing &&
    !staleSelection
      ? resolveFillSource(ctx)
      : undefined;
  const handle = useRef<HandlePress | null>(null);
  const [, reconcileDrop] = useState(0);
  const fillButton = useRef<HTMLButtonElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const ownsFocus = () =>
    !!modal.current?.contains(document.activeElement) ||
    document.activeElement === button.current ||
    document.activeElement === fillButton.current ||
    document.activeElement === document.body;
  const resetFocus = useCallback(
    (focus: Address | null, park: boolean) => {
      ctx.returnFocus(focus, park);
      rearm((n) => n + 1);
    },
    [ctx],
  );
  const cancel = useCallback(() => {
    const req = request.current;
    if (!req) return;
    req.session?.cancel();
    if (request.current !== req) return;
    request.current = null;
    setDialog(undefined);
    if (ownsFocus()) {
      // Returning focus from the native top layer must happen before
      // parking the viewport, otherwise close() restores the opener.
      modal.current?.close?.();
      // The policy can change between renders or during lease cleanup.
      // Never send a captured address to the new owner's focus callback.
      if (
        req.fillDown &&
        (!req.access?.() ||
          !live.current.grant?.fillDown ||
          !live.current.completeLocalTable ||
          !sameScope(req.context, live.current))
      ) {
        (fillButton.current ?? button.current)?.focus({ preventScroll: true });
        return;
      }
      resetFocus(
        req.context.current ??
          req.context.selected.anchor ??
          req.context.selected.ranges[0]?.start ??
          null,
        true,
      );
    }
  }, [resetFocus]);
  const valid = useCallback((req: Request<Row>) => {
    const start = req.context;
    const now = live.current;
    return (
      request.current === req &&
      sameScope(start, now) &&
      (!req.fillDown || (now.grant?.fillDown === true && !now.composing)) &&
      now.completeLocalTable &&
      now.ready &&
      start.snapshot === now.snapshot &&
      start.rows === now.rows &&
      start.beforeRowChange === now.beforeRowChange &&
      start.controlled === now.controlled &&
      start.displayed.find((c) => c.id === req.key) ===
        now.displayed.find((c) => c.id === req.key) &&
      !now.folded?.has(req.key) &&
      sameCells(start.selected, now.readSelection()) &&
      now.isCurrent()
    );
  }, []);
  function open(area: RangeEditArea<Row> | undefined, previous?: Request<Row>) {
    if (
      !area ||
      !actions ||
      request.current !== (previous ?? null) ||
      waiting.current
    )
      return;
    const { column, key, first, count, firstId, lastId } = area;
    const fillDown = area.operation === "fillDown";
    const access = fillDown
      ? (previous?.access ?? captureAccess(history))
      : undefined;
    if (request.current !== (previous ?? null) || live.current !== ctx) return;
    const req: Request<Row> = { context: ctx, key, fillDown, access };
    request.current = req;
    const session = beginRangeEdit({
      area,
      snapshot,
      history: actions,
      isCurrent: () => valid(req),
      beforeRowChange: ctx.beforeRowChange,
    });
    if (
      !session ||
      request.current !== req ||
      !sameScope(ctx, live.current) ||
      !live.current.completeLocalTable
    ) {
      session?.cancel();
      if (request.current === req) {
        if (previous) cancel();
        else request.current = null;
      }
      return;
    }
    req.session = session;
    ctx.announce("");
    setDialog({
      scope: { model: ctx.model, history, grant },
      identity: status?.identityGeneration,
      column,
      fillDown,
      first,
      count,
      firstId,
      lastId,
    });
    void session.ready.then((review) => {
      if (request.current !== req) return;
      // Resolve authorized labels once while this capture owns the lease.
      // A replacement formatter must never receive IDs from an older policy.
      const rowLabels: string[] = [];
      if (review?.fillDown && !review.fillDown.sourceError) {
        try {
          for (const rowId of review.ids) {
            if ((access && !access()) || !session.isCurrent()) break;
            rowLabels.push(
              fillLabel({
                part: "row",
                rowId,
                ordinal: first + rowLabels.length + 1,
              }),
            );
          }
        } catch {
          if (request.current === req) cancel();
          return;
        }
        if (
          rowLabels.length !== review.ids.length ||
          (access && !access()) ||
          !session.isCurrent()
        ) {
          if (request.current === req) cancel();
          return;
        }
      }
      if (request.current !== req) return;
      req.review = review;
      const current = review && valid(req);
      const limit = history?.getSnapshot().lastRefusal === "limit";
      setDialog(
        (d) =>
          d && {
            ...d,
            review: current ? review : undefined,
            rowLabels,
            error: current ? undefined : limit ? "limit" : "stale",
          },
      );
    });
  }
  function beginFillHandle() {
    if (!handleSource || handle.current || live.current !== ctx) return;
    const access = captureAccess(history);
    if (!access) return;
    const key = handleSource.columnId;
    const column = ctx.displayed.find((c) => c.id === key);
    const press: HandlePress = {
      valid() {
        if (
          !access() ||
          request.current ||
          waiting.current ||
          history?.getSnapshot().pending
        )
          return false;
        const now = live.current;
        return (
          now.grant?.fillHandle === true &&
          now.grant.fillDown === true &&
          now.completeLocalTable &&
          now.ready &&
          !now.composing &&
          sameScope(ctx, now) &&
          ctx.controlled === now.controlled &&
          ctx.snapshot === now.snapshot &&
          ctx.rows === now.rows &&
          ctx.beforeRowChange === now.beforeRowChange &&
          sameAddress(current, now.current) &&
          now.isHandleFocusCurrent() &&
          !now.folded?.has(key) &&
          now.displayed.find((c) => c.id === key) === column &&
          ctx.isCurrent() &&
          now.isCurrent()
        );
      },
    };
    function cancel() {
      if (handle.current === press && !press.proposed) handle.current = null;
    }
    function isCurrent() {
      if (handle.current !== press || press.proposed) return false;
      if (press.valid() && sameCells(selected, live.current.readSelection()))
        return true;
      cancel();
      return false;
    }
    handle.current = press;
    if (!isCurrent()) return;
    return {
      source: handleSource,
      cancel,
      isCurrent,
      drop(rowId: Id) {
        if (!isCurrent()) return false;
        const end = fillEndpoint(handleSource, snapshot, rowId);
        const now = live.current;
        if (
          typeof end !== "object" ||
          !resolveRangeEdit({
            ...now,
            operation: "fillDown",
            ranges: end.selection.ranges,
          })
        ) {
          cancel();
          return false;
        }
        press.proposed = end.selection;
        try {
          now.publish(end.selection);
        } catch (error) {
          handle.current = null;
          throw error;
        }
        // Force the owner to reconcile even if it ignored the request.
        if (handle.current === press) reconcileDrop((n) => n + 1);
        return true;
      },
    };
  }

  useLayoutEffect(() => {
    const press = handle.current;
    if (!press) return;
    if (!press.proposed) {
      if (!handleSource || !press.valid()) handle.current = null;
      return;
    }
    // Consume the request in the first commit. A later controlled update
    // must never re-open a review, even if its endpoints happen to match.
    handle.current = null;
    if (!press.valid()) return;
    if (
      fillArea &&
      sameCells(press.proposed, selected) &&
      sameCells(press.proposed, ctx.readSelection())
    ) {
      open(fillArea);
    } else {
      if (handleSource) ctx.revealHandleSource();
      ctx.announce(fillLabel({ part: "handleDeclined" }));
    }
  });

  function reviewAgain() {
    const req = request.current;
    if (!req?.retryIds) return;
    const next = retryArea(req, ctx, req.retryIds);
    if (!next || history?.getSnapshot().pending) {
      cancel();
      return;
    }
    open(next, req);
  }
  async function submit(value?: string | boolean) {
    const req = request.current;
    if (!req?.session || req.submitted || !req.review) return;
    req.submitted = true;
    setDialog((d) => d && { ...d, error: undefined, checking: true });
    const result = await (req.fillDown
      ? req.session.submit()
      : req.session.submit(value));
    if (request.current !== req) return;
    req.submitted = false;
    if (result.status === "noop") {
      cancel();
      ctx.announce(label({ part: "unchanged" }));
      return;
    }
    const current = valid(req);
    const locked = result.status === "locked" && current;
    const lockMessage =
      locked && req.fillDown && (!req.access || req.access())
        ? fillLabel({
            part: "locked",
            row: dialog?.rowLabels?.[req.review.ids.indexOf(result.rowId)],
          })
        : undefined;
    if (request.current !== req) return;
    if (req.fillDown && current && result.status === "invalid")
      req.session.cancel();
    setDialog(
      (d) =>
        d && {
          ...d,
          checking: false,
          error: locked
            ? "locked"
            : (result.status === "invalid" ||
                  (req.fillDown &&
                    result.status === "refused" &&
                    result.reason === "refused")) &&
                current
              ? "invalid"
              : result.status === "refused" && result.reason === "limit"
                ? "limit"
                : "stale",
          rowId: locked && !req.fillDown ? result.rowId : undefined,
          lockMessage,
        },
    );
  }

  useInsertionEffect(() => {
    live.current = ctx;
  });
  useInsertionEffect(() => {
    if (!grant || !actions || !history) return;
    return actions.onRangeCompletion((result) => {
      const req = request.current;
      const forward = req && !req.finished && result.direction === "edit";
      if (forward) req.finished = true;
      if (result.status !== "committed" || result.commandId === undefined) {
        if (forward && result.status === "refused") setRefusal(result);
        return !!forward;
      }
      const now = live.current;
      if (forward && req.review) {
        const { ids, previousId, nextId } = req.review;
        bookmark.current = {
          commandId: result.commandId,
          fillDown: req.fillDown,
          access: req.access,
          selected: req.context.selected,
          current: req.context.current,
          mark: {
            ids,
            previousId,
            nextId,
            key: req.key,
            current: req.context.current,
            query: req.context.snapshot.query,
            expansion: req.context.snapshot.expansion,
          },
        };
        request.current = null;
        actions.rememberRange(result.commandId, ids);
        setDialog(undefined);
      }
      if (bookmark.current?.commandId !== result.commandId)
        bookmark.current = null;
      const ids = actions.rangeRows(result.commandId);
      if (!ids) return false;
      // An external toolbar may have already replayed the edit before the
      // rows owner rendered it. Announce only the latest confirmation,
      // but wait for every affected row, even across distinct commands.
      const previous = waiting.current;
      previous?.release();
      const publication = {
        park: !!forward && ownsFocus(),
        access: bookmark.current?.access ?? previous?.access,
        fill:
          forward && req.review?.fillDown
            ? {
                column:
                  req.context.displayed.find((c) => c.id === req.key)?.header ??
                  req.key,
                matched: req.review.fillDown.matched,
              }
            : undefined,
        result,
        ids:
          previous && previous.ids !== ids
            ? [...new Set([...previous.ids, ...ids])]
            : ids,
        revision: forward
          ? req.context.snapshot.revision
          : now.snapshot.revision,
        release: now.track(),
      };
      waiting.current = publication;
      setPending(publication);
      return true;
    });
  }, [actions, history, grant]);
  useLayoutEffect(
    () => () => {
      handle.current = null;
      request.current?.session?.cancel();
      request.current = null;
    },
    [],
  );
  // Suspense disconnects layout effects but keeps confirmed publication
  // state. Release the write guard only on actual removal or reconciliation.
  useInsertionEffect(
    () => () => {
      waiting.current?.release();
      waiting.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    const previous = scope.current;
    scope.current = ctx;
    const req = request.current;
    const revoked = previous.grant && !sameScope(previous, ctx);
    const lostTable = previous.completeLocalTable && !ctx.completeLocalTable;
    const retired =
      previous.status?.identityGeneration !== status?.identityGeneration;
    if (
      revoked ||
      (dialog && !req && !waiting.current) ||
      (lostTable && !pending) ||
      (grant && retired)
    ) {
      if (req && ownsFocus()) {
        modal.current?.close?.();
        (req.fillDown
          ? (fillButton.current ?? button.current)
          : button.current
        )?.focus({ preventScroll: true });
      }
      req?.session?.cancel();
      request.current = null;
      bookmark.current = null;
      previous.actions?.forgetRanges();
      waiting.current?.release();
      waiting.current = null;
      setDialog(undefined);
      setPending(null);
      setStale(undefined);
      setRefusal(undefined);
      ctx.announce("");
      if (revoked)
        previous.actions?.retireRangeOwner(previous.history !== history);
      return;
    }
    if (!grant) return;
    const nav = bookmark.current;
    // A new report can reconcile the grid's own cursor and selection.
    // Controlled selections still come directly from the owner.
    const reconciling = pending && pending.revision !== snapshot.revision;
    if (
      nav &&
      ((nav.access && !nav.access()) ||
        !actions?.rangeRows(nav.commandId) ||
        !sameView(nav.mark, snapshot) ||
        (!reconciling && !sameAddress(nav.current, current)) ||
        ((!reconciling || ctx.controlled) &&
          !sameCells(nav.selected, selected)))
    )
      bookmark.current = null;
    if (pending) {
      if (!acknowledged(ctx, pending) || pending !== waiting.current) return;
      const { result } = pending;
      request.current = null;
      waiting.current = null;
      pending.release();
      // Release together with the grid write before the next paint. The
      // history listener is external to React and may precede the rows prop.
      setPending(null);
      // Publication must still settle after a policy change. The old IDs,
      // focus target and success message no longer belong to this viewer.
      const canPresent = () => {
        if (
          !pending.access ||
          (pending.access() && sameScope(ctx, live.current))
        )
          return true;
        bookmark.current = null;
        ctx.announce("");
        return false;
      };
      if (!canPresent()) return;
      const retained = bookmark.current;
      if (retained) {
        const { mark } = retained;
        const { selection, focus } = restore(
          mark,
          snapshot,
          ctx.displayed.some((c) => c.id === mark.key) &&
            !ctx.folded?.has(mark.key),
        );
        const park = pending.park && ownsFocus();
        const target =
          !retained.fillDown &&
          result.direction === "undo" &&
          selection.ranges[0]
            ? selection.ranges[0].start
            : focus;
        bookmark.current = {
          ...retained,
          selected: selection,
          current: target,
        };
        if (
          ctx.controlled &&
          selected.ranges.length &&
          !sameTargets(selected, selection)
        )
          // A declined controlled update must be masked before layout can
          // expose its stale addresses to the clipboard or statistics.
          setStale(selected);
        ctx.publish(selection);
        if (!canPresent()) return;
        resetFocus(target, park);
        if (!canPresent()) return;
      }
      const message =
        result.direction !== "edit"
          ? ctx.formatHistory(result)
          : pending.fill
            ? fillLabel({
                part: "filled",
                ...pending.fill,
                count: result.status === "committed" ? result.changedFields : 0,
              })
            : label({
                part: "changed",
                count: result.status === "committed" ? result.changedFields : 0,
              });
      if (canPresent()) ctx.announce(message);
      return;
    }
    if (req?.fillDown && dialog) {
      if (!grant.fillDown || (req.access && !req.access())) {
        cancel();
        ctx.announce("");
        return;
      }
      if (valid(req)) {
        if (!dialog.error && !req.submitted && !req.session?.isActive())
          setDialog({
            ...dialog,
            review: undefined,
            rowLabels: undefined,
            error: status?.lastRefusal === "limit" ? "limit" : "stale",
          });
        return;
      }
      // Only a replaced selected row under the original view and permissions
      // may start a new review. End the lease and drop the entire old capture.
      const ids =
        req.awaitingRows ??
        ((!dialog.error || dialog.error === "stale") &&
        req.review?.fillDown?.changed &&
        !req.review.fillDown.sourceError
          ? req.review.ids
          : undefined);
      const original = req.context.snapshot;
      // The rows owner applies a new prop in a layout effect. This render
      // still has the previous snapshot. Drop the lease and preview now,
      // then verify the new snapshot on the ensuing render, at most once.
      if (
        ids &&
        !req.awaitingRows &&
        history?.kind === "rows" &&
        req.context.rows !== ctx.rows &&
        original.revision === snapshot.revision
      ) {
        req.session?.cancel();
        if (request.current !== req) return;
        request.current = {
          context: req.context,
          key: req.key,
          fillDown: true,
          access: req.access,
          awaitingRows: ids,
          finished: true,
        };
        setDialog({
          ...dialog,
          review: undefined,
          rowLabels: undefined,
          checking: false,
          error: undefined,
        });
        return;
      }
      const changed =
        ids &&
        original.revision !== snapshot.revision &&
        ids.some(
          (_, i) =>
            original.dataRowAt(dialog.first + i)?.row !==
            snapshot.dataRowAt(dialog.first + i)?.row,
        );
      // The renderer can still display the previous revision after the
      // model has accepted the rows. Never offer Review again until the
      // model and the report are coherent.
      if (
        changed &&
        req.awaitingRows &&
        !ctx.ready &&
        ctx.publishingRows &&
        sameView(original, snapshot) &&
        sameCells(req.context.selected, ctx.readSelection())
      )
        return;
      const retry = changed ? retryArea(req, ctx, ids) : undefined;
      if (!retry) {
        cancel();
        ctx.announce(fillLabel({ part: "stale" }));
        return;
      }
      req.session?.cancel();
      if (request.current !== req) return;
      request.current = {
        context: ctx,
        key: req.key,
        fillDown: true,
        access: req.access,
        retryIds: ids,
        finished: true,
      };
      setDialog({
        ...dialog,
        review: undefined,
        rowLabels: undefined,
        error: "conflict",
        checking: false,
        rowId: undefined,
      });
      return;
    }
    if (
      req &&
      dialog &&
      (!dialog.error || dialog.error === "invalid") &&
      (!valid(req) || (!req.session?.isActive() && !req.submitted))
    ) {
      req.session?.cancel();
      setDialog({
        ...dialog,
        review: undefined,
        error: "stale",
        checking: false,
      });
    }
  }, [
    actions,
    ctx,
    cancel,
    fillLabel,
    current,
    dialog,
    grant,
    history,
    label,
    pending,
    selected,
    snapshot,
    status,
    resetFocus,
    valid,
  ]);
  // Do not even call an incoming formatter with the previous scope's IDs.
  const visible =
    dialog &&
    ctx.completeLocalTable &&
    sameScope(dialog.scope, ctx) &&
    (!dialog.fillDown ||
      (grant?.fillDown && dialog.identity === status?.identityGeneration))
      ? dialog
      : undefined;
  return {
    button,
    modal,
    dialog: visible,
    open: () => open(area),
    openFill: () => open(fillArea),
    handleSource,
    beginFillHandle,
    reviewAgain,
    fillButton,
    fillLabel,
    fillDown: !!grant?.fillDown,
    fillReason:
      grant?.fillDown && !fillArea
        ? fillLabel({
            part:
              busy || ctx.composing || status?.pending || !ctx.ready
                ? "busy"
                : "unavailable",
          })
        : undefined,
    sourceLabel:
      visible?.review?.fillDown &&
      !visible.error &&
      !visible.review.fillDown.sourceError
        ? fillLabel({ part: "source" })
        : undefined,
    cancel,
    submit,
    enabled: !!area,
    outline: area ?? visible,
    label,
    busy,
    pending: !!pending,
    focusSequence,
    staleSelection,
    refused: !!refusal && refusal === status?.lastResult,
    blocked: () => !!request.current || !!waiting.current,
  };
}
