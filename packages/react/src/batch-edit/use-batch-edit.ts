import {
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  useState,
  type SyntheticEvent,
} from "react";
import type {
  PretableFocusDirection,
  PretableRowId as Id,
  PretableRowModelSnapshot,
} from "@pretable/core";
import type { PretableColumn } from "../types";
import type { PretableLocale } from "../locale";
import { assertBatchEdit, directFields } from "./grant";
import {
  createBatchSession,
  type BatchEntry,
  type BatchRequest,
  type BatchSession,
} from "./session";
import type {
  PretableBatchEdit,
  PretableBatchEditHandle,
  PretableBatchEditState,
  PretableBatchEditLabel,
} from "./types";

import { dateValueToUtcMs } from "@pretable-internal/calendar-date";
import type { ValueFormatterRegistry } from "../value-formatting";
import type { Scalar } from "./grant";

export function formatBatchValue<Row extends object>(
  batch: BatchView<Row>,
  formatters: ValueFormatterRegistry,
  columnId: string,
  value: Scalar | undefined,
) {
  const { ctx, label } = batch;
  if (value === undefined) return label("absent");
  if (value === null) return label("null");
  if (value === "") return label("empty");
  if (typeof value === "boolean") return label(value ? "true" : "false");
  if (typeof value === "number")
    return (
      formatters.numbers.get(columnId) ?? new Intl.NumberFormat(ctx.locale)
    ).format(value);
  const column = ctx.columns.find((c) => c.id === columnId);
  if (column?.type === "date")
    return (
      formatters.dates.get(columnId) ??
      new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC" })
    ).format(dateValueToUtcMs(value));
  return (
    column?.options?.find((option) => option.value === value)?.label ?? value
  );
}

