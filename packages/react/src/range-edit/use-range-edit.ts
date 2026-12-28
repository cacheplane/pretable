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
import { resolveRangeEdit, type RangeEditInput } from "./area";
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
  publish: (selection: Cells) => void;
  returnFocus: (focus: Address | null, park: boolean) => void;
  announce: (message: string) => void;
  label: Label;
  formatHistory: (result: Completion) => string;
  track: () => () => void;
}
interface Request<Row extends object> {
  context: Context<Row>;
  session?: RangeEditSession<Id>;
  review?: RangeEditReview<Id>;
  key: string;
  submitted?: boolean;
  finished?: boolean;
}
type Scope<Row extends object> = Pick<
  Context<Row>,
  "model" | "history" | "grant"
>;
export interface RangeDialog<Row extends object> {
  scope: Scope<Row>;
  column: RangeEditInput<Row, Id>["displayed"][number];
  count: number;
  firstId: Id;
  lastId: Id;
  review?: RangeEditReview<Id>;
  checking?: boolean;
  error?: "invalid" | "locked" | "stale" | "limit";
  rowId?: Id;
}
type Publication = {
  result: Completion;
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
  } = ctx;
  const scope = useRef(ctx);
  const live = useRef(ctx);
  const request = useRef<Request<Row> | null>(null);
  // Keep only one selection bookmark. Publication guards follow the history
  // stack independently, even after navigation retires this bookmark.
  const bookmark = useRef<{
    commandId: number;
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
  const button = useRef<HTMLButtonElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const ownsFocus = () =>
    !!modal.current?.contains(document.activeElement) ||
    document.activeElement === button.current ||
    document.activeElement === document.body;
  const resetFocus = useCallback(
    (focus: Address | null, park: boolean) => {
      ctx.returnFocus(focus, park);
      rearm((n) => n + 1);
    },
    [ctx],
  );
  function cancel() {
    const req = request.current;
    if (!req) return;
    req.session?.cancel();
    request.current = null;
    setDialog(undefined);
    if (ownsFocus()) {
      // Returning focus from the native top layer must happen before
      // parking the viewport, otherwise close() restores the opener.
      modal.current?.close?.();
      resetFocus(
        req.context.current ??
          req.context.selected.anchor ??
          req.context.selected.ranges[0]?.start ??
          null,
        true,
      );
    }
  }
  const valid = useCallback((req: Request<Row>) => {
    const start = req.context;
    const now = live.current;
    return (
      request.current === req &&
      sameScope(start, now) &&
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
  function open() {
    if (!area || !actions || request.current || waiting.current) return;
    const { column, key, count, firstId, lastId } = area;
    const req: Request<Row> = { context: ctx, key };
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
      if (request.current === req) request.current = null;
      return;
    }
    req.session = session;
    ctx.announce("");
    setDialog({
      scope: { model: ctx.model, history, grant },
      column,
      count,
      firstId,
      lastId,
    });
    void session.ready.then((review) => {
      if (request.current !== req) return;
      req.review = review;
      setDialog(
        (d) =>
          d && {
            ...d,
            review,
            error:
              review && valid(req)
                ? undefined
                : history?.getSnapshot().lastRefusal === "limit"
                  ? "limit"
                  : "stale",
          },
      );
    });
  }
  async function submit(value: string | boolean) {
    const req = request.current;
    if (!req?.session || req.submitted || !req.review) return;
    req.submitted = true;
    setDialog((d) => d && { ...d, error: undefined, checking: true });
    const result = await req.session.submit(value);
    if (request.current !== req) return;
    req.submitted = false;
    if (result.status === "noop") {
      cancel();
      ctx.announce(label({ part: "unchanged" }));
      return;
    }
    const locked = result.status === "locked" && valid(req);
    setDialog(
      (d) =>
        d && {
          ...d,
          checking: false,
          error: locked
            ? "locked"
            : result.status === "invalid" && valid(req)
              ? "invalid"
              : result.status === "refused" && result.reason === "limit"
                ? "limit"
                : "stale",
          rowId: locked ? result.rowId : undefined,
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
        button.current?.focus({ preventScroll: true });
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
      (!actions?.rangeRows(nav.commandId) ||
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
          result.direction === "undo" && selection.ranges[0]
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
        resetFocus(target, park);
      }
      ctx.announce(
        result.direction !== "edit"
          ? ctx.formatHistory(result)
          : label({
              part: "changed",
              count: result.status === "committed" ? result.changedFields : 0,
            }),
      );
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
    dialog && ctx.completeLocalTable && sameScope(dialog.scope, ctx)
      ? dialog
      : undefined;
  return {
    button,
    modal,
    dialog: visible,
    open,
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
