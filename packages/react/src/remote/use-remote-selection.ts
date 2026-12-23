import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
  PretableRemoteViewBudget,
} from "@pretable/core";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  chargeSelection,
  loadedCounts,
  loadedLeaves,
  loadedRectangle,
  selectionKey,
  type Cell,
  type LeafId,
  type Rectangle,
  type Selected,
} from "./selection";

interface Options<Row extends object, Columns> {
  model: PretableRemoteModel<Row, Columns>;
  snapshot: PretableRemoteModelSnapshot<Row>;
  budget: PretableRemoteViewBudget | undefined;
  columnCount?: number;
  columnKey?: string;
}

interface Selection {
  ids: Selected;
  range: Rectangle | undefined;
  announcement: string;
}

const updated = "Cell range cleared because values were updated.";
const empty: Selection = { ids: new Map(), range: undefined, announcement: "" };

export function useRemoteSelection<Row extends object, Columns>({
  model,
  snapshot,
  budget,
  columnCount,
  columnKey,
}: Options<Row, Columns>) {
  const { generation, projectionRevision, acceptedGeneration, continuityId } =
    snapshot;
  const [state, setState] = useState(() => ({
    ...empty,
    continuityId,
    model,
    generation,
    acceptedGeneration,
    projectionRevision,
    columnKey,
    budget,
    revision: budget?.identityRevision,
  }));
  // The layout adapter temporarily withholds its frame during preparation.
  // Only the same owner may keep using its existing reservation.
  const active = budget ?? (state.model === model ? state.budget : undefined);
  const revision = active?.identityRevision;
  const generationChanged =
    state.generation !== generation ||
    state.acceptedGeneration !== acceptedGeneration;
  const continuous =
    generationChanged &&
    snapshot.status.state === "ready" &&
    continuityId !== undefined &&
    continuityId === state.continuityId;
  const replaced =
    state.model !== model ||
    (generationChanged && !continuous) ||
    state.continuityId !== continuityId ||
    state.budget !== active ||
    state.revision !== revision;
  let current = state;
  if (
    replaced ||
    generationChanged ||
    state.columnKey !== columnKey ||
    state.projectionRevision !== projectionRevision
  ) {
    let ids = replaced ? empty.ids : state.ids;
    if (
      state.model === model &&
      state.budget === active &&
      state.revision !== revision &&
      !generationChanged &&
      state.continuityId !== continuityId &&
      snapshot.status.state === "ready" &&
      state.ids.size
    ) {
      // A range denial keeps the same accepted result but invalidates all
      // derived identities. Reacquire only explicitly authorized residents.
      const retained = new Map<ReturnType<typeof selectionKey>, LeafId>();
      for (const id of loadedLeaves(snapshot)) {
        const key = selectionKey(id);
        if (state.ids.has(key)) retained.set(key, id);
      }
      ids = retained;
    }
    const removed = ids.size < state.ids.size;
    current = {
      continuityId,
      model,
      generation,
      acceptedGeneration,
      projectionRevision,
      columnKey,
      budget: active,
      revision,
      ids,
      range: undefined,
      announcement:
        removed || (replaced && state.range)
          ? ids.size
            ? "Unavailable selection cleared."
            : "Selection cleared."
          : state.range && continuous
            ? updated
            : state.range
              ? "Cell range cleared because the view changed."
              : generationChanged
                ? ""
                : state.announcement,
    };
    setState(current);
  }

  // Event handlers can run more than once before React renders a batch.
  const latest = useRef<typeof state | undefined>(undefined);
  useLayoutEffect(() => {
    return () => {
      latest.current = undefined;
      active?.setSelection(0, 0, 0);
    };
  }, [active]);
  useLayoutEffect(() => {
    // Commands already admitted their own changes. A range denial released
    // the prior reservation, so even retained IDs must fit again before paint.
    if (latest.current === current) return;
    if (
      active &&
      active.identityRevision === current.revision &&
      !chargeSelection(active, current.ids, current.range) &&
      (current.ids.size || current.range)
    ) {
      active.setSelection(0, 0, 0);
      const cleared = {
        ...current,
        ...empty,
        announcement: "Selection limit reached.",
      };
      latest.current = cleared;
      // Only a committed view can reserve the shared budget. Roll back a
      // rejection before paint. The latest identity guard stops another pass.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState(cleared);
      return;
    }
    latest.current = current;
  }, [active, current]);

  function update(
    operation: (previous: Selection) => Selection | undefined,
    clear = false,
  ) {
    const previous = latest.current;
    if (
      !previous ||
      !active ||
      previous.model !== model ||
      previous.budget !== active ||
      revision !== active.identityRevision ||
      snapshot !== model.getSnapshot() ||
      (!clear && snapshot.status.state !== "ready")
    )
      return false;
    const candidate = operation(previous);
    const accepted =
      !!candidate && chargeSelection(active, candidate.ids, candidate.range);
    const next = accepted
      ? { ...previous, ...candidate }
      : {
          ...previous,
          announcement: candidate
            ? "Selection limit reached."
            : "Range unavailable. Selected data is not loaded.",
        };
    latest.current = next;
    setState(next);
    return accepted;
  }

  // Share the toolbar's existing feed subscription. Presenting a range
  // reset must not require another slot from the model's listener budget.
  const onNotification = useCallback(() => {
    const previous = latest.current;
    if (previous?.announcement !== updated || previous.model !== model) return;
    const live = model.liveValues?.getSnapshot();
    if (live?.pending || live?.paused || live?.recovery) {
      const next = { ...previous, announcement: "" };
      latest.current = next;
      setState(next);
    }
  }, [model]);

  const { ids, range, announcement } = current;
  const counts = useMemo(() => loadedCounts(snapshot, ids), [snapshot, ids]);
  const selectedIds = useMemo(
    () => Object.freeze(Array.from(ids.values())),
    [ids],
  );
  return {
    ...counts,
    selectedIds,
    range,
    announcement,
    onNotification,
    isSelected: (id: LeafId) => ids.has(selectionKey(id)),
    toggle(id: LeafId) {
      update((previous) => {
        for (const loaded of loadedLeaves(snapshot)) {
          if (!Object.is(loaded, id)) continue;
          const ids = new Map(previous.ids);
          const key = selectionKey(id);
          if (!ids.delete(key)) ids.set(key, id);
          return { ids, range: previous.range, announcement: "" };
        }
      });
    },
    selectLoaded(checked: boolean) {
      update((previous) => {
        const ids = new Map(previous.ids);
        for (const id of loadedLeaves(snapshot)) {
          const key = selectionKey(id);
          if (checked) ids.set(key, id);
          else ids.delete(key);
        }
        return { ids, range: previous.range, announcement: "" };
      });
    },
    clear() {
      update(() => empty, true);
    },
    selectRange(anchor: Cell, target: Cell) {
      return update((previous) => {
        const range = loadedRectangle(snapshot, anchor, target, columnCount);
        if (range) return { ids: previous.ids, range, announcement: "" };
      });
    },
    clearRange() {
      update(
        (previous) => ({
          ids: previous.ids,
          range: undefined,
          announcement: "",
        }),
        true,
      );
    },
  };
}
