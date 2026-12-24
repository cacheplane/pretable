import { useLayoutEffect, useMemo, useState } from "react";
import type { PlannedColumn } from "@pretable-internal/renderer-dom";

/** A presentation band over existing column IDs. The grid's layout determines their visual order. @public */
export interface PretableColumnGroup<ColumnId extends string = string> {
  readonly id: string;
  readonly header: string;
  readonly children: readonly (ColumnId | PretableColumnGroup<ColumnId>)[];
  /** Enable disclosure. Keep these descendants visible while collapsed. */
  readonly collapsedColumns?: readonly ColumnId[];
}

const none: readonly string[] = [];

export function indexGroups(groups: readonly PretableColumnGroup[]) {
  const paths = new Map<string, readonly PretableColumnGroup[]>();
  const ids = new Set<string>();
  let depth = 0;
  function visit(
    group: PretableColumnGroup,
    parents: readonly PretableColumnGroup[],
  ) {
    if (
      !group.id ||
      !group.header.trim() ||
      ids.has(group.id) ||
      !group.children.length
    )
      throw new TypeError(
        "Column groups require unique IDs, labels and children: " + group.id,
      );
    ids.add(group.id);
    const path = [...parents, group];
    depth = Math.max(depth, path.length);
    for (const child of group.children) {
      if (typeof child !== "string") {
        visit(child, path);
        continue;
      }
      if (paths.has(child))
        throw new TypeError("Duplicate column in header groups: " + child);
      paths.set(child, path);
    }
    const keep = group.collapsedColumns;
    if (
      keep &&
      (!keep.length ||
        keep.some((id) => paths.get(id)?.[parents.length] !== group))
    )
      throw new TypeError(
        "collapsedColumns must name descendants of " + group.id,
      );
  }
  for (const group of groups) visit(group, []);
  return { paths, depth, groups };
}

type Layout = readonly {
  id: string;
  hidden?: boolean;
  hiddenByGroup?: boolean;
}[];

// Resolve children first. When the preferred leaf was hidden by the user
// or an inner fold, the first available descendant keeps disclosure reachable.
export function groupMask(
  groups: readonly PretableColumnGroup[],
  collapsed: ReadonlySet<string>,
  layout: Layout,
) {
  const available = new Set(
    layout.filter((c) => !c.hidden || c.hiddenByGroup).map((c) => c.id),
  );
  const mask = new Set<string>();
  function visit(group: PretableColumnGroup): string[] {
    const leaves = group.children.flatMap((child) =>
      typeof child === "string"
        ? available.has(child)
          ? [child]
          : []
        : visit(child),
    );
    if (!collapsed.has(group.id) || !group.collapsedColumns || !leaves.length)
      return leaves;
    const keep = new Set(group.collapsedColumns);
    if (!leaves.some((id) => keep.has(id))) keep.add(leaves[0]!);
    return leaves.filter((id) => {
      if (keep.has(id)) return true;
      mask.add(id);
      return false;
    });
  }
  for (const group of groups) visit(group);
  return mask;
}

export function useColumnGroups(
  groups: readonly PretableColumnGroup[] | undefined,
  controlled: readonly string[] | undefined,
  initial: readonly string[] | undefined,
  change: ((next: readonly string[]) => void) | undefined,
) {
  const tree = useMemo(() => indexGroups(groups ?? []), [groups]);
  const [local, setLocal] = useState(initial ?? none);
  const collapsed = useMemo(
    () => new Set(controlled ?? local),
    [controlled, local],
  );
  function toggle(id: string) {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    const result = Array.from(next);
    if (controlled === undefined) setLocal(result);
    change?.(result);
  }
  return { tree, collapsed, toggle };
}

export function useGroupMask(
  { tree, collapsed }: ReturnType<typeof useColumnGroups>,
  grid: {
    getState: () => { columnLayout: Layout };
    setColumnGroupMask: (ids: ReadonlySet<string>) => void;
  },
  layout: Layout,
) {
  useLayoutEffect(() => {
    if (!tree.depth && !layout.some((c) => c.hiddenByGroup)) return;
    // Read after declarative order/pin and schema reconciliation.
    grid.setColumnGroupMask(
      groupMask(tree.groups, collapsed, grid.getState().columnLayout),
    );
  }, [tree, collapsed, layout, grid]);
}

export interface Band extends PlannedColumn {
  group: PretableColumnGroup | undefined;
  ids: string[];
}

// Work on the virtual window, never the whole column roster on scroll.
export function planBands(
  tree: ReturnType<typeof indexGroups>,
  columns: readonly PlannedColumn[],
  live?: { columnId: string; width: number } | null,
) {
  return Array.from({ length: tree.depth }, (_, level) => {
    const bands: Band[] = [];
    for (const column of columns) {
      const group = tree.paths.get(column.id)?.[level];
      const prior = bands.at(-1);
      const width = live?.columnId === column.id ? live.width : column.width;
      if (
        prior &&
        prior.group === group &&
        prior.pinned === column.pinned &&
        prior.index + prior.ids.length === column.index
      ) {
        prior.ids.push(column.id);
        prior.width = column.left + width - prior.left;
        if (column.right !== undefined) prior.right = column.right;
      } else bands.push({ ...column, group, width, ids: [column.id] });
    }
    return bands;
  });
}
