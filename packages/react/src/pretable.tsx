import { type PretableRemoteProps } from "./remote/remote-surface";
import { createElement, type ReactElement } from "react";
import {
  type PretableRow,
  type PretableRowId,
  type PretableQueryFor,
  type PretableQuickFilter,
} from "@pretable/core";

import {
  type PretableSurfaceRowChange,
  type PretableSurfaceModelProps,
  type PretableRowsWriter,
  type PretableSurfaceRowsProps,
  type PretableSurfaceSharedProps,
  type PretableSurfaceQueryColumns,
  PretableSurface,
} from "./pretable-surface";
import type { PretableSurfaceColumnId } from "./surface-types";
import type { PretableColumn, PretableRowIdRequirement } from "./types";

/**
 * Props for the {@link Pretable} drop-in component.
 *
 * @public
 */
export type PretableProps<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> = PretableBaseProps<TRow, TRowId, TColumns> &
  PretableRowsWriter<TRow, TRowId, PretableSurfaceColumnId<TColumns>> &
  PretableRowIdRequirement<TRow, TRowId>;

/**
 * The always-present half of {@link PretableProps}. Split out only so the
 * conditional `getRowId` requirement can be intersected on top; callers should
 * name `PretableProps`.
 *
 * Every forwarded prop below indexes into `PretableSurfaceSharedProps`, the
 * plain interface — never into `PretableSurfaceProps`, the UNION of the
 * rows-owned and model-owned shapes. That distinction is load-bearing rather
 * than stylistic. Resolving one member of the union requires instantiating
 * both of its branches, and both are intersections carrying conditional types
 * over `TRow` and `TColumns`; doing that during contextual typing fixes
 * `TRowId` before the context-sensitive `getRowId` arrow is ever visited, so
 * `TRowId` fell back to its type-parameter default (`PretableRowId`) for
 * every row shape without a conventional `id`. `<PretableSurface>` in the
 * same position kept the exact id, which is what made the asymmetry a bug and
 * not a limit. `type-tests/react/row-identity.types.tsx` pins both.
 *
 * `onRowChange` is declared outright for the same reason: it lives on
 * `PretableSurfaceRowsProps`, one branch of that union, so indexing it would
 * reintroduce exactly what this avoids.
 *
 * @public
 */
export interface PretableBaseProps<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> {
  readonly remoteModel?: never;
  readonly remoteProvider?: never;
  readonly remoteQuery?: never;
  readonly remoteOptions?: never;
  ariaLabel: string;
  /**
   * Generic over the column tuple — mirroring `PretableSurface` — rather than
   * typed as `readonly PretableColumn<TRow>[]`. `readonly` alone (preserving
   * `as const`) is necessary but not sufficient: `createColumnHelper`'s
   * definitions have `header: ReactNode`, which is not assignable to
   * `PretableColumn`'s `header: string | undefined`, so the documented
   * `createColumnHelper` + `as const` idiom still failed to typecheck against
   * a fixed `PretableColumn<TRow>` element type. Binding `columns` to `TColumns`
   * (bounded only by `{ readonly id: string }[]`) lets the actual column tuple
   * type flow through unchanged, exactly as `<PretableSurface>` does — the
   * concise preset must not be stricter than the surface it wraps.
   */
  columns: TColumns;
  columnGroups?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["columnGroups"];
  collapsedColumnGroupIds?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["collapsedColumnGroupIds"];
  defaultCollapsedColumnGroupIds?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["defaultCollapsedColumnGroupIds"];
  onCollapsedColumnGroupIdsChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onCollapsedColumnGroupIdsChange"];
  /**
   * Stable row identity. Optional when `TRow` has a conventional
   * `id: string | number` — the engine reads `row.id` — and required by
   * {@link PretableRowIdRequirement} for every other row shape.
   */
  getRowId?: (row: TRow) => TRowId;
  locale?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["locale"];
  rows: readonly TRow[];
  rowSelectionColumn?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["rowSelectionColumn"];
  onRowActivate?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onRowActivate"];
  state?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["state"];
  onCheckedRowsChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onCheckedRowsChange"];
  onRowSelectionChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onRowSelectionChange"];
  tabBehavior?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["tabBehavior"];
  copyWithHeaders?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["copyWithHeaders"];
  onCopy?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["onCopy"];
  copyToClipboard?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["copyToClipboard"];
  messages?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["messages"];
  /** Replace a kit component everywhere it appears; see `PretableSurfaceSharedProps.components`. */
  components?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["components"];
  /** The tool panel rail at the grid's right edge. On by default — the
   *  default lives in the surface, so the preset only ever forwards; pass
   *  `false` to remove it or a config object to control the open section. */
  toolPanel?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["toolPanel"];
  onColumnWidthsChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onColumnWidthsChange"];
  onColumnOrderChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onColumnOrderChange"];
  onColumnPinnedChange?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onColumnPinnedChange"];
  onRowChange?: (
    change: PretableSurfaceRowChange<TRow, TRowId, TColumns>,
  ) => void | Promise<void>;
  /** Which operations the caller applies rather than the engine. Forwarded
   *  verbatim; every honesty rule lives behind `PretableSurface`. */
  processing?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["processing"];
  /** Server-supplied result metadata: dataset identity and matching total. */
  resultMeta?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["resultMeta"];
  /** Opt into a complete local pivot report and read-only inspection. */
  pivot?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["pivot"];
  excelExport?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["excelExport"];
  onGridReady?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["onGridReady"];
  quickFilter?: PretableQuickFilter<
    TRow,
    TRowId,
    PretableSurfaceColumnId<TColumns>
  >;
  find?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["find"];
  selectionStatistics?: PretableSurfaceSharedProps<
    TRow,
    TRowId,
    TColumns
  >["selectionStatistics"];
  summaries?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["summaries"];
  /** The data lifecycle phase driving the body-state blocks. */
  dataState?: PretableSurfaceSharedProps<TRow, TRowId, TColumns>["dataState"];
  /** Reports the query the engine now holds. `<Pretable>` never accepts
   *  `query`, so this is always the uncontrolled, observed shape. */
  onQueryChange?: (
    query: PretableQueryFor<PretableSurfaceQueryColumns<TRow>>,
  ) => void;
}

