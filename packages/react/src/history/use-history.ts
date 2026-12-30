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
  PretableHistoryResult,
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
// Sibling and external toolbars can replay any retained range command.
type Replay = {
  owner: symbol;
  ids: readonly PretableRowId[];
  position: number;
};
const replayOwners = new WeakMap<object, Map<number, Replay>>();

function pruneReplays(
  owners: Map<number, Replay>,
  state: PretableHistorySnapshot,
) {
  // Undo/redo move the cursor without changing absolute stack positions.
  // A forward commit replaces the redo branch starting at its new position.
  const { evictions, undoCount, redoCount, lastResult } = state;
  const end = evictions + undoCount + redoCount;
  const forward =
    lastResult?.status === "committed" &&
    (lastResult.direction === "edit" || lastResult.direction === "paste");
  for (const [id, { position }] of owners)
    if (
      position <= evictions ||
      position > end ||
      (forward && position === end && lastResult.commandId !== id)
    )
      owners.delete(id);
}
const viewers = new WeakMap<object, number>();
export function useHistory<Row extends object, Id extends PretableRowId>(
  history: PretableHistoryController<Row, Id> | undefined,
  messages: Required<PretableSurfaceMessages>,
  announce: (message: string) => void,
  cancelEdit: () => void,
  commandsAllowed: () => boolean,
  publishReplay?: (
    ids: readonly Id[],
    message?: () => string,
  ) => boolean | undefined,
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
    let retiringBatch = false;
    const forgetRanges = () => {
      const owners = replayOwners.get(history);
      if (!owners) return;
      for (const [id, command] of owners)
        if (command.owner === owner) owners.delete(id);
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
      forgetRanges,
      rememberRange(id: number, ids: readonly PretableRowId[]) {
        const { evictions, undoCount } = history.getSnapshot();
        const owners = replayOwners.get(history) ?? new Map<number, Replay>();
        owners.set(id, { owner, ids, position: evictions + undoCount });
        replayOwners.set(history, owners);
      },
      rangeRows(id: number) {
        const command = replayOwners.get(history)?.get(id);
        return command?.owner === owner ? command.ids : undefined;
      },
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
      retireBatchReplay() {
        if (origins.get(history) !== owner) return;
        const { pending, nextUndo, nextRedo } = history.getSnapshot();
        if (
          !(pending === "undo" && nextUndo?.batchCount) &&
          !(pending === "redo" && nextRedo?.batchCount)
        )
          return;
        // Only this grid's unconfirmed batch replay loses its grant.
        // Do not expose the cancellation to the replacement surface.
        retiringBatch = true;
        try {
          history.cancelPending();
        } finally {
          retiringBatch = false;
        }
      },
      takeResult(
        format: Required<PretableSurfaceMessages>["historyAnnouncement"],
      ) {
        const state = history.getSnapshot();
        const result = state.lastResult;
        const owners = replayOwners.get(history);
        if (owners?.size) pruneReplays(owners, state);
        const replay =
          result?.status === "committed" && result.commandId !== undefined
            ? owners?.get(result.commandId)?.owner
            : undefined;
        if (!result) return;
        const bridge = history as typeof history & {
          ɵbatchReplayRows?(
            result: PretableHistoryResult,
          ): readonly Id[] | undefined;
        };
        const ids =
          result.batchCount &&
          result.status === "committed" &&
          (result.direction === "undo" || result.direction === "redo")
            ? bridge.ɵbatchReplayRows?.(result)
            : undefined;
        const origin = replay ?? origins.get(history);
        if (
          announced.has(result) ||
          (origin !== undefined && origin !== owner)
        ) {
          // A sibling with an open draft must wait for its own rows, but
          // only the action's owner gets an announcement.
          if (ids) publishReplay?.(ids);
          return;
        }
        announced.add(result);
        origins.delete(history);
        if (retiringBatch) return;
        // A batch owns its error, review and publication announcements.
        if (result.batchCount && result.direction === "edit") return;
        if (rangeCompletion?.(result)) return;
        if (ids && publishReplay?.(ids, () => format(result))) return;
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
        forgetRanges();
        if (origins.get(history) !== owner) return;
        history.cancelPending();
        origins.delete(history);
      },
      clear: () => {
        if (commandsAllowed()) history.clear();
      },
    };
  }, [history, commandsAllowed, publishReplay]);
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