type Address = { rowId: Id; columnId: string };
export type Label = (
  part: PretableBatchEditLabel["part"],
  count?: number,
  value?: string,
) => string;
type Request<Row extends object> = BatchRequest<Row, Id>;
type View<Row extends object> = {
  grant?: PretableBatchEdit<Id>;
  columns: readonly PretableColumn<Row>[];
  model: Request<Row>["model"];
  history?: Request<Row>["history"];
  beforeRowChange?: Request<Row>["beforeRowChange"];
  identity?: number;
  authorized: boolean;
  ready: boolean;
  displayed: readonly PretableColumn<Row>[];
  folded?: ReadonlySet<string>;
  snapshot: PretableRowModelSnapshot<Row, Id, unknown>;
  key: unknown;
  current(): boolean;
  locale?: PretableLocale;
  format(args: PretableBatchEditLabel): string;
};
type Binding = {
  canStart(): boolean;
  editing(): boolean;
  composing(): boolean;
  sequence(): number;
  finish(move?: PretableFocusDirection): Promise<void>;
  announce(text: string): void;
  address(): Address | null;
  focus(address: Address | null): void;
  exit(forward: boolean): void;
  start(): void;
};
const idle: PretableBatchEditState = Object.freeze({
  phase: "idle",
  dirty: false,
  draftCount: 0,
  hiddenCount: 0,
  issueCount: 0,
});
const empty: readonly BatchEntry<Id>[] = [];
const noop = () => {};
// Pin the scope for retained grid handles. Never close over a rendered report.
function createController<Row extends object>(
  scope: Pick<View<Row>, "model" | "columns" | "history" | "identity"> & {
    owner?: string | number;
    generation?: number;
    fields?: string;
  },
) {
  let view: View<Row> | undefined;
  let binding: Binding | undefined;
  let session: BatchSession<Id> | undefined;
  let notice = "";
  let completion: { message(): string; restore: boolean } | undefined;
  let previousLabel: PretableBatchEdit<Id>["rowLabel"] | undefined;
  let state = idle;
  let bookmark: Address | null = null;
  let position = 0;
  let serial = 0;
  let returnFocus = false;
  let navigation = 0;
  let rendered = -1;
  let saving = false;
  let pending: Promise<boolean> | undefined;
  let staged = -1;
  // A closing editor is not evidence of a successful stage. Escape, owner
  // replacement and an actual commit all close the editor. Only the callback
  // for this exact input generation can resume a deferred command.
  function finish(move?: PretableFocusDirection) {
    if (!binding || !session || binding.composing())
      return Promise.resolve(false);
    const generation = binding.sequence();
    const work = binding
      .finish(move)
      .then(() => staged === generation + 1 && binding?.sequence() === staged);
    pending = work;
    return work.finally(() => {
      if (pending === work) pending = undefined;
    });
  }
  let queued = false;
  async function afterEdit(action: () => void) {
    const active = session;
    if (queued || !active || !binding?.editing()) return;
    queued = true;
    try {
      if ((await (pending ?? finish())) && active === session && editable())
        action();
    } finally {
      queued = false;
    }
  }
  const listeners = new Set<() => void>();
  function emit() {
    ++serial;
    for (const fn of [...listeners]) fn();
  }
  const read = () => state;
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };
  function setNotice(text: string) {
    notice = text;
    binding?.announce(text);
    emit();
  }
  function remember(addr: Address | null) {
    if (!addr || !view) return;
    bookmark = addr;
    const index = view.snapshot.dataIndexOf({
      kind: "data",
      rowId: addr.rowId,
    });
    if (index >= 0) position = index;
  }
  function hidden(id: Id, columnId: string) {
    if (
      !view ||
      !view.displayed.some((c) => c.id === columnId) ||
      view.folded?.has(columnId)
    )
      return "column" as const;
    const snapshot = view.snapshot;
    if (snapshot.dataIndexOf({ kind: "data", rowId: id }) >= 0) return;
    const source = snapshot.ɵgroupSelection;
    const slot = source?.slotOf(id);
    return slot !== undefined && source?.matches(slot)
      ? ("group" as const)
      : ("filtered" as const);
  }
  function restore() {
    if (!view || !binding) return;
    const snap = view.snapshot;
    const id =
      bookmark && snap.dataIndexOf({ kind: "data", rowId: bookmark.rowId }) >= 0
        ? bookmark.rowId
        : snap.dataRowAt(Math.min(position, snap.visibleDataRowCount - 1))
            ?.rowId;
    const columnId =
      bookmark && hidden(bookmark.rowId, bookmark.columnId) !== "column"
        ? bookmark.columnId
        : view.displayed.find(
            (c) =>
              view?.grant?.columnIds.includes(c.id) && !view?.folded?.has(c.id),
          )?.id;
    binding.focus(
      id !== undefined && columnId ? { rowId: id, columnId } : null,
    );
  }
  function changed() {
    if (!session) return;
    navigation++;
    state = session.getSnapshot();
    if (state.phase === "idle" || (session.published && completion)) {
      const settled = session.published && current() ? completion : undefined;
      if (state.phase === "idle") session = undefined;
      completion = undefined;
      returnFocus = settled?.restore ?? false;
      notice = settled?.message() ?? "";
      binding?.announce(notice);
    }
    emit();
  }
  function editable() {
    return (
      !!session &&
      current() &&
      (state.phase === "editing" || state.phase === "review") &&
      !binding?.editing()
    );
  }
  function current() {
    return (
      !!binding &&
      !!view?.authorized &&
      !!view.grant &&
      view.model === scope.model &&
      view.columns === scope.columns &&
      view.history === scope.history &&
      view.history?.getSnapshot().identityGeneration === scope.identity &&
      view.grant.owner === scope.owner &&
      view.grant.generation === scope.generation &&
      JSON.stringify(view.grant.columnIds) === scope.fields
    );
  }
  function label(
    part: PretableBatchEditLabel["part"],
    count?: number,
    value?: string,
  ) {
    return (
      view?.format({
        part,
        count,
        value,
        formattedCount:
          count === undefined
            ? undefined
            : new Intl.NumberFormat(view.locale).format(count),
      }) ?? ""
    );
  }
  function start() {
    if (
      !view?.grant ||
      !view.history ||
      !view.ready ||
      !current() ||
      !binding?.canStart() ||
      session ||
      !view.current() ||
      view.history.getSnapshot().pending
    )
      return false;
    if (!open()) return false;
    remember(binding.address());
    binding.start();
    changed();
    restore();
    return true;
  }
  function open(replayIds?: readonly Id[]) {
    if (!view?.grant || !view.history) return;
    const { grant, history } = view;
    previousLabel = grant.rowLabel;
    const request: Request<Row> = {
      // Host renders may allocate an equivalent label callback. Keep the
      // identity grant stable, but resolve new rows through the live callback.
      grant: { ...grant, rowLabel: (id) => view!.grant!.rowLabel(id) },
      model: view.model,
      columns: view.columns,
      history,
      get beforeRowChange() {
        return view?.beforeRowChange;
      },
      isCurrent: current,
      getView: () => ({
        snapshot: view!.snapshot,
        key: view!.current() ? view!.key : null,
        hidden,
      }),
    };
    session = createBatchSession(request, replayIds);
    notice = "";
    bookmark = null;
    position = 0;
    session.subscribe(changed);
    return session;
  }
  function publishReplay(ids: readonly Id[], message?: () => string) {
    if (!current() || (!message && !session)) return false;
    if (session) session.extendPublication(ids);
    else if (!open(ids)) return false;
    completion = message ? { message, restore: false } : undefined;
    if (message) binding?.announce("");
    changed();
    return true;
  }
  async function save() {
    if (saving) return false;
    saving = true;
    try {
      return await submit();
    } finally {
      saving = false;
    }
  }
  async function submit() {
    const active = session;
    if (
      !active ||
      active.waiting ||
      !binding ||
      binding.composing() ||
      !view?.ready ||
      !current()
    )
      return false;
    if (binding.editing() && !(await (pending ?? finish()))) return false;
    if (
      active !== session ||
      active.waiting ||
      !editable() ||
      !view?.ready ||
      !view.current()
    )
      return false;
    // Hidden proposals require an actual rendered review. A second call in
    // the same event turn (or two clicks waiting on one editor) is not one.
    if (active.acknowledged && rendered !== serial) return false;
    remember(binding.address());
    const count = state.draftCount;
    if (!count) return false;
    notice = "";
    completion = { message: () => label("committed", count), restore: true };
    const result = await active.save();
    if (result.status === "committed") return true;
    if (session === active && result.status !== "review")
      setNotice(failureText());
    return false;
  }
  function failureText() {
    const reason = session?.failure;
    if (!reason) return "";
    return label(
      reason === "cancelled" ||
        reason === "conflict" ||
        reason === "limit" ||
        reason === "missing" ||
        reason === "stale"
        ? reason
        : "error",
    );
  }
  const handle: PretableBatchEditHandle<Id> = Object.freeze({
    getSnapshot: read,
    subscribe,
    start,
    save,
    review: (open = true) => editable() && !!session?.review(open),
    revert: (id: Id, column: string) =>
      editable() && !!session?.revert(id, column),
    cancel: () => current() && !!session?.cancel(),
    discard: () => {
      const count = state.draftCount;
      if (!editable() || !session?.discard()) return false;
      restore();
      if (count) setNotice(label("discarded", count));
      return true;
    },
  });
  async function tab(addr: Address, forward: boolean) {
    if (!view || !binding) return;
    const token = ++navigation;
    const { snapshot, displayed, grant, folded } = view;
    const cols = displayed.filter(
      (c) => grant?.columnIds.includes(c.id) && !folded?.has(c.id),
    );
    const step = forward ? 1 : -1;
    const origin = binding.address();
    const key = view.key;
    const valid = () => {
      if (
        token !== navigation ||
        !view ||
        !editable() ||
        !view.current() ||
        view.key !== key ||
        view.snapshot !== snapshot
      )
        return false;
      const current = binding?.address();
      return (
        current?.columnId === origin?.columnId &&
        current?.rowId === origin?.rowId
      );
    };
    function rank(address: Address) {
      const row = snapshot.dataIndexOf({ kind: "data", rowId: address.rowId });
      const col = cols.findIndex((c) => c.id === address.columnId);
      return row < 0 || col < 0 ? -1 : row * cols.length + col;
    }
    const start = rank(addr);
    if (start < 0) return;
    const entries = session!.entries();
    // At the limit only existing drafts can accept another edit. Visit those
    // addresses directly instead of walking an arbitrarily large report.
    const capped =
      entries.length >= 16
        ? entries
            .map(rank)
            .filter((i) => i >= 0 && (i - start) * step > 0)
            .sort((a, b) => (a - b) * step)
        : undefined;
    const locked = new Set(
      entries
        .filter((e) => e.issue === "conflict" || e.issue === "missing")
        .map((e) => e.rowId),
    );
    let deadline = performance.now() + 3;
    let scanned = 0;
    for (
      let i = start + step;
      i >= 0 && i < snapshot.visibleDataRowCount * cols.length;
      i += step
    ) {
      if (capped) {
        const next = capped.shift();
        if (next === undefined) break;
        i = next;
      }
      if (++scanned > 64 || performance.now() >= deadline) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        scanned = 0;
        deadline = performance.now() + 3;
      }
      if (!valid()) return;
      const col = cols[i % cols.length]!;
      const item = snapshot.dataRowAt(Math.floor(i / cols.length));
      if (!item) break;
      const { rowId, row } = item;
      if (locked.has(rowId) || !col.editable) continue;
      if (typeof col.editable === "function") {
        let allowed = false;
        try {
          const answer = col.editable({
            column: col,
            columnId: col.id,
            rowId: rowId as string,
            row,
            value: col.value?.(row),
          });
          allowed = typeof answer === "boolean" ? answer : await answer;
        } catch {
          // An unavailable check is a locked cell.
        }
        if (!valid()) return;
        if (allowed !== true) continue;
      }
      binding?.focus({ rowId, columnId: col.id });
      return;
    }
    if (valid()) binding?.exit(forward);
  }
  return {
    handle,
    publishReplay,
    finish,
    afterEdit,
    stopNavigation() {
      navigation++;
    },
    editing: () => !!session && !!binding?.editing(),
    subscribe,
    version: () => serial,
    current,
    read,
    session: () => session,
    entries: () => session?.entries() ?? empty,
    notice: () => notice,
    failure: failureText,
    copied: (owner: BatchSession<Id>) => {
      if (owner === session && current()) setNotice(label("copied"));
    },
    stage(addr: Address, move?: PretableFocusDirection) {
      staged = binding?.sequence() ?? -1;
      remember(addr);
      notice = "";
      binding?.announce(label("staged", state.draftCount));
      if (move === "left" || move === "right") void tab(addr, move === "right");
      else if (move) binding?.focus(addr);
    },
    error: label,
    locate(addr: Address) {
      if (editable() && !hidden(addr.rowId, addr.columnId)) {
        binding?.focus(addr);
        emit();
      }
    },
    useCurrent: (id: Id) => editable() && session?.useCurrent(id),
    reapply: (id: Id) => editable() && session?.reapply(id),
    bind(next: View<Row>, actions: Binding) {
      view = next;
      binding = actions;
    },
    retire() {
      view = undefined;
      binding = undefined;
    },
    dispose() {
      session?.purge();
      listeners.clear();
    },
    refresh(version: number) {
      rendered = version;
      if (session && view?.grant && previousLabel !== view.grant.rowLabel) {
        previousLabel = view.grant.rowLabel;
        try {
          for (const entry of session.entries()) {
            if (previousLabel(entry.rowId) !== entry.rowLabel) {
              session?.purge();
              return;
            }
          }
        } catch {
          session?.purge();
          return;
        }
      }
      session?.refresh();
      if (returnFocus) {
        returnFocus = false;
        restore();
      }
    },
  };
}
export type BatchController<Row extends object> = ReturnType<
  typeof createController<Row>
