import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
} from "@pretable/core";
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type FocusEvent,
  type RefObject,
} from "react";

import type { Cell } from "./selection";

interface Options<Row extends object, Columns> {
  model: PretableRemoteModel<Row, Columns>;
  snapshot: PretableRemoteModelSnapshot<Row>;
  viewportRef: RefObject<HTMLElement | null>;
  reveal(index: number): void;
  columnCount: number;
  columnKey?: string;
  viewportHeight: number;
  identityRevision?: number;
  selectRange(anchor: Cell, target: Cell): boolean;
  clearRange(): void;
  toggle(id: string | number): void;
  selectAll(): void;
}

interface Target {
  owner: object;
  generation: number;
  continuityId?: number;
  token: string;
  revision?: number;
  columnKey?: string;
  identityRevision?: number;
  ancestors: readonly string[];
  ordinal?: number;
  node?: { kind: "group" | "leaf"; id: string | number };
  cell: Cell;
}

function afterProjection<Row extends object>(
  snapshot: PretableRemoteModelSnapshot<Row>,
  target: Target,
  allowAncestor = true,
) {
  // Search only resident records. A pending ordinal never follows a change in
  // projection, even if a different record now occupies the same display rank.
  let parent: number | undefined;
  let distance = Infinity;
  for (const { index, node } of snapshot.loadedEntries()) {
    if (node.kind === target.node?.kind && Object.is(node.id, target.node.id))
      return index;
    if (!allowAncestor || node.kind !== "group") continue;
    const depth = target.ancestors.indexOf(node.id);
    if (
      depth >= 0 &&
      depth < distance &&
      snapshot.getAncestorIds?.(index + 1)[0] !== node.id
    ) {
      distance = depth;
      parent = index;
    }
  }
  return parent;
}