const VIEWPORT_HEIGHT = 320;
const BENCHMARK_VIEWPORT_STYLE = {
  contain: "none",
  containIntrinsicSize: "none",
  contentVisibility: "visible",
  overflowAnchor: "none",
  overscrollBehavior: "contain",
} as const;

/** Drop-in explicit local model with a shared history controller. @public */
export type PretableModelProps<
  Row extends PretableRow,
  Id extends PretableRowId,
  Columns extends readonly { readonly id: string }[],
> = Omit<
  Extract<
    PretableSurfaceModelProps<Row, Id, Columns>,
    { readonly history: object }
  >,
  "viewportHeight" | "viewportStyle"
>;

/** Read-only remote grid with preset viewport dimensions. @public */
export function Pretable<
  TRow extends object,
  const TColumns extends readonly { readonly id: string }[],
>(props: PretableRemoteProps<TRow, TColumns>): ReactElement;
/** @public */
export function Pretable<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>(
  props:
    | PretableModelProps<TRow, TRowId, TColumns>
    | (Omit<
        PretableSurfaceModelProps<TRow, TRowId, TColumns>,
        "viewportHeight" | "viewportStyle"
      > & {
        readonly batchEdit?: never;
        readonly rangeEdit?: never;
        readonly history?: never;
      } & (
          | { readonly quickFilter: true }
          | {
              readonly rowSelectionColumn: NonNullable<
                PretableSurfaceSharedProps<
                  TRow,
                  TRowId,
                  TColumns
                >["rowSelectionColumn"]
              > & {
                readonly groupSelection: import("./group-selection/use-checked-rows").PretableGroupSelection;
              };
            }
          | {
              readonly selectionStatistics: NonNullable<
                PretableSurfaceSharedProps<
                  TRow,
                  TRowId,
                  TColumns
                >["selectionStatistics"]
              >;
            }
          | {
              readonly find: PretableSurfaceSharedProps<
                TRow,
                TRowId,
                TColumns
              >["find"];
            }
        )),
): ReactElement;
/** Drop-in grid with application-owned rows. @public */
export function Pretable<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>(props: PretableProps<TRow, TRowId, TColumns>): ReactElement;
export function Pretable<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>(
  props:
    | PretableRemoteProps<TRow, TColumns>
    | PretableProps<TRow, TRowId, TColumns>
    | PretableModelProps<TRow, TRowId, TColumns>
    | (Omit<
        PretableSurfaceModelProps<TRow, TRowId, TColumns>,
        "viewportHeight" | "viewportStyle"
      > & {
        readonly batchEdit?: never;
        readonly rangeEdit?: never;
        readonly history?: never;
      }),
): ReactElement {
  const viewport = {
    viewportStyle: BENCHMARK_VIEWPORT_STYLE,
    viewportHeight: VIEWPORT_HEIGHT,
  };
  if (props.remoteModel !== undefined || props.remoteProvider !== undefined)
    return <PretableSurface {...props} {...viewport} />;
  if ("model" in props && props.model !== undefined)
    return <PretableSurface {...props} {...viewport} />;
  const surfaceProps: PretableSurfaceRowsProps<TRow, TRowId, TColumns> = {
    ...props,
    ...viewport,
  };
  return <PretableSurface {...surfaceProps} />;
}