>;

export function useBatchEdit<Row extends object>(ctx: View<Row>) {
  const {
    grant,
    history,
    model,
    columns,
    identity,
    authorized,
    format,
    locale,
  } = ctx;
  const proof = grant && assertBatchEdit(grant, columns, history);
  // Column readers are intentionally unavailable during cooperative report
  // rebuilds. Keep the session, block Save and verify against the next ready
  // root. The displayed snapshot can lag the model during publication.
  const source = proof && model.getState();
  const valid =
    !!proof &&
    !!source &&
    authorized &&
    (source.status.kind !== "ready" ||
      directFields(model, source.snapshot.revision, proof.fields));
  useState(() => {
    if (proof && authorized && source?.status.kind === "ready" && !valid)
      throw new TypeError(
        "batchEdit.columnIds requires direct fields on the current local model. Computed readers are unsupported.",
      );
    return null;
  });
  const fields = grant && JSON.stringify(grant.columnIds);
  const controller = useMemo(
    () =>
      valid
        ? createController<Row>({
            model,
            columns,
            history,
            identity,
            fields,
            owner: grant?.owner,
            generation: grant?.generation,
          })
        : undefined,
    [
      valid,
      model,
      history,
      columns,
      identity,
      fields,
      grant?.owner,
      grant?.generation,
    ],
  );
  const version = useSyncExternalStore(
    controller?.subscribe ?? (() => noop),
    controller?.version ?? zero,
    zero,
  );
  const label: Label = (part, count, value) =>
    format({
      part,
      count,
      value,
      formattedCount:
        count === undefined
          ? undefined
          : new Intl.NumberFormat(locale).format(count),
    });
  const state = controller?.read() ?? idle;
  const active = state.phase !== "idle";
  const entries = controller?.entries() ?? empty;
  const drafts = useMemo(() => {
    const map = new Map<Id, Map<string, BatchEntry<Id>>>();
    for (const entry of entries) {
      const row = map.get(entry.rowId) ?? new Map<string, BatchEntry<Id>>();
      row.set(entry.columnId, entry);
      map.set(entry.rowId, row);
    }
    return map;
  }, [entries]);
  return {
    controller,
    version,
    ctx,
    active,
    state,
    entries,
    drafts,
    label,
    busy: state.phase === "checking" || !!controller?.session()?.waiting,
    review: state.phase === "review" || state.phase === "checking",
    acknowledged: controller?.session()?.acknowledged,
    notice: controller?.notice(),
    failure: controller?.failure(),
  };
}
const zero = () => 0;
export type BatchView<Row extends object> = ReturnType<
  typeof useBatchEdit<Row>
