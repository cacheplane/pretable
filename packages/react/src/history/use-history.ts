import {
  useLayoutEffect,
  useInsertionEffect,
  useMemo,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import type {
  PretableHistoryController,
  PretableHistorySnapshot,
  PretableRowId,
} from "@pretable/core";
import type { PretableSurfaceMessages } from "../pretable-surface";

const idle = () => undefined;
const inert = () => idle;

// Route each action to its originating surface. A public application toolbar
// has no grid owner, so the first subscriber announces its result instead.
// Weak keys avoid retaining either a controller or its last result.
const origins = new WeakMap<object, symbol>();
const announced = new WeakSet<object>();
// One command per mounted surface. A sibling or external toolbar can replay it.
const replayOwners = new WeakMap<object, Map<number, symbol>>();
const viewers = new WeakMap<object, number>();
export function useHistory<Row extends object, Id extends PretableRowId>(
  history: PretableHistoryController<Row, Id> | undefined,
  messages: Required<PretableSurfaceMessages>,
  announce: (message: string) => void,
  cancelEdit: () => void,
  commandsAllowed: () => boolean,
) {
  const snapshot = useSyncExternalStore<PretableHistorySnapshot | undefined>(
    history?.subscribe ?? inert,
    history?.getSnapshot ?? idle,
    history?.getSnapshot ?? idle,
  );
  useInsertionEffect(() => {
    if (!history) return;
    viewers.set(history, (viewers.get(history) ?? 0) + 1);
    return () => {
      viewers.set(history, (viewers.get(history) ?? 1) - 1);
    };
  }, [history]);
  const actions = useMemo(() => {
    if (!history) return;
    const owner = Symbol();
    // Reuse the single localized refusal for the inline error. Never pass
    // a consumer exception or a private validation message to an editor.
    let editError = "";
    let command: number | undefined;
    const rememberRange = (id?: number) => {
      if (command !== undefined) replayOwners.get(history)?.delete(command);
      command = id;
      if (id === undefined) return;
      const owners = replayOwners.get(history) ?? new Map<number, symbol>();
      owners.set(id, owner);
      replayOwners.set(history, owners);
    };
    let rangeCompletion:
      | ((
          result: NonNullable<PretableHistorySnapshot["lastResult"]>,
        ) => boolean)
      | undefined;
    return {
      subscribe: history.subscribe,
      getSnapshot: history.getSnapshot,
      editError: () => editError,
      rememberRange,
      retireRangeOwner(replaced: boolean) {
        // A mounted sibling may own its own draft on this same controller.
        if ((viewers.get(history) ?? 0) > (replaced ? 0 : 1)) return;
        if (replaced) history.dispose();
        else history.barrier();
      },
      onRangeCompletion(handler: typeof rangeCompletion) {
        rangeCompletion = handler;
        return () => {
          rangeCompletion = undefined;
        };
      },
      begin(
        gesture: "edit" | "paste",
        range?: Parameters<typeof history.begin>[1],
      ) {
        if (gesture === "edit") editError = "";
        if ((!range && !commandsAllowed()) || history.getSnapshot().pending)
          return;
        origins.set(history, owner);
        const lease = history.begin(gesture, range);
        if (!lease) origins.delete(history);
        return lease;
      },
      replay(direction: "undo" | "redo") {
        if (!commandsAllowed()) return false;
        const state = history.getSnapshot();
        if (direction === "undo" ? !state.canUndo : !state.canRedo)
          return false;
        origins.set(history, owner);
        void history[direction]();
        return true;
      },
      takeResult(
        format: Required<PretableSurfaceMessages>["historyAnnouncement"],
      ) {
        const result = history.getSnapshot().lastResult;
        const replay =
          result?.status === "committed" && result.commandId !== undefined
            ? replayOwners.get(history)?.get(result.commandId)
            : undefined;
        const origin = replay ?? origins.get(history);
        if (
          !result ||
          announced.has(result) ||
          (origin !== undefined && origin !== owner)
        )
          return;
        announced.add(result);
        origins.delete(history);
        if (rangeCompletion?.(result)) return;
        const message = format(result);
        if (result.direction === "edit" && result.status === "refused")
          editError = message;
        return { result, message };
      },
      cancelPaste() {
        return (
          origins.get(history) === owner &&
          history.getSnapshot().pending === "paste" &&
          history.cancelPending()
        );
      },
      detach() {
        rememberRange();
        if (origins.get(history) !== owner) return;
        history.cancelPending();
        origins.delete(history);
      },
      clear: history.clear,
    };
  }, [history, commandsAllowed]);
  useLayoutEffect(
    () =>
      history?.subscribe(() => {
        const completion = actions?.takeResult(messages.historyAnnouncement);
        if (!completion) return;
        const { result, message } = completion;
        if (
          result.direction === "edit" &&
          result.status === "refused" &&
          (result.reason === "cancelled" || result.reason === "disposed")
        )
          cancelEdit();
        announce(message);
      }),
    [history, actions, announce, messages, cancelEdit],
  );
  useLayoutEffect(() => () => actions?.detach(), [actions]);
  return { snapshot, actions };
}

export function historyShortcut(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.nativeEvent.isComposing)
    return;
  const target = event.target;
  if (
    !(target instanceof Element) ||
    target.closest('[role="grid"],[role="treegrid"]') !== event.currentTarget ||
    target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="menu"],[role="menuitem"],dialog,[role="dialog"],[role="alertdialog"]',
    )
  )
    return;
  if (event.key === "Escape" || event.key === "Esc") return "cancel";
  if (event.metaKey === event.ctrlKey) return;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && event.ctrlKey && !event.shiftKey) return "redo";
}
