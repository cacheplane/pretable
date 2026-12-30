import {
  Fragment,
  createElement,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type RefObject,
  type KeyboardEvent,
} from "react";
import {
  scrollLeftToReveal,
  type ColumnPlan,
  type PlannedColumn,
} from "@pretable-internal/renderer-dom";
import { planBands, type Band, type useColumnGroups } from "./column-groups";
import { ChevronDownIcon } from "./icons";
import {
  getHeaderRowStyle,
  getPositionedCellStyle,
  inlinePosition,
} from "./styles";

export interface GroupNavigation {
  enter: (columnId: string) => boolean;
}

interface Props {
  logical?: boolean;
  model: ReturnType<typeof useColumnGroups>;
  columns: readonly PlannedColumn[];
  layout: ColumnPlan;
  viewport: RefObject<HTMLDivElement | null>;
  live: { columnId: string; width: number } | null;
  height: number;
  totalWidth: number;
  viewportWidth: number;
  pinnedLeft: number;
  pinnedRight: number;
  scrollLeft: number;
  navigation: RefObject<GroupNavigation | null>;
  headers: RefObject<Map<string, HTMLButtonElement>>;
}

export function ColumnGroupRows({
  logical = false,
  model,
  columns,
  layout,
  viewport,
  live,
  height,
  totalWidth,
  viewportWidth,
  pinnedLeft,
  pinnedRight,
  scrollLeft: requestedLeft,
  navigation,
  headers,
}: Props) {
  const { tree, collapsed, toggle } = model;
  // A fold or resize can shorten the track before the browser dispatches
  // its clamped scroll position. Never indent a label past the new edge.
  const scrollLeft = Math.max(
    0,
    Math.min(requestedLeft, totalWidth - viewportWidth),
  );
  const rows = useMemo(
    () => planBands(tree, columns, live),
    [tree, columns, live],
  );
  const nodes = useRef(new Map<Band, HTMLElement>());
  const origin = useRef<string | null>(null);
  // A group can change its first column, pin side or mounted fragment.
  // Keep its logical address while it owns DOM focus.
  const active = useRef<{
    group: string;
    level: number;
    id: string;
    layout: ColumnPlan;
  } | null>(null);
  const pending = useRef(false);
  function focus(band: Band, id: string) {
    const node = nodes.current.get(band);
    if (!node) return false;
    origin.current = id;
    if (active.current && active.current.group === band.group?.id)
      active.current.id = id;
    node.focus({ preventScroll: true });
    return true;
  }
  useImperativeHandle(
    navigation,
    () => ({
      enter(id) {
        const level = (tree.paths.get(id)?.length ?? 0) - 1;
        const band = rows[level]?.find((b) => b.ids.includes(id));
        return !!band && focus(band, id);
      },
    }),
    [rows, tree],
  );
  function reveal(id: string) {
    const el = viewport.current;
    if (!el) return;
    const left = scrollLeftToReveal({
      plan: layout,
      targetColumnId: id,
      scrollLeft: logical ? Math.abs(el.scrollLeft) : el.scrollLeft,
      viewportWidth,
    });
    if (left != null)
      el.scrollTo?.({
        left: logical && el.matches(":dir(rtl)") ? -left : left,
        behavior: "instant",
      });
  }

  useLayoutEffect(() => {
    const target = active.current;
    if (!target) return;
    const el = viewport.current;
    const current = el?.ownerDocument.activeElement;
    if (
      current &&
      current !== el?.ownerDocument.body &&
      (!el?.contains(current) ||
        !current.hasAttribute("data-pretable-column-group"))
    ) {
      active.current = null;
      return;
    }
    // The layout and the virtual window can publish on separate renders.
    // An old mounted node is not evidence its leaf survived the layout.
    const changed = target.layout !== layout;
    const exact = rows[target.level]?.find(
      (b) => b.group?.id === target.group && b.ids.includes(target.id),
    );
    if (changed && columns.some((c) => layout.columns[c.index]?.id !== c.id))
      return;
    if (exact) {
      if (pending.current || current !== nodes.current.get(exact))
        focus(exact, target.id);
      target.layout = layout;
      pending.current = false;
      return;
    }
    // Only reveal after layout changes or key gestures. Ordinary scrolling
    // must never pull a column back into view.
    if (!changed) return;
    const path = tree.paths.get(target.id);
    const available = new Set(layout.columns.map((c) => c.id));
    for (let level = target.level; level >= 0; level--) {
      const group = level === target.level ? target.group : path?.[level]?.id;
      if (!group) continue;
      const matches = (c: PlannedColumn) =>
        tree.paths.get(c.id)?.[level]?.id === group;
      const mounted = rows[level]?.find(
        (b) => b.group?.id === group && b.ids.some((id) => available.has(id)),
      );
      const visibleIds = new Set(mounted?.ids);
      const replacement =
        layout.columns.find((c) => visibleIds.has(c.id) && matches(c)) ??
        layout.columns.find((c) => c.id === target.id && matches(c)) ??
        layout.columns.find(matches);
      if (!replacement) continue;
      const id = replacement.id;
      active.current = { group, level, id, layout };
      reveal(id);
      const band = rows[level]?.find(
        (b) => b.group?.id === group && b.ids.includes(id),
      );
      if (band) focus(band, id);
      else pending.current = true;
      return;
    }
    active.current = null;
    el?.focus({ preventScroll: true });
  });

  function navigate(event: KeyboardEvent, level: number, band: Band) {
    event.stopPropagation();
    const id =
      origin.current !== null && band.ids.includes(origin.current)
        ? origin.current
        : band.id;
    const key = event.key;
    if (key === "Tab") {
      // Return to the roving stop before the browser performs sequential navigation.
      viewport.current
        ?.querySelector<HTMLElement>('[tabindex="0"]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (key === "Escape" || key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const next = rows[level + (key === "ArrowUp" ? -1 : 1)]?.find(
        (b) => b.group && b.ids.includes(id),
      );
      if (next && key !== "Escape") focus(next, id);
      else if (key !== "ArrowUp")
        headers.current.get(id)?.focus({ preventScroll: true });
    } else if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      // The next band can be beyond the overscan boundary. Walk the
      // drawn order only on a horizontal key, then reveal its nearest leaf.
      const step = key === "ArrowLeft" ? -1 : 1;
      let across = false;
      for (
        let i = band.index + step;
        i >= 0 && i < layout.columns.length;
        i += step
      ) {
        const column = layout.columns[i]!;
        const peer = tree.paths.get(column.id)?.[level];
        if (peer !== band.group || column.pinned !== band.pinned) across = true;
        if (!across || !peer) continue;
        reveal(column.id);
        const next = rows[level]!.find((b) => b.ids.includes(column.id));
        if (next) focus(next, column.id);
        else {
          active.current = { group: peer.id, level, id: column.id, layout };
          pending.current = true;
        }
        break;
      }
    }
  }
  return (
    <>
      {rows.map((bands, level) => (
        <div
          key={level}
          role="row"
          aria-rowindex={level + 1}
          data-pretable-column-group-row=""
          style={{
            ...getHeaderRowStyle(totalWidth, height),
            top: level * height,
            boxSizing: "border-box",
          }}
        >
          {bands.map((band) => {
            const group = band.group;
            const style = getPositionedCellStyle(
              band,
              band.width,
              viewportWidth,
            );
            const key = JSON.stringify([group?.id, band.pinned, band.index]);
            if (!group)
              return (
                <div
                  key={key}
                  aria-hidden="true"
                  data-pretable-column-group-gap=""
                  style={inlinePosition(style, logical)}
                />
              );
            const disclosure = !!group.collapsedColumns;
            const open = !collapsed.has(group.id);
            // Keep labels in the exposed portion of a wide band as the user scrolls.
            const inset = band.pinned
              ? 0
              : Math.max(0, scrollLeft + pinnedLeft - band.left);
            const end =
              band.pinned || !viewportWidth
                ? 0
                : Math.max(
                    0,
                    band.left +
                      band.width -
                      scrollLeft -
                      viewportWidth +
                      pinnedRight,
                  );
            const Tag = disclosure ? "button" : "div";
            return (
              <Tag
                key={key}
                role="columnheader"
                tabIndex={-1}
                type={disclosure ? "button" : undefined}
                ref={(node: HTMLElement | null) => {
                  if (node) nodes.current.set(band, node);
                  else nodes.current.delete(band);
                }}
                title={group.header}
                aria-label={group.header}
                aria-expanded={disclosure ? open : undefined}
                aria-colindex={band.index + 1}
                aria-colspan={band.ids.length}
                data-pretable-column-group={group.id}
                data-pretable-pinned={band.pinned}
                style={inlinePosition(style, logical)}
                onFocus={() => {
                  const id =
                    origin.current !== null && band.ids.includes(origin.current)
                      ? origin.current
                      : band.id;
                  active.current = { group: group.id, level, id, layout };
                  pending.current = false;
                }}
                onBlur={(event) => {
                  if (event.relatedTarget) {
                    active.current = null;
                    pending.current = false;
                  }
                }}
                onKeyDown={(event) => navigate(event, level, band)}
                onClick={
                  disclosure
                    ? () => {
                        if (!band.ids.includes(origin.current ?? ""))
                          origin.current = band.id;
                        focus(band, origin.current ?? band.id);
                        toggle(group.id);
                      }
                    : undefined
                }
              >
                <span
                  data-pretable-column-group-label=""
                  style={
                    logical
                      ? { marginInlineStart: inset, marginInlineEnd: end }
                      : { marginLeft: inset, marginRight: end }
                  }
                  data-pretable-narrow={
                    band.width - inset - end < 116 ? "" : undefined
                  }
                >
                  <span>{group.header}</span>
                  {disclosure ? (
                    <ChevronDownIcon
                      style={open ? undefined : { transform: "rotate(-90deg)" }}
                    />
                  ) : null}
                </span>
              </Tag>
            );
          })}
        </div>
      ))}
    </>
  );
}