>;
export function useBatchBinding<Row extends object>(
  { controller, ctx, version }: BatchView<Row>,
  actions: Binding,
) {
  useInsertionEffect(() => {
    controller?.bind(ctx, actions);
    return () => controller?.retire();
  });
  useLayoutEffect(() => {
    controller?.refresh(version);
  });
  // Suspense disconnects layout effects while retaining the same surface.
  // Keep its confirmed publication gate until actual removal or replacement.
  useEffect(() => () => controller?.dispose(), [controller]);
  const announce = actions.announce;
  useLayoutEffect(() => {
    if (controller) return () => announce("");
  }, [controller, announce]);
}

// Both the inline grid and the separate Tools pane can change the report.
// Stop pointer-down selection before it can unmount an invalid field. Only
// replay a click after the same editor has successfully finished.
export function batchInteractions<Row extends object>(
  controller: BatchController<Row> | undefined,
  tools = false,
) {
  if (!controller) return;
  function blocked(event: SyntheticEvent<HTMLElement>) {
    const target = event.target;
    return (
      controller?.editing() &&
      target instanceof Element &&
      event.currentTarget.contains(target) &&
      !(tools && target.closest("[data-pretable-batch]")) &&
      !target.closest("[data-pretable-edit-status]")
    );
  }
  return {
    onKeyDownCapture: controller.stopNavigation,
    onPointerDownCapture: (event: SyntheticEvent<HTMLElement>) => {
      controller.stopNavigation();
      if (blocked(event)) event.stopPropagation();
    },
    onClickCapture: (event: SyntheticEvent<HTMLElement>) => {
      if (!blocked(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const button = (event.target as Element).closest<HTMLElement>(
        "button,input,[data-pretable-cell]",
      );
      void controller?.afterEdit(() => {
        if (button?.isConnected) button.click();
      });
    },
  };
}
