import { createElement, Fragment, type ReactNode } from "react";
import { UndoIcon, RedoIcon } from "../icons";
import type { PretableHistorySnapshot } from "@pretable/core";
import { usePretableComponents } from "../components/context";
import type { PretableSurfaceMessages } from "../pretable-surface";

export function HistoryControls({
  snapshot,
  actions,
  messages,
  rangeAction,
  rangeRefusal,
}: {
  rangeAction?: ReactNode;
  rangeRefusal?: boolean;
  snapshot: PretableHistorySnapshot;
  actions: {
    replay: (direction: "undo" | "redo") => boolean;
    clear: () => void;
  };
  messages: Required<PretableSurfaceMessages>;
}) {
  const { Button } = usePretableComponents();
  const { lastResult } = snapshot;
  return (
    <div
      data-pretable-history=""
      data-pretable-range-tools={rangeAction ? "" : undefined}
      style={
        rangeAction
          ? undefined
          : {
              display: "flex",
              alignItems: "center",
              gap: 4,
              flexWrap: "wrap",
            }
      }
    >
      {(["undo", "redo"] as const).map((direction) => {
        const enabled =
          direction === "undo" ? snapshot.canUndo : snapshot.canRedo;
        const next =
          direction === "undo" ? snapshot.nextUndo : snapshot.nextRedo;
        return (
          <Button
            key={direction}
            site={`history-${direction}`}
            aria-disabled={!enabled}
            style={enabled ? undefined : { opacity: 0.55, cursor: "default" }}
            onClick={() => {
              if (enabled) actions.replay(direction);
            }}
          >
            {rangeAction &&
              (direction === "undo" ? <UndoIcon /> : <RedoIcon />)}
            {messages.historyAction({ direction, next })}
          </Button>
        );
      })}
      {rangeAction}
      {!rangeRefusal &&
      lastResult?.status === "refused" &&
      lastResult.reason === "conflict" ? (
        <>
          <span>{messages.historyAnnouncement(lastResult)}</span>
          <Button site="history-clear" variant="link" onClick={actions.clear}>
            {messages.historyClearLabel()}
          </Button>
        </>
      ) : null}
    </div>
  );
}