export function useRemoteNavigation<Row extends object, Columns>({
  model,
  snapshot,
  viewportRef,
  reveal,
  columnCount,
  columnKey,
  viewportHeight,
  identityRevision,
  selectRange,
  clearRange,
  toggle,
  selectAll,
}: Options<Row, Columns>) {
  const [target, setTarget] = useState<Target>();
  const anchor = useRef<Cell | undefined>(undefined);
  const drag = useRef<Cell | undefined>(undefined);
  const lastCell = useRef<HTMLElement | undefined>(undefined);
  const token =
    snapshot.status.state === "ready"
      ? snapshot.status.session.resultToken
      : undefined;
  const current =
    target &&
    target.owner === model &&
    target.columnKey === columnKey &&
    token !== undefined &&
    ((target.generation === snapshot.generation && target.token === token) ||
      (target.continuityId !== undefined &&
        target.continuityId === snapshot.continuityId)) &&
    target.identityRevision === identityRevision &&
    target.cell.column < columnCount
      ? target
      : undefined;
  const active =
    current &&
    current.revision === snapshot.projectionRevision &&
    current.ancestors[0] === snapshot.getAncestorIds?.(current.cell.row)[0] &&
    current.ordinal === snapshot.getRowPosition?.(current.cell.row)?.ordinal
      ? current
      : undefined;
  const slot = active && snapshot.readSlot(active.cell.row);
  const focused = slot?.kind === "loaded" ? active?.cell : undefined;
  const announcement =
    !active || !slot || focused
      ? ""
      : slot.kind === "error"
        ? `Could not load row ${active.cell.row + 1}. Retry available.`
        : `Loading row ${active.cell.row + 1}.`;

  function cancel() {
    anchor.current = drag.current = lastCell.current = undefined;
    setTarget(undefined);
  }

  function locate(cell: Cell): Target | undefined {
    const next = snapshot.readSlot(cell.row);
    if (!next || token === undefined) return;
    return {
      owner: model,
      columnKey,
      cell,
      generation: snapshot.generation,
      continuityId: snapshot.continuityId,
      token,
      identityRevision,
      revision: snapshot.projectionRevision,
      ancestors: snapshot.getAncestorIds?.(cell.row) ?? [],
      ordinal: snapshot.getRowPosition?.(cell.row)?.ordinal,
      node:
        next.kind === "loaded"
          ? { kind: next.node.kind, id: next.node.id }
          : undefined,
    };
  }

  // Reconcile before committing so a reused display rank cannot receive
  // focus or supply a copy fallback for a different projection.
  if (target && !current) {
    // Range revocation invalidates identity state globally. Only re-acquire
    // the same cell if its exact record is still independently readable.
    const row =
      target.owner === model &&
      target.token === token &&
      target.generation === snapshot.generation &&
      target.columnKey === columnKey &&
      target.identityRevision !== identityRevision &&
      target.continuityId !== snapshot.continuityId &&
      target.node
        ? afterProjection(snapshot, target, false)
        : undefined;
    setTarget(
      row === undefined
        ? undefined
        : locate({ row, column: target.cell.column }),
    );
  } else if (current && (!active || !slot)) {
    const row = afterProjection(snapshot, current);
    setTarget(
      row === undefined
        ? undefined
        : locate({ row, column: current.cell.column }),
    );
  } else if (active && active.generation !== snapshot.generation) {
    // Rebind the verified target without issuing a reveal that would override
    // newer wheel or pointer input.
    setTarget(locate(active.cell));
  } else if (active && slot?.kind === "loaded" && !active.node) {
    setTarget({ ...active, node: { kind: slot.node.kind, id: slot.node.id } });
  }

  // The adapter owns viewport demand. A second demand here would cancel
  // in-flight work for the rest of the newly visible window.
  const position = active?.cell;
  useLayoutEffect(() => {
    if (position) reveal(position.row);
  }, [position, reveal]);
  useLayoutEffect(() => {
    anchor.current = drag.current = undefined;
  }, [
    model,
    snapshot.generation,
    snapshot.projectionRevision,
    columnKey,
    identityRevision,
  ]);

  function move(cell: Cell, extend: boolean) {
    if (snapshot !== model.getSnapshot()) return;
    if (extend) {
      anchor.current ??= focused ?? cell;
      selectRange(anchor.current, cell);
    } else {
      anchor.current = cell;
      clearRange();
    }
    viewportRef.current?.focus({ preventScroll: true });
    setTarget(locate(cell));
  }

  // Layout may publish separately from the model and temporarily unmount
  // real cells. Only recover a detached cell while the grid still owns focus.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!active || !viewport) {
      anchor.current = drag.current = lastCell.current = undefined;
      return;
    }
    const previous = lastCell.current;
    const doc = viewport.ownerDocument;
    if (
      doc.activeElement !== viewport &&
      doc.activeElement !== previous &&
      !(doc.activeElement === doc.body && previous && !previous.isConnected)
    )
      return;
    const cell =
      focused &&
      viewport.querySelector<HTMLElement>(
        `[data-pretable-remote-index="${focused.row}"] [data-pretable-remote-column="${focused.column}"]`,
      );
    lastCell.current = cell ?? undefined;
    const destination = cell ?? viewport;
    if (doc.activeElement === destination) return;
    destination.focus({ preventScroll: true });
    if (cell) {
      const bounds = viewport.getBoundingClientRect();
      const rect = cell.getBoundingClientRect();
      if (rect.left < bounds.left)
        viewport.scrollLeft += rect.left - bounds.left;
      else if (rect.right > bounds.right)
        viewport.scrollLeft += rect.right - bounds.right;
    }
  });

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (
      snapshot !== model.getSnapshot() ||
      event.defaultPrevented ||
      event.altKey ||
      token === undefined ||
      (event.target !== event.currentTarget &&
        event.target !== lastCell.current)
    )
      return;
    const { key, shiftKey } = event;
    const command = event.metaKey || event.ctrlKey;
    if (key === "Tab") {
      cancel();
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      clearRange();
      anchor.current = undefined;
      if (event.target === event.currentTarget) cancel();
      return;
    }
    if (command && key.toLowerCase() === "a") {
      event.preventDefault();
      selectAll();
      return;
    }
    if (!snapshot.displayCount) return;
    let { row, column } = active?.cell ?? { row: -1, column: 0 };
    const lastRow = snapshot.displayCount - 1;
    const lastColumn = columnCount - 1;
    const page = Math.max(
      1,
      Math.floor((event.currentTarget.clientHeight || viewportHeight) / 36),
    );
    if (slot?.kind === "loaded") {
      const { node } = slot;
      const activate = key === "Enter" || key === " " || key === "Space";
      if (node.kind === "group") {
        const expanded = snapshot.getAncestorIds?.(row + 1)[0] === node.id;
        if (
          activate ||
          (!column &&
            (expanded ? key === "ArrowLeft" : key === "ArrowRight") &&
            node.childCount)
        ) {
          event.preventDefault();
          if (node.childCount) model.setExpanded(node.id, !expanded);
          return;
        }
      } else if (activate) {
        event.preventDefault();
        toggle(node.id);
        return;
      }
    }
    switch (key) {
      case "ArrowDown":
        row = command ? lastRow : row + 1;
        break;
      case "ArrowUp":
        row = command ? 0 : row - 1;
        break;
      case "ArrowRight":
        column = command ? lastColumn : column + 1;
        break;
      case "ArrowLeft": {
        const parent = active?.ancestors[0];
        if (!column && parent) {
          for (const entry of snapshot.loadedEntries()) {
            if (entry.node.kind === "group" && entry.node.id === parent) {
              row = entry.index;
              break;
            }
          }
        } else column = command ? 0 : column - 1;
        break;
      }
      case "PageDown":
        row = row < 0 ? 0 : row + page;
        break;
      case "PageUp":
        row -= page;
        break;
      case "Home":
        column = 0;
        if (command) row = 0;
        break;
      case "End":
        column = lastColumn;
        if (command) row = lastRow;
        break;
      default:
        return;
    }
    event.preventDefault();
    move(
      {
        row: Math.max(0, Math.min(lastRow, row)),
        column: Math.max(0, Math.min(lastColumn, column)),
      },
      shiftKey,
    );
  }

  function onBlur(event: FocusEvent<HTMLElement>) {
    const next = event.relatedTarget;
    if (next === event.currentTarget || next === lastCell.current) return;
    cancel();
  }

  function cellProps(row: number, column: number) {
    const cell = { row, column };
    return {
      "data-pretable-remote-column": column,
      tabIndex: -1,
      onMouseDown(event: MouseEvent<HTMLElement>) {
        if (
          event.button !== 0 ||
          (event.target as Element).closest("button,input")
        )
          return;
        event.preventDefault();
        drag.current = event.shiftKey
          ? (anchor.current ?? focused ?? cell)
          : cell;
      },
      onMouseEnter(event: MouseEvent<HTMLElement>) {
        if (!(event.buttons & 1)) drag.current = undefined;
        if (!drag.current) return;
        anchor.current = drag.current;
        move(cell, true);
      },
      onClick(event: MouseEvent<HTMLElement>) {
        if (!(event.target as Element).closest("button,input"))
          move(cell, event.shiftKey);
      },
    };
  }
  return {
    focused,
    announcement,
    cellProps,
    viewportProps: {
      tabIndex: 0,
      onKeyDown,
      onBlur,
      onMouseUp() {
        drag.current = undefined;
      },
    },
  };
}
