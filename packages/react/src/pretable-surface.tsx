import {
  RemoteSurface,
  type PretableRemoteSurfaceProps,
} from "./remote/remote-surface";
import {
  createElement,
  Fragment,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  memo,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useInsertionEffect,
} from "react";
import { createColumnHelper, GROUP_COLUMN_ID } from "@pretable/core";
import type {
  ExcelCommand,
  ExcelSlot,
  ExcelSurface,
  PretableExcelExport,
} from "./excel/bridge";
import type {
  ColumnIdOf,
  ColumnValueOf,
  ColumnFilter,
  PretableCellAddress,
  PretableCellRange,
  PretableExpansionDefault,
  PretableFocusState,
  PretableGroupColumnOptions,
  PretableHistoryController,
  PretableHistoryLabel,
  PretableHistorySnapshot,
  PretableHistoryLease,
  PretableModelHistoryController,
  PretableRow,
  PretableSelectionState,
  PretableSortEntry,
  PretableGroupId,
  PretableRowId,
  PretableRowModel,
  PretableRowModelSnapshot,
  PretableRowSelectionState,
  PretableDistinctValueQuery,
  PretableQueryFor,
  PretableQuickFilter,
  PretableProcessingOptions,
  PretableResultMeta,
  PretableVisibleRowRef,
  PretableViewportState,
  PretableEditStatus,
  PretableIndexedDatasetRowSpan,
  PretableIndexedFocusRef,
  PretableIndexedSelectionState,
} from "@pretable/core";
import {
  PretableComponentsProvider,
  useResolvedComponents,
  type PretableComponents,
} from "./components/context";
import type { PretablePivotOptions } from "./pivot/messages";
import { usePivotView } from "./pivot/use-pivot-view";
import { sameGrant, type PretableFind } from "./find/source";
import { useQuickFilter } from "./quick-filter/use-quick-filter";
import { overLimit, type Presentation } from "./quick-filter/source";
import { QuickFilterBar } from "./quick-filter/bar";
import { useFind } from "./find/use-find";
import { FindBar, FindText } from "./find/bar";
import { SelectionStatisticsStrip } from "./selection-statistics/strip";
import { SummaryRows } from "./summary-rows";
import { useSummary } from "./use-summary";
import type { PretableSummaries } from "./summary";
import type { PretableLocale } from "./locale";
import { readLocalRejectedWrites } from "./local-rejected-writes";
import type {
  PretableCellRenderInput,
  PretableColumn,
  PretableEditInput,
  PretableColumnValue,
  PretableEditorInput,
  PretableHeaderRenderInput,
  PretableRowIdRequirement,
  PretableRowChange as PretableTypedRowChange,
} from "./types";
import {
  ɵgetIndexedCellSelectionSummary as getIndexedCellSelectionSummary,
  ɵHEADER_FOCUS_REF as HEADER_FOCUS_REF,
  ɵindexedRangeContainsCell as indexedRangeContainsCell,
} from "@pretable/core";
import type {
  PretableFocusDirection,
  PretableIndexedFocusMovement,
  PretableMoveFocusOptions,
  ɵPretableIndexedSelectionWindow as PretableIndexedSelectionWindow,
} from "@pretable/core";
import {
  scrollLeftToReveal,
  scrollTopToReveal,
} from "@pretable-internal/renderer-dom";
import { planColumnLayout } from "@pretable-internal/renderer-dom";
import {
  groupMask,
  useColumnGroups,
  useGroupMask,
  type PretableColumnGroup,
} from "./column-groups";
import { ColumnGroupRows, type GroupNavigation } from "./column-group-rows";
import { resolveColumnAlign } from "./column-align";
import type { PretableRejectedWrites } from "./rejected-write";
import { defaultMessages, eligibilityLabels } from "./messages";
import { computeColumnDropTarget } from "./column-drag-geometry";
import { cellAddressFromElement } from "./marquee-drag";
import { forwardClipboardEvent } from "./forward-clipboard-event";
import { observeLateLayout } from "./late-layout";
import { measureRenderedRowHeight } from "./row-height";
import {
  mergeModelPresentationColumnsForTesting,
  type ModelSchemaColumn,
  type PretableModel,
  usePretable,
} from "./use-pretable";
import type {
  PretableSelectionFor,
  PretableSurfaceFocusState,
  PretableSurfaceColumnId,
  PretableSurfaceInteractionColumnId,
  PretableSurfaceState,
  PretableTelemetry,
} from "./surface-types";
import type {
  AutoWidthSetReader,
  PretableReactGrid,
  WindowSpacers,
  WindowState,
} from "./pretable-model";
import { useResolvedHeights, useResolvedPx } from "./density";
import {
  DEFAULT_ROW_HEIGHT,
  formatCellValue,
  getNextSortDirection,
  resolveCellValue,
} from "./rendering";
import {
  getBodyStateOverlayStyle,
  getDataStateWrapperStyle,
  getGroupPanelWrapperStyle,
  inlinePosition,
  getHeaderCellStyle,
  getHeaderOverlayAnchorStyle,
  getHeaderRowStyle,
  getPinnedCellStyle,
  getPinnedRightCellStyle,
  getPinnedRightEdge,
  getPositionedCellStyle,
  getRowStyle,
  getScrollContentStyle,
  getToolPanelGridAreaStyle,
  getToolPanelLayoutStyle,
  getSeamStyle,
  getViewportStyle,
} from "./styles";
import { ColumnsSection, ToolPanel } from "./tool-panel";
import { PANE_MIN_WIDTH_PX, clampPaneWidth } from "./tool-panel/pane-resize";
import { FiltersSection } from "./tool-panel/filters";
import type { FilterRowColumn } from "./tool-panel/filters";
import { GroupingSection } from "./tool-panel/grouping";
import type { GroupingSectionColumn } from "./tool-panel/grouping";
import type {
  PretableToolPanelSection,
  PretableToolPanelSectionId,
  ToolPanelSectionDescriptor,
  ToolPanelSectionId,
} from "./tool-panel";
import { findParentGroupRow } from "./group-model";
import {
  createCheckStore,
  useCheckedRows,
  validateGroupSelection,
  type PretableGroupSelection,
  type PretableCheckedRows,
  type PretableCheckedRowsChange,
} from "./group-selection/use-checked-rows";
import {
  CheckControls,
  MatchingCheckbox,
  CheckReason,
} from "./group-selection/controls";
import { groupLabel } from "./group-model";
import { GroupRow } from "./group-row";
import { GroupPanel } from "./group-panel/GroupPanel";
import { hitTestGroupPanel } from "./group-panel/group-panel-hit-test";
import {
  insertGroupLevel,
  removeGroupLevel,
} from "./group-panel/group-panel-model";

const EMPTY_SUMMARY_ELIGIBILITY = {
  summaryAggregateIds: new Set<string>(),
  summaryEligibleColumns: [] as readonly never[],
};

export { ROW_SELECT_COLUMN_ID } from "./constants";
import {
  GROUP_PANEL_HEIGHT,
  isSyntheticColumnId,
  ROW_SELECT_COLUMN_ID,
} from "./constants";
import {
  type CellEditControllerOptions,
  useCellEditController,
} from "./use-cell-edit-controller";
import { CellEditor } from "./cell-editor";
import { BooleanCellControl } from "./editors/BooleanCellControl";
import { toBooleanCell } from "./editors/boolean-utils";
import { ColumnMenu } from "./column-menu/ColumnMenu";
import { MenuButton } from "./column-menu/MenuButton";
import { FilterMenu, FunnelButton } from "./filter-menu";
import { resolveColumnOptions } from "./filter-menu/filter-operators";
import { OverlayPortal } from "./overlay/OverlayPortal";
import { menuPopoverStyle, popoverStyle } from "./overlay/popover-position";
import { canPlaceAnchor, useHeaderPopover } from "./overlay/useHeaderPopover";
import { useHydrated } from "./use-hydrated";
import {
  type CopyPayload,
  type SerializeRangesArgs,
  serializeRangesWithValueFormatters,
} from "./copy";
import {
  type PretableCsvFile,
  type PretableCsvOmission,
  type PretableCsvOptions,
  type PretableExportScope,
  type SerializeCsvArgs,
  serializeCsvWithValueFormatters,
} from "./csv";
import { defaultSaveFile } from "./save-file";

/**
 * The synthetic group column's `value` accessor, hoisted so its IDENTITY is
 * stable across renders. `resolveEffectiveColumns` re-runs on every commit —
 * the engine's `snapshot.query` getter mints a fresh defensive copy per read
 * (deliberately: a poisoned Date operand must not leak back in), so the memo
 * feeding it can never hold — and the row-layout controller's `setColumns`
 * compares column `value` accessors by identity. An inline `() => ""` here
 * made every GROUPED STREAMING commit fail that comparison on the synthetic
 * group column alone and pay a synchronous full-set height-index pass
 * (`clearEstimates`; a full cooperative re-ingest before #522) — ~40% of a
 * traced S5 `group-updates` streaming window's second half, for columns that
 * never changed. Pinned by `grouped-streaming-layout-cost.test.tsx`.
 *
 * The synthetic row-select column shares this constant for the same reason:
 * its `value` was the only per-call-minted field in `setColumns`'s
 * field-scoped comparison, so any streaming grid with `rowSelectionColumn`
 * paid the identical per-commit columns reset. Pinned by
 * `row-select-streaming-layout-cost.test.tsx`.
 */
const SYNTHETIC_EMPTY_VALUE = (): string => "";

type GroupingFocusIntent = {
  target: "chip" | "header";
  columnId: string;
};

type PendingGroupingFocusRequest = {
  intent: GroupingFocusIntent;
  expectedRowGroups: readonly string[];
};

function groupingListsEqual(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((columnId, index) => columnId === right[index])
  );
}

function sameRowIdList<TRowId extends PretableRowId>(
  left: readonly TRowId[] | undefined,
  right: readonly TRowId[] | undefined,
): boolean {
  if (left === right) return true;
  const leftIds = left ?? [];
  const rightIds = right ?? [];
  return (
    leftIds.length === rightIds.length &&
    // SameValueZero, so a NaN row id compares equal to itself the way it does
    // everywhere else the engine matches row ids.
    leftIds.every((rowId, index) => {
      const other = rightIds[index];
      return rowId === other || (rowId !== rowId && other !== other);
    })
  );
}

/**
 * Has the caller's `state.rowSelection` changed since the surface last wrote
 * it? Compares the REQUEST, not the resulting engine slice: two requests can
 * describe the same ticked rows through different (and differently priced)
 * programs — `{ kind: "all" }` and an explicit list of every id both tick
 * everything, and only one of them stays symbolic as rows arrive.
 *
 * Order-sensitive on purpose. Re-ordering the same ids re-applies, which the
 * engine then absorbs as a no-op; sorting both sides to avoid that would cost
 * more than the write it saves.
 */
function sameRowSelectionRequest<TRowId extends PretableRowId>(
  left: PretableRowSelectionState<TRowId>,
  right: PretableRowSelectionState<TRowId>,
): boolean {
  if (left === right) return true;
  if (left.kind !== right.kind) return false;
  if (!sameRowIdList(left.excludedRowIds, right.excludedRowIds)) return false;
  if (left.kind !== "explicit" || right.kind !== "explicit") return true;
  const leftRanges = left.ranges ?? [];
  const rightRanges = right.ranges ?? [];
  return (
    sameRowIdList(left.rowIds, right.rowIds) &&
    leftRanges.length === rightRanges.length &&
    leftRanges.every((range, index) => {
      const other = rightRanges[index];
      return (
        other !== undefined &&
        sameRowIdList(
          [range.startRowId, range.endRowId],
          [other.startRowId, other.endRowId],
        )
      );
    })
  );
}

/**
 * The public, flat cell-range shape (`startRowId`/`endRowId`/…) from the
 * engine's nested one.
 *
 * `datasetRowSpan` rides along. Without it the public shape has no field for
 * a range's dataset positions at all, so every controlled `state.selection`
 * round-trip would drop them by construction — and while the rows are
 * evicted those positions are the only thing that still says how many rows
 * the selection covers. See `PretableIndexedDatasetRowSpan`.
 */
function flattenIndexedRange(range: {
  readonly start: { readonly rowId: PretableRowId; readonly columnId: string };
  readonly end: { readonly rowId: PretableRowId; readonly columnId: string };
  readonly datasetRowSpan?: PretableIndexedDatasetRowSpan;
}) {
  return {
    startRowId: range.start.rowId,
    endRowId: range.end.rowId,
    startColumnId: range.start.columnId,
    endColumnId: range.end.columnId,
    ...(range.datasetRowSpan === undefined
      ? {}
      : { datasetRowSpan: range.datasetRowSpan }),
  };
}

/**
 * The engine's nested cell-range shape from the public flat one — the exact
 * inverse of {@link flattenIndexedRange}, including the span.
 */
function inflateIndexedRange(range: {
  readonly startRowId: PretableRowId;
  readonly endRowId: PretableRowId;
  readonly startColumnId: string;
  readonly endColumnId: string;
  readonly datasetRowSpan?: PretableIndexedDatasetRowSpan;
}) {
  return {
    start: { rowId: range.startRowId, columnId: range.startColumnId },
    end: { rowId: range.endRowId, columnId: range.endColumnId },
    ...(range.datasetRowSpan === undefined
      ? {}
      : { datasetRowSpan: range.datasetRowSpan }),
  };
}

/** The public flat shape or the engine's nested one, as a range's dataset span. */
type RangeWithSpan = {
  readonly start: { readonly rowId: PretableRowId; readonly columnId: string };
  readonly end: { readonly rowId: PretableRowId; readonly columnId: string };
  readonly datasetRowSpan?: PretableIndexedDatasetRowSpan;
};

/**
 * `@pretable-internal/grid-core` resolves `PretableRowModelSnapshot` through
 * `@pretable-internal/row-model`'s own declarations; everything on the react
 * side resolves the identical shape through the copy `@pretable/core` bundles.
 * The two are structurally the same and nominally distinct — the `groupId`
 * brand differs — so the snapshot crosses that boundary through a cast, the
 * same adaptation `usePretableModelInternal` already makes to hand its row
 * model to `createGridUiCore`.
 *
 * Confined to these two wrappers so no call site repeats it, and so the casts
 * stay on the two arguments that carry that brand — the snapshot and the row
 * ref. Ranges, column ids and the window all cross as themselves and stay
 * checked.
 */
function rangeContainsCell<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns,
>(
  range: RangeWithSpan,
  ref: PretableVisibleRowRef<TRowId>,
  columnId: string,
  snapshot: PretableRowModelSnapshot<TRow, TRowId, TColumns>,
  columns: readonly string[],
  loadedWindow: PretableIndexedSelectionWindow | null,
): boolean {
  return indexedRangeContainsCell(
    range,
    ref as never,
    columnId,
    snapshot as never,
    columns,
    loadedWindow,
  );
}

/** See {@link rangeContainsCell} for why the snapshot is cast. */
function cellSelectionRowCount<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns,
>(
  ranges: readonly RangeWithSpan[],
  snapshot: PretableRowModelSnapshot<TRow, TRowId, TColumns>,
  loadedWindow: PretableIndexedSelectionWindow | null,
): number {
  return getIndexedCellSelectionSummary(
    // Only `ranges` is read. The checkbox program is a separate slice with a
    // separate summary (`getSelectionSummary`), and the call sites that
    // announce it read it from there.
    {
      rows: { kind: "explicit", rowIds: new Set<PretableRowId>() },
      ranges,
      anchor: null,
    },
    snapshot as never,
    loadedWindow,
  ).rowCount;
}

function projectIndexedSelection(
  selection: PretableIndexedSelectionState<PretableRowId, string>,
): PretableSelectionState {
  return {
    ranges: selection.ranges.map(
      flattenIndexedRange,
    ) as unknown as PretableCellRange[],
    anchor:
      selection.anchor === null
        ? null
        : (selection.anchor as unknown as PretableCellAddress),
  };
}
import {
  mapPasteToTargets,
  type PastedCell,
  type PastePayload,
  parseTsv,
  type RejectedPasteCell,
} from "./paste";
import { useCompositionGuard } from "./editors/editor-keyboard";
import { parseDraftForType } from "./editors/type-parsing";
import { waitForLease } from "./history/wait";
import {
  assertRangeEdit,
  type PretableRangeEdit,
  type RangeEditRequest,
} from "./range-edit";
import { useFillHandle } from "./range-edit/use-fill-handle";
import type {
  PretableBatchEdit,
  PretableBatchEditHandle,
  PretableBatchEditLabel,
} from "./batch-edit/types";
import {
  batchInteractions,
  formatBatchValue,
  useBatchEdit,
  useBatchBinding,
  type BatchController,
} from "./batch-edit/use-batch-edit";
import { BatchLayout } from "./batch-edit/batch-layout";
import type { BatchRequest } from "./batch-edit/session";
import { useRangeEdit } from "./range-edit/use-range-edit";
import { RangeEditAction } from "./range-edit/range-edit-action";
import { HistoryControls } from "./history/history-controls";
import { useHistory, historyShortcut } from "./history/use-history";
import { pasteWithHistory } from "./history/paste";
import { stageCell, vetoChange } from "./history/patch";
import { deriveRowChange } from "./row-change";
import {
  ColumnsIcon,
  FiltersIcon,
  GroupingIcon,
  SortAscIcon,
  SortDescIcon,
} from "./icons";
import {
  createValueFormatterCache,
  formatDataCellValue,
  formatWithNative,
  type ValueFormatterRegistry,
} from "./value-formatting";
import {
  resolveAriaRowCount,
  resolveDataScope,
  warnOnEngineSortOverPartialWindow,
  warnOnMissingDatasetKeyForWindow,
} from "./data-scope";
import {
  resolveBodyStateKind,
  type PretableBodyStateKind,
  type PretableDataState,
} from "./data-state";
import {
  asSurfaceNodes,
  columnHasFilter,
  topLevelColumnFilter,
  withTopLevelColumnFilter,
  type SurfaceFilterNode,
} from "./filter-tree";

/** Local interaction facade used while the surface maps UI commands onto the
 * indexed grid and row model. Row data, queries, grouping, and expansion
 * remain model-owned. */
interface SurfaceFacade<TRow extends PretableRow> {
  readonly options: { readonly columns: readonly PretableColumn<TRow>[] };
  getSnapshot(): {
    readonly viewport: PretableViewportState;
    readonly sort: readonly PretableSortEntry[];
    // The query's filter TREE, verbatim — leaves and groups, nested. Not a
    // per-column record: a group carries no `columnId`, so a record would
    // collapse every group in the query onto the single key `undefined`.
    // Chrome that wants a per-column answer asks `columnHasFilter` /
    // `topLevelColumnFilter` (see `./filter-tree`).
    readonly filters: readonly SurfaceFilterNode[];
    readonly selection: PretableSelectionState;
    readonly focus: PretableFocusState & {
      readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
    };
    readonly editing: {
      readonly rowId: PretableRowId;
      readonly columnId: string;
      readonly draft: unknown;
      // NOT `string`. Every consumer of this field compares it against a
      // literal, and a `string` makes every one of those comparisons
      // unchecked — a renamed phase or a typo'd literal would compile and
      // silently change behavior. Widened only in `columnId`, where the
      // schema/drawn vocabularies genuinely differ; the status vocabulary is
      // the engine's, verbatim.
      readonly status: PretableEditStatus;
      readonly error?: string;
    } | null;
    readonly rowGroups: readonly string[];
    readonly totalRowCount: number;
  };
  getColumns(): readonly PretableColumn<TRow>[];
  setViewport(viewport: PretableViewportState): void;
  setFocus(addr: PretableCellAddress | null): void;
  setFocusRef(
    ref: PretableIndexedFocusRef<PretableRowId>,
    columnId: string,
  ): void;
  moveFocus(
    direction: PretableFocusDirection,
    options?: PretableMoveFocusOptions,
  ): void;
  setSelection(selection: PretableSelectionState): void;
  addRange(range: PretableCellRange): void;
  extendRangeFromAnchor(addr: PretableCellAddress): void;
  clearSelection(): void;
  toggleRowSelection(rowId: PretableRowId): void;
  setSelectAllVisible(checked: boolean): void;
  selectAll(): void;
  setSort(columnId: string, direction: "asc" | "desc" | null): void;
  replaceSort(sort: readonly PretableSortEntry[]): void;
  setColumnFilter(columnId: string, filter: ColumnFilter | null): void;
  setRowGroups(columnIds: readonly string[]): void;
  // Group ids are the row model's branded ids, not free strings: they are
  // minted by the model and only ever read back off a group row's ref. Keeping
  // the brand here is what lets the calls through to `rowModel` typecheck.
  setGroupExpanded(groupId: PretableGroupId, expanded: boolean): void;
  toggleGroup(groupId: PretableGroupId): void;
  setColumnWidth(columnId: string, width: number): void;
  setColumnPinned(columnId: string, pinned: "left" | "right" | null): void;
  moveColumn(columnId: string, toIndex: number): void;
  beginEdit(
    addr: PretableCellAddress,
    edit?: {
      draft?: unknown;
      status?: "checking" | "editing";
      seededFromTyping?: boolean;
    },
  ): void;
  setEditDraft(value: unknown): void;
  markEditing(): void;
  markEditValidating(): void;
  markEditSaving(): void;
  markEditInvalid(message: string): void;
  markEditError(message: string): void;
  commitEditSucceeded(): void;
  cancelEdit(): void;
  setColumnAutoWidth(columnId: string, auto: boolean): void;
}

async function defaultCopyToClipboard(
  payload: CopyPayload,
  current?: () => boolean,
): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  if (
    payload.html &&
    typeof globalThis.ClipboardItem !== "undefined" &&
    typeof navigator.clipboard.write === "function"
  ) {
    try {
      await navigator.clipboard.write([
        new globalThis.ClipboardItem({
          "text/plain": new Blob([payload.text], { type: "text/plain" }),
          "text/html": new Blob([payload.html], { type: "text/html" }),
        }),
      ]);
      return;
    } catch {
      // Feature detection only proves ClipboardItem and write() exist, not
      // that the write succeeds — a polyfilled ClipboardItem, a restricted
      // embedding context, or an extension page can all reject here. Landing
      // the TSV alone beats leaving the clipboard empty, so fall through
      // rather than surfacing a failure the single-flavor path would not have
      // had. If writeText rejects too, that rejection is the real one.
    }
  }
  // A failed rich write can settle after the checked rows were revoked.
  if (current && !current()) return;
  await navigator.clipboard.writeText(payload.text);
}

/**
 * Configuration for the synthetic row-select column rendered by {@link PretableSurface} when `rowSelectionColumn` is enabled.
 *
 * @public
 */
export interface RowSelectionColumnConfig {
  enabled: true;
  /** Check matching records, including those behind closed headings. */
  groupSelection?: PretableGroupSelection;
  position?: "left";
  pinned?: boolean;
  headerCheckbox?: boolean;
  width?: number;
}

/**
 * Localizable user-facing strings rendered by {@link PretableSurface}. Pass to override the English defaults.
 *
 * @public
 */
export interface PretableSurfaceMessages {
  /** Matching checks, status, action feedback and output guidance. */
  groupSelectionLabel?: (args: {
    part:
      | "group"
      | "leaf"
      | "all"
      | "clear"
      | "count"
      | "description"
      | "status"
      | "progress"
      | "busy"
      | "cancel"
      | "cancelled"
      | "limit"
      | "empty"
      | "omitted"
      | "settled"
      | "none";
    name?: string;
    /** Displayed span or explicit replacement feedback, distinct from matching-all. */
    action?: "add" | "replace";
    checked?: number;
    eligible?: number;
    total?: number;
    matching?: number;
    collapsed?: number;
    remove?: boolean;
  }) => string;
  /** Labels for optional eligibility checks. Return defaultLabel to keep the built-in wording. */
  eligibilityLabel?: (args: {
    part:
      | "reason"
      | "unavailable"
      | "count"
      | "description"
      | "status"
      | "all"
      | "group"
      | "none"
      | "settled"
      | "removed"
      | "error"
      | "retry";
    defaultLabel: string;
    name?: string;
    checked?: number;
    matching?: number;
    collapsed?: number;
    eligible?: number;
    total?: number;
    unavailable?: number;
    removed?: number;
    remove?: boolean;
  }) => string;
  /** Range review controls, explanations and feedback. IDs only accompany authorized targets. */
  rangeEditLabel?: (args: {
    /** The built-in text for this part, so callers can override just one label. */
    defaultLabel?: string;
    part:
      | "action"
      | "unavailable"
      | "targets"
      | "mixed"
      | "true"
      | "false"
      | "cancel"
      | "apply"
      | "close"
      | "checking"
      | "hint"
      | "invalid"
      | "locked"
      | "stale"
      | "limit"
      | "changed"
      | "unchanged";
    column?: string;
    count?: number;
    /** Only supplied for the hint after a deliberate change. */
    draft?: string | boolean;
    firstId?: PretableRowId;
    lastId?: PretableRowId;
    rowId?: PretableRowId;
  }) => string;
  /** Fill Down controls and feedback. Override "row" only with authorized labels. */
  fillDownLabel?: (args: {
    defaultLabel?: string;
    part:
      | "action"
      | "unavailable"
      | "busy"
      | "source"
      | "sourceValue"
      | "row"
      | "summary"
      | "destinations"
      | "to"
      | "empty"
      | "matches"
      | "unchanged"
      | "confirm"
      | "checking"
      | "blank"
      | "invalid"
      | "locked"
      | "limit"
      | "stale"
      | "conflict"
      | "reviewAgain"
      | "filled"
      | "handleHint"
      | "handleDescription"
      | "handleCount"
      | "handleLimit"
      | "handleWholeTable"
      | "handleInvalid"
      | "handleCancelled"
      | "handleDeclined";
    column?: string;
    /** Changed cells for summary, confirm and filled. Destination count otherwise. */
    count?: number;
    matched?: number;
    /** Only provided for "row", together with its one-based visible data ordinal. */
    rowId?: PretableRowId;
    ordinal?: number;
    /** Localized row label for a lock explanation or an offscreen source. */
    row?: string;
  }) => string;
  /** Labels and announcements for the opt-in local batch editor. */
  batchEditLabel?: (args: PretableBatchEditLabel) => string;
  /** Name of the history action, including its next gesture when available. */
  historyAction?: (args: {
    direction: "undo" | "redo";
    next?: PretableHistoryLabel;
  }) => string;
  /** A value-free result for the polite region and visible conflict message. */
  historyAnnouncement?: (
    result: NonNullable<PretableHistorySnapshot["lastResult"]>,
  ) => string;
  /** Button for explicitly discarding both stacks after a conflict. */
  historyClearLabel?: () => string;
  /** Persistent local filter controls. */
  quickFilterLabel?: (input: {
    part:
      | "label"
      | "field"
      | "placeholder"
      | "clear"
      | "retry"
      | "columns"
      | "pivot-disabled"
      | "find-disabled";
    table: string;
  }) => string;
  quickFilterState?: (input: {
    state:
      | "pending"
      | "previous"
      | "error"
      | "rejected"
      | "no-columns"
      | "limit"
      | "empty"
      | "no-rows"
      | "applied"
      | "unfiltered";
  }) => string;
  quickFilterCount?: (input: {
    count: number;
    total: number;
    formattedCount: string;
    formattedTotal: string;
  }) => string;
  /** Find controls, the search landmark and its field. */
  findLabel?: (input: {
    part:
      | "open"
      | "region"
      | "placeholder"
      | "clear"
      | "previous"
      | "next"
      | "close";
    table: string;
  }) => string;
  findState?: (input: {
    state: "searching" | "no-columns" | "unavailable" | "empty";
  }) => string;
  /** A null total indicates that more cells are being checked. */
  findPosition?: (input: {
    ordinal: number;
    total: number | null;
    formattedOrdinal: string;
    formattedTotal: string | null;
  }) => string;
  findAnnouncement?: (input: {
    position: string;
    row: number;
    formattedRow: string;
    column: string;
    wrapped: "start" | "end" | null;
  }) => string;
  /** Names of the statistics region, overflow area and visible labels. */
  selectionStatisticsLabel?: (input: {
    part:
      "region" | "metrics" | "selection" | "sum" | "average" | "min" | "max";
  }) => string;
  /** Format and pluralize an entire count, including the localized number. */
  selectionStatisticsCount?: (input: {
    unit: "cells" | "numbers";
    count: number;
    formatted: string;
  }) => string;
  selectionStatisticsState?: (input: {
    state:
      | "idle"
      | "pending"
      | "unavailable"
      | "multiple-columns"
      | "no-numbers"
      | "overflow";
  }) => string;
  /** One spoken sentence assembled from localized, formatted text. */
  selectionStatisticsAnnouncement?: (input: {
    selection: string;
    cells?: string;
    numbers?: string;
    reason?: string;
    metrics?: readonly { label: string; value: string }[];
  }) => string;
  summaryCaption?: (input: {
    scope: "filtered" | "all";
    loaded: boolean;
  }) => string;
  summaryServerLabel?: () => string;
  summaryLoadedLabel?: () => string;
  summaryPartialLabel?: () => string;
  summaryStaleLabel?: (input: { label: string }) => string;
  summaryStateMessage?: (input: {
    state: "loading" | "unavailable" | "error";
    message?: string;
  }) => string;
  summaryMissingValue?: () => string;
  selectAllLabel?: (args: { scope: "all" | "loaded" }) => string;
  selectAllAnnouncement?: (args: {
    rowCount: number;
    columnCount: number;
    isAll: boolean;
    scope: "all" | "loaded";
    loadedCount: number;
    total?: number;
  }) => string;
  copyAnnouncement?: (args: {
    rowCount: number;
    columnCount: number;
    scope: "all" | "loaded";
  }) => string;
  copyFailedAnnouncement?: () => string;
  /**
   * Announced once a CSV export has been delivered — i.e. after `saveFile`
   * resolves, never before it, because the consumer may own the delivery.
   *
   * **An override MUST say something when `complete` is false.** A partial file
   * is the failure mode {@link serializeCsv} exists to refuse silently
   * committing, and a download is otherwise indistinguishable from a whole one
   * — the row count looks plausible either way, and a screen-reader user never
   * sees the `-PARTIAL` filename the browser writes to disk.
   *
   * `omissions` is {@link PretableCsvFile.omissions} verbatim, so a localizer
   * can name the reason rather than only report that there was one; `complete`
   * is `omissions.length === 0`, derived and passed for ergonomics exactly as
   * {@link PretableCsvFile.complete} is.
   *
   * `columnCount` is the columns the export ASKED for, after the row-select
   * column is dropped and any `columnIds` subset is applied. That is the count
   * actually written in every case but one: an {@link
   * PretableSurfaceSharedProps.onExport} that returns a hand-built file can
   * disagree, because `PretableCsvFile` carries no column count to read back.
   * `rowCount`, `scope`, `complete` and `omissions` all come from the file
   * itself and are exact.
   */
  exportAnnouncement?: (args: {
    rowCount: number;
    columnCount: number;
    scope: "all" | "loaded";
    complete: boolean;
    omissions: readonly PretableCsvOmission[];
  }) => string;
  /**
   * Announced when the file never reached the user — `saveFile` threw or
   * rejected. Separate from {@link PretableSurfaceMessages.exportAnnouncement}
   * for the same reason `copyFailedAnnouncement` is separate from
   * `copyAnnouncement`: nothing was delivered, so there are no counts to report.
   */
  exportFailedAnnouncement?: () => string;
  /**
   * Announced once a paste has been applied — i.e. after `onPaste` resolves,
   * never before it, because the consumer owns the write.
   *
   * One function rather than one per outcome: a clean paste, a partial paste
   * and a wholly rejected paste are the same sentence at different counts, and
   * clipping is orthogonal to all three (any of them can also have been
   * trimmed). Splitting them would force an overriding localizer to repeat the
   * same pluralization across the cross-product of cases.
   *
   * `cellCount` is cells actually written, `rejectedCount` cells refused by
   * `editable`/`validate`. `cellCount === 0` with a non-zero `rejectedCount` is
   * the case worth wording distinctly: to a screen-reader user it is otherwise
   * indistinguishable from nothing having happened. `clipped` is
   * `PastePayload.clipped` verbatim — rows/columns of the target area that fell
   * off the end of the grid.
   *
   * Per-cell `rejected[].message` text is deliberately not passed: a live
   * region is the wrong place for a list. Render those from `onPaste`.
   */
  pasteAnnouncement?: (args: {
    cellCount: number;
    rejectedCount: number;
    clipped: { rows: number; columns: number };
  }) => string;
  /**
   * Announced when the paste never completed — the gate threw, or `onPaste`
   * itself threw or rejected. Separate from {@link
   * PretableSurfaceMessages.pasteAnnouncement} for the same reason
   * `copyFailedAnnouncement` is separate from `copyAnnouncement`: nothing was
   * applied, so there are no counts to report.
   */
  pasteFailedAnnouncement?: () => string;
  groupChildCountLabel?: (args: {
    childCount: number;
    scope: "all" | "loaded";
  }) => string;
  emptyStateMessage?: () => string;
  loadingStateMessage?: () => string;
  dataErrorAnnouncement?: (args: { message?: string }) => string;
  /** Accessible name for the tool panel's rail (`role="tablist"`). */
  toolPanelLabel?: () => string;
  /** The columns section's tab label — its `aria-label` and tooltip text. */
  toolPanelColumnsLabel?: () => string;
  /** The filters section's tab label — its `aria-label` and tooltip text. */
  toolPanelFiltersLabel?: () => string;
  /** The grouping section's tab label — its `aria-label` and tooltip text. */
  toolPanelGroupingLabel?: () => string;
  /**
   * Accessible name of the pane's width-resize handle (`role="separator"` on
   * the pane's inline-start edge). Shell-level like `toolPanelLabel`, not a
   * section string: the handle belongs to the pane, whichever section is open.
   */
  toolPanelResizeLabel?: () => string;

  // ---- Tool panel: columns section ---------------------------------------

  /**
   * A column subgroup's heading. ONE message for all three headings rather
   * than three keys, on `selectAllLabel`'s precedent: they are one family and
   * a localizer wants to see them together. `null` is the unpinned group.
   */
  toolPanelColumnGroupLabel?: (args: {
    pinned: "left" | "right" | null;
  }) => string;
  /** Accessible name of the columns section's search field. */
  toolPanelSearchColumnsLabel?: () => string;
  /**
   * Placeholder text in that same field. Separate from its accessible name
   * because it is shorter on purpose — the name says what is searched, the
   * placeholder sits inside a 264px pane.
   */
  toolPanelSearchColumnsPlaceholder?: () => string;
  /** Shown in place of the roster when the search matches nothing. */
  toolPanelNoColumnsMatchMessage?: () => string;
  /** The columns section's restore-to-mount-time-layout button. */
  toolPanelResetColumnsLabel?: () => string;
  /** Accessible name of a column row's drag/keyboard reorder grip. */
  toolPanelReorderColumnLabel?: (args: { label: string }) => string;
  /** Accessible name of a column row's visibility checkbox. */
  toolPanelShowColumnLabel?: (args: { label: string }) => string;
  /**
   * Accessible name of a column row's kebab AND of the menu it opens. One
   * message for both deliberately: they name the same thing, and two keys
   * would let an override drift them apart.
   */
  toolPanelColumnMenuLabel?: (args: { label: string }) => string;
  /**
   * One pin-menu item, named by what the press WILL do — `pinned` is the
   * placement it moves the column to, `null` meaning unpin. One message for
   * the family, as `toolPanelColumnGroupLabel` is.
   */
  toolPanelPinLabel?: (args: { pinned: "left" | "right" | null }) => string;
  /**
   * The row menu's auto-width toggle. Named for the real semantic — "let the
   * grid manage this column's width" (a mode bit), NOT a fit-to-content
   * action, which no machinery here computes.
   */
  toolPanelAutoWidthLabel?: () => string;

  // ---- Tool panel: filters section ----------------------------------------

  /** The filters section's add-a-condition button. */
  toolPanelAddFilterLabel?: () => string;
  /** The filters section's add-a-nested-group button. */
  toolPanelAddGroupLabel?: () => string;
  /** Shown when the tree is empty — no filter is constraining the grid. */
  toolPanelNoFiltersMessage?: () => string;
  /**
   * Why the add buttons are refused at the engine's nesting bound. Rendered
   * text, not only a tooltip: a disabled button is not focusable, so nothing
   * else reliably reaches a screen-reader user.
   */
  toolPanelFilterDepthRefusal?: (args: { maxDepth: number }) => string;
  /** Why `+ filter` is refused when there is no column to filter on. */
  toolPanelNoFilterColumnsRefusal?: () => string;
  /**
   * Accessible name of a filter row's column picker. ONE message with the
   * absence states as ARGUMENTS, never a base name plus a translated suffix:
   * a suffix hardcodes English word order, and the states have to be in the
   * name because dimmed colour alone is SC 1.4.1.
   *
   * `groupedAway` is true only while the column is grouped AND grouped
   * columns are hidden — the row's caller resolves that, and resolves the
   * precedence too: `hidden` and `groupedAway` are never both true (see the
   * marker note in `FilterRow`). `groupedMarker` is what {@link
   * PretableSurfaceMessages.toolPanelColumnGroupedMarker} rendered, passed in
   * on `toolPanelFilterJoinActionLabel`'s reasoning: the default keeps
   * containing the marker's word even when only that key is overridden.
   *
   * An override MUST consult `groupedAway`. One written for this key's
   * original `{ hidden }` shape still typechecks — extra argument fields are
   * not an error — but silently drops the grouped state from the name, and
   * since the dimmed colour is then the marking's only channel, grouped-away
   * columns fail SC 1.4.1 with no signal from any tool.
   */
  toolPanelFilterColumnLabel?: (args: {
    hidden: boolean;
    groupedAway: boolean;
    groupedMarker: string;
  }) => string;
  /**
   * The filters picker's grouped-away marker word (spec decision 11): a
   * grouped column is marked only while it is NOT drawn — grouped and
   * `hideGroupedColumns` on. Its own key, distinct from the hidden marking,
   * so a localizer can word "absent because grouped" apart from "absent
   * because hidden".
   */
  toolPanelColumnGroupedMarker?: () => string;
  /** Accessible name of a filter row's operator picker. */
  toolPanelFilterOperatorLabel?: () => string;
  /** Accessible name of a filter row's single-operand field. */
  toolPanelFilterValueLabel?: () => string;
  /** Accessible name of a range operator's lower-bound field. */
  toolPanelFilterMinimumLabel?: () => string;
  /** Accessible name of a range operator's upper-bound field. */
  toolPanelFilterMaximumLabel?: () => string;
  /** Accessible name of a set operator's checklist (`role="group"`). */
  toolPanelFilterValuesLabel?: () => string;
  /** Shown inside that checklist when the column offers no values. */
  toolPanelNoFilterValuesMessage?: () => string;
  /** Accessible name of a filter row's remove button, named by its column. */
  toolPanelRemoveFilterLabel?: (args: { label: string }) => string;
  /** The connective before a run's FIRST row, which joins to nothing. */
  toolPanelFilterWhereLabel?: () => string;
  /** The visible word on every later connective in a run. */
  toolPanelFilterJoinLabel?: (args: { op: "and" | "or" }) => string;
  /**
   * The join control's whole accessible name — the run's current join, then
   * what a press would do.
   *
   * ONE message with placeholders, never two word-atoms a call site
   * concatenates: `and` and `or` as separate keys would leave English word
   * order hardcoded in the source and untranslatable.
   *
   * `op`/`next` are the raw joins, so an override can build its own sentence
   * from them. `opLabel`/`nextLabel` are what
   * {@link PretableSurfaceMessages.toolPanelFilterJoinLabel} rendered — passed
   * in so the default keeps containing the control's VISIBLE text even when
   * only that key is overridden, which is what SC 2.5.3 Label in Name (Level
   * A) requires of it.
   */
  toolPanelFilterJoinActionLabel?: (args: {
    op: "and" | "or";
    next: "and" | "or";
    opLabel: string;
    nextLabel: string;
  }) => string;

  // ---- Tool panel: grouping section ---------------------------------------

  /** The grouping section's group-by block heading. */
  toolPanelGroupByLabel?: () => string;
  /**
   * The grouping section's add-a-level button. Its own key rather than the
   * filters section's `toolPanelAddGroupLabel`: that one names a nested
   * FILTER group, this one a row-grouping level, and a localizer must be able
   * to word the two differently.
   */
  toolPanelAddRowGroupLabel?: () => string;
  /** Accessible name of a group-by row's remove button, named by its column. */
  toolPanelRemoveGroupLabel?: (args: { label: string }) => string;
  /** Accessible name of a group-by row's drag/keyboard reorder grip. */
  toolPanelReorderGroupLabel?: (args: { label: string }) => string;
  /** Shown in place of the group-by list while nothing is grouped. */
  toolPanelNoGroupsMessage?: () => string;
  /** The expansion block's expand-every-group button. */
  toolPanelExpandAllLabel?: () => string;
  /** The expansion block's collapse-every-group button. */
  toolPanelCollapseAllLabel?: () => string;
  /** The hide-grouped-columns switch's label. */
  toolPanelHideGroupedColumnsLabel?: () => string;
  /** The aggregates block's heading. */
  toolPanelAggregatesLabel?: () => string;
  /** Accessible name of one column's aggregate picker, named by its column. */
  toolPanelAggregateColumnLabel?: (args: { label: string }) => string;
  /**
   * The picker's clear-the-override option, carrying the resolved default's
   * own display label — "Default (Sum)". ONE message with the label as an
   * argument, never a base word plus a suffix a call site concatenates, for
   * `toolPanelFilterColumnLabel`'s word-order reason.
   */
  toolPanelAggregateDefaultOption?: (args: { label: string }) => string;
  /** The picker's no-aggregate option — the `null` sentinel's face. */
  toolPanelAggregateNoneOption?: () => string;
  /** Display names of the builtin aggregates, one key per builtin. */
  toolPanelAggregateSumLabel?: () => string;
  toolPanelAggregateAvgLabel?: () => string;
  toolPanelAggregateMinLabel?: () => string;
  toolPanelAggregateMaxLabel?: () => string;
  toolPanelAggregateCountLabel?: () => string;
  /** What the picker shows for a prop-declared aggregator OBJECT. */
  toolPanelAggregateCustomLabel?: () => string;
}

/**
 * Configuration for the tool panel — the rail of section tabs docked at the
 * grid's right edge and the pane a selected tab opens. The panel itself is on
 * by default; pass `toolPanel={false}` to remove it, or this object to
 * control which section is open.
 *
 * `activeSection` present (including `null`, which means "open nothing")
 * makes the open section fully controlled — tab clicks then only report
 * through `onActiveSectionChange`, mirroring how {@link
 * PretableSurfaceSharedProps.state} asserts and `onSelectionChange` reports.
 * Absent, the surface owns the state, seeded by `defaultActiveSection`.
 *
 * @public
 */
export interface PretableToolPanelConfig {
  /**
   * The COMPLETE rail, in order (SP4): built-ins referenced by id
   * (`"columns"`, `"filters"`, `"grouping"`), custom sections as {@link
   * PretableToolPanelSection} descriptors, freely interleaved. One shape
   * subsumes append, hide, reorder, and interleave. Absent, the rail is the
   * three built-ins exactly as shipped; `[]` turns the panel off (no rail,
   * no pane — `toolPanel={false}` reachable from a dynamic roster).
   *
   * Invalid rosters — a duplicate id, an empty or whitespace id, an unknown
   * built-in reference, a custom descriptor reusing a built-in id — THROW at
   * render: these are programming errors present from the first render, and
   * a silently dropped tab would be the harder bug.
   *
   * An array built inline re-creates itself every render, which rebuilds the
   * section descriptor array — a little work and nothing else (a re-rendered
   * section is not a remounted one; React reconciles the pane's child by
   * position and type). Hold it stable to skip even that.
   */
  readonly sections?: readonly (
    ToolPanelSectionId | PretableToolPanelSection
  )[];
  /** Ids here are {@link PretableToolPanelSectionId}: a built-in literal or
   * any custom section's id from `sections`. */
  readonly defaultActiveSection?: PretableToolPanelSectionId | null;
  /** An id not present in the resolved roster opens nothing — the rail
   * renders alone, without throwing: a controlled consumer may set the id a
   * frame before the roster carries it. */
  readonly activeSection?: PretableToolPanelSectionId | null;
  readonly onActiveSectionChange?: (
    section: PretableToolPanelSectionId | null,
  ) => void;
  /**
   * Seeds the pane's width for the uncontrolled form, in px. Absent, the pane
   * keeps its STYLESHEET width until the user first resizes it — no inline
   * style is written, so the documented css override
   * (`[data-pretable-tool-pane] { inline-size: … }`) keeps working exactly as
   * before. Present (or after any resize), the width is an inline
   * `inline-size`, which outranks every stylesheet rule.
   */
  readonly defaultPaneWidthPx?: number;
  /**
   * The pane's width, in px — present (including `null`) makes it fully
   * controlled, the `activeSection` contract: the handle then only reports
   * through `onPaneWidthChange`. `null` means "the stylesheet width" — no
   * inline style, the untouched state. A number outside the pane's bounds
   * renders CLAMPED, and the clamped width is reported back once through
   * `onPaneWidthChange` so a persisted layout converges on what is actually
   * drawn.
   */
  readonly paneWidthPx?: number | null;
  /**
   * Reports every pane-width change, already clamped: live during a drag,
   * per keystroke on the handle, and `null` when a reset (double-click or
   * Enter on the handle, with no `defaultPaneWidthPx`) returns the pane to
   * its stylesheet width.
   */
  readonly onPaneWidthChange?: (widthPx: number | null) => void;
}

const ANNOUNCE_DEBOUNCE_MS = 500;

/**
 * How many `scrollTop` writes scroll-into-view may make for a single focus
 * address before it gives up and leaves the target slightly off.
 *
 * Scrolling to a distant row uses *estimated* heights for every row in
 * between, because only rendered rows are ever measured. When the target
 * finally renders it gets measured, every offset after it shifts, and the
 * offset we just wrote is a little wrong — so the effect re-asserts on the
 * next measurement pass. That normally converges in one or two passes:
 * `scrollTopToReveal` returns `null` as soon as the target is fully revealed
 * (including when it is clamped against the scroll extent), which is what ends
 * the loop. This bound exists purely so a pathological case — heights that
 * never settle, e.g. wrapped text re-measured under high-frequency streaming —
 * degrades to "slightly off" instead of scrolling forever.
 */
const MAX_SCROLL_REVEAL_WRITES = 4;

const REORDER_THRESHOLD_PX = 5;

/**
 * The surface's half of the windowed-scroll coordinate seam.
 *
 * `renderSnapshot.rowMetrics` is built over the LOADED rows only, so every
 * offset it takes or returns is measured from the first loaded row. Everything
 * else the surface touches — `el.scrollTop`, `grid.setViewport`'s `scrollTop`,
 * each `renderSnapshot.rows[].top` — is GLOBAL, measured from the top of the
 * dataset. `renderSnapshot.leadingHeight` is the distance between them, and is
 * `0` on every non-windowed grid, which is why mixing the two went unnoticed
 * until a window sat at a nonzero offset.
 *
 * Both directions live here so a call site names the crossing instead of
 * open-coding `± leadingHeight`.
 */
function toLocalRowOffset(
  globalScrollTop: number,
  leadingHeight: number,
): number {
  return Math.max(0, globalScrollTop - leadingHeight);
}

function toGlobalScrollTop(localOffset: number, leadingHeight: number): number {
  return Math.max(0, localOffset + leadingHeight);
}

/**
 * The marquee cell-range drag listens on `window` in the CAPTURE phase, not the
 * bubble phase.
 *
 * WebKit fires `selectstart` on a drag across cell text and begins its own
 * native text selection; Chromium does not. That native gesture stops the
 * subsequent `pointermove` events from reaching a bubble-phase `window`
 * listener, so the range never grew past the anchor cell — on Linux WebKit
 * only, which is why three earlier fixes that all listened in the bubble phase
 * passed locally and on Chromium while failing in CI.
 *
 * Diagnostic evidence (CI, Linux WebKit): a capture-phase probe received all
 * 19 `pointermove` events with correctly advancing targets
 * (`r1/name → r2/name → r3/name → r3/qty`) during the same drag in which the
 * production bubble-phase listener extended nothing. The event counts were
 * otherwise identical to Chromium's; `selectstart` was the single difference.
 *
 * Capture phase runs before anything downstream can interfere, and
 * {@link suppressNativeSelection} additionally stops the native selection from
 * starting at all.
 */
const DRAG_LISTENER_OPTIONS = { capture: true } as const;

/**
 * Cancels the browser's native text-selection gesture for the duration of a
 * marquee drag. Cell text is copied through the grid's own range copy
 * (Cmd/Ctrl+C), never an OS text selection, so nothing intended is lost.
 */
const suppressNativeSelection = (event: Event) => {
  event.preventDefault();
};
/**
 * How many pasted cells are gated (`editable`/`validate`) at a time. Both hooks
 * may be async and may call a server, so a spreadsheet-sized block is worked
 * through in batches instead of putting every cell in flight at once. Purely an
 * execution detail — the payload is the same whatever the batch size.
 */
const PASTE_GATE_BATCH_SIZE = 256;

/** Reserved presentation-only columns that can appear in surface callbacks. @public */
export type PretableSurfaceSyntheticColumnId =
  "__pretable_group__" | "__pretable_row_select__";

/** A schema column or a presentation-only surface column. @public */
export type PretableSurfaceColumn<
  TRow extends PretableRow,
  TColumns extends readonly { readonly id: string }[],
> =
  | TColumns[number]
  | (Omit<PretableColumn<TRow>, "id"> & {
      readonly id: PretableSurfaceSyntheticColumnId;
    });

/** Input passed to {@link PretableSurfaceSharedProps.renderHeaderCell}. @public */
export interface PretableSurfaceHeaderCellRenderInput<
  TRow extends PretableRow = PretableRow,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> {
  columnId:
    PretableSurfaceColumnId<TColumns> | PretableSurfaceSyntheticColumnId;
  column: PretableSurfaceColumn<TRow, TColumns>;
  label: string;
  sortDirection: "asc" | "desc" | null;
  /**
   * Authoritative pin side, from the engine's column plan rather than the
   * `columns` prop. Normalized to `null` when unpinned.
   */
  pinned: "left" | "right" | null;
}

/** One body-cell callback input correlated to a specific column. @public */
export type PretableSurfaceBodyCellInputForColumn<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumn,
> = TColumn extends { readonly id: string }
  ? PretableCellRenderInput<
      TRow,
      TRowId,
      [PretableColumnValue<TColumn>] extends [never]
        ? unknown
        : PretableColumnValue<TColumn>,
      TColumn
    > & { readonly columnId: TColumn["id"] }
  : never;

/**
 * Input passed to body-cell render, class-name, and attribute callbacks.
 *
 * @public
 */
export type PretableSurfaceBodyCellInput<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = string,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> =
  | {
      [TColumnId in PretableSurfaceColumnId<TColumns>]: PretableCellRenderInput<
        TRow,
        TRowId,
        ColumnValueOf<TColumns, TColumnId & ColumnIdOf<TColumns>>,
        Extract<TColumns[number], { readonly id: TColumnId }>
      > & { readonly columnId: TColumnId };
    }[PretableSurfaceColumnId<TColumns>]
  | PretableSurfaceBodyCellInputForColumn<
      TRow,
      TRowId,
      Omit<PretableColumn<TRow>, "id"> & {
        readonly id: PretableSurfaceSyntheticColumnId;
      }
    >;

/**
 * Input passed to {@link PretableSurfaceProps.onRowActivate}.
 *
 * @public
 */
export interface PretableRowActivateInput<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
> {
  row: TRow;
  rowId: TRowId;
  /** Index within the currently visible (sorted, filtered) rows. */
  rowIndex: number;
}

/** Input passed to row class-name and attribute callbacks. @public */
export interface PretableSurfaceRowInput<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = PretableRowId,
> {
  isFocused: boolean;
  isSelected: boolean;
  row: TRow;
  rowId: TRowId;
  rowIndex: number;
}

/** Input passed to header-cell class-name and attribute callbacks. @public */
export interface PretableSurfaceHeaderCellInput<
  TRow extends PretableRow = PretableRow,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> {
  columnId:
    PretableSurfaceColumnId<TColumns> | PretableSurfaceSyntheticColumnId;
  column: PretableSurfaceColumn<TRow, TColumns>;
  sortDirection: "asc" | "desc" | null;
  /**
   * Authoritative pin side, from the engine's column plan rather than the
   * `columns` prop. Normalized to `null` when unpinned.
   */
  pinned: "left" | "right" | null;
}

/** Query-capable fallback columns used by {@link PretableSurfaceProps}. @public */
export type PretableSurfaceQueryColumns<TRow> = readonly {
  readonly id: string;
  readonly accessor: (row: TRow) => string | number;
  readonly type: "text" | "number" | "date" | "boolean" | "enum";
}[];

/** One proposed row edit emitted by {@link PretableSurface}. @public */
export type PretableSurfaceRowChange<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns = readonly { readonly id: string }[],
> = PretableTypedRowChange<TRow, TRowId, TColumns>;

/** Authorize statistics on the complete local input. @public */
export interface PretableSelectionStatistics<ColumnId extends string = string> {
  readonly coverage: "complete";
  /** Columns whose raw values can be summarized for every supplied row. */
  readonly columns: readonly ColumnId[];
  /** Increment with access or value semantics changes. Must be a nonnegative safe integer. */
  readonly generation: number;
}

/** Props shared by both {@link PretableSurface} ownership modes. @public */
export interface PretableSurfaceSharedProps<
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
  ariaDescribedBy?: string;
  /** Locale used by native number formatting. */
  locale?: PretableLocale;
  /** Processing authority metadata. Query ownership remains with the row model. */
  processing?: PretableProcessingOptions;
  /** Metadata describing the full result represented by the loaded rows. */
  resultMeta?: PretableResultMeta;
  /** Nested headings referencing the flat column schema. */
  columnGroups?: readonly PretableColumnGroup<
    PretableSurfaceColumnId<TColumns>
  >[];
  /** Controlled list of collapsed group IDs. */
  collapsedColumnGroupIds?: readonly string[];
  /** Initial IDs when the grid owns disclosure state. */
  defaultCollapsedColumnGroupIds?: readonly string[];
  /** Proposed collapsed IDs after a reader toggles a group. */
  onCollapsedColumnGroupIdsChange?: (next: readonly string[]) => void;
  /** Fixed read-only totals, independently configured for matching and all input rows. */
  summaries?: PretableSummaries;
  /** Enable Find for explicitly authorized columns of the complete local table. */
  find?: PretableFind<TRow, TRowId, PretableSurfaceColumnId<TColumns>>;
  /** Reserve a strip below report totals for selected local cells. */
  selectionStatistics?: PretableSelectionStatistics<
    PretableSurfaceColumnId<TColumns>
  >;
  /** Consumer-owned presentation lifecycle for loaded data. */
  dataState?: PretableDataState;
  renderBodyState?: (input: {
    kind: PretableBodyStateKind;
    phase: PretableDataState["phase"];
    loadedRowCount: number;
  }) => ReactNode;
  /**
   * When `true`, puts EVERY column into auto-width mode at mount (and again
   * whenever the value turns true) — the declarative twin of
   * `grid.setAllColumnsAutoWidth(true)`. Auto width is a mode bit, not a
   * content fit: the grid manages each drawn width (the renderer's default,
   * or a flex share when the column declares `flex`); nothing measures cell
   * content. Omitted or `false`, the per-column defaults stand — columns
   * that declare no `widthPx` start auto, declared ones start manual.
   */
  allColumnsAutoWidth?: boolean;
  groupColumn?: PretableGroupColumnOptions;
  getBodyCellClassName?: (
    input: PretableSurfaceBodyCellInput<TRow, TRowId, TColumns>,
  ) => string | undefined;
  getBodyCellProps?: (
    input: PretableSurfaceBodyCellInput<TRow, TRowId, TColumns>,
  ) => HTMLAttributes<HTMLDivElement> | undefined;
  getHeaderCellClassName?: (
    input: PretableSurfaceHeaderCellInput<TRow, TColumns>,
  ) => string | undefined;
  getHeaderCellProps?: (
    input: PretableSurfaceHeaderCellInput<TRow, TColumns>,
  ) => HTMLAttributes<HTMLButtonElement> | undefined;
  getRowClassName?: (
    input: PretableSurfaceRowInput<TRow, TRowId>,
  ) => string | undefined;
  /**
   * Whether a column the rows are grouped BY is dropped from the drawn set.
   * Defaults to ON — omit it and grouping hides the grouped column.
   *
   * The prop SEEDS engine state and keeps writing to it: `setHideGroupedColumns`
   * on the grid handle moves the drawn set with no prop change (that is how a
   * tool panel drives it), and a changed prop is written back onto the engine,
   * so a consumer driving it declaratively is still obeyed. Omitting it leaves
   * the engine key absent rather than `false`, which is what keeps "unset"
   * distinguishable from "explicitly off" for anything reading the engine.
   */
  hideGroupedColumns?: boolean;
  getRowProps?: (
    input: PretableSurfaceRowInput<TRow, TRowId>,
  ) => HTMLAttributes<HTMLDivElement> | undefined;
  /**
   * @experimental
   *
   * Inject deterministic sort/filter/selection/focus state. Used internally
   * by the bench harness for plan replay; exposed for advanced consumers
   * who need to drive the grid from external state. Shape may change
   * across minor releases.
   *
   * Each slice (`selection`, `rowSelection`, `focus`, and column layout)
   * follows the same controlled/uncontrolled pattern: when a slice is provided
   * (non-undefined) the engine state is forced to it; when a slice is undefined
   * the engine owns it (uncontrolled).
   *
   * `rowSelection` is forced when its VALUE changes rather than on every
   * render — see {@link PretableSurfaceState.rowSelection} for why its
   * callback's timing makes that the difference between settling and
   * oscillating.
   */
  state?: PretableSurfaceState<TRowId, TColumns> | null;
  overscan?: number;
  /**
   * Called when the user activates a row — a plain click on it, or Enter/Space
   * on the focused cell. This is "open the record this row stands for", which
   * is a different intent from selecting cells: a modifier-click and a
   * drag-select are range selection and do not activate.
   */
  onRowActivate?: (input: PretableRowActivateInput<TRow, TRowId>) => void;
  /**
   * Called with the rows whose every cell is selected — the set the
   * `rowSelectionColumn` checkboxes tick — in rendered order, whenever that set
   * changes. This is what bulk actions ("approve the rows I ticked") need;
   * {@link PretableSurfaceProps.onSelectionChange} reports raw cell ranges,
   * which cannot be expanded without the grid's own row ordering.
   */
  onRowSelectionChange?: (rowIds: TRowId[]) => void;
  /** Receive one matching selection proposal without enumerating IDs. */
  onCheckedRowsChange?: (change: PretableCheckedRowsChange<TRowId>) => void;
  onSelectedRowIdChange?: (rowId: TRowId | null) => void;
  /**
   * Called with the cell-range selection — `ranges` plus `anchor` — whenever a
   * cell gesture changes it: click, shift-click, Cmd/Ctrl-click, marquee drag,
   * keyboard extension, Select All.
   *
   * It does **not** fire when a `rowSelectionColumn` checkbox is ticked. The
   * checkbox column drives a separate engine slice — a sparse row-selection
   * program that can hold "all rows" without materializing them — and that
   * slice is not part of {@link PretableSelectionFor}, so there is nothing
   * here to report. Use
   * {@link PretableSurfaceProps.onRowSelectionChange} for the checked set.
   *
   * The header select-all checkbox is the one crossing case: checking it
   * clears any cell ranges, and that clearing is reported here.
   */
  onSelectionChange?: (next: PretableSelectionFor<TColumns, TRowId>) => void;
  onFocusChange?: (next: PretableSurfaceFocusState<TRowId, TColumns>) => void;
  onColumnWidthsChange?: (
    next: Partial<Record<PretableSurfaceInteractionColumnId<TColumns>, number>>,
  ) => void;
  onColumnOrderChange?: (
    next: readonly PretableSurfaceInteractionColumnId<TColumns>[],
  ) => void;
  onColumnPinnedChange?: (
    next: Partial<
      Record<
        PretableSurfaceInteractionColumnId<TColumns>,
        "left" | "right" | null
      >
    >,
  ) => void;
  onTelemetryChange?: (telemetry: PretableTelemetry<TRowId>) => void;
  /**
   * Notified when {@link PretableRejectedWrites} changes: a write was rejected
   * (any kind, every time — nothing latches), or a rejected kind recovered.
   * Never called while the record is the initial all-null state, and never for
   * renders that change no slot. The mount-time record itself is never
   * delivered: the comparison is seeded with it, so only transitions AFTER
   * mount notify — a callback attached (or swapped in) later is not caught up
   * on the standing record.
   */
  onRejectedWriteChange?: (rejectedWrites: PretableRejectedWrites) => void;
  /**
   * Show the drag-to-group panel above the header — a strip listing the active
   * grouping levels as chips, which columns are dropped onto to group by them.
   *
   * An enabled panel is always visible, including when nothing is grouped:
   * that is exactly when its `emptyMessage` matters. It consumes from
   * {@link PretableSurfaceProps.viewportHeight} rather than adding to it, so
   * enabling it never reflows the surrounding layout.
   */
  groupPanel?: { enabled: boolean; emptyMessage?: string };
  /**
   * The tool panel — a rail of section tabs at the grid's right edge whose
   * selected tab opens a full-height pane. **On by default** (`true`): the
   * rail shows with no section open. `false` removes rail and pane both.
   *
   * The rail consumes width from the surface's own box rather than adding to
   * it, the horizontal twin of {@link PretableSurfaceSharedProps.groupPanel}'s
   * height rule — enabling it never reflows the surrounding layout.
   */
  toolPanel?: boolean | PretableToolPanelConfig;
  /** Complete local sources only. One pivot session per model. */
  pivot?: PretablePivotOptions;
  /** Opt into local workbook review via the adapter from @pretable/react/excel. */
  excelExport?: PretableExcelExport;
  onGridReady?: (grid: PretableSurfaceGrid<TRow, TRowId, TColumns>) => void;
  renderBodyCell?: (
    input: PretableSurfaceBodyCellInput<TRow, TRowId, TColumns>,
  ) => ReactNode;
  renderHeaderCell?: (
    input: PretableSurfaceHeaderCellRenderInput<TRow, TColumns>,
  ) => ReactNode;
  rowSelectionColumn?: RowSelectionColumnConfig &
    (
      | { eligibility?: never }
      | {
          groupSelection: PretableGroupSelection;
          /** Pure decision on a saved leaf. Rotate generation before changing policy. */
          eligibility?: (input: {
            readonly row: Readonly<TRow>;
            readonly rowId: TRowId;
          }) =>
            boolean | { readonly eligible: false; readonly reason?: string };
        }
    );
  selectFocusedRowOnArrowKey?: boolean;
  /**
   * Tab key behavior.
   *
   * Default `"exit"` is the strict ARIA grid pattern: Tab and Shift+Tab fall
   * through to the browser's own focus traversal, so one press moves focus out
   * of the grid and on through the page. The grid is one stop in the page's tab
   * order, and the arrow keys navigate inside it.
   *
   * This used to default to `"wrap-rows"`, and that default was a WCAG 2.1.2
   * keyboard trap: wrap-rows consumed Tab and Shift+Tab unconditionally and
   * clamped at the corners, so focus could never leave. Measured before the
   * change: 120 consecutive Tab presses in Chromium and in WebKit never left
   * the grid, and neither did Shift+Tab or Escape.
   *
   * `"wrap-rows"` is still available for spreadsheet-style entry (Tab moves
   * right and wraps to the next row at row end; Shift+Tab is the reverse), and
   * it no longer traps: it *releases* at the two corners, so Tab at the last
   * cell and Shift+Tab at the first fall through to the browser. Note that
   * reaching a release corner can take up to rows × columns presses, so prefer
   * the default on anything but a small, form-like grid.
   */
  tabBehavior?: "wrap-rows" | "exit";
  viewportStyle?: CSSProperties;
  viewportHeight: number;
  /**
   * When true, Cmd/Ctrl+C copy emits a header row (followed by a blank line)
   * before the selected rows in each range block. Defaults to `false`.
   */
  copyWithHeaders?: boolean;
  /**
   * Override the TSV serialization step. Receives the args that would be
   * passed to {@link serializeRanges}; returning `null` cancels the copy.
   */
  onCopy?: (
    args: SerializeRangesArgs<TRow, TRowId, TColumns>,
  ) => CopyPayload | null;
  /**
   * Override the clipboard write step. Defaults to writing
   * `payload.text` (and `payload.html` if present) via `navigator.clipboard`.
   */
  copyToClipboard?: (payload: CopyPayload) => void | Promise<void>;
  /**
   * Defaults for every export from this surface. Per-call options passed to
   * {@link PretableSurfaceGrid.exportCsv} are merged **over** these, so a
   * surface-level `delimiter: ";"` survives a call that only asks for
   * `includeHeaders: false`.
   */
  csvOptions?: PretableCsvOptions<TRowId>;
  /**
   * Override the CSV serialization step. Receives the args that would be passed
   * to {@link serializeCsv}; returning `null` cancels the export and nothing is
   * saved — the same contract as {@link PretableSurfaceSharedProps.onCopy}.
   */
  onExport?: (
    args: SerializeCsvArgs<TRow, TRowId, TColumns>,
  ) => PretableCsvFile | null;
  /**
   * Override the delivery step. Defaults to {@link defaultSaveFile}, which
   * downloads the file with a sanitized, timestamped, `-PARTIAL`-marked name.
   *
   * Use this to name the file (`defaultSaveFile(file, { name: "invoices" })`),
   * to upload it instead of downloading it, or to hand the bytes to a worker.
   */
  saveFile?: (file: PretableCsvFile) => void | Promise<void>;
  /**
   * Localized message factories for ARIA live announcements (select-all,
   * copy success, copy failure, export success, export failure). Each entry is
   * optional; missing entries fall back to English defaults.
   */
  messages?: PretableSurfaceMessages;
  /**
   * Replace the kit components the grid renders its own chrome from — one
   * slot per component type, applied everywhere that type appears. A
   * replacement receives exactly the props the built-in does, `site`
   * included, so it can branch on where in the grid it is; it must forward
   * its `ref` to the button node, which the grid anchors menus on and returns
   * focus to. Absent slots are the built-ins.
   */
  components?: PretableComponents;
  /**
   * Called once per clipboard paste, with every cell the block landed on that
   * survived the gate (`parseEditValue`/type coercion → `editable` →
   * `validate`), the ones that did not, and how much of the block fell off the
   * grid's edges. The grid is controlled and never mutates rows: apply
   * `cells` in a single state update.
   *
   * With application-owned history this callback is excluded. With an explicit
   * model this callback can observe or veto the original paste before commit.
   * Neither callback runs on replay. With plain controlled rows the callback
   * opts into handling paste events.
   * Pastes that land while an `input`/`textarea` inside the grid has focus (a
   * cell editor, or a filter menu's field) belong to that input.
   *
   * The payload is a **snapshot**: `PastedCell.row` is the row as it was when
   * the paste started, and `editable`/`validate` ran against those pre-tick
   * values. Apply the cells against your *current* state and no-op on row ids
   * that have since vanished — the same contract as {@link onRowChange}.
   */
  onPaste?: (payload: PastePayload<TRow, TRowId>) => void | Promise<void>;
}

/** The application owns either legacy callbacks or one confirmed local writer. @public */
export type PretableRowsWriter<
  Row extends object,
  Id extends PretableRowId,
  ColumnId extends string = string,
> =
  | {
      readonly batchEdit?: never;
      readonly rangeEdit?: never;
      readonly history?: never;
    }
  | {
      readonly history: PretableHistoryController<Row, Id, "rows">;
      readonly batchEdit?: PretableBatchEdit<Id, ColumnId>;
      /** Allow reviewed, atomic edits of one displayed local column. */
      readonly rangeEdit?: PretableRangeEdit;
      readonly model?: never;
      readonly beforeRowChange?: never;
      readonly onRowChange?: never;
      readonly onPaste?: never;
      readonly resultMeta?: never;
      readonly processing?: { filter?: "engine"; sort?: "engine" };
    };

/** Rows-owned {@link PretableSurface} props. @public */
export type PretableSurfaceRowsProps<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns extends readonly { readonly id: string }[],
> = PretableSurfaceSharedProps<TRow, TRowId, TColumns> &
  PretableRowIdRequirement<TRow, TRowId> &
  PretableRowsWriter<TRow, TRowId, PretableSurfaceColumnId<TColumns>> & {
    readonly rows: readonly TRow[];
    /** Enable Quick Filter for explicitly authorized displayed local columns. */
    readonly quickFilter?: PretableQuickFilter<
      TRow,
      TRowId,
      PretableSurfaceColumnId<TColumns>
    >;
    readonly columns: TColumns;
    /**
     * Stable row identity. Optional when `TRow` has a conventional
     * `id: string | number` — the engine reads `row.id` — and required by
     * {@link PretableRowIdRequirement} for every other row shape.
     */
    readonly getRowId?: (row: TRow) => TRowId;
    readonly model?: never;
    readonly aggregateFilteredRows?: boolean;
    readonly initialExpansion?: PretableExpansionDefault;
    readonly onRowChange?: (
      change: PretableSurfaceRowChange<TRow, TRowId, TColumns>,
    ) => void | Promise<void>;
    readonly beforeRowChange?: never;
  } & (
    | {
        readonly query: PretableQueryFor<
          TColumns[number] extends {
            readonly accessor: (...args: never[]) => unknown;
            readonly type: string;
          }
            ? TColumns
            : PretableSurfaceQueryColumns<TRow>
        >;
        readonly onQueryChange: (
          query: PretableQueryFor<
            TColumns[number] extends {
              readonly accessor: (...args: never[]) => unknown;
              readonly type: string;
            }
              ? TColumns
              : PretableSurfaceQueryColumns<TRow>
          >,
        ) => void;
      }
    | {
        readonly query?: never;
        readonly onQueryChange?: (
          query: PretableQueryFor<
            TColumns[number] extends {
              readonly accessor: (...args: never[]) => unknown;
              readonly type: string;
            }
              ? TColumns
              : PretableSurfaceQueryColumns<TRow>
          >,
        ) => void;
      }
  );

/** Explicit-model-owned {@link PretableSurface} props. @public */
export type PretableSurfaceModelProps<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns extends readonly { readonly id: string }[],
> = PretableSurfaceSharedProps<TRow, TRowId, TColumns> & {
  readonly model: PretableRowModel<TRow, TRowId, TColumns>;
  /** Use the explicit model’s existing Quick Filter authorization. */
  readonly quickFilter?: true;
  readonly rows?: never;
  readonly getRowId?: never;
  readonly columns?: TColumns;
  readonly query?: never;
  readonly onQueryChange?: never;
  readonly aggregateFilteredRows?: never;
  readonly initialExpansion?: never;
  readonly onRowChange?: never;
  readonly beforeRowChange?: (
    changes: readonly PretableSurfaceRowChange<TRow, TRowId, TColumns>[],
  ) => void | Promise<void>;
} & (
    | {
        readonly batchEdit?: never;
        readonly rangeEdit?: never;
        readonly history?: never;
      }
    | {
        /** Bind the grid to the controller for this local model. */
        readonly history: PretableModelHistoryController<TRow, TRowId>;
        readonly batchEdit?: PretableBatchEdit<
          TRowId,
          PretableSurfaceColumnId<TColumns>
        >;
        /** Allow reviewed, atomic edits of one displayed local column. */
        readonly rangeEdit?: PretableRangeEdit;
        readonly resultMeta?: never;
        readonly processing?: { filter?: "engine"; sort?: "engine" };
      }
  );

/** Props for {@link PretableSurface}. Exactly one row-ownership mode is required. @public */
export type PretableSurfaceProps<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
> =
  | PretableSurfaceRowsProps<TRow, TRowId, TColumns>
  | PretableSurfaceModelProps<TRow, TRowId, TColumns>;

/** Indexed grid actions plus surface-owned scrolling and export. @public */
export type PretableSurfaceGrid<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> = PretableReactGrid<TRow, TRowId, TColumns> & {
  /** Review and save local changes while the opted-in source is eligible. */
  readonly batchEdit?: PretableBatchEditHandle<
    TRowId,
    PretableSurfaceColumnId<TColumns>
  >;
  /** Current authorized matching selection. Unavailable outside complete local tables. */
  readonly checkedRows: PretableCheckedRows<TRowId> | undefined;
  /** Toggle the matching descendants of a current group. */
  readonly toggleMatchingGroup: (groupId: PretableGroupId) => void;
  /** Toggle all matching records, preserving filtered-out checks. */
  readonly toggleAllMatching: () => void;
  /** Clear matching and hidden checks without altering cell selection. */
  readonly clearChecks: () => void;
  /** Open the active view's Excel review when the adapter is mounted. */
  readonly openExcelExport: ExcelCommand["openExcelExport"];
  readonly scrollToRow: (rowId: TRowId) => void;
  /**
   * Serialize the grid to CSV and hand it to
   * {@link PretableSurfaceSharedProps.saveFile} (default: download it).
   *
   * Imperative rather than a built-in toolbar button, because the surface ships
   * no toolbar: the trigger is the consumer's own control, wired to this.
   *
   * Options are merged **over** {@link PretableSurfaceSharedProps.csvOptions}.
   * `onlySelected` restricts the file to the checked rows. With matching group
   * selection, at least one row must be checked and every checked row must
   * match the filters and be in an expanded branch. Otherwise no file is saved.
   * In legacy mode an empty selection exports everything unless Quick Filter
   * is active. An explicit selection with no matches never includes other rows.
   *
   * Columns come from the DRAWN order, so a reordered or pinned grid exports
   * what is on screen. Scope comes from `resolveDataScope`, so a file written
   * over a partial window is labelled `-PARTIAL` and announced as such.
   *
   * @throws `TypeError` if `onlySelected` is combined with a `rowIds` — from
   * these options or from {@link PretableSurfaceSharedProps.csvOptions}.
   * @throws `RangeError` if `columnIds` names a column the grid does not draw.
   *
   * A failure to SAVE is not thrown: it is warned and announced through
   * {@link PretableSurfaceMessages.exportFailedAnnouncement}, because by then
   * the user has already pressed a button and needs to be told, not to have an
   * exception raised behind them.
   */
  readonly exportCsv: (
    options?: PretableCsvOptions<TRowId> & { onlySelected?: boolean },
  ) => void;
};

/**
 * The late-bound half of the export path.
 *
 * `exportCsv` hangs off the grid handle, which is assembled well above
 * `dataScope`, `columnsInVisualOrder` and `selectedRowIds` in the component
 * body. Reading them through a ref written in a `useInsertionEffect` is the
 * same late-binding `surfaceContextRef` uses; it is a SECOND ref rather than
 * extra fields on that one because the two are written by effects with
 * different dependency lists, and a commit that fired only one of them would
 * drop whichever fields the other owned.
 */
interface SurfaceExportContext<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly columns: readonly PretableColumn<TRow>[];
  readonly scope: PretableExportScope;
  readonly selectedRowIds: () => readonly TRowId[] | undefined;
  readonly locale: PretableLocale | undefined;
  readonly valueFormatters: ValueFormatterRegistry;
  readonly csvOptions: PretableCsvOptions<TRowId> | undefined;
  readonly onExport:
    | ((
        args: SerializeCsvArgs<TRow, TRowId, TColumns>,
      ) => PretableCsvFile | null)
    | undefined;
  readonly saveFile:
    ((file: PretableCsvFile) => void | Promise<void>) | undefined;
  readonly messages: Required<PretableSurfaceMessages>;
}

interface MemoizedCellContentProps {
  rowId: PretableRowId;
  columnId: string;
  value: unknown;
  formattedValue: string;
  isFocused: boolean;
  isSelected: boolean;
  /** Mirrors `cellRenderInput.pinned` so the memo comparator can see it. */
  pinned: "left" | "right" | null;
  renderRef:
    ((input: PretableCellRenderInput<PretableRow>) => ReactNode) | null;
  fallbackRenderRef:
    ((input: PretableCellRenderInput<PretableRow>) => ReactNode) | null;
  cellRenderInput: PretableCellRenderInput<PretableRow>;
}

function CellContentImpl({
  formattedValue,
  renderRef,
  fallbackRenderRef,
  cellRenderInput,
}: MemoizedCellContentProps) {
  if (renderRef) {
    return <>{renderRef(cellRenderInput)}</>;
  }
  if (fallbackRenderRef) {
    return <>{fallbackRenderRef(cellRenderInput)}</>;
  }
  return <>{formattedValue}</>;
}

function cellContentPropsEqual(
  prev: MemoizedCellContentProps,
  next: MemoizedCellContentProps,
): boolean {
  return (
    prev.rowId === next.rowId &&
    prev.columnId === next.columnId &&
    prev.value === next.value &&
    prev.formattedValue === next.formattedValue &&
    prev.isFocused === next.isFocused &&
    prev.isSelected === next.isSelected &&
    prev.pinned === next.pinned &&
    prev.renderRef === next.renderRef &&
    prev.fallbackRenderRef === next.fallbackRenderRef
  );
}

const MemoizedCellContent = memo(CellContentImpl, cellContentPropsEqual);

interface MemoizedHeaderContentProps {
  columnId: string;
  label: string;
  sortDirection: "asc" | "desc" | null;
  /** 1-based cascade priority; null unless 2+ columns are sorted. */
  sortPriority: number | null;
  isSorted: boolean;
  width: number;
  isSortable: boolean;
  /** Mirrors `headerRenderInput.pinned` so the memo comparator can see it. */
  pinned: "left" | "right" | null;
  renderHeaderRef:
    ((input: PretableHeaderRenderInput<PretableRow>) => ReactNode) | null;
  fallbackRenderHeaderRef:
    | ((input: {
        columnId: string;
        column: PretableColumn<PretableRow>;
        label: string;
        sortDirection: "asc" | "desc" | null;
        pinned: "left" | "right" | null;
      }) => ReactNode)
    | null;
  headerRenderInput: PretableHeaderRenderInput<PretableRow>;
}

function HeaderContentImpl({
  columnId,
  label,
  sortDirection,
  sortPriority,
  renderHeaderRef,
  fallbackRenderHeaderRef,
  headerRenderInput,
}: MemoizedHeaderContentProps) {
  if (renderHeaderRef) {
    return <>{renderHeaderRef(headerRenderInput)}</>;
  }
  if (fallbackRenderHeaderRef) {
    return (
      <>
        {fallbackRenderHeaderRef({
          columnId,
          column: headerRenderInput.column,
          label,
          sortDirection,
          pinned: headerRenderInput.pinned,
        })}
      </>
    );
  }
  // Direction glyph rather than words: this default read
  // "Newest"/"Oldest"/"Sort", which is date vocabulary applied to every column
  // — wrong on a name or a number. The button already carries `aria-label`
  // ("Sort <label>") and `aria-sort`, so the glyph is decorative, and the data
  // attribute gives themes something to target.
  return (
    <>
      <span>{label}</span>
      <strong>
        {sortDirection ? (
          <span aria-hidden="true" data-pretable-sort-indicator={sortDirection}>
            {sortDirection === "asc" ? <SortAscIcon /> : <SortDescIcon />}
          </span>
        ) : null}
        {sortPriority !== null ? (
          <span data-pretable-sort-priority="">{sortPriority}</span>
        ) : null}
      </strong>
    </>
  );
}

function headerContentPropsEqual(
  prev: MemoizedHeaderContentProps,
  next: MemoizedHeaderContentProps,
): boolean {
  return (
    prev.columnId === next.columnId &&
    prev.label === next.label &&
    prev.sortDirection === next.sortDirection &&
    prev.sortPriority === next.sortPriority &&
    prev.isSorted === next.isSorted &&
    prev.width === next.width &&
    prev.isSortable === next.isSortable &&
    prev.pinned === next.pinned &&
    prev.renderHeaderRef === next.renderHeaderRef &&
    prev.fallbackRenderHeaderRef === next.fallbackRenderHeaderRef
  );
}

const MemoizedHeaderContent = memo(HeaderContentImpl, headerContentPropsEqual);

/** Stable empty result so an unselected grid never hands out a fresh array. */
const EMPTY_ROW_IDS: never[] = [];

/**
 * The checked rows, in rendered order.
 *
 * Empty for a SYMBOLIC selection, and that is not a shortfall: `kind: "all"`
 * means "every row" without holding a list, and expanding it here would put the
 * million ids back that the engine's representation exists to avoid. Callers
 * that need to tell "everything" from "nothing" read `kind`, not `length`.
 */
const noopSubscribe = () => () => {};
/** One value published by the grid during a layout effect. */
function createSurfaceMirror<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: T) {
      if (next === value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function orderedSelectedRowIds(
  rows: {
    readonly kind: "explicit" | "all";
    readonly rowIds?: ReadonlySet<PretableRowId>;
  },
  indexOf: (rowId: PretableRowId) => number,
): PretableRowId[] {
  const rowIds = rows.kind === "explicit" ? rows.rowIds : undefined;
  if (rowIds === undefined || rowIds.size === 0) return EMPTY_ROW_IDS;
  return Array.from(rowIds)
    .map((rowId) => ({ rowId, index: indexOf(rowId) }))
    .filter((entry) => entry.index >= 0)
    .sort((left, right) => left.index - right.index)
    .map((entry) => entry.rowId);
}

function selectedRowIdsKey(
  kind: string,
  rowIds: readonly PretableRowId[],
): string {
  return [
    kind,
    ...rowIds.map((rowId) =>
      typeof rowId === "number"
        ? `number:${rowId}`
        : `string:${rowId.length}:${rowId}`,
    ),
  ].join("\u0000");
}

const EMPTY_COLUMNS: never[] = [];
const EMPTY_ROWS: never[] = [];
const EMPTY_RANGES: never[] = [];

/**
 * Read-only grid surface for a managed provider or an external remote model.
 *
 * @public
 */

export function PretableSurface<
  TRow extends object,
  const TColumns extends readonly { readonly id: string }[],
>(props: PretableRemoteSurfaceProps<TRow, TColumns>): ReactElement;
/** @public */
export function PretableSurface<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>(
  props: PretableSurfaceModelProps<TRow, TRowId, TColumns>,
): ReactElement | null;
/** @public */
export function PretableSurface<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>(props: PretableSurfaceRowsProps<TRow, TRowId, TColumns>): ReactElement | null;
export function PretableSurface<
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
    | PretableSurfaceProps<TRow, TRowId, TColumns>
    | PretableRemoteSurfaceProps<TRow, TColumns>,
): ReactElement | null {
  if (
    props.rowSelectionColumn?.eligibility !== undefined &&
    (props.remoteModel !== undefined || props.remoteProvider !== undefined)
  )
    throw new TypeError("eligibility requires a complete local table.");
  if (props.remoteModel !== undefined || props.remoteProvider !== undefined)
    return <RemoteSurface {...props} />;
  if (props.remoteQuery !== undefined || props.remoteOptions !== undefined)
    throw new TypeError("Remote inputs require a remote model or provider.");
  return <LocalSurface {...props} />;
}
function LocalSurface<
  TRow extends PretableRow = PretableRow,
  TRowId extends PretableRowId = TRow extends {
    readonly id: infer TId extends PretableRowId;
  }
    ? TId
    : PretableRowId,
  const TColumns extends readonly { readonly id: string }[] =
    readonly PretableColumn<TRow>[],
>({
  aggregateFilteredRows,
  ariaLabel,
  ariaDescribedBy,
  locale,
  processing,
  resultMeta,
  summaries,
  quickFilter,
  find,
  selectionStatistics,
  dataState,
  renderBodyState,
  allColumnsAutoWidth,
  columns: inputColumns,
  columnGroups,
  collapsedColumnGroupIds,
  defaultCollapsedColumnGroupIds,
  onCollapsedColumnGroupIdsChange,
  model,
  history,
  batchEdit,
  rangeEdit,
  beforeRowChange,
  onRowChange,
  query,
  onQueryChange,
  initialExpansion,
  groupColumn,
  getBodyCellClassName,
  getBodyCellProps,
  getHeaderCellClassName,
  getHeaderCellProps,
  getRowClassName,
  getRowId,
  hideGroupedColumns,
  getRowProps,
  state,
  overscan = 6,
  onGridReady,
  onRowActivate,
  onRowSelectionChange,
  onCheckedRowsChange,
  onSelectedRowIdChange,
  onSelectionChange,
  onFocusChange,
  onColumnWidthsChange,
  onColumnOrderChange,
  onColumnPinnedChange,
  onTelemetryChange,
  onRejectedWriteChange,
  groupPanel,
  renderBodyCell,
  renderHeaderCell,
  rows = EMPTY_ROWS,
  rowSelectionColumn,
  selectFocusedRowOnArrowKey = false,
  tabBehavior = "exit",
  toolPanel = true,
  pivot,
  excelExport,
  viewportStyle,
  viewportHeight,
  copyWithHeaders,
  onCopy,
  copyToClipboard,
  csvOptions,
  onExport,
  saveFile,
  messages,
  components,
  onPaste,
}: PretableSurfaceProps<TRow, TRowId, TColumns>) {
  const remote =
    resultMeta !== undefined ||
    processing?.filter === "external" ||
    processing?.sort === "external";
  if (history !== undefined) {
    if (remote)
      throw new TypeError("History requires a complete local dataset.");
    if (
      onRowChange !== undefined ||
      (model !== undefined &&
        (rows !== EMPTY_ROWS || getRowId !== undefined)) ||
      (model === undefined &&
        (onPaste !== undefined || beforeRowChange !== undefined))
    )
      throw new TypeError("History cannot be combined with another writer.");
    if (
      model === undefined
        ? history.kind !== "rows"
        : history.kind !== "model" || !history.isForModel(model)
    )
      throw new TypeError("History must belong to the supplied dataset.");
    if (beforeRowChange !== undefined && !history.hasPolicy)
      throw new TypeError(
        "History with beforeRowChange requires a replay authorization policy.",
      );
  }
  const emitFocusChange = (
    ref: PretableIndexedFocusRef<PretableRowId> | null,
    columnId: string | null,
  ) => {
    onFocusChange?.({
      // A HEADER ref reaches consumers unchanged. The cast that used to sit
      // here narrowed to `PretableVisibleRowRef`, which would have laundered
      // `{kind: "header"}` into a type that cannot describe it — the callback
      // would have reported a header cursor as if it were a row.
      ref: ref as PretableIndexedFocusRef<TRowId> | null,
      columnId: columnId as PretableSurfaceInteractionColumnId<TColumns> | null,
    });
  };
  const columns = (inputColumns ??
    EMPTY_COLUMNS) as unknown as readonly PretableColumn<TRow>[];
  // Server-rendered grids paint their full chrome — header buttons, funnels,
  // checkboxes, resize handles — before React has attached a single listener,
  // so every one of those controls is visible and clickable while still inert.
  // Publishing that state as `data-pretable-hydrated` on the root lets a
  // consumer (or a test) gate on "live", not merely "painted".
  const hydrated = useHydrated();
  const [dataStateWrapperEnabled, setDataStateWrapperEnabled] = useState(
    dataState !== undefined,
  );
  useEffect(() => {
    if (dataState === undefined || dataStateWrapperEnabled) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setDataStateWrapperEnabled(true);
    });
    return () => {
      active = false;
    };
  }, [dataState, dataStateWrapperEnabled]);
  const [dragLiveWidth, setDragLiveWidth] = useState<{
    columnId: string;
    width: number;
  } | null>(null);
  const resizeStateRef = useRef<{
    columnId: string;
    startX: number;
    startWidth: number;
    pointerId: number;
    /**
     * +1 normally, -1 for right-pinned columns. A right-pinned column's
     * trailing edge is anchored to the scrollport and cannot move, so the only
     * edge a resize can move is the LEADING one — and it moves left as the
     * column grows. Adding the raw pointer delta would therefore grow the
     * column away from the pointer; negating it keeps the movable edge
     * travelling in the same direction as the pointer.
     */
    widthSign: 1 | -1;
  } | null>(null);
  const wasResizingRef = useRef(false);
  const wasReorderingRef = useRef(false);
  const reorderStateRef = useRef<{
    columnId: string;
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const groupPanelRef = useRef<HTMLDivElement>(null);
  const [reorderDrag, setReorderDrag] = useState<{
    columnId: string;
    cursorX: number;
    cursorY: number;
    dropIndex: number;
    /**
     * The grouping level this drag would drop into, or `null` when the pointer
     * is not over the panel. This is the whole of the two-drop-zone model: the
     * pointer is over the panel's rectangle or it is not, and there is no
     * modifier key or intent heuristic anywhere.
     *
     * It is recomputed on every move but **committed by nobody until
     * pointerup** — see the drop handler.
     */
    groupInsertIndex: number | null;
    // Content-space offset for the drop indicator, resolved from the same
    // pointer event as `dropIndex` so the two can never disagree.
    indicatorLeft: number;
    ghostWidth: number;
    ghostHeight: number;
    ghostHeader: string;
  } | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  // Whether any rows have passed under the sticky header. Published as
  // `data-pretable-scrolled` so the stylesheet can draw the header's seam
  // only when there is something to separate. A boolean in state, not a
  // per-scroll attribute write: the setter runs on every scroll event, but
  // React's same-value bailout makes the unchanged case free, and it flips
  // twice per scroll gesture at most.
  const [scrolled, setScrolled] = useState(false);
  const [liveMessage, setLiveMessage] = useState<string>("");
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAnnouncementRef = useRef<string | null>(null);

  const scheduleAnnouncement = useCallback(
    (message: string, deliver?: (text: string) => void) => {
      pendingAnnouncementRef.current = message;
      if (announceTimerRef.current !== null) {
        clearTimeout(announceTimerRef.current);
      }
      announceTimerRef.current = setTimeout(() => {
        if (pendingAnnouncementRef.current !== null) {
          (deliver ?? setLiveMessage)(pendingAnnouncementRef.current);
          pendingAnnouncementRef.current = null;
        }
        announceTimerRef.current = null;
      }, ANNOUNCE_DEBOUNCE_MS);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (announceTimerRef.current !== null) {
        clearTimeout(announceTimerRef.current);
      }
    };
  }, []);

  // ANNOTATED, not inferred. The annotation is what makes a message key
  // added to `PretableSurfaceMessages` and forgotten here a COMPILE error.
  // Inference caught only the keys some component happened to read: a key
  // nothing reads yet — or one read solely through a structurally-typed
  // `messages` prop, which every tool-panel section takes — would resolve to
  // nothing and be silently undefined at the first call site that wanted it.
  const effectiveMessages = useMemo<Required<PretableSurfaceMessages>>(
    () => ({
      eligibilityLabel:
        messages?.eligibilityLabel ?? defaultMessages.eligibilityLabel,
      groupSelectionLabel:
        messages?.groupSelectionLabel ?? defaultMessages.groupSelectionLabel,
      quickFilterLabel:
        messages?.quickFilterLabel ?? defaultMessages.quickFilterLabel,
      quickFilterState:
        messages?.quickFilterState ?? defaultMessages.quickFilterState,
      quickFilterCount:
        messages?.quickFilterCount ?? defaultMessages.quickFilterCount,
      findLabel: messages?.findLabel ?? defaultMessages.findLabel,
      findState: messages?.findState ?? defaultMessages.findState,
      findPosition: messages?.findPosition ?? defaultMessages.findPosition,
      findAnnouncement:
        messages?.findAnnouncement ?? defaultMessages.findAnnouncement,
      selectionStatisticsLabel:
        messages?.selectionStatisticsLabel ??
        defaultMessages.selectionStatisticsLabel,
      selectionStatisticsCount:
        messages?.selectionStatisticsCount ??
        defaultMessages.selectionStatisticsCount,
      selectionStatisticsState:
        messages?.selectionStatisticsState ??
        defaultMessages.selectionStatisticsState,
      selectionStatisticsAnnouncement:
        messages?.selectionStatisticsAnnouncement ??
        defaultMessages.selectionStatisticsAnnouncement,
      summaryCaption:
        messages?.summaryCaption ?? defaultMessages.summaryCaption,
      summaryServerLabel:
        messages?.summaryServerLabel ?? defaultMessages.summaryServerLabel,
      summaryLoadedLabel:
        messages?.summaryLoadedLabel ?? defaultMessages.summaryLoadedLabel,
      summaryPartialLabel:
        messages?.summaryPartialLabel ?? defaultMessages.summaryPartialLabel,
      summaryStaleLabel:
        messages?.summaryStaleLabel ?? defaultMessages.summaryStaleLabel,
      summaryStateMessage:
        messages?.summaryStateMessage ?? defaultMessages.summaryStateMessage,
      summaryMissingValue:
        messages?.summaryMissingValue ?? defaultMessages.summaryMissingValue,
      selectAllLabel:
        messages?.selectAllLabel ?? defaultMessages.selectAllLabel,
      selectAllAnnouncement:
        messages?.selectAllAnnouncement ??
        defaultMessages.selectAllAnnouncement,
      copyAnnouncement:
        messages?.copyAnnouncement ?? defaultMessages.copyAnnouncement,
      copyFailedAnnouncement:
        messages?.copyFailedAnnouncement ??
        defaultMessages.copyFailedAnnouncement,
      exportAnnouncement:
        messages?.exportAnnouncement ?? defaultMessages.exportAnnouncement,
      exportFailedAnnouncement:
        messages?.exportFailedAnnouncement ??
        defaultMessages.exportFailedAnnouncement,
      batchEditLabel: messages?.batchEditLabel
        ? (args) =>
            messages.batchEditLabel!({
              ...args,
              defaultLabel: defaultMessages.batchEditLabel(args),
            })
        : defaultMessages.batchEditLabel,
      rangeEditLabel: messages?.rangeEditLabel
        ? (args) =>
            messages.rangeEditLabel!({
              ...args,
              defaultLabel: defaultMessages.rangeEditLabel(args),
            })
        : defaultMessages.rangeEditLabel,
      fillDownLabel: messages?.fillDownLabel
        ? (args) =>
            messages.fillDownLabel!({
              ...args,
              defaultLabel: defaultMessages.fillDownLabel(args),
            })
        : defaultMessages.fillDownLabel,
      historyAction: messages?.historyAction ?? defaultMessages.historyAction,
      historyAnnouncement:
        messages?.historyAnnouncement ?? defaultMessages.historyAnnouncement,
      historyClearLabel:
        messages?.historyClearLabel ?? defaultMessages.historyClearLabel,
      pasteAnnouncement:
        messages?.pasteAnnouncement ?? defaultMessages.pasteAnnouncement,
      pasteFailedAnnouncement:
        messages?.pasteFailedAnnouncement ??
        defaultMessages.pasteFailedAnnouncement,
      groupChildCountLabel:
        messages?.groupChildCountLabel ?? defaultMessages.groupChildCountLabel,
      emptyStateMessage:
        messages?.emptyStateMessage ?? defaultMessages.emptyStateMessage,
      loadingStateMessage:
        messages?.loadingStateMessage ?? defaultMessages.loadingStateMessage,
      dataErrorAnnouncement:
        messages?.dataErrorAnnouncement ??
        defaultMessages.dataErrorAnnouncement,
      toolPanelLabel:
        messages?.toolPanelLabel ?? defaultMessages.toolPanelLabel,
      toolPanelColumnsLabel:
        messages?.toolPanelColumnsLabel ??
        defaultMessages.toolPanelColumnsLabel,
      toolPanelFiltersLabel:
        messages?.toolPanelFiltersLabel ??
        defaultMessages.toolPanelFiltersLabel,
      toolPanelColumnGroupLabel:
        messages?.toolPanelColumnGroupLabel ??
        defaultMessages.toolPanelColumnGroupLabel,
      toolPanelSearchColumnsLabel:
        messages?.toolPanelSearchColumnsLabel ??
        defaultMessages.toolPanelSearchColumnsLabel,
      toolPanelSearchColumnsPlaceholder:
        messages?.toolPanelSearchColumnsPlaceholder ??
        defaultMessages.toolPanelSearchColumnsPlaceholder,
      toolPanelNoColumnsMatchMessage:
        messages?.toolPanelNoColumnsMatchMessage ??
        defaultMessages.toolPanelNoColumnsMatchMessage,
      toolPanelResetColumnsLabel:
        messages?.toolPanelResetColumnsLabel ??
        defaultMessages.toolPanelResetColumnsLabel,
      toolPanelReorderColumnLabel:
        messages?.toolPanelReorderColumnLabel ??
        defaultMessages.toolPanelReorderColumnLabel,
      toolPanelShowColumnLabel:
        messages?.toolPanelShowColumnLabel ??
        defaultMessages.toolPanelShowColumnLabel,
      toolPanelColumnMenuLabel:
        messages?.toolPanelColumnMenuLabel ??
        defaultMessages.toolPanelColumnMenuLabel,
      toolPanelPinLabel:
        messages?.toolPanelPinLabel ?? defaultMessages.toolPanelPinLabel,
      toolPanelAutoWidthLabel:
        messages?.toolPanelAutoWidthLabel ??
        defaultMessages.toolPanelAutoWidthLabel,
      toolPanelAddFilterLabel:
        messages?.toolPanelAddFilterLabel ??
        defaultMessages.toolPanelAddFilterLabel,
      toolPanelAddGroupLabel:
        messages?.toolPanelAddGroupLabel ??
        defaultMessages.toolPanelAddGroupLabel,
      toolPanelNoFiltersMessage:
        messages?.toolPanelNoFiltersMessage ??
        defaultMessages.toolPanelNoFiltersMessage,
      toolPanelFilterDepthRefusal:
        messages?.toolPanelFilterDepthRefusal ??
        defaultMessages.toolPanelFilterDepthRefusal,
      toolPanelNoFilterColumnsRefusal:
        messages?.toolPanelNoFilterColumnsRefusal ??
        defaultMessages.toolPanelNoFilterColumnsRefusal,
      toolPanelFilterColumnLabel:
        messages?.toolPanelFilterColumnLabel ??
        defaultMessages.toolPanelFilterColumnLabel,
      toolPanelColumnGroupedMarker:
        messages?.toolPanelColumnGroupedMarker ??
        defaultMessages.toolPanelColumnGroupedMarker,
      toolPanelFilterOperatorLabel:
        messages?.toolPanelFilterOperatorLabel ??
        defaultMessages.toolPanelFilterOperatorLabel,
      toolPanelFilterValueLabel:
        messages?.toolPanelFilterValueLabel ??
        defaultMessages.toolPanelFilterValueLabel,
      toolPanelFilterMinimumLabel:
        messages?.toolPanelFilterMinimumLabel ??
        defaultMessages.toolPanelFilterMinimumLabel,
      toolPanelFilterMaximumLabel:
        messages?.toolPanelFilterMaximumLabel ??
        defaultMessages.toolPanelFilterMaximumLabel,
      toolPanelFilterValuesLabel:
        messages?.toolPanelFilterValuesLabel ??
        defaultMessages.toolPanelFilterValuesLabel,
      toolPanelNoFilterValuesMessage:
        messages?.toolPanelNoFilterValuesMessage ??
        defaultMessages.toolPanelNoFilterValuesMessage,
      toolPanelRemoveFilterLabel:
        messages?.toolPanelRemoveFilterLabel ??
        defaultMessages.toolPanelRemoveFilterLabel,
      toolPanelFilterWhereLabel:
        messages?.toolPanelFilterWhereLabel ??
        defaultMessages.toolPanelFilterWhereLabel,
      toolPanelFilterJoinLabel:
        messages?.toolPanelFilterJoinLabel ??
        defaultMessages.toolPanelFilterJoinLabel,
      toolPanelFilterJoinActionLabel:
        messages?.toolPanelFilterJoinActionLabel ??
        defaultMessages.toolPanelFilterJoinActionLabel,
      toolPanelGroupingLabel:
        messages?.toolPanelGroupingLabel ??
        defaultMessages.toolPanelGroupingLabel,
      toolPanelResizeLabel:
        messages?.toolPanelResizeLabel ?? defaultMessages.toolPanelResizeLabel,
      toolPanelGroupByLabel:
        messages?.toolPanelGroupByLabel ??
        defaultMessages.toolPanelGroupByLabel,
      toolPanelAddRowGroupLabel:
        messages?.toolPanelAddRowGroupLabel ??
        defaultMessages.toolPanelAddRowGroupLabel,
      toolPanelRemoveGroupLabel:
        messages?.toolPanelRemoveGroupLabel ??
        defaultMessages.toolPanelRemoveGroupLabel,
      toolPanelReorderGroupLabel:
        messages?.toolPanelReorderGroupLabel ??
        defaultMessages.toolPanelReorderGroupLabel,
      toolPanelNoGroupsMessage:
        messages?.toolPanelNoGroupsMessage ??
        defaultMessages.toolPanelNoGroupsMessage,
      toolPanelExpandAllLabel:
        messages?.toolPanelExpandAllLabel ??
        defaultMessages.toolPanelExpandAllLabel,
      toolPanelCollapseAllLabel:
        messages?.toolPanelCollapseAllLabel ??
        defaultMessages.toolPanelCollapseAllLabel,
      toolPanelHideGroupedColumnsLabel:
        messages?.toolPanelHideGroupedColumnsLabel ??
        defaultMessages.toolPanelHideGroupedColumnsLabel,
      toolPanelAggregatesLabel:
        messages?.toolPanelAggregatesLabel ??
        defaultMessages.toolPanelAggregatesLabel,
      toolPanelAggregateColumnLabel:
        messages?.toolPanelAggregateColumnLabel ??
        defaultMessages.toolPanelAggregateColumnLabel,
      toolPanelAggregateDefaultOption:
        messages?.toolPanelAggregateDefaultOption ??
        defaultMessages.toolPanelAggregateDefaultOption,
      toolPanelAggregateNoneOption:
        messages?.toolPanelAggregateNoneOption ??
        defaultMessages.toolPanelAggregateNoneOption,
      toolPanelAggregateSumLabel:
        messages?.toolPanelAggregateSumLabel ??
        defaultMessages.toolPanelAggregateSumLabel,
      toolPanelAggregateAvgLabel:
        messages?.toolPanelAggregateAvgLabel ??
        defaultMessages.toolPanelAggregateAvgLabel,
      toolPanelAggregateMinLabel:
        messages?.toolPanelAggregateMinLabel ??
        defaultMessages.toolPanelAggregateMinLabel,
      toolPanelAggregateMaxLabel:
        messages?.toolPanelAggregateMaxLabel ??
        defaultMessages.toolPanelAggregateMaxLabel,
      toolPanelAggregateCountLabel:
        messages?.toolPanelAggregateCountLabel ??
        defaultMessages.toolPanelAggregateCountLabel,
      toolPanelAggregateCustomLabel:
        messages?.toolPanelAggregateCustomLabel ??
        defaultMessages.toolPanelAggregateCustomLabel,
    }),
    [messages],
  );
  const resolvedComponents = useResolvedComponents(components);
  const composition = useCompositionGuard();
  const [rangeComposing, setRangeComposing] = useState(false);
  const composingEditor = useRef(false);
  const stopComposition = composition.onCompositionEnd;
  // The surface draws two checkboxes itself — the header select-all and the
  // row-select cell. Read off the resolved map rather than through
  // `usePretableComponents()`: this component is the one that PROVIDES that
  // context, and a hook call in this body runs above its own provider, so it
  // would read whatever context an ancestor set — or the defaults — and
  // silently ignore this surface's own `components` prop.
  const { Checkbox } = resolvedComponents;
  // ---- Tool panel chrome state -------------------------------------------
  const toolPanelEnabled = toolPanel !== false;
  const toolPanelConfig = typeof toolPanel === "object" ? toolPanel : null;
  // Plain value, deliberately: chrome state, not a disposable model, so the
  // StrictMode double-invoke that kills `useState`-held engines (see
  // `useDisposeOnUnmount`) has nothing here to kill.
  const [uncontrolledToolSection, setUncontrolledToolSection] = useState<
    string | null
  >(() => toolPanelConfig?.defaultActiveSection ?? null);
  // `activeSection` PRESENT — `null` included, which means "hold it closed" —
  // is what makes the open section controlled; `defaultActiveSection` only
  // seeds the internal state above. The `state`/`onSelectionChange` pairing
  // is the precedent: assertion through the prop, reporting through the
  // callback, and in controlled form a tab click mutates nothing here.
  const controlledToolSection = toolPanelConfig?.activeSection;
  const activeToolSection =
    controlledToolSection !== undefined
      ? controlledToolSection
      : uncontrolledToolSection;
  // ---- Tool panel pane width (SP5) ---------------------------------------
  // Chrome state on the `activeSection` pattern. `null` is a real state, not
  // an absence: "untouched — keep the stylesheet width, write no inline
  // style" (spec A5), which is what keeps the documented css override on
  // `[data-pretable-tool-pane]` working until someone actually resizes.
  const [uncontrolledPaneWidth, setUncontrolledPaneWidth] = useState<
    number | null
  >(() => toolPanelConfig?.defaultPaneWidthPx ?? null);
  const controlledPaneWidth = toolPanelConfig?.paneWidthPx;
  const rawPaneWidth =
    controlledPaneWidth !== undefined
      ? controlledPaneWidth
      : uncontrolledPaneWidth;
  // The dynamic max needs the tool layout row's rendered width. Observed the
  // way the viewport observes its own (`viewportWidth` below): a ref plus a
  // ResizeObserver, held as state so aria-valuemax and the clamp re-derive on
  // a container resize. `null` until the observer's first delivery — jsdom,
  // SSR, and the pre-mount render all live here — and while unmeasured the
  // bounds degrade to the floor alone: `clampPaneWidth` treats `max: null`
  // as "no ceiling", because clamping to an unmeasured guess would report a
  // width nobody chose (the rule is stated on `PaneWidthBounds`).
  //
  // A CALLBACK ref rather than an effect over a plain one: the layout row
  // mounts and unmounts with the panel (`toolPanel={false}`, an emptied
  // roster), and a mount-time effect would never see a later attach.
  const [toolLayoutWidth, setToolLayoutWidth] = useState<number | null>(null);
  const toolLayoutObserverRef = useRef<ResizeObserver | null>(null);
  const observeToolLayout = useCallback((el: HTMLDivElement | null) => {
    toolLayoutObserverRef.current?.disconnect();
    toolLayoutObserverRef.current = null;
    if (el === null || typeof ResizeObserver === "undefined") {
      setToolLayoutWidth(null);
      return;
    }
    const read = () =>
      setToolLayoutWidth(el.clientWidth === 0 ? null : el.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    toolLayoutObserverRef.current = observer;
  }, []);
  const pivotSettings =
    !!pivot &&
    activeToolSection === "pivot" &&
    (!toolPanelConfig?.sections || toolPanelConfig.sections.includes("pivot"));
  const paneBounds = useMemo(() => {
    if (toolLayoutWidth === null) {
      return { min: PANE_MIN_WIDTH_PX, max: null };
    }
    // The grid keeps `surface − rail − pane`: 36 mirrors the rail's
    // stylesheet `inline-size` (grid.css; 44 on a coarse pointer, which takes
    // 8 from the floor), and 160 is the grid-area floor —
    // room for one 40px-minimum column beside a pinned selection column with
    // the scrollbar's gutter, a UX floor rather than a contract. `max` never
    // drops below `min`, or a small container would make the clamp oscillate.
    // The pivot needs both a label and a usable measure. An ongoing
    // resize must not push its own handle into the temporary drawer.
    const max = Math.max(
      PANE_MIN_WIDTH_PX,
      toolLayoutWidth - 36 - (pivotSettings ? 320 : 160),
    );
    return { min: PANE_MIN_WIDTH_PX, max };
  }, [toolLayoutWidth, pivotSettings]);
  const appliedPaneWidth =
    rawPaneWidth === null
      ? pivotSettings && paneBounds.max !== null && paneBounds.max < 264
        ? paneBounds.max
        : null
      : clampPaneWidth(rawPaneWidth, paneBounds);
  // Clamp-and-report (spec A4): an incoming controlled/default width outside
  // bounds renders clamped, and the clamped value is reported back so a
  // persisted layout converges on what is actually drawn. The callback rides
  // a ref so an inline `toolPanel={{...}}` object — a new identity every
  // render — cannot re-fire the report; the effect keys on the widths alone.
  const paneWidthChangeRef = useRef(toolPanelConfig?.onPaneWidthChange);
  useEffect(() => {
    paneWidthChangeRef.current = toolPanelConfig?.onPaneWidthChange;
  });
  useEffect(() => {
    if (rawPaneWidth === null || appliedPaneWidth === null) return;
    if (appliedPaneWidth === rawPaneWidth) return;
    paneWidthChangeRef.current?.(appliedPaneWidth);
  }, [rawPaneWidth, appliedPaneWidth]);
  // `toolPanelSections` — the descriptor array — is declared further down,
  // beside `labelForColumn`: the columns section needs the grid handle and the
  // label resolver, neither of which exists yet at this point in the
  // component.
  const measuredRowKeysRef = useRef<Record<string, string>>({});
  // Re-runs the measurement effect after layout moved without a render.
  const [, remeasure] = useReducer((count: number) => count + 1, 0);
  const rowNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const cellNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const columnMenuButtonNodesRef = useRef<Map<string, HTMLButtonElement>>(
    new Map(),
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  // The focus-follow bookkeeping. Declared up here with the node maps rather
  // than beside the effect that reads them, because `registerCell` — a cell
  // ref callback, which runs during the commit that unmounts a row — has to
  // re-arm a pending move when the cursor's cell is torn out from under it.
  const focusFollowAddressRef = useRef<string | null>(null);
  const pendingFocusFollowRef = useRef<string | null>(null);
  /** Set by `registerCell` when the cursor's own cell is torn out under it. */
  const focusLostToUnmountRef = useRef(false);
  /**
   * Column-header `<button>` nodes, by column id — the header's equivalent of
   * `cellNodesRef`, and what the focus-follow effect focuses when the cursor
   * sits on `{kind: "header"}`. Keyed by column id alone because there is only
   * ever one header row.
   */
  const headerCellNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const registerHeaderCell = useCallback(
    (columnId: string, node: HTMLButtonElement | null) => {
      if (node === null) {
        headerCellNodesRef.current.delete(columnId);
      } else {
        headerCellNodesRef.current.set(columnId, node);
      }
    },
    [],
  );
  const pendingGroupingFocusRef = useRef<PendingGroupingFocusRequest | null>(
    null,
  );
  const dragAnchorRef = useRef<PretableCellAddress | null>(null);
  // Set when a pointer-drag extended the selection past its origin cell. The
  // click that ends such a drag is a range selection, not a row activation.
  const dragExtendedRef = useRef(false);
  const dragStartSelectionRef = useRef<PretableSelectionState | null>(null);
  // The anchor cell's onPointerDown (below) does NOT call
  // setPointerCapture — see ./marquee-drag.ts for why. Instead it attaches
  // pointermove/pointerup/pointercancel listeners to `window` for the
  // duration of the drag, so hovered-cell resolution reads the real,
  // normally-hit-tested `event.target` via `cellAddressFromElement` (no
  // capture retargeting to work around, no `document.elementFromPoint`
  // needed). dragFrameRef/dragPointerTargetRef/dragLastHoverKeyRef throttle
  // that resolution to once per animation frame (the same "stash the latest
  // input, run at most one pending frame" idiom `createGroupPanelAutoscroll`
  // uses in group-panel-scroll.ts) and dedupe consecutive resolutions to the
  // same cell. dragRemoveListenersRef holds the teardown for the window
  // listeners the in-flight drag installed, so every place a drag can end —
  // pointerup, pointercancel, the Esc-cancel handler below, and unmount — can
  // detach them the same way.
  const dragFrameRef = useRef<number | null>(null);
  const dragPointerTargetRef = useRef<Element | null>(null);
  const dragLastHoverKeyRef = useRef<string | null>(null);
  const dragRemoveListenersRef = useRef<(() => void) | null>(null);
  // A drag that is still in flight when the surface unmounts (e.g. the
  // consuming app navigates away mid-gesture) would otherwise leak the
  // pending frame and the window listeners — pointerup/pointercancel never
  // arrive to clean them up.
  useEffect(() => {
    return () => {
      if (dragFrameRef.current !== null) {
        cancelAnimationFrame(dragFrameRef.current);
      }
      dragRemoveListenersRef.current?.();
      dragRemoveListenersRef.current = null;
    };
  }, []);
  const lastCheckedRowAnchorRef = useRef<PretableRowId | null>(null);
  // Every density read below resolves against `viewportRef` — the grid's own
  // element — not `<html>`. The tokens are CSS custom properties and inherit,
  // so this is the value the rows are actually PAINTED with, whether the
  // consumer put `data-density` on the root or on a wrapper around this grid.
  // Reading the root instead meant a wrapper-scoped grid painted at one density
  // and virtualized at another.
  const groupHeaders = useColumnGroups(
    columnGroups,
    collapsedColumnGroupIds,
    defaultCollapsedColumnGroupIds,
    onCollapsedColumnGroupIdsChange,
  );
  const groupNavigation = useRef<GroupNavigation | null>(null);
  const columnGroupDepth = groupHeaders.tree.depth;
  const checkTarget = useResolvedPx(
    "--pretable-check-target",
    0,
    !!rowSelectionColumn?.groupSelection,
    viewportRef,
  );
  const { headerHeight: themeHeaderHeight } = useResolvedHeights(
    undefined,
    undefined,
    viewportRef,
  );
  // The floor every measured row is clamped to, and the height an unmeasured
  // one is drawn at. Read through the same store as the header height, so a
  // density or theme flip on the grid's element or any of its ancestors
  // re-renders and re-measures.
  //
  // The fallback is DEFAULT_ROW_HEIGHT rather than `useResolvedHeights`'s 32,
  // deliberately: this is the no-theme path, and 44 is what an unthemed grid
  // has always rendered. `getDensityHeights`'s documented 32 is a different
  // question (what a caller reading density into their own layout should
  // assume) and is left alone here.
  const leafHeaderHeight = Math.max(themeHeaderHeight, checkTarget);
  const themeRowHeight = useResolvedPx(
    "--pretable-row-height",
    DEFAULT_ROW_HEIGHT,
    true,
    viewportRef,
  );
  const rowHeightFloor = Math.max(themeRowHeight, checkTarget);
  // The panel eats into `viewportHeight` instead of extending past it, so the
  // surface occupies the same box whether or not it is enabled. Zero when
  // disabled, which keeps every height below bit-for-bit what it was.
  const groupPanelEnabled = groupPanel?.enabled ?? false;
  const resolvedGroupPanelHeight = useResolvedPx(
    "--pretable-group-panel-height",
    GROUP_PANEL_HEIGHT,
    groupPanelEnabled,
    viewportRef,
  );
  const groupPanelHeight = groupPanelEnabled ? resolvedGroupPanelHeight : 0;
  const summaryCount = Number(!!summaries?.filtered) + Number(!!summaries?.all);
  const [summaryMeasurement, setSummaryMeasurement] = useState({
    count: 0,
    height: 0,
  });
  const summaryHeight =
    summaryCount === 0
      ? 0
      : summaryMeasurement.count === summaryCount
        ? summaryMeasurement.height
        : summaryCount * (28 + rowHeightFloor);
  const onSummaryHeightChange = useCallback(
    (height: number) => {
      setSummaryMeasurement((previous) =>
        previous.count === summaryCount && previous.height === height
          ? previous
          : { count: summaryCount, height },
      );
    },
    [summaryCount],
  );
  const [checksHeight, setChecksHeight] = useState(0);
  const [findHeight, setFindHeight] = useState(0);
  const [statisticsHeight, setStatisticsHeight] = useState(0);
  const groupHeight = Math.max(24, leafHeaderHeight - 12);
  const groupOffset = columnGroupDepth * groupHeight;
  const headerHeight = leafHeaderHeight + groupOffset;
  const scrollViewportHeight = Math.max(
    viewportHeight -
      groupPanelHeight -
      summaryHeight -
      checksHeight -
      statisticsHeight -
      findHeight,
    checksHeight || statisticsHeight || findHeight
      ? headerHeight + rowHeightFloor
      : 0,
  );
  const bodyViewportHeight = Math.max(scrollViewportHeight - headerHeight, 0);
  // Depend on the primitive fields, not the rowSelectionColumn object: callers
  // typically pass it inline (`rowSelectionColumn={{ enabled: true }}`), so a new
  // object every render would churn effectiveColumns — and recreate the grid,
  // discarding selection/focus — on every streamed row update.
  const rowSelectEnabled = rowSelectionColumn?.enabled ?? false;
  const grant = rowSelectionColumn?.groupSelection;
  const eligibility = rowSelectionColumn?.eligibility;
  const restricted = eligibility !== undefined;
  if (
    restricted &&
    (!grant || !rowSelectEnabled || typeof eligibility !== "function")
  )
    throw new TypeError(
      "eligibility must be a function on an enabled column with groupSelection.",
    );
  if (grant !== undefined)
    validateGroupSelection(
      grant,
      !!onRowSelectionChange || state?.rowSelection !== undefined,
    );
  const owner = grant?.owner;
  const generation = grant?.generation;
  const checkStore = useMemo(() => {
    // A different explicit model is a fresh session even with an unchanged grant.
    void model;
    // A policy toggle changes the grant. Inline callback identity does not.
    void restricted;
    return owner !== undefined && generation !== undefined && rowSelectEnabled
      ? createCheckStore<TRowId>({
          owner,
          generation,
          scope: "matching",
          coverage: "complete",
        })
      : undefined;
  }, [owner, generation, rowSelectEnabled, model, restricted]);
  const rowSelectWidth =
    rowSelectionColumn?.width ?? (checkStore ? 48 : undefined);
  const rowSelectPinned = rowSelectionColumn?.pinned;
  const defaultTreeWidth = restricted ? 306 : checkStore ? 248 : 220;
  // A new accessor invalidates a live report. Retain synthesized property
  // readers across presentation changes, bounded by the current column set.
  const [beginReaders] = useState(() => {
    const helper = createColumnHelper<Record<string, string>>();
    let readers = new Map<string, (row: TRow) => unknown>();
    return () => {
      const previous = readers;
      readers = new Map();
      return (id: string) => {
        const read =
          previous.get(id) ??
          (helper.accessor(id, { type: "text" }).accessor as (
            row: TRow,
          ) => unknown);
        readers.set(id, read);
        return read;
      };
    };
  });
  const authoritativeColumns = useMemo<PretableColumn<TRow>[]>(() => {
    if (model !== undefined) {
      // A model's columns are SCHEMA columns (they carry `accessor`/`value`),
      // not React presentation columns. Naming them as such is what lets the
      // merge below typecheck: reading them as `PretableColumn` first threw
      // away the very fields the merge reads back out.
      const schema =
        model.getColumns() as unknown as readonly ModelSchemaColumn<TRow>[];
      return columns.length === 0
        ? (schema as unknown as PretableColumn<TRow>[])
        : (mergeModelPresentationColumnsForTesting(
            schema,
            columns,
          ) as unknown as PretableColumn<TRow>[]);
    }
    const propertyReader = beginReaders();
    return columns.map((source) => {
      const current = source as PretableColumn<TRow> & {
        readonly accessor?: (row: TRow) => unknown;
        readonly accessorKey?: string;
        readonly value?: (row: TRow) => unknown;
      };
      if (current.accessor !== undefined) return current;
      const accessor = current.value ?? propertyReader(current.id);
      return {
        ...current,
        // PROP-ONLY BY DESIGN. This infers a column TYPE from the DECLARED
        // aggregate, and a type is a statement about the column's values, not
        // about the total drawn on a group row. A tool-panel override says
        // "total this differently", never "these cells are numbers now", so it
        // deliberately does not reach here.
        type:
          current.type ??
          (current.aggregate === "sum" || current.aggregate === "avg"
            ? "number"
            : "text"),
        accessorKey: current.value === undefined ? current.id : undefined,
        accessor,
        value: accessor,
      } as PretableColumn<TRow>;
    });
  }, [columns, model, beginReaders]);
  if (rangeEdit !== undefined)
    assertRangeEdit(rangeEdit, authoritativeColumns, history);
  const [valueFormatterCache] = useState(createValueFormatterCache);
  const valueFormatters = useMemo(
    () => valueFormatterCache.resolve(authoritativeColumns, locale),
    [authoritativeColumns, locale, valueFormatterCache],
  );
  /*
   * The LIVE `hideGroupedColumns`, mirrored out of the grid core.
   *
   * `resolveEffectiveColumns` below is handed to `usePretable` as
   * `ɵvisualColumns` and called DURING that hook — so the value it reads has
   * to be available before the hook runs, and the grid core is created inside
   * it. This mirror bridges that: seeded from the prop (which also seeds the
   * engine, so the two agree on the first render), then fed synchronously by a
   * grid-core subscription installed once the core exists. A grid-core
   * listener runs inside `publish`, so a `setHideGroupedColumns` write lands
   * here before React re-renders, and the new drawn column set is resolved in
   * that same render rather than one behind.
   *
   * Not `useSyncExternalStore` against the core itself: that would need the
   * core's `subscribe` at this point in the hook order, which is exactly what
   * is not available yet.
   */
  const [hideGroupedMirror] = useState(() =>
    createSurfaceMirror(hideGroupedColumns),
  );
  const effectiveHideGroupedColumns = useSyncExternalStore(
    hideGroupedMirror.subscribe,
    hideGroupedMirror.getState,
    hideGroupedMirror.getState,
  );
  const resolveEffectiveColumns = useCallback(
    (currentQuery: { readonly rowGroups: readonly { columnId: string }[] }) => {
      const requestedRowGroups = currentQuery.rowGroups.map(
        (entry) => entry.columnId,
      );
      const groupedIds = new Set(requestedRowGroups);
      const visibleAuthoritative =
        // ENGINE-AWARE. The prop is only the seed; a tool panel writing
        // `setHideGroupedColumns` has to move the drawn set without any prop
        // changing. `=== false` and not `!hideGrouped`: the engine leaves the
        // key ABSENT when nobody has stated a preference, and absent means the
        // default, which is ON.
        requestedRowGroups.length === 0 || effectiveHideGroupedColumns === false
          ? authoritativeColumns
          : authoritativeColumns.filter((column) => !groupedIds.has(column.id));
      const base =
        requestedRowGroups.length === 0
          ? visibleAuthoritative
          : [
              {
                id: GROUP_COLUMN_ID,
                header: groupColumn?.header ?? "Group",
                value: SYNTHETIC_EMPTY_VALUE,
                widthPx: groupColumn?.widthPx ?? defaultTreeWidth,
                ...(groupColumn?.pinned === undefined
                  ? {}
                  : { pinned: groupColumn.pinned }),
                sortable: false,
                filterable: false,
              } satisfies PretableColumn<TRow>,
              ...visibleAuthoritative,
            ];
      if (!rowSelectEnabled) return base;
      const synth: PretableColumn<TRow> = {
        id: ROW_SELECT_COLUMN_ID,
        header: "",
        type: "text",
        value: SYNTHETIC_EMPTY_VALUE,
        // An unpinned heading can scroll out of the plan. Reserve space for
        // its reason up front so scrolling does not shift the column layout.
        widthPx:
          restricted && (!requestedRowGroups.length || !groupColumn?.pinned)
            ? Math.max(
                requestedRowGroups.length ? 96 : 136,
                rowSelectWidth ?? 0,
              )
            : (rowSelectWidth ?? 36),
        sortable: false,
        filterable: false,
        ...((rowSelectPinned ?? true) ? { pinned: "left" } : {}),
      };
      return [synth, ...base];
    },
    [
      authoritativeColumns,
      effectiveHideGroupedColumns,
      defaultTreeWidth,
      groupColumn,
      rowSelectEnabled,
      restricted,
      rowSelectWidth,
      rowSelectPinned,
    ],
  );
  if (
    (quickFilter === true && !model?.ɵquickFilter) ||
    (model && ((quickFilter && quickFilter !== true) || query || onQueryChange))
  )
    throw new TypeError(
      "An explicit model owns its Quick Filter grant and query.",
    );
  const [quickOwner] = useState(() => ({}));
  const quickPresentation = useRef<Presentation<TRow>>(undefined);
  const completeInput =
    resultMeta?.window === undefined &&
    (resultMeta?.total === undefined ||
      (resultMeta.total.kind === "exact" &&
        resultMeta.total.count ===
          (model?.getState().snapshot.sourceRowCount ?? rows.length))) &&
    processing?.filter !== "external" &&
    processing?.sort !== "external" &&
    !(
      summaries?.all?.authority === "engine" &&
      summaries.all.completeness === "partial"
    ) &&
    !(
      summaries?.filtered?.authority === "engine" &&
      summaries.filtered.completeness === "partial"
    );
  const rowsGrant =
    completeInput && quickFilter !== true ? quickFilter : undefined;
  const controlledText = query?.quickFilterText;
  const invalidControlledText = useMemo(
    () =>
      !!rowsGrant &&
      !!controlledText &&
      overLimit(
        controlledText,
        new Intl.NumberFormat(locale).resolvedOptions().locale,
      ),
    [rowsGrant, controlledText, locale],
  );
  // A host must deliberately publish a new query after changing access.
  // Reusing the old prop object cannot authorize text in a new session.
  const [authority, setAuthority] = useState(() => ({
    grant: rowsGrant,
    query: rowsGrant ? query : undefined,
    held: false,
  }));
  const grantChanged =
    authority.grant !== rowsGrant &&
    !(authority.grant && rowsGrant && sameGrant(authority.grant, rowsGrant));
  const held =
    !!controlledText &&
    (controlledText.length > 512 || !!controlledText.trim()) &&
    authority.query === query &&
    (grantChanged || authority.held);
  if (
    grantChanged ||
    (authority.query !== query && (rowsGrant || authority.held))
  ) {
    setAuthority({ grant: rowsGrant, query, held });
  }
  const localQuery = useMemo(
    () =>
      held && query
        ? {
            sort: query.sort,
            filters: query.filters,
            rowGroups: query.rowGroups,
          }
        : query,
    [held, query],
  );
  // WHY `as never` STAYS (1 of 5 surviving in this file):
  //
  // Two things defeat an honest annotation here. The argument is a UNION (rows
  // mode | model mode, chosen at runtime), and overload resolution cannot pick
  // an overload for a union; and `ɵvisualColumns` — the internal hook that
  // lets the surface draw the synthetic group/row-select columns — is declared
  // only on `usePretable`'s IMPLEMENTATION signature, on no public overload.
  // So there is no public overload this call can be written against.
  //
  // The fix is an `@internal` entry point on `usePretable` taking exactly this
  // union. Deliberately NOT done by widening a public overload: a public
  // overload loose enough to accept these value-erased options would also
  // start accepting consumer calls the strict overloads currently reject,
  // trading a cast here for lost checking at every call site.
  const indexed = usePretable(
    (model === undefined
      ? {
          rows,
          columns: authoritativeColumns,
          getRowId,
          ɵquickFilter: rowsGrant,
          ɵquickFilterOwner: quickOwner,
          ɵimmutableBatchRows: batchEdit !== undefined,
          ɵquickFilterPresentation: quickPresentation,
          ɵinvalidQuickFilterText: invalidControlledText && !held,
          aggregateFilteredRows,
          // Rows-mode only. `processing.filter === "external"` says the caller
          // already chose these records, so the owned model publishes
          // `query.filters` without re-applying them; the model branch below
          // deliberately omits it.
          ɵfilterAuthority: processing?.filter ?? "engine",
          // Same rule, one axis over: `processing.sort === "external"`
          // says the caller already ranked these records.
          ɵsortAuthority: processing?.sort ?? "engine",
          ...(localQuery === undefined ? {} : { query: localQuery }),
          ...(initialExpansion === undefined ? {} : { initialExpansion }),
          viewportHeight: bodyViewportHeight,
          viewportWidth: viewportWidth || undefined,
          overscan,
          ...(onQueryChange === undefined ? {} : { onQueryChange }),
          ɵvisualColumns: resolveEffectiveColumns,
          // SEED only, spread-or-omit so an unstated prop leaves the engine
          // key absent rather than `false`.
          ...(hideGroupedColumns === undefined
            ? {}
            : { ɵhideGroupedColumns: hideGroupedColumns }),
          // Handed in so the hook can remember which window landed WITH the
          // rows the model holds — see `RowsWriteState.coherentWindowStart`.
          // The model branch omits it: a consumer-supplied model has no `rows`
          // prop, so nothing can be refused and nothing can go incoherent.
          ...(resultMeta?.window?.start === undefined
            ? {}
            : { ɵwindowStart: resultMeta.window.start }),
        }
      : {
          model,
          columns: columns.length === 0 ? undefined : columns,
          viewportHeight: bodyViewportHeight,
          viewportWidth: viewportWidth || undefined,
          overscan,
          ɵvisualColumns: resolveEffectiveColumns,
          ...(hideGroupedColumns === undefined
            ? {}
            : { ɵhideGroupedColumns: hideGroupedColumns }),
        }) as never,
  ) as unknown as PretableModel<
    TRow,
    PretableRowId,
    readonly PretableColumn<TRow>[]
  > & {
    /** @internal See {@link WindowState} in `pretable-model.ts`. */
    readonly setWindowState: (next: WindowState) => void;
    /**
     * @internal The last coherent `(rows, window)` pair. See `RowsWriteState`
     * in `use-pretable.ts`. Inert in model mode, which has no `rows` prop to
     * reject.
     */
    readonly ɵrowsWrite: {
      readonly rejectedRows: unknown;
      readonly coherentWindowStart: number | undefined;
    };
  };
  const { renderSnapshot, rowModelSnapshot } = indexed;
  const rowsWrite = indexed.ɵrowsWrite;
  // Whether the array being rendered RIGHT NOW is the one the row model
  // refused, so the model is holding records this `rows` prop does not
  // describe. An identity comparison, not a flag: an array that has only just
  // arrived has not been refused, whatever happened to its predecessor.
  const rowsWriteRejected = rows === rowsWrite.rejectedRows;
  const presentationQuery =
    renderSnapshot.modelSnapshot?.query ?? rowModelSnapshot.query;
  const effectiveColumns = useMemo(
    () => resolveEffectiveColumns(presentationQuery),
    [presentationQuery, resolveEffectiveColumns],
  );
  const indexedGrid = indexed.grid;
  /*
   * Feed the mirror from the engine. A grid-core listener fires synchronously
   * inside `publish`, so by the time React re-renders for the same write the
   * mirror already holds the new value. Re-reads on subscribe as well as on
   * notify, which is what makes a StrictMode remount (and any future core
   * swap) resynchronise rather than keep a stale value.
   */
  useLayoutEffect(() => {
    const read = () => {
      hideGroupedMirror.set(indexedGrid.getState().hideGroupedColumns);
    };
    read();
    return indexedGrid.subscribe(read);
  }, [hideGroupedMirror, indexedGrid]);
  /*
   * The prop is the SEED, but a consumer who keeps driving it declaratively is
   * still obeyed: a changed prop is written onto the engine, exactly as a
   * changed `columns` prop is written onto the column layout. Skipped on the
   * first commit (the ref starts at the mount value, which already seeded the
   * core) and skipped for `undefined`, because there is no write that restores
   * "absent" and inventing `false` there would flip the default.
   */
  const lastHideGroupedProp = useRef(hideGroupedColumns);
  useLayoutEffect(() => {
    if (lastHideGroupedProp.current === hideGroupedColumns) return;
    lastHideGroupedProp.current = hideGroupedColumns;
    if (hideGroupedColumns === undefined) return;
    indexedGrid.setHideGroupedColumns(hideGroupedColumns);
  }, [hideGroupedColumns, indexedGrid]);
  // The tool panel's reset baseline: the engine layout as of the SURFACE's
  // first render — already normalized (pins regrouped, synthetic columns
  // placed) and already the prop-declared order/pin/visibility, because the
  // grid core is seeded from `effectiveColumns` at store creation. Captured
  // here rather than in the columns section because the section unmounts with
  // the pane; a section-mount capture would adopt whatever mutations preceded
  // a reopen as "initial".
  const initialColumnLayoutRef = useRef<
    readonly Readonly<{
      id: string;
      pinned?: "left" | "right";
      hidden?: boolean;
    }>[]
  >(null);
  if (initialColumnLayoutRef.current === null) {
    initialColumnLayoutRef.current = indexedGrid.getState().columnLayout;
  }
  // The reset baseline's AUTO-WIDTH half, captured at the same instant for
  // the same reason. At first render the set is exactly the store's
  // constructor rule — "columns without a declared `widthPx`" — read from
  // the store itself rather than re-derived here, so the rule has one home.
  // The facade's internal auto-width read seam, unwrapped once: the reader
  // object is created with the facade and shares its lifetime, so this is a
  // STABLE HANDLE by the descriptor memo's DEPS RULE — the SET behind it is
  // engine-ish state that consumers (the columns section's toggle, the
  // capture below) reach through subscribe/getState, never as a baked value.
  const autoWidthReader = (
    indexedGrid as unknown as { readonly ɵautoWidths: AutoWidthSetReader }
  ).ɵautoWidths;
  const initialAutoWidthIdsRef = useRef<ReadonlySet<string>>(null);
  if (initialAutoWidthIdsRef.current === null) {
    initialAutoWidthIdsRef.current = autoWidthReader.getState();
  }
  // The cell-edit controller owns a token for its UI lifecycle, but explicit
  // model writes happen inside its awaited commit callback — before the
  // controller gets a chance to check that token. Keep a surface-side token at
  // the transaction boundary as well. Every edit session transition, model
  // replacement and unmount invalidates work that was awaiting the write gate.
  const editOperationTokenRef = useRef(0);
  const editSessionSequenceRef = useRef(0);
  const [editSession, setEditSession] = useState<{
    readonly activeToken: number | null;
    readonly typedToken: number | null;
  }>({ activeToken: null, typedToken: null });
  const editSessionRef = useRef(editSession);
  const editControllerRef = useRef<{
    cancel(): void;
    cancelHistoryEdit(): void;
    invalidate(): void;
  } | null>(null);
  const replacedControllerSessionTokenRef = useRef<number | null>(null);
  const priorHistoryRef = useRef(history);
  const beginEditWithSession = useCallback(
    (
      input: Parameters<typeof indexedGrid.beginEdit>[0],
      seededFromTyping: boolean,
    ) => {
      const sessionToken = (editSessionSequenceRef.current += 1);
      const nextSession = {
        activeToken: sessionToken,
        typedToken: seededFromTyping ? sessionToken : null,
      };
      editSessionRef.current = nextSession;
      setEditSession(nextSession);
      editOperationTokenRef.current += 1;
      indexedGrid.beginEdit(input);
    },
    [indexedGrid],
  );
  const resetEditorComposition = useCallback(() => {
    if (composingEditor.current) {
      composingEditor.current = false;
      stopComposition();
      setRangeComposing(false);
    }
  }, [stopComposition]);
  const endEditSession = useCallback(() => {
    resetEditorComposition();
    editSessionSequenceRef.current += 1;
    const nextSession = { activeToken: null, typedToken: null };
    editSessionRef.current = nextSession;
    setEditSession(nextSession);
    editOperationTokenRef.current += 1;
    indexedGrid.cancelEdit();
  }, [indexedGrid, resetEditorComposition]);
  const cancelControllerEdit = useCallback(() => {
    const controller = editControllerRef.current;
    if (controller === null) endEditSession();
    else controller.cancel();
  }, [endEditSession]);
  const editModelIdentityRef = useRef(indexed.rowModel);
  useLayoutEffect(() => {
    editModelIdentityRef.current = indexed.rowModel;
    editOperationTokenRef.current += 1;
    return () => {
      editOperationTokenRef.current += 1;
    };
  }, [indexed.rowModel]);
  useEffect(() => {
    if (allColumnsAutoWidth) indexedGrid.setAllColumnsAutoWidth(true);
  }, [allColumnsAutoWidth, indexedGrid]);
  const indexedSnapshot = indexed.gridSnapshot;
  const activeChecks = useRef(checkStore);
  useInsertionEffect(() => {
    activeChecks.current = checkStore;
    if (restricted)
      return () => {
        measuredRowKeysRef.current = {};
      };
  }, [checkStore, restricted]);
  useGroupMask(groupHeaders, indexedGrid, indexedSnapshot.columnLayout);
  // What `state.rowSelection` last WROTE, and what it wrote it against. See
  // {@link PretableSurfaceState.rowSelection}: re-asserting an unchanged
  // request on every render would fight `onRowSelectionChange`, which fires
  // from an effect and so is always one render behind the gesture.
  const appliedRowSelectionRef = useRef<{
    readonly requested: PretableRowSelectionState<TRowId>;
    readonly snapshot: object;
  } | null>(null);
  useLayoutEffect(() => {
    if (!checkStore) return;
    // A prior opt-out configuration can have an indexed symbolic selection.
    // Retire that slice once. Subsequent cell writes see an empty core set.
    appliedRowSelectionRef.current = null;
    indexedGrid.setRowSelection({ kind: "explicit", rowIds: [] });
  }, [checkStore, indexedGrid]);
  const hostSelection = state?.selection;
  const writeHostSelection = useCallback(() => {
    if (hostSelection !== undefined) {
      indexedGrid.setSelection({
        rows: indexedGrid.getState().selection.rows,
        ranges: hostSelection.ranges.map(inflateIndexedRange),
        anchor:
          hostSelection.anchor === null
            ? null
            : {
                rowId: hostSelection.anchor.rowId,
                columnId: hostSelection.anchor.columnId,
              },
      });
    }
  }, [hostSelection, indexedGrid]);
  useLayoutEffect(() => {
    if (state === null || state === undefined) return;
    if (state.focus !== undefined) {
      const ref = state.focus.ref;
      if (ref === null || state.focus.columnId === null) {
        indexedGrid.setFocus({ ref: null, columnId: null });
      } else if (ref.kind === "header") {
        // A controlled header address is accepted as-is. The validation below
        // asks the row model whether the row still exists, and the header is
        // not a row — `indexOf` would answer -1 for a perfectly valid address
        // and this write-back would clear the consumer's own focus on the
        // first render.
        indexedGrid.setFocus({ ref, columnId: state.focus.columnId });
      } else {
        const visibleRef = rowModelSnapshot.indexOf(ref) >= 0 ? ref : null;
        indexedGrid.setFocus({
          ref: visibleRef,
          columnId: visibleRef === null ? null : state.focus.columnId,
        });
      }
    }
    writeHostSelection();
    if (state.rowSelection !== undefined) {
      const applied = appliedRowSelectionRef.current;
      if (
        applied === null ||
        applied.snapshot !== rowModelSnapshot ||
        !sameRowSelectionRequest(applied.requested, state.rowSelection)
      ) {
        appliedRowSelectionRef.current = {
          requested: state.rowSelection,
          snapshot: rowModelSnapshot,
        };
        indexedGrid.setRowSelection(state.rowSelection);
      }
    }
    const layout = indexedGrid.getState().columnLayout;
    if (state.columnOrder !== undefined) {
      // The controlled vocabulary is DRAWN: `onColumnOrderChange` reports
      // visible ids only, so a round-tripping consumer never names a hidden
      // column. The engine's `setColumnOrder` demands the full roster, so the
      // hidden ids are spliced back at their prior relative positions. A
      // full-roster order (hidden ids included) is also accepted verbatim.
      const currentIds = new Set(layout.map((column) => column.id as string));
      const visible = layout.filter((column) => column.hidden !== true);
      const visibleIds = new Set(visible.map((column) => column.id as string));
      if (
        state.columnOrder.length === layout.length &&
        state.columnOrder.every((columnId) => currentIds.has(columnId))
      ) {
        indexedGrid.setColumnOrder(state.columnOrder);
      } else if (
        state.columnOrder.length === visible.length &&
        state.columnOrder.every((columnId) => visibleIds.has(columnId))
      ) {
        indexedGrid.setColumnOrder(
          withHiddenIdsSpliced(layout, state.columnOrder),
        );
      }
    }
    for (const [columnId, width] of Object.entries(state.columnWidths ?? {})) {
      if (typeof width === "number") {
        indexedGrid.setColumnWidth(columnId, width);
      }
    }
    for (const [columnId, pinned] of Object.entries(state.columnPinned ?? {})) {
      if (pinned === "left" || pinned === "right" || pinned === null) {
        indexedGrid.setColumnPinned(columnId, pinned);
      }
    }
  }, [indexedGrid, query, rowModelSnapshot, state, writeHostSelection]);
  const loadDistinctValues = useCallback(
    (columnId: string) =>
      // `PretableDistinctColumnIdOf<TColumns>` admits only columns whose value
      // type is statically a primitive/Date. The surface's columns are
      // runtime-supplied and value-erased, so it resolves to `never` — and
      // `as never` is the only cast that satisfies a `never` parameter. Fixing
      // this means a value-erased entry point on the row model, in
      // `packages/row-model`.
      indexed.rowModel.distinctValues(columnId as never, {
        population: "all",
        limit: 1_000,
      }) as unknown as PretableDistinctValueQuery<string>,
    [indexed.rowModel],
  );
  const snapshot = useMemo(() => {
    // TREE-AWARE, by passing through: the filter tree reaches the chrome
    // exactly as the model holds it — leaves, groups and nesting intact.
    const filters = asSurfaceNodes(rowModelSnapshot.query.filters);
    const ranges = indexedSnapshot.selection.ranges.map(flattenIndexedRange);
    const ref = indexedSnapshot.focus.ref;
    return {
      viewport: indexedSnapshot.viewport,
      sort: rowModelSnapshot.query.sort.map((entry) => ({
        columnId: entry.columnId as string,
        direction: entry.direction,
      })),
      filters,
      rowGroups: (
        rowModelSnapshot.query.rowGroups as readonly {
          readonly columnId: string;
        }[]
      ).map((entry) => entry.columnId as string),
      focus: {
        ref,
        // See the matching derivation on the facade snapshot: a header cursor
        // has no flat row address, and `null` is what makes every downstream
        // `focus.rowId !== null` guard decline to treat it as a row.
        rowId:
          ref === null || ref.kind === "header"
            ? null
            : ref.kind === "data"
              ? ref.rowId
              : ref.groupId,
        columnId: indexedSnapshot.focus.columnId as string | null,
      },
      selection: {
        rows: indexedSnapshot.selection.rows,
        ranges,
        anchor:
          indexedSnapshot.selection.anchor === null
            ? null
            : {
                rowId: indexedSnapshot.selection.anchor.rowId,
                columnId: indexedSnapshot.selection.anchor.columnId as string,
              },
      },
      editing:
        indexedSnapshot.editing === null
          ? null
          : {
              rowId: indexedSnapshot.editing.rowId,
              columnId: indexedSnapshot.editing.columnId as string,
              draft: indexedSnapshot.editing.value,
              status: indexedSnapshot.editing.status,
              ...(indexedSnapshot.editing.error === undefined
                ? {}
                : { error: indexedSnapshot.editing.error }),
            },
      totalRowCount: rowModelSnapshot.sourceRowCount,
    };
  }, [indexedSnapshot, rowModelSnapshot]);

  // Keep planner coordinates positive while browsers scroll RTL tables
  // toward negative offsets. Use this convention across all three strips.
  const logical = !!checkStore;
  // The DOM is the source of user scroll INPUT, but it is not the only writer:
  // row anchoring can legitimately adjust the controller's global offset
  // after content above the viewport changes. `usePretable` publishes that
  // adjustment into the grid snapshot; apply it to the actual scroller before
  // paint so its next scroll event cannot reassert the stale pre-anchor value.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    if (viewport.scrollTop !== snapshot.viewport.scrollTop) {
      viewport.scrollTop = snapshot.viewport.scrollTop;
    }
    const offset =
      logical && viewport.matches(":dir(rtl)")
        ? -snapshot.viewport.scrollLeft
        : snapshot.viewport.scrollLeft;
    if (viewport.scrollLeft !== offset) {
      viewport.scrollLeft = offset;
    }
  }, [logical, snapshot.viewport.scrollLeft, snapshot.viewport.scrollTop]);

  const surfaceContextRef = useRef({
    controlledQuery: localQuery,
    snapshot,
    rowModelSnapshot,
    columns: effectiveColumns,
    renderSnapshot,
  });
  useInsertionEffect(() => {
    surfaceContextRef.current = {
      controlledQuery: localQuery,
      snapshot,
      rowModelSnapshot,
      columns: effectiveColumns,
      renderSnapshot,
    };
  }, [
    effectiveColumns,
    renderSnapshot,
    rowModelSnapshot,
    snapshot,
    localQuery,
  ]);

  // See SurfaceExportContext. Written by a no-dep insertion effect further
  // down, once every value it names exists; `null` only in the window before
  // the first commit, which no caller can reach — `onGridReady` hands the
  // handle out from a layout effect, and layout effects run after insertion
  // effects on the same commit.
  const exportContextRef = useRef<SurfaceExportContext<
    TRow,
    TRowId,
    TColumns
  > | null>(null);
  // Event handlers and retained handles must see the last committed gate,
  // even when a model notification has not yet reached React.
  const batchRef = useRef<BatchController<TRow> | undefined>(undefined);
  const commandsAllowed = useRef<() => boolean>(() => false);
  const staleCells = useRef(false);
  const emitSelectionChange = (next: PretableSelectionState) => {
    if (!commandsAllowed.current()) return;
    onSelectionChange?.(
      next as unknown as PretableSelectionFor<TColumns, TRowId>,
    );
  };
  const emitSelectedRowIdChange = (id: string | null) => {
    if (commandsAllowed.current()) onSelectedRowIdChange?.(id as TRowId | null);
  };
  const exportCsv = useCallback(
    (options?: PretableCsvOptions<TRowId> & { onlySelected?: boolean }) => {
      const context = exportContextRef.current;
      /* c8 ignore next -- unreachable: see exportContextRef */
      const exportOwner = batchRef.current;
      const authorized = commandsAllowed.current;
      if (context === null || !authorized()) return;
      const { onlySelected, ...callOptions } = options ?? {};

      // Two ways to name a row set is one too many. Merging `rowIds` last made
      // `onlySelected` win and the caller's explicit set vanish with nothing
      // said — the same silent-narrowing this module refuses for an unknown
      // `columnIds`. Refuse it here too rather than pick a winner.
      //
      // Read the MERGED value, not the call's. A `rowIds` on `csvOptions` is
      // the same declaration made in a different place; guarding only the call
      // site left the surface-level one to be overwritten silently, which is
      // the very thing this throw exists to prevent.
      const declaredRowIds = callOptions.rowIds ?? context.csvOptions?.rowIds;
      if (onlySelected === true && declaredRowIds !== undefined) {
        throw new TypeError(
          "exportCsv: pass `onlySelected` or `rowIds`, not both — they are two " +
            "ways to choose the same thing, and silently preferring one would " +
            "drop rows the caller asked for.",
        );
      }

      // An undefined scope preserves the legacy empty-selection fallback.
      // An empty set is an explicit intersection and must stay empty.
      if (onlySelected && activeChecks.current !== checkStore) return;
      const deliveryScope = onlySelected ? checkStore?.output() : undefined;
      if (onlySelected && checkStore && !deliveryScope) return;
      const selected =
        onlySelected && !checkStore ? context.selectedRowIds() : undefined;
      const rowIds =
        deliveryScope?.ids ?? (selected && new Set<PretableRowId>(selected));
      const merged: PretableCsvOptions<PretableRowId> = {
        ...context.csvOptions,
        ...callOptions,
        ...(rowIds === undefined ? {} : { rowIds }),
      };
      const args: SerializeCsvArgs<
        TRow,
        PretableRowId,
        readonly PretableColumn<TRow>[]
      > = {
        rowModelSnapshot: surfaceContextRef.current.rowModelSnapshot,
        // Drawn order, not the prop's: a reorder or a pin moves columns here
        // and leaves the `columns` prop in declaration order, so a file built
        // from the prop disagrees with the screen the user exported.
        columns: context.columns,
        locale: context.locale,
        // Required by SerializeCsvArgs precisely so it cannot be skipped: a
        // window exported as if it were the population is the silent-partial
        // bug the whole module exists to refuse.
        scope: context.scope,
        options: merged,
      };
      const file = context.onExport
        ? context.onExport(
            args as unknown as SerializeCsvArgs<TRow, TRowId, TColumns>,
          )
        : serializeCsvWithValueFormatters(args, context.valueFormatters);
      // `null` cancels — either the consumer declined, or there was nothing to
      // write. Nothing is saved and nothing is announced.
      if (
        exportOwner !== batchRef.current ||
        file === null ||
        !authorized() ||
        !commandsAllowed.current() ||
        (deliveryScope && !deliveryScope.current())
      )
        return;
      const columnCount =
        merged.columnIds?.length ??
        context.columns.filter((column) => !isSyntheticColumnId(column.id))
          .length;
      const announceFailure = (err: unknown) => {
        if (deliveryScope && !deliveryScope.current()) return;
        if (exportOwner !== batchRef.current) return;
        console.warn("[pretable] csv export failed", err);
        scheduleAnnouncement(
          context.messages.exportFailedAnnouncement(),
          deliveryScope?.announce,
        );
      };
      // `saveFile` is typed `=> void | Promise<void>` and the SYNCHRONOUS form
      // is the common one — `defaultSaveFile` is entirely sync DOM work. A bare
      // `Promise.resolve(saveFile(file))` evaluates the call before wrapping
      // it, so a sync throw escaped past the failure branch: nothing warned,
      // nothing announced, and the rest of the event handler dead.
      //
      // Caught around the call rather than moved inside a `.then`, which would
      // have fixed it by deferring delivery a microtask. Delivery stays in the
      // click's own task on purpose — this path is deliberately built on
      // `<a download>` BECAUSE it survives an await, and quietly relying on
      // that would waste the one property the design was chosen for.
      let delivery: void | Promise<void>;
      try {
        delivery = (context.saveFile ?? defaultSaveFile)(file);
      } catch (err) {
        announceFailure(err);
        return;
      }
      // Two arguments to `then` rather than a trailing `catch`, so the failure
      // branch cannot also catch a throw from the SUCCESS branch — a message
      // factory that throws would otherwise announce "Export failed" over a
      // file that is already on disk.
      //
      // Which leaves the success branch to handle its own throw, or it becomes
      // an unhandled rejection. A consumer's broken `exportAnnouncement` is
      // their bug and it is named as theirs; what it must not do is rewrite a
      // delivered file into a failed one.
      Promise.resolve(delivery).then(() => {
        if (exportOwner !== batchRef.current) return;
        if (deliveryScope && !deliveryScope.current()) return;
        try {
          scheduleAnnouncement(
            context.messages.exportAnnouncement({
              rowCount: file.rowCount,
              columnCount,
              scope: file.scope,
              complete: file.complete,
              omissions: file.omissions,
            }),
            deliveryScope?.announce,
          );
        } catch (err) {
          console.warn(
            "[pretable] csv export announcement failed; the file was saved",
            err,
          );
        }
      }, announceFailure);
    },
    [scheduleAnnouncement, checkStore],
  );

  const pendingQueryRef = useRef<typeof rowModelSnapshot.query | null>(null);
  // `currentQuery` and `queryWith` sit OUTSIDE the grid facade's memo, though
  // the facade is their main caller. Everything they touch is stable —
  // `indexedGrid` and two refs — so hoisted they are stable too, which is
  // what lets the tool panel's descriptor memo hold the query write.
  //
  // Inside the facade's memo it would have been as unstable as
  // `effectiveColumns`, and that is a sharper edge than "it moves when the
  // columns do": `effectiveColumns` keys on `presentationQuery`, the
  // snapshot's query OBJECT, so it moves on any query change at all —
  // measured, adding a single filter with no grouping in play recomputes it
  // twice. The filters section's own writes would therefore have been the
  // main churn source, each commit invalidating the descriptor that produced
  // it.
  //
  // Every UI write MUST go through here rather than calling
  // `indexedGrid.setQuery` directly: `queryWith` owns `pendingQueryRef`, the
  // surface's record of a submitted query the model has not settled yet, and
  // a write that bypassed it would let the next commit on another axis
  // re-submit the value it just replaced. `applyRowGroups` was the last such
  // bypass; it now routes through here too, so no surface CHROME write path
  // skips the pending record. The public handle's `grid.setQuery` records
  // it too (see the `surfaceGrid` override below): a consumer's COMPLETE
  // query has nothing stale to resurrect itself, but its transition
  // supersedes any chrome write still in flight — leaving that chrome
  // query permanently unsettled and the pending record permanently stale
  // unless the consumer write takes the record over.
  const currentQuery = useCallback(() => {
    const capability = indexed.rowModel.ɵquickFilter;
    if (capability) {
      // The host may have replaced typed predicates while no text reader
      // was available. Clear must retain that latest authorized tree.
      return (
        surfaceContextRef.current.controlledQuery ?? capability.requestedQuery
      );
    }
    const current = surfaceContextRef.current.rowModelSnapshot.query;
    if (
      pendingQueryRef.current !== null &&
      JSON.stringify(pendingQueryRef.current) === JSON.stringify(current)
    ) {
      pendingQueryRef.current = null;
    }
    return pendingQueryRef.current ?? current;
  }, [indexed.rowModel]);
  const queryWith = useCallback(
    (parts: {
      filters?: readonly unknown[];
      sort?: readonly unknown[];
      rowGroups?: readonly unknown[];
      quickFilterText?: string;
    }) => {
      const current = currentQuery();
      const text = parts.quickFilterText ?? current.quickFilterText;
      const activeText = text && (text.length > 512 || text.trim());
      // A sort, filter edit or ungroup would resubmit this same text. While
      // the toolbar explains why it cannot run, refuse the entire proposal
      // before notifying observers. Quick Filter Clear is still available.
      if (activeText) {
        const scope = quickPresentation.current;
        if (!scope?.columns.length || overLimit(text, scope.locale))
          return false;
      }
      // Same `never` collapse as `distinctValues` above, one level up:
      // `PretableFilterFor`/`SortFor`/`RowGroupFor<TColumns>` each require the
      // column tuple to carry a static `accessor` return type and a literal
      // `type`. `queryWith` is fed by the filter menu and the sort/group UI,
      // which work from DRAWN column ids and runtime operand values, so all
      // three resolve to `never` here. Removing these needs either a loose
      // `setQuery` on the engine or the surface reconstructing the
      // discriminated filter union from runtime data — both outside this file.
      const next = {
        // TREE-AGNOSTIC PASS-THROUGH: an unnamed axis is re-submitted exactly
        // as the model holds it, groups and nesting included. Only the caller
        // that names `filters` decides what the tree becomes.
        filters: (parts.filters ?? current.filters) as never,
        sort: (parts.sort ?? current.sort) as never,
        rowGroups: (parts.rowGroups ?? current.rowGroups) as never,
        ...(activeText ? { quickFilterText: text } : {}),
      };
      const transition = indexedGrid.setQuery(
        indexed.rowModel.ɵquickFilter ? Object.freeze(next) : next,
      );
      pendingQueryRef.current =
        transition === undefined || indexed.rowModel.ɵquickFilter ? null : next;
      return true;
    },
    [currentQuery, indexedGrid, indexed.rowModel],
  );
  const grid = useMemo(() => {
    const resolveRef = (rowId: PretableRowId) => {
      const current = surfaceContextRef.current;
      const dataRef = { kind: "data" as const, rowId };
      if (current.rowModelSnapshot.indexOf(dataRef) >= 0) return dataRef;
      return (
        current.renderSnapshot.rows.find(
          (row) => row.ref.kind === "group" && row.ref.groupId === rowId,
        )?.ref ?? null
      );
    };
    const currentSelection = () => indexedGrid.getState().selection;
    const facade = {
      options: { columns: effectiveColumns },
      rowModel: indexed.rowModel,
      getSnapshot: () => {
        const indexedState = indexedGrid.getState();
        const current = {
          ...surfaceContextRef.current.snapshot,
          selection: projectIndexedSelection(indexedState.selection),
          focus: {
            ref: indexedState.focus.ref,
            // The flat legacy address. A HEADER cursor has none — it is not a
            // row — and reporting `null` here is load-bearing rather than a
            // fallback: every `focus.rowId !== null` guard in this file (row
            // selection on Enter/Space, the editing-entry block, the PageUp
            // selection anchor) then declines to treat the header as a row,
            // which is the correct answer in all three.
            rowId:
              indexedState.focus.ref === null ||
              indexedState.focus.ref.kind === "header"
                ? null
                : indexedState.focus.ref.kind === "data"
                  ? indexedState.focus.ref.rowId
                  : indexedState.focus.ref.groupId,
            columnId: indexedState.focus.columnId,
          },
        };
        const projectedQuery = currentQuery();
        if (projectedQuery === surfaceContextRef.current.rowModelSnapshot.query)
          return current;
        return {
          ...current,
          // Tree-aware by the same pass-through as the committed projection
          // above; this one just reads the not-yet-settled query.
          filters: asSurfaceNodes(projectedQuery.filters),
          sort: projectedQuery.sort as readonly PretableSortEntry[],
          rowGroups: (
            projectedQuery.rowGroups as readonly {
              readonly columnId: string;
            }[]
          ).map((entry) => entry.columnId),
        };
      },
      getColumns: () => {
        const current = surfaceContextRef.current;
        const byId = new Map(
          current.columns.map((column) => [column.id, column]),
        );
        // DRAWN columns: this is the order copy, CSV export and the reorder
        // write-backs resolve spans against, so hidden columns are excluded
        // exactly as they are from `drawnColumns`. The full layout — hidden
        // included — stays reachable through `getState().columnLayout`.
        return indexedGrid.getState().columnLayout.flatMap((layout) => {
          if (layout.hidden === true) return [];
          const column = byId.get(layout.id as string);
          if (column === undefined) return [];
          return [
            {
              ...column,
              widthPx: layout.widthPx,
              pinned: layout.pinned,
            },
          ];
        });
      },
      setViewport: indexedGrid.setViewport,
      setFocus(addr: { rowId: PretableRowId; columnId: string } | null) {
        if (addr === null) {
          indexedGrid.setFocus({ ref: null, columnId: null });
          return;
        }
        const ref = resolveRef(addr.rowId);
        if (ref === null) return;
        indexedGrid.setFocus({ ref, columnId: addr.columnId });
      },
      setFocusRef(
        ref: PretableIndexedFocusRef<PretableRowId>,
        columnId: string,
      ) {
        indexedGrid.setFocus({ ref, columnId: columnId });
      },
      moveFocus(
        direction: PretableFocusDirection,
        options?: PretableMoveFocusOptions,
      ) {
        // `Cmd/Ctrl + Arrow` jumps to the grid edge in the ARROW's direction,
        // which means the arrow chooses the axis as well as the end of it.
        // Both horizontal arrows used to collapse onto `home` / `end` — the
        // VERTICAL edges — so `Cmd + Left` on a data cell went to the first
        // ROW and `Cmd + Right` to the last. It looked right on the header
        // only because a one-row strip has no vertical edge to get wrong.
        const movement: PretableIndexedFocusMovement = options?.byPage
          ? direction === "up"
            ? "page-up"
            : "page-down"
          : options?.jumpToEdge
            ? direction === "up"
              ? "home"
              : direction === "down"
                ? "end"
                : direction === "left"
                  ? "first-column"
                  : "last-column"
            : direction;
        const before = indexedGrid.getState().focus;
        // `pageRows` has to be forwarded, not just accepted: the page step is a
        // screen's worth of the BODY viewport, which only the surface can
        // measure, and the engine falls back to a constant without it. Dropping
        // it here compiles and silently pages by the wrong amount.
        indexedGrid.moveFocus(movement, options);
        if (options?.extend && commandsAllowed.current()) {
          const after = indexedGrid.getState().focus;
          // A move the engine REFUSED must not move the selection either.
          //
          // The engine holds the cursor when its row is not loaded — evicted,
          // and un-nameable at any adjacent dataset position (see
          // `moveIndexedFocus`). There is nothing new to extend TO in that
          // state, and extending to the evicted cursor itself is worse than
          // doing nothing: it rewrites whatever range the user had into
          // `anchor → a row the grid cannot place`, which reads on screen as a
          // keystroke that did nothing while quietly collapsing a selection.
          //
          // Phrased as "does the cursor's row resolve" rather than "did the
          // address change", so a move that legitimately clamps at the last
          // loaded row still extends exactly as it always did. In local mode
          // it is unreachable: with no window `reconcileIndexedFocus` re-seats
          // or clears every absent ref, so a post-move cursor always resolves.
          const placed =
            after.ref !== null &&
            after.ref.kind !== "header" &&
            surfaceContextRef.current.rowModelSnapshot.indexOf(after.ref) >= 0;
          if (placed && after.ref?.kind === "data" && after.columnId !== null) {
            const selection = currentSelection();
            const anchor =
              selection.anchor ??
              (before.ref?.kind === "data" && before.columnId !== null
                ? { rowId: before.ref.rowId, columnId: before.columnId }
                : null);
            if (anchor !== null) {
              indexedGrid.setSelection({
                ...selection,
                anchor,
                ranges: [
                  {
                    start: anchor,
                    end: {
                      rowId: after.ref.rowId,
                      columnId: after.columnId,
                    },
                  },
                ],
              });
            }
          }
        }
      },
      setSelection(next: PretableSelectionState) {
        if (!commandsAllowed.current()) return;
        indexedGrid.setSelection({
          rows: currentSelection().rows,
          ranges: next.ranges.map(inflateIndexedRange),
          anchor:
            next.anchor === null
              ? null
              : {
                  rowId: next.anchor.rowId,
                  columnId: next.anchor.columnId,
                },
        });
      },
      addRange(range: PretableCellRange) {
        if (!commandsAllowed.current()) return;
        const selection = currentSelection();
        indexedGrid.setSelection({
          ...selection,
          ranges: [...selection.ranges, inflateIndexedRange(range)],
          anchor: {
            rowId: range.startRowId,
            columnId: range.startColumnId,
          },
        });
      },
      extendRangeFromAnchor(addr: PretableCellAddress) {
        if (!commandsAllowed.current()) return;
        const selection = currentSelection();
        if (selection.anchor === null) return;
        indexedGrid.setSelection({
          ...selection,
          ranges: [
            {
              start: selection.anchor,
              end: { rowId: addr.rowId, columnId: addr.columnId },
            },
          ],
        });
      },
      clearSelection() {
        checkStore?.clear();
        indexedGrid.clearSelection();
      },
      toggleRowSelection(rowId: PretableRowId) {
        if (checkStore) checkStore.leaf(rowId as TRowId);
        else indexedGrid.toggleRowSelection(rowId);
      },
      setSelectAllVisible(checked: boolean) {
        if (checked) indexedGrid.selectAllVisibleRows();
        else indexedGrid.clearSelection();
      },
      selectAll() {
        if (!checkStore) indexedGrid.selectAllVisibleRows();
        const current = surfaceContextRef.current;
        const columns = facade
          .getColumns()
          .filter((column) => column.id !== ROW_SELECT_COLUMN_ID);
        const firstRow = current.rowModelSnapshot.dataRowAt(0);
        const lastRow = current.rowModelSnapshot.dataRowAt(
          current.rowModelSnapshot.visibleDataRowCount - 1,
        );
        if (
          firstRow === undefined ||
          lastRow === undefined ||
          columns[0] === undefined ||
          columns.at(-1) === undefined
        ) {
          return;
        }
        const selection = currentSelection();
        const anchor = {
          rowId: firstRow.rowId,
          columnId: columns[0].id,
        };
        indexedGrid.setSelection({
          ...selection,
          ranges: [
            {
              start: anchor,
              end: {
                rowId: lastRow.rowId,
                columnId: columns.at(-1)!.id,
              },
            },
          ],
          anchor,
        });
      },
      setSort(columnId: string, direction: "asc" | "desc" | null) {
        queryWith({
          sort: direction === null ? [] : [{ columnId, direction }],
        });
      },
      replaceSort(sort: readonly PretableSortEntry[]) {
        queryWith({ sort });
      },
      setColumnFilter(columnId: string, filter: ColumnFilter | null) {
        // LEAF-ONLY BY DESIGN, and scoped to the TOP LEVEL: the per-column
        // menu can express one operator over one operand, so it owns exactly
        // this column's top-level leaf. Every group element passes through by
        // reference — a menu commit must never edit or drop a branch the user
        // assembled somewhere else.
        queryWith({
          filters: withTopLevelColumnFilter(
            asSurfaceNodes(currentQuery().filters),
            columnId,
            filter,
          ),
        });
      },
      setRowGroups(columnIds: readonly string[]) {
        queryWith({
          rowGroups: columnIds.map((columnId) => ({ columnId })),
        });
      },
      setGroupExpanded(groupId: PretableGroupId, expanded: boolean) {
        indexed.rowModel.setGroupExpanded(groupId, expanded);
      },
      toggleGroup(groupId: PretableGroupId) {
        const current = surfaceContextRef.current.rowModelSnapshot;
        indexed.rowModel.setGroupExpanded(
          groupId,
          !current.isGroupExpanded(groupId),
        );
      },
      setColumnWidth: indexedGrid.setColumnWidth,
      setColumnPinned: indexedGrid.setColumnPinned,
      moveColumn(columnId: string, toIndex: number) {
        // `toIndex` is a DRAWN-space index: a position among the visible
        // columns after the dragged one is removed, which is the only space a
        // drop gesture can measure. The engine's `setColumnOrder` demands the
        // FULL roster — hidden ids included — so the destination is resolved
        // by visible neighbor and the hidden ids ride along at their prior
        // relative positions. Unlike the controlled write-back's
        // `withHiddenIdsSpliced` (which anchors each hidden id to its visible
        // predecessor), a drag moves exactly one column, so every non-moved
        // column — hidden included — keeps its absolute relative order.
        const currentLayout = indexedGrid.getState().columnLayout;
        const from = currentLayout.findIndex((entry) => entry.id === columnId);
        if (from < 0) return;
        const current = currentLayout[from]!;
        // A hidden column is not drawn, so it has no drawn index to move to.
        if (current.hidden === true) return;
        const remaining = currentLayout.filter(
          (entry) => entry.id !== columnId,
        );
        const visibleRemaining = remaining.filter(
          (entry) => entry.hidden !== true,
        );
        const destination = Math.max(
          0,
          Math.min(toIndex, visibleRemaining.length),
        );
        // Pin inference reads the DRAWN pin zones: a hidden pinned column
        // occupies no strip on screen, so it must not widen the zone a drop
        // is judged against.
        const leftCount = visibleRemaining.filter(
          (entry) => entry.pinned === "left",
        ).length;
        const rightCount = visibleRemaining.filter(
          (entry) => entry.pinned === "right",
        ).length;
        const nextPinned =
          destination < leftCount
            ? "left"
            : rightCount > 0 &&
                destination > visibleRemaining.length - rightCount
              ? "right"
              : current.pinned === "right" &&
                  rightCount === 0 &&
                  destination === visibleRemaining.length
                ? "right"
                : null;
        if ((current.pinned ?? null) !== nextPinned) {
          indexedGrid.setColumnPinned(columnId, nextPinned);
        }
        // Splice into the FULL order next to the visible neighbor the drop
        // named: after the drawn predecessor when there is one, else before
        // the drawn successor — "before the first drawn column" must not mean
        // "before the hidden ones ahead of it".
        const next = remaining.map((entry) => entry.id);
        const predecessor = visibleRemaining[destination - 1];
        const successor = visibleRemaining[destination];
        const insertAt =
          predecessor !== undefined
            ? next.indexOf(predecessor.id) + 1
            : successor !== undefined
              ? next.indexOf(successor.id)
              : next.length;
        next.splice(insertAt, 0, columnId);
        indexedGrid.setColumnOrder(next);
      },
      beginEdit(
        addr: PretableCellAddress,
        edit?: {
          draft?: unknown;
          status?: "checking" | "editing";
          seededFromTyping?: boolean;
        },
      ) {
        const ref = resolveRef(addr.rowId);
        if (ref?.kind !== "data") return;
        beginEditWithSession(
          {
            rowId: ref.rowId,
            columnId: addr.columnId,
            // `ColumnValueOf<TColumns, TColumnId>` is `never` for a
            // value-erased tuple. Editor drafts are genuinely unknown here.
            value: edit?.draft as never,
            ...(edit?.status === undefined ? {} : { status: edit.status }),
          },
          edit?.seededFromTyping ?? false,
        );
      },
      setEditDraft: indexedGrid.setEditDraft,
      markEditing() {
        indexedGrid.setEditStatus("editing");
      },
      markEditValidating() {
        indexedGrid.setEditStatus("validating");
      },
      markEditSaving() {
        indexedGrid.setEditStatus("saving");
      },
      markEditInvalid(message: string) {
        indexedGrid.setEditStatus("editing", message);
      },
      markEditError(message: string) {
        indexedGrid.setEditStatus("error", message);
      },
      commitEditSucceeded() {
        endEditSession();
      },
      cancelEdit() {
        endEditSession();
      },
      setColumnAutoWidth(columnId: string, auto: boolean) {
        indexedGrid.setColumnAutoWidth(columnId, auto);
      },
      scrollToRow(rowId: TRowId) {
        const index = surfaceContextRef.current.rowModelSnapshot.indexOf({
          kind: "data",
          rowId,
        });
        if (index < 0) return;
        const viewport = surfaceContextRef.current.snapshot.viewport;
        // `getOffsetForIndex` answers in the loaded window's LOCAL space; the
        // scroller and the grid's own viewport state are both GLOBAL. On a
        // windowed grid at a nonzero offset the two differ by the whole leading
        // spacer, so writing the local number straight to `el.scrollTop` sends
        // the grid to the top of the dataset instead of to the row.
        const scrollTop = toGlobalScrollTop(
          surfaceContextRef.current.renderSnapshot.rowMetrics.getOffsetForIndex(
            index,
          ),
          surfaceContextRef.current.renderSnapshot.leadingHeight,
        );
        if (viewportRef.current !== null) {
          viewportRef.current.scrollTop = scrollTop;
        }
        indexedGrid.setViewport({
          ...viewport,
          scrollTop,
        });
      },
    };
    return facade;
  }, [
    beginEditWithSession,
    checkStore,
    currentQuery,
    effectiveColumns,
    endEditSession,
    indexed.rowModel,
    indexedGrid,
    queryWith,
  ]);
  const excelSlot = useRef<ExcelSlot & { nextWrite: number }>({ nextWrite: 0 });
  // Escape, switching views and newer pastes can end a grid operation
  // without cancelling writes already handed to the application.
  const trackApplicationWrite = useCallback(() => {
    const slot = excelSlot.current;
    const writes = (slot.writes ??= new Set());
    const id = slot.nextWrite++;
    writes.add(id);
    return () => writes.delete(id);
  }, []);
  useLayoutEffect(() => {
    excelSlot.current.writes = undefined;
  }, [indexed.rowModel]);
  // usePretable applies this policy once when creating its owned model.
  const [modelAggregateFilteredRows] = useState(aggregateFilteredRows);
  const baseTelemetry = useMemo<
    Omit<PretableTelemetry<TRowId>, "windowGap">
  >(() => {
    const viewportBottom =
      snapshot.viewport.scrollTop +
      Math.max(snapshot.viewport.height, bodyViewportHeight);
    const viewportRows = renderSnapshot.rows.filter(
      (row) =>
        row.top < viewportBottom &&
        row.top + row.height > snapshot.viewport.scrollTop,
    );
    return {
      // Telemetry. A header cursor reports `null` rather than inventing a row
      // id: this field feeds consumer dashboards that count focused ROWS, and
      // a sentinel string would show up there as a row nobody has.
      focusedRowId:
        snapshot.focus.ref === null || snapshot.focus.ref.kind === "header"
          ? null
          : snapshot.focus.ref.kind === "data"
            ? (snapshot.focus.ref.rowId as TRowId)
            : snapshot.focus.ref.groupId,
      loadedRowCount: rowModelSnapshot.sourceRowCount,
      rowModelRowCount: rowModelSnapshot.visibleRowCount,
      renderedRowCount: renderSnapshot.rows.length,
      selectedRowId:
        snapshot.selection.ranges[0] === undefined
          ? null
          : (snapshot.selection.ranges[0].startRowId as TRowId),
      totalRowCount: rowModelSnapshot.sourceRowCount,
      totalHeight: renderSnapshot.totalHeight,
      visibleRowCount: viewportRows.length,
      visibleRowRange:
        viewportRows.length === 0
          ? { start: 0, end: 0 }
          : {
              start: viewportRows[0]!.rowIndex,
              end: viewportRows[viewportRows.length - 1]!.rowIndex + 1,
            },
    };
  }, [bodyViewportHeight, renderSnapshot, rowModelSnapshot, snapshot]);
  const focusedRowId = snapshot.focus.rowId;
  const focusedColumnId = snapshot.focus.columnId;
  const isGrouped = snapshot.rowGroups.length > 0;
  // How many records this grid holds, read from the SAME commit as the total it
  // is checked against.
  //
  // In rows mode the consumer just handed us `rows`, while the row model only
  // ingests them in a layout effect — after this render. Reading the model's
  // `sourceRowCount` here would compare a query's new total against the
  // previous query's row count for exactly one render, which is a
  // contradiction the consumer never committed: every narrowing query tripped
  // the contiguous-window check, and `warnOnce` then latched, disarming the
  // check for the rest of the session.
  //
  // Explicit-model mode has no such prop — `rows` is `EMPTY_ROWS` there, not
  // `undefined`, so its length is a hard zero — and no skew either, because the
  // consumer mutates the model directly. Keyed off `model`, the same
  // discriminator the surface uses everywhere else, never off `rows.length`.
  //
  // UNLESS THE LAST ROWS WRITE WAS REJECTED. The prop is a proxy for "how many
  // records this grid holds" only while writes land; a rejected one breaks
  // that, and permanently — `usePretable` deliberately does not roll back the
  // array it recorded, so the update is never retried and the model keeps its
  // previous rows for good. Measured (external filter+sort, three rows
  // replaced by a seven-row array carrying a duplicate id): `aria-rowcount` 8
  // against three painted rows, and the three were the OLD ones. Reading the
  // model on that path restores agreement.
  //
  // This does NOT reintroduce the one-render skew above, and the identity
  // comparison is what buys that. An array that has only just arrived has not
  // been refused, so both an ordinary update and the one that RECOVERS from a
  // rejection still count the prop the consumer just committed, in the same
  // render they committed it. Only the array actually on screen while the
  // model refuses it reads the model.
  const loadedRowCount =
    model === undefined && !rowsWriteRejected
      ? rows.length
      : rowModelSnapshot.sourceRowCount;
  // Memoized so its identity is stable whenever `resultMeta?.total` and
  // `loadedRowCount` are — otherwise the fallback object literal below would
  // be a fresh reference every render, and the `windowSpacers` memo further
  // down (which depends on this value) would never actually memoize.
  //
  // The fallback says "the population is exactly what you handed me", so it
  // must count the same records `loadedRowCount` does; sourcing it from the
  // model instead would re-create the very skew above, in the other direction.
  const matchingTotal = useMemo(
    () =>
      resultMeta?.total ?? {
        kind: "exact" as const,
        count: loadedRowCount,
      },
    [resultMeta?.total, loadedRowCount],
  );
  // What the consumer says about THIS render's `resultMeta`, kept separate
  // because `setWindowState`'s `windowed` flag below is deliberately not
  // gated on anything this render could verify.
  const declaredWindowStart = resultMeta?.window?.start;
  // Where the rows ON SCREEN actually begin in the dataset.
  //
  // Normally the same number. They part only while the last rows write was
  // REJECTED: the model kept its previous rows, so `resultMeta` and `rows`
  // stop being one statement — the offset landed, the records did not — and
  // there is no commit in which the loaded rows sat at the offset the
  // consumer is now publishing. `selectionWindow` below already names this as
  // a ONE-RENDER condition ("a pager swap has moved the window but `setRows`
  // has not yet settled"); a rejection makes it permanent, at which point it
  // stops being a frame of skew and becomes a standing claim.
  //
  // Retaining the window that landed WITH those rows is what keeps the claim
  // true, and it is the only option that does. Measured, external
  // filter+sort, three rows at `window.start: 100` and a REJECTED swap to
  // `window.start: 200`:
  //
  //   live window     aria-rowindex 202,203,204   (the incoming window)
  //   no window       aria-rowindex   2,  3,  4   (the head of the dataset)
  //   retained window aria-rowindex 102,103,104   (where the rows really are)
  //
  // The middle one is not a silence — it is a different false position, and
  // it only looks right when the old window happened to start at 0. Retaining
  // also keeps `windowSpacers` alive, which is load-bearing beyond
  // announcements: the spacers ARE the scroll extent, and dropping them
  // collapsed a 30-row window's 44,000px extent to 1,320px on the next replan
  // (30 rows at 44px, with the leading and trailing spacers gone), clamping
  // `scrollTop` and teleporting a user deep in the dataset to the top. And it
  // keeps `telemetry.windowGap` reporting, so a windowing consumer's fetch
  // loop (`apps/website/content/examples/server-windowing/WindowedGrid.tsx`
  // drives its entire loop from it) can still recover on its own.
  //
  // See `RowsWriteState.coherentWindowStart` in `use-pretable.ts`.
  const windowStart = rowsWriteRejected
    ? rowsWrite.coherentWindowStart
    : declaredWindowStart;
  const datasetKey = resultMeta?.datasetKey;
  const dataHonesty = {
    visibleRowCount: rowModelSnapshot.visibleRowCount,
    isGrouped,
    loadedRowCount,
    matchingTotal,
    windowStart,
  };
  const dataScope = resolveDataScope(dataHonesty, processing);
  const ariaRowCount = resolveAriaRowCount(dataHonesty, processing);
  // Engine sort over a window the server chose reorders a SAMPLE and labels it
  // with an ordinary `aria-sort`. Legal for a consumer that loaded the whole
  // result — and this only fires when an exact total proves the window is
  // partial — but silent until now, because nothing rendered the rule.
  //
  // Sits ABOVE the `windowSpacers` memo, not beside the other honesty warning
  // below it: passing `dataHonesty` to anything after that memo makes the React
  // Compiler treat the object as possibly mutated later, and it then refuses to
  // preserve the memo.
  //
  // Not a style preference and not something to rediscover by measurement —
  // `react-hooks/preserve-manual-memoization` is an ERROR in eslint.config.js,
  // so moving this call below the memo fails the required `lint` job with
  // "Compilation Skipped: Existing memoization could not be preserved",
  // pointing at the memo's `ariaRowCount` dependency. That lint gate is the
  // guard here; nothing about it shows up in a runtime benchmark, because
  // the package build runs without babel-plugin-react-compiler.
  warnOnEngineSortOverPartialWindow(dataHonesty, processing);
  // Trustworthy for BOTH per-row dataset position (aria-rowindex) and the
  // scroll-extent spacers under exactly the same conditions — whether
  // resolveAriaRowCount actually published the population count rather than
  // downgrading. Every condition that forces a downgrade there (non-external
  // authority, grouping, a non-exact or out-of-range total) means local model
  // index no longer maps to dataset position, so an offset OR a spacer would
  // be just as dishonest as the rowcount they'd contradict. One boolean,
  // reused for both derivations below, so the two can never disagree.
  //
  // A rejected rows write needs no entry here: `windowStart` above already
  // resolves to the window that is coherent with the loaded rows, so this gate
  // is asking its question about a matched pair either way.
  const windowSpacers = useMemo<WindowSpacers | null>(
    () =>
      windowStart !== undefined &&
      matchingTotal.kind === "exact" &&
      ariaRowCount === matchingTotal.count + 1
        ? {
            leadingRows: windowStart,
            // Rides the gate with the counts: a selection span is only
            // readable while the population it was measured in is still the
            // one on screen (see `PretableIndexedDatasetRowSpan.datasetKey`).
            ...(datasetKey === undefined ? {} : { datasetKey }),
            // The QUERY identity above answers "is this the same result?".
            // This answers "is it the same SIZE?", which the key deliberately
            // does not — consumers are told to hold the key stable while they
            // page, so somebody else's insert or delete arrives with the key
            // unchanged and silently re-fills the positions an evicted
            // selection remembers. See
            // `PretableIndexedDatasetRowSpan.datasetTotal`.
            datasetTotal: matchingTotal.count,
            // Rows the population claims exist past this window's end. Never
            // negative: a window whose end already meets or exceeds the
            // claimed total — the ordinary un-windowed case, or a window's
            // last page — trails by zero, not by a negative count.
            trailingRows: Math.max(
              0,
              matchingTotal.count -
                (windowStart + rowModelSnapshot.sourceRowCount),
            ),
          }
        : null,
    // Every input the honesty gate above reads, plus `sourceRowCount` for the
    // trailing-count arithmetic — matches the comment above this memo.
    [
      ariaRowCount,
      datasetKey,
      matchingTotal,
      rowModelSnapshot.sourceRowCount,
      windowStart,
    ],
  );
  // The window passed the gate but carries no population identity, so
  // selection spans are refused rather than read. Said out loud once, because
  // the loss is otherwise invisible: the selection simply shrinks to the
  // loaded window and nothing explains why.
  warnOnMissingDatasetKeyForWindow(windowSpacers !== null, datasetKey);
  // Dataset index of the first loaded row; 0 — the classic prefix case —
  // whenever the window above is not trustworthy.
  const rowIndexOffset = windowSpacers?.leadingRows ?? 0;
  // The same honesty-gated window `pretable-model.ts` hands the engine through
  // `getSelectionWindow`, re-derived here because painting and counting happen
  // during render and the engine's copy is private to its reconciliation.
  //
  // Derived from `windowSpacers` rather than from `resultMeta.window` directly,
  // so it can never disagree with `rowIndexOffset` — the offset this same
  // render publishes as `aria-rowindex`. That pairing is the point: on the one
  // render where a pager swap has moved the window but `setRows` has not yet
  // settled, every rendered row is announced at `rowIndexOffset + rank`, and a
  // selection painted from the same number agrees with what the grid is saying
  // about those rows. Reading a different window here would let the paint and
  // the announced position contradict each other for a frame.
  const selectionWindow = useMemo<PretableIndexedSelectionWindow | null>(
    () =>
      windowSpacers === null ||
      windowSpacers.leadingRows === undefined ||
      windowSpacers.datasetTotal === undefined
        ? null
        : {
            start: windowSpacers.leadingRows,
            length: rowModelSnapshot.sourceRowCount,
            datasetTotal: windowSpacers.datasetTotal,
            ...(windowSpacers.datasetKey === undefined
              ? {}
              : { datasetKey: windowSpacers.datasetKey }),
          },
    [rowModelSnapshot.sourceRowCount, windowSpacers],
  );
  // Pushed to the row layout controller, which is built once per row model
  // and has no other path to a value that changes on the window's own
  // timescale — see `WindowSpacers` in pretable-model.ts. `useInsertionEffect`
  // rather than a render-phase assignment so a discarded concurrent render
  // cannot publish its values; no dependency list because this only has to be
  // current before the controller's own layout effect next reads it, which
  // runs on every commit regardless.
  useInsertionEffect(() => {
    // `windowed` is NOT gated. Whether the consumer serves a window is a fact
    // about the consumer; whether this render could verify one is a fact
    // about this render. Collapsing the two is what let a single estimated
    // total read as local mode and destroy a selection permanently — see
    // `WindowState` in `pretable-model.ts`.
    indexed.setWindowState({
      // `declaredWindowStart`, never the coherent one resolved above: the
      // whole point of this field is that it says what the CONSUMER serves,
      // and a rejected write is a fact about this render.
      spacers: windowSpacers,
      windowed: declaredWindowStart !== undefined,
    });
  });
  // Same honesty gate as the offset and the spacers above (`windowSpacers`
  // null means the window cannot be trusted, so there is nothing honest to
  // report here either — a gap computed off an untrustworthy window would be
  // just as dishonest as the rowcount/offset/spacer it would contradict).
  //
  // Two questions, two authorities, and the bug was answering the first with
  // the second's numbers:
  //
  // - WHERE the loaded rows begin and end, in pixels. Only the last plan
  //   knows — it drew them — and it publishes both halves directly:
  //   `renderSnapshot.leadingHeight` (the leading spacer) and
  //   `renderSnapshot.rowMetrics.getTotalHeight()` (the loaded rows' own
  //   height, in `rowMetrics`' LOCAL space). Their sum is the global pixel
  //   the last loaded row ends at.
  // - HOW MANY rows are unsupplied on each side. Only `resultMeta` knows, and
  //   `windowSpacers` re-derives it fresh every render.
  //
  // The two are independent, which is what makes reading each from its own
  // authority sound even when they come from different commits: the boundary
  // moves only on a replan — rows, measurements, or a spacer refresh — and
  // the counts move only when `resultMeta` does. The one render where they
  // disagree is the reopen itself: the counts are this render's, the plan is
  // the previous one's, and the layout effect that closes the gap has not run
  // yet — or longer than one render, when a replacement is in flight, since
  // the refresh returns early there and leaves the new geometry to that
  // replacement's own finishing publish. Reading the plan for the boundary
  // keeps every such render SILENT (the
  // plan's own leading spacer still describes rows the viewport is inside)
  // rather than reporting a gap off a pixel total nobody drew.
  //
  // What is not sound is reconstructing the first from the second. This used
  // to place the boundary at `renderSnapshot.totalHeight - trailingRows *
  // rowHeightPx`, subtracting a fresh row count from a stale pixel total.
  // `planViewport` builds that total as `leading + loaded + trailing`, so the
  // subtraction is exact only while the plan's trailing count and the current
  // one agree; the moment `resultMeta.total` changes without a rows/viewport
  // change — the controller is ignorant of `resultMeta` (see `WindowSpacers`
  // in pretable-model.ts) and learns of such a change only in the layout
  // effect AFTER this render, through `refreshWindowSpacers`, so for one
  // render the plan is always a commit behind — the two halves come from
  // different commits and the result is not a
  // pixel of anything. A SHRINKING total pushed the boundary far below the
  // viewport and the gap went silently absent; a GROWING one happened to push
  // it further away, which is why only one direction was ever visible.
  //
  // Reading the plan's own geometry instead is not a workaround for the
  // controller's replan schedule: when the plan IS current the two
  // expressions are the same number by construction, so this changes no
  // answer that was already right. Pinned by the "windowGap telemetry
  // refreshes from a resultMeta-only update" test.
  //
  // And nothing is reported at all until one set of loaded records is what
  // the plan drew, what the row model holds, and what the consumer handed us.
  // Those are three different commits at mount, and until they converge the
  // question "is the viewport past the loaded rows" has no single subject:
  //
  // - Before the first plan there is no geometry at all (`modelSnapshot` is
  //   null), so the boundary would sit at pixel 0 and every viewport, scrolled
  //   or not, would read as past the window.
  // - A grid that mounts with nothing loaded gets a plan for an EMPTY model,
  //   and the first block of rows lands against THAT plan — same boundary at
  //   pixel 0, but with a plan present. Both states publish `totalHeight: 0`,
  //   so instrumentation cannot tell them apart, and a guard written for the
  //   first alone leaves this one firing.
  // - `rows` reaches the row model in a layout effect, so for one render the
  //   consumer has committed a block the model has not ingested. The gap's
  //   own counts straddle that seam — `matchingTotal` falls back to the PROP
  //   count while `windowSpacers.trailingRows` subtracts the MODEL count —
  //   so a gap read there is about neither window.
  //
  // Together these cost four unnecessary requests at mount on
  // /docs/server-data/windowing, for a grid nobody had scrolled, and they
  // cascade: acting on the first slides the window out from under a viewport
  // that never moved, which then reports a genuine `"before"` gap.
  //
  // Silence rather than a conservative guess. A grid whose layout does not
  // describe its rows cannot know where its window ends, and an absent gap
  // has never meant "inside the window" — it means no signal — which is what
  // makes staying quiet honest rather than a suppression. Pinned by the
  // "...reports no gap before the first row layout plan" and "...while the
  // row layout plan is older than the rows" tests, the second of which is the
  // one an instrumented browser found and the first could not.
  const windowGap = useMemo<PretableTelemetry<TRowId>["windowGap"]>(() => {
    if (windowSpacers === null) return undefined;
    const plannedRowCount = renderSnapshot.modelSnapshot?.sourceRowCount;
    if (
      plannedRowCount !== rowModelSnapshot.sourceRowCount ||
      plannedRowCount !== loadedRowCount
    ) {
      return undefined;
    }
    const viewportTop = snapshot.viewport.scrollTop;
    const viewportBottom =
      viewportTop + Math.max(snapshot.viewport.height, bodyViewportHeight);
    const leadingRows = windowSpacers.leadingRows ?? 0;
    if (leadingRows > 0 && viewportTop < renderSnapshot.leadingHeight) {
      return { direction: "before", rowCount: leadingRows };
    }
    const trailingRows = windowSpacers.trailingRows ?? 0;
    const hasMore = resultMeta?.window?.hasMore === true;
    const lastLoadedRowBottom =
      renderSnapshot.leadingHeight + renderSnapshot.rowMetrics.getTotalHeight();
    if (hasMore && trailingRows > 0 && viewportBottom > lastLoadedRowBottom) {
      return { direction: "after", rowCount: trailingRows };
    }
    return undefined;
  }, [
    bodyViewportHeight,
    loadedRowCount,
    renderSnapshot.leadingHeight,
    renderSnapshot.modelSnapshot,
    renderSnapshot.rowMetrics,
    resultMeta,
    rowModelSnapshot.sourceRowCount,
    snapshot.viewport.height,
    snapshot.viewport.scrollTop,
    windowSpacers,
  ]);
  const telemetry = useMemo<PretableTelemetry<TRowId>>(
    () => ({ ...baseTelemetry, windowGap }),
    [baseTelemetry, windowGap],
  );
  const bodyStateKind =
    dataState === undefined
      ? null
      : resolveBodyStateKind(
          dataState.phase,
          rowModelSnapshot.visibleDataRowCount,
        );
  // Every UI-driven grouping change emits one complete next query, then reports
  // the same de-duplicated schema-valid list to controlled consumers.
  const applyRowGroups = useCallback(
    (next: readonly string[], focusIntent?: GroupingFocusIntent) => {
      const schemaIds = new Set(
        indexed.rowModel.getColumns().map((column) => column.id),
      );
      const rowGroups = Array.from(new Set(next))
        .filter((columnId) => schemaIds.has(columnId))
        .map((columnId) => ({ columnId }));
      const expectedRowGroups = rowGroups.map((entry) => entry.columnId);
      pendingGroupingFocusRef.current = focusIntent
        ? { intent: focusIntent, expectedRowGroups }
        : null;
      // Through `queryWith`, never `indexedGrid.setQuery` directly: this was
      // the last `pendingQueryRef` bypass. `queryWith` re-submits the other
      // axes from the PENDING query when one is in flight, so a grouping
      // change no longer resurrects filters the panel just replaced (and its
      // own write is recorded for the next funnel commit to build on).
      //
      // `PretableRowGroupFor<TColumns>` — `never` for the same reason as the
      // `queryWith` casts above.
      if (!queryWith({ rowGroups: rowGroups as never })) {
        pendingGroupingFocusRef.current = null;
        return;
      }
      // The already-settled check reads the CURRENT projected snapshot
      // through `surfaceContextRef` rather than depending on
      // `snapshot.rowGroups` — same value at call time, because every caller
      // of `applyRowGroups` is an event handler and `surfaceContextRef`
      // syncs in an insertion effect before paint; a render-phase caller
      // would read one commit stale. What the ref buys is that this
      // callback stays stable for the grouping section's descriptor (a
      // later task — see the deps rule on `toolPanelSections`).
      if (
        groupingListsEqual(
          surfaceContextRef.current.snapshot.rowGroups,
          expectedRowGroups,
        )
      ) {
        pendingGroupingFocusRef.current = null;
      }
    },
    [indexed.rowModel, queryWith],
  );
  /**
   * The filters section's query write: the one axis it owns, every other
   * axis re-submitted by `queryWith` exactly as `queryWith` projects it
   * (pending write included).
   *
   * Stable, per the descriptor memo's deps rule below. `queryWith` is hoisted
   * out of the grid facade's memo for exactly this reason — the facade's own
   * identity follows `effectiveColumns`, which grouping moves.
   */
  const setFilterTree = useCallback(
    (filters: readonly SurfaceFilterNode[]) => {
      queryWith({ filters });
    },
    [queryWith],
  );
  const labelForColumn = useCallback(
    (columnId: string) =>
      authoritativeColumns.find((column) => column.id === columnId)?.header ??
      columnId,
    [authoritativeColumns],
  );
  /**
   * The filters section's column list, minus the one field that cannot ride a
   * memo. Everything here comes from the column DEFINITIONS, so this array
   * moves exactly when `labelForColumn` does — which is when the `columns`
   * prop moves, and when labels can change.
   *
   * `hidden` is deliberately absent: it is ENGINE state, nothing in these deps
   * moves when a column is hidden, and a `hidden` baked in here would be the
   * stale closure the descriptor memo's comment warns about. It is merged in
   * at render time below.
   */
  const filterSectionColumns = useMemo<readonly FilterRowColumn[]>(
    () =>
      authoritativeColumns
        // `filterable: false` is the consumer saying this column is not
        // filterable, and the header reads it the same way (`showFilterFunnel`
        // below) — offering it here would let the panel build a filter the
        // column's own menu refuses to show.
        //
        // That is the only rule the two chromes share. The header draws
        // funnels over DRAWN columns, so it also has no funnel for a column
        // that is hidden, or that grouping removed from `effectiveColumns`
        // under `hideGroupedColumns`; this list starts from the AUTHORITATIVE
        // columns and keeps both — filtering by a column you have grouped by
        // is a real thing to want, and the panel is the only place left to
        // ask for it. Both absences are marked at render time below: hidden
        // ones as "hidden", and — settled by the SP3b spec's decision 11
        // (2026-08-27-tool-panel-sp3b-grouping-section.md) — a grouped column
        // is marked "grouped" ONLY while it is not drawn, i.e. grouped AND
        // `hideGroupedColumns` on. The marker's job is to explain why a
        // filterable column is absent from the header; a grouped column still
        // drawn needs no explanation.
        .filter((column) => column.filterable !== false)
        .map((column) => ({
          id: column.id,
          label: labelForColumn(column.id),
          ...(column.type === undefined ? {} : { type: column.type }),
          ...(column.options === undefined ? {} : { options: column.options }),
          ...(column.filterOperators === undefined
            ? {}
            : { filterOperators: column.filterOperators }),
        })),
    [authoritativeColumns, labelForColumn],
  );
  /**
   * The grouping section's column list, on `filterSectionColumns`' reasoning:
   * everything here comes from the column DEFINITIONS — id, label, type and
   * the prop-declared `aggregate` — so the array moves exactly when the
   * `columns` prop does, and the descriptor memo may hold it. Engine state
   * (the current `rowGroups`, `columnAggregates`, `hideGroupedColumns`) is
   * NOT merged in here; the section subscribes for those itself.
   *
   * Built from the AUTHORITATIVE columns, which by construction cannot
   * contain the derived group column — that is what keeps the synthetic
   * column out of the aggregates list (spec's "never in the aggregates
   * list" invariant), not a filter.
   */
  const groupingSectionColumns = useMemo<readonly GroupingSectionColumn[]>(
    () =>
      authoritativeColumns.map((column) => ({
        id: column.id,
        label: labelForColumn(column.id),
        ...(column.type === undefined ? {} : { type: column.type }),
        ...(column.aggregate === undefined
          ? {}
          : { declaredAggregate: column.aggregate }),
      })),
    [authoritativeColumns, labelForColumn],
  );
  // The tool panel's BUILT-IN section descriptors. The deps are HANDLES and
  // props-derived values, never engine state: `indexedGrid`,
  // `indexed.rowModel`, `autoWidthReader` (a subscribe/getState pair, not the
  // set it reads) and `initialColumnLayoutRef` are stable for the model's
  // lifetime; `loadDistinctValues` and `setFilterTree` are `useCallback`s over
  // those same handles; `labelForColumn` and `filterSectionColumns` change
  // identity exactly when the `columns` prop does (which is when labels can
  // change), and `effectiveMessages` when the messages prop does. The
  // grouping entry's deps follow the same rule: `applyRowGroups` is a
  // `useCallback` over the handles (stable since it started reading the
  // snapshot through `surfaceContextRef`), `groupingSectionColumns` follows
  // the `columns` prop like `filterSectionColumns`, and `model` is a
  // consumer prop — read only for the `model === undefined` mode flag.
  // Three deps this rule does not govern, all bare consumer props:
  // `processing`, which moves every render if it is passed inline,
  // `model`, which in practice is held stable (a per-render model would
  // rebuild the whole grid long before this memo mattered), and — on the
  // roster memo just below — `toolPanel.sections`, which likewise moves
  // every render when built inline. Any of them moving costs a rebuilt
  // descriptor array — a little work and nothing else (a re-rendered
  // section is not a remounted one; React reconciles the pane's child by
  // position and type). Custom descriptors pass through the roster by
  // reference, and the freshness rule below does not govern consumer state:
  // a custom `render` is the consumer's own closure, kept fresh by their
  // own means.
  //
  // What the rule actually buys is FRESHNESS. Nothing here closes over engine
  // state, so no memoized descriptor can hand a section a stale snapshot, and
  // both sections stay live by their own means: the columns section
  // subscribes to the engine itself (`useSyncExternalStore` over the layout
  // slice, and over `autoWidthReader` for the auto-width set its row menu
  // reflects), and the filters section subscribes to the row model for the
  // filter tree while its TWO pieces of engine state — which columns are
  // hidden, and which are grouped away under `hideGroupedColumns` — are read
  // afresh inside `render()` on every tool-panel render.
  // That is the Task 6 review's stale-closure trap, kept fixed: a future
  // section needing engine state must reach it one of those two ways, never
  // through a value baked in here.
  const builtinToolPanelSections = useMemo<
    readonly ToolPanelSectionDescriptor[]
  >(
    () => [
      {
        id: "columns",
        icon: ColumnsIcon,
        label: effectiveMessages.toolPanelColumnsLabel(),
        render: () => (
          <ColumnsSection
            autoWidths={autoWidthReader}
            grid={indexedGrid}
            initialAutoWidthRef={initialAutoWidthIdsRef}
            initialLayoutRef={initialColumnLayoutRef}
            labelForColumn={labelForColumn}
            messages={effectiveMessages}
          />
        ),
      },
      {
        id: "filters",
        icon: FiltersIcon,
        label: effectiveMessages.toolPanelFiltersLabel(),
        render: () => {
          // Read at RENDER time, not baked into the memo: `render()` runs on
          // every tool-panel render, so column visibility here is as fresh as
          // the surface itself, while a `hidden` captured in the memo above
          // would still say "visible" after the columns section hid one.
          const engineState = indexedGrid.getState();
          const hiddenIds = new Set(
            engineState.columnLayout
              .filter((entry) => entry.hidden === true)
              .map((entry) => entry.id as string),
          );
          // Grouped-away, read at render time like `hiddenIds` and for the
          // same reason (spec decision 11 — the marker is on only while the
          // grouped column is NOT drawn). ABSENT `hideGroupedColumns` means
          // ON: the engine's shipped default hides grouped columns unless the
          // key is explicitly `false` (`resolveEffectiveColumns`; the
          // grouping section's `?? true` reads it the same way).
          //
          // An ANNOTATION, not an assertion: the surface's value-erased
          // columns collapse the row-group element type to `never`, which is
          // assignable to this structural shape without a cast — and unlike
          // `as`, the assignment still fails to compile if the row model's
          // shape ever drifts to something incompatible.
          const rowGroupLevels: readonly { readonly columnId: string }[] =
            indexed.rowModel.getState().snapshot.query.rowGroups;
          const groupedAwayIds =
            (engineState.hideGroupedColumns ?? true)
              ? new Set(rowGroupLevels.map((level) => level.columnId))
              : new Set<string>();
          return (
            <FiltersSection
              // The ROW MODEL, not the indexed grid: the section subscribes
              // itself to `snapshot.query.filters`, which is the row model's
              // state. Model-lifetime stable, like every other handle here.
              grid={indexed.rowModel}
              columns={
                hiddenIds.size === 0 && groupedAwayIds.size === 0
                  ? filterSectionColumns
                  : filterSectionColumns.map((column) =>
                      // A column can be BOTH; the row presents "hidden" then
                      // (the precedence note in `FilterRow`), so only the
                      // fact it will present is carried.
                      hiddenIds.has(column.id)
                        ? { ...column, hidden: true }
                        : groupedAwayIds.has(column.id)
                          ? { ...column, groupedAway: true }
                          : column,
                    )
              }
              setFilters={setFilterTree}
              loadDistinctValues={loadDistinctValues}
              messages={effectiveMessages}
              {...(processing === undefined ? {} : { processing })}
            />
          );
        },
      },
      {
        id: "grouping",
        icon: GroupingIcon,
        label: effectiveMessages.toolPanelGroupingLabel(),
        render: () => (
          <GroupingSection
            // The indexed grid for `hideGroupedColumns`/`columnAggregates`
            // (engine state the section subscribes to itself), the ROW MODEL
            // for `rowGroups` and the expansion writes — each block reaches
            // the layer that owns its state, per the freshness rule above.
            grid={indexedGrid}
            rowModel={indexed.rowModel}
            applyRowGroups={applyRowGroups}
            columns={groupingSectionColumns}
            // Rows mode only (spec decision 6): in explicit-model mode an
            // aggregate write is recorded and inert, so the block is absent.
            aggregatesEnabled={model === undefined}
            messages={effectiveMessages}
          />
        ),
      },
    ],
    [
      applyRowGroups,
      autoWidthReader,
      effectiveMessages,
      filterSectionColumns,
      groupingSectionColumns,
      indexed.rowModel,
      indexedGrid,
      labelForColumn,
      loadDistinctValues,
      model,
      processing,
      setFilterTree,
    ],
  );
  // Shared by the data-row and group-row cell refs: the focus-follow effect
  // looks a cell up by `rowId::columnId`, and a group cell that never
  // registered would leave DOM focus stranded on an unmounted data cell.
  const registerCell = useCallback(
    (key: string, node: HTMLDivElement | null) => {
      if (node) {
        cellNodesRef.current.set(key, node);
        return;
      }
      const removed = cellNodesRef.current.get(key);
      cellNodesRef.current.delete(key);
      if (removed === undefined) return;
      // A cell being unmounted WHILE IT HOLDS DOM FOCUS. React detaches refs
      // before it removes the host node, so this runs while the browser still
      // reports the cell as `document.activeElement` — the one moment where
      // the loss can be OBSERVED rather than inferred afterwards from focus
      // sitting on `<body>`, which is indistinguishable from a user who
      // clicked the page background.
      //
      // Recorded, not acted on. This is React's mutation phase: calling
      // `focus()` here makes React's own focus/selection restoration write the
      // scroll offsets of the focused element's ancestors back onto them
      // (`restoreSelection` in react-dom), which shows up as a spurious
      // `scrollTop` write on the viewport. The layout effect below does the
      // actual move, a few microseconds later and still before paint.
      if (removed.ownerDocument.activeElement !== removed) return;
      focusLostToUnmountRef.current = true;
    },
    [],
  );
  const registerColumnMenuButton = useCallback(
    (columnId: string, node: HTMLButtonElement | null) => {
      if (node) {
        columnMenuButtonNodesRef.current.set(columnId, node);
      } else {
        columnMenuButtonNodesRef.current.delete(columnId);
      }
    },
    [],
  );

  // The columns in the order they are DRAWN, which is the engine's order —
  // drag-to-reorder moves columns there and leaves the `columns` prop in
  // declaration order. Anything that walks columns left to right (clipboard
  // copy's serialization, paste's geometry) has to read this rather than the
  // prop, or a reordered grid serializes and lands cells in an order the user
  // never sees. Definitions still come from the props, looked up by id — the
  // same split the header row uses for pin state.
  //
  // Read from indexed layout, not `options.columns`: while grouped the DRAWN
  // list leads with the derived group column and drops the grouped ones, and a
  // keyboard model or a copy range bounded by columns that are not on screen is
  // bounded by the wrong thing. Ungrouped the two are the same array.
  const drawnColumns = useMemo(() => {
    const byId = new Map(effectiveColumns.map((column) => [column.id, column]));
    return indexedSnapshot.columnLayout.flatMap<PretableColumn<TRow>>(
      (layout) => {
        // Hidden columns stay in the engine layout (width and pin persist)
        // but are NOT drawn — filtering here is what makes every span
        // consumer below inherit that at once. `hidden` is present only when
        // `true`, hence truthiness rather than a `=== false` comparison.
        if (layout.hidden === true) return [];
        const column = byId.get(layout.id as string);
        return column === undefined
          ? []
          : [
              {
                ...column,
                widthPx: layout.widthPx,
                pinned: layout.pinned,
              },
            ];
      },
    );
  }, [effectiveColumns, indexedSnapshot.columnLayout]);
  const columnsInVisualOrder = useMemo(() => {
    const byId = new Map(effectiveColumns.map((column) => [column.id, column]));
    return drawnColumns.flatMap<PretableColumn<TRow>>((engineColumn) => {
      // The group column exists only in the derived list, so it is its own
      // definition; every other column's definition comes from the props.
      if (engineColumn.id === GROUP_COLUMN_ID) return [engineColumn];
      const definition = byId.get(engineColumn.id);
      return definition ? [definition] : [];
    });
  }, [drawnColumns, effectiveColumns]);

  /**
   * The drawn columns a value can live in — `columnsInVisualOrder` minus the
   * checkbox and the derived group column, on `isSyntheticColumnId`.
   *
   * This is the column space every statement ABOUT the data is made in: how
   * many columns a copy or export carried, and whether a range covers a whole
   * row. `copy.ts`, `csv.ts` and `paste.ts` filter the identical predicate, so
   * a consumer-facing count taken over `columnsInVisualOrder` instead reports a
   * grid one column wider than the artifact it describes — but only while
   * something is grouped, since that is the only time the two predicates
   * differ.
   */
  const dataColumnsInVisualOrder = useMemo(
    () => columnsInVisualOrder.filter((c) => !isSyntheticColumnId(c.id)),
    [columnsInVisualOrder],
  );

  // History completions are discrete. Replace the live region content even
  // for repeated messages and discard any queued announcement about selection.
  const [historySequence, setHistorySequence] = useState(0);
  const announceHistory = useCallback((message: string) => {
    pendingAnnouncementRef.current = null;
    setLiveMessage(message);
    setHistorySequence((n) => n + 1);
  }, []);
  const cancelHistoryEdit = useCallback(
    () => editControllerRef.current?.cancelHistoryEdit(),
    [],
  );
  const { snapshot: historySnapshot, actions: historyActions } = useHistory(
    history,
    effectiveMessages,
    announceHistory,
    cancelHistoryEdit,
    useCallback(
      () => !batchRef.current?.session() && commandsAllowed.current(),
      [],
    ),
    useCallback(
      (ids, message) => batchRef.current?.publishReplay(ids, message),
      [],
    ),
  );
  // The edit controller is stable across ordinary renders. Read through
  // refs to find the latest inputs when starting the next gesture.
  const editColumnsRef = useRef(effectiveColumns);
  const visualOrderColumnsRef = useRef(columnsInVisualOrder);
  const [acceptedCells] = useState(() =>
    createSurfaceMirror<typeof indexedSnapshot.selection.ranges | undefined>(
      undefined,
    ),
  );
  const editRowModelSnapshotRef = useRef(rowModelSnapshot);
  const onRowChangeRef = useRef(onRowChange);
  const beforeRowChangeRef = useRef(beforeRowChange);
  const onPasteRef = useRef(onPaste);
  // Read through a ref for the same reason `onPaste` is: the paste listener is
  // memoized on `grid` alone, and `messages` is typically passed inline
  // (`messages={{ … }}`), so depending on it directly would rebuild the
  // handler — and detach/reattach the listener — on every render.
  const effectiveMessagesRef = useRef(effectiveMessages);
  useLayoutEffect(() => {
    editColumnsRef.current = effectiveColumns;
    visualOrderColumnsRef.current = columnsInVisualOrder;
    editRowModelSnapshotRef.current = rowModelSnapshot;
    onRowChangeRef.current = onRowChange;
    beforeRowChangeRef.current = beforeRowChange;
    onPasteRef.current = onPaste;
    effectiveMessagesRef.current = effectiveMessages;
  });
  const pendingRowsEditRef = useRef<{
    readonly moveDirection?: PretableFocusDirection;
    readonly rowId: PretableRowId;
    readonly changes: Partial<TRow>;
    readonly sessionToken: number | null;
  } | null>(null);
  // `grid` is a public projection and intentionally changes identity whenever
  // its effective (for example grouped) column list changes. The row model's
  // defensive query getter also makes that projection move during ordinary
  // streaming commits. An edit controller cannot use that projection identity
  // as its lifecycle: replacing the controller while async validation is in
  // flight invalidates the validation and closes the editor before the result
  // can be shown.
  //
  // Keep one controller-facing bridge for the lifetime of the underlying grid
  // core and forward every operation to the latest public projection. A real
  // core/model replacement still changes `indexedGrid`, replaces the bridge,
  // and runs the invalidation cleanup below.
  const editGridProjectionRef = useRef(grid);
  useLayoutEffect(() => {
    editGridProjectionRef.current = grid;
  }, [grid]);
  const editControllerGrid = useMemo<
    CellEditControllerOptions<TRow, PretableRowId>["grid"]
  >(() => {
    const controllerCore = indexedGrid;
    return {
      beginEdit: (addr, edit) =>
        editGridProjectionRef.current.beginEdit(
          addr as PretableCellAddress,
          edit,
        ),
      getSnapshot: () => {
        // Read the live core: the render projection can lag synchronous
        // begin/status transitions and would misidentify the active session.
        const editing = controllerCore.getState().editing;
        return {
          editing:
            editing === null
              ? null
              : {
                  rowId: editing.rowId,
                  columnId: editing.columnId,
                  draft: editing.value,
                },
        };
      },
      getEditSessionToken: () => editSessionRef.current.activeToken,
      markChecking: () => {
        const editing = controllerCore.getState().editing;
        if (editing === null) return;
        // Permission retry belongs to the same surface session. The public
        // status setter excludes checking, so re-enter it through core begin.
        controllerCore.beginEdit({
          ...editing,
          value: editing.value as never,
          status: "checking",
        });
      },
      markEditing: () => editGridProjectionRef.current.markEditing(),
      markEditValidating: () =>
        editGridProjectionRef.current.markEditValidating(),
      markEditSaving: () => editGridProjectionRef.current.markEditSaving(),
      markEditInvalid: (message) =>
        editGridProjectionRef.current.markEditInvalid(message),
      markEditError: (message) =>
        editGridProjectionRef.current.markEditError(message),
      commitEditSucceeded: () =>
        editGridProjectionRef.current.commitEditSucceeded(),
      cancelEdit: () => editGridProjectionRef.current.cancelEdit(),
      moveFocus: (direction) =>
        editGridProjectionRef.current.moveFocus(direction),
    };
  }, [indexedGrid]);
  const editController = useCellEditController<TRow, PretableRowId>({
    grid: editControllerGrid,
    getBatch: useCallback(() => batchRef.current?.session(), []),
    batchEditError: useCallback(
      (reason) =>
        batchRef.current?.error(reason) ??
        effectiveMessagesRef.current.batchEditLabel({ part: reason }),
      [],
    ),
    onBatchStaged: useCallback(
      (addr, move) => batchRef.current?.stage(addr, move),
      [],
    ),
    history: historyActions,
    getColumns: useCallback(() => editColumnsRef.current, []),
    getRowById: useCallback((id: PretableRowId) => {
      const current = editRowModelSnapshotRef.current;
      const index = current.indexOf({ kind: "data", rowId: id });
      const entry = index < 0 ? undefined : current.rowAt(index);
      return entry?.kind === "data" ? entry.row : null;
    }, []),
    onCommit: useCallback(
      async (payload: {
        lease?: PretableHistoryLease<TRow, PretableRowId>;
        capturedColumn?: PretableColumn<TRow>;
        moveDirection?: PretableFocusDirection;
        rowId: PretableRowId;
        columnId: string;
        value: unknown;
        row: TRow;
      }) => {
        const column =
          payload.capturedColumn ??
          editColumnsRef.current.find(
            (candidate) => candidate.id === payload.columnId,
          );
        if (column === undefined) return;
        if (payload.lease) {
          const { lease, row, value, rowId } = payload;
          const cell = stageCell(lease, rowId, row, column, value);
          if (!cell || !historyActions)
            throw new Error("Edit could not be saved");
          if (beforeRowChangeRef.current) {
            if (!lease.reserve(160)) throw new Error("Edit could not be saved");
            await waitForLease(
              historyActions,
              lease,
              beforeRowChangeRef.current([
                vetoChange(cell) as unknown as PretableSurfaceRowChange<
                  TRow,
                  TRowId,
                  TColumns
                >,
              ]),
            );
          }
          const result = await lease.submit([cell]);
          if (result.status === "refused")
            throw new Error("Edit could not be saved");
          return;
        }
        const change = deriveRowChange({
          rowId: payload.rowId,
          row: payload.row,
          column: column as unknown as {
            readonly id: string;
            readonly accessorKey?: Extract<keyof TRow, string>;
            readonly setValue?: (input: {
              readonly row: TRow;
              readonly value: unknown;
            }) => Partial<TRow>;
          },
          value: payload.value,
        });
        if (model === undefined) {
          const callback = onRowChangeRef.current;
          if (callback === undefined) return;
          const pending = {
            moveDirection: payload.moveDirection,
            rowId: change.rowId,
            changes: change.changes,
            sessionToken: editSessionRef.current.activeToken,
          };
          pendingRowsEditRef.current = pending;
          const settled = trackApplicationWrite();
          try {
            await callback(
              change as unknown as PretableSurfaceRowChange<
                TRow,
                TRowId,
                TColumns
              >,
            );
          } catch (error) {
            if (pendingRowsEditRef.current === pending) {
              pendingRowsEditRef.current = null;
            }
            throw error;
          } finally {
            settled();
          }
          return "keep-open";
        }
        const operationToken = editOperationTokenRef.current;
        const operationModel = indexed.rowModel;
        try {
          await beforeRowChangeRef.current?.([
            change as unknown as PretableSurfaceRowChange<
              TRow,
              TRowId,
              TColumns
            >,
          ]);
        } catch (error) {
          if (
            operationToken !== editOperationTokenRef.current ||
            operationModel !== editModelIdentityRef.current
          ) {
            return "keep-open";
          }
          throw error;
        }
        if (
          !commandsAllowed.current() ||
          operationToken !== editOperationTokenRef.current ||
          operationModel !== editModelIdentityRef.current
        ) {
          return "keep-open";
        }
        operationModel.applyTransaction({
          update: [{ id: change.rowId, changes: change.changes }],
        });
      },
      [indexed.rowModel, model, historyActions, trackApplicationWrite],
    ),
  });

  useLayoutEffect(() => {
    const changedOwner = priorHistoryRef.current !== history;
    priorHistoryRef.current = history;
    const replacedSessionToken = replacedControllerSessionTokenRef.current;
    replacedControllerSessionTokenRef.current = null;
    editControllerRef.current = editController;
    const editing = editGridProjectionRef.current.getSnapshot().editing;
    if (
      replacedSessionToken !== null &&
      replacedSessionToken === editSessionRef.current.activeToken &&
      editing !== null &&
      (changedOwner ||
        editing.status === "checking" ||
        editing.status === "validating" ||
        editing.status === "saving")
    ) {
      endEditSession();
    }
    return () => {
      editController.invalidate();
      if (editControllerRef.current === editController) {
        replacedControllerSessionTokenRef.current =
          editSessionRef.current.activeToken;
        editControllerRef.current = null;
      }
    };
  }, [editController, editControllerGrid, endEditSession, history]);

  useLayoutEffect(() => {
    if (!history) return;
    const reconcile = () => {
      // Hiding a column or filtering away an editor removes the input
      // without a compositionend event or a call to endEditSession.
      if (composingEditor.current && !indexedGrid.getState().editing)
        resetEditorComposition();
      editController.reconcile();
    };
    reconcile();
    return indexedGrid.subscribe(reconcile);
  }, [editController, history, indexedGrid, resetEditorComposition]);

  useLayoutEffect(() => {
    const pending = pendingRowsEditRef.current;
    if (pending === null) return;
    const index = rowModelSnapshot.indexOf({
      kind: "data",
      rowId: pending.rowId,
    });
    const entry = index < 0 ? undefined : rowModelSnapshot.rowAt(index);
    if (entry?.kind !== "data") return;
    for (const key of Object.keys(pending.changes) as (keyof TRow)[]) {
      if (!Object.is(entry.row[key], pending.changes[key])) return;
    }
    pendingRowsEditRef.current = null;
    if (pending.sessionToken !== editSessionRef.current.activeToken) return;
    endEditSession();
    // Controlled rows acknowledge saves here rather than in the controller's
    // immediate completion path. Follow its requested direction exactly once.
    if (pending.moveDirection)
      editGridProjectionRef.current.moveFocus(pending.moveDirection);
  }, [endEditSession, rowModelSnapshot]);

  // Boolean cells toggle-and-commit directly through the edit lifecycle (no
  // popover): begin seeds the negated value as the draft, commit runs the
  // usual parse/validate/row-change path (async `editable` gates and staleness
  // tokens all apply).
  const toggleBooleanCell = async (
    rowId: PretableRowId,
    column: PretableColumn<TRow>,
  ) => {
    if (!column.editable || staleCells.current || !commandsAllowed.current())
      return;
    const editing = grid.getSnapshot().editing;
    if (editing) {
      // A FAILED edit on this same cell (validate reject leaves status
      // "editing" with error set; commit failure leaves status "error") is
      // cancelled so the click becomes a fresh toggle attempt. Anything
      // in-flight — including a just-begun edit from a rapid double-click
      // (status "editing", no error) — or another cell's edit still bails.
      const failedHere =
        editing.rowId === rowId &&
        editing.columnId === column.id &&
        (editing.status === "error" ||
          (editing.status === "editing" && editing.error != null));
      if (!failedHere) return;
      editController.cancel();
    }
    const currentSnapshot = editRowModelSnapshotRef.current;
    const rowIndex = currentSnapshot.indexOf({ kind: "data", rowId });
    const entry = rowIndex < 0 ? undefined : currentSnapshot.rowAt(rowIndex);
    if (entry?.kind !== "data") return;
    const row = entry.row;
    // Negate the value the checkbox is *showing*, not raw truthiness: a cell
    // holding `"false"` renders unchecked, so its toggle must commit `true`.
    const draft = batchRef.current
      ?.entries()
      .find((e) => e.rowId === rowId && e.columnId === column.id);
    const current = toBooleanCell(
      draft ? draft.value : resolveCellValue(row, column),
    );
    const authorization = await editController.begin(
      { rowId, columnId: column.id },
      !current,
    );
    if (authorization === null) return;
    await editController.commit(undefined, authorization);
  };

  // ---------------------------------------------------------------------
  // Clipboard paste
  // ---------------------------------------------------------------------
  // Monotonic token mirroring useCellEditController's: the async gate captures
  // it before awaiting and re-checks after, so a paste that resolves once a
  // newer paste has started (or after unmount) is discarded rather than firing
  // a stale onPaste. Deliberately NOT bumped when rows/columns change identity:
  // a streaming grid replaces indexed snapshot roots constantly, and the payload is
  // addressed by row id — the consumer applies it against its own current
  // state, exactly as it does for row changes.
  const pasteLeaseRef = useRef<
    PretableHistoryLease<TRow, PretableRowId> | undefined
  >(undefined);
  const pasteTokenRef = useRef(0);
  const pasteModelIdentityRef = useRef(indexed.rowModel);
  useLayoutEffect(() => {
    pasteModelIdentityRef.current = indexed.rowModel;
    excelSlot.current.paste = undefined;
    pasteTokenRef.current += 1;
    return () => {
      pasteTokenRef.current += 1;
      pasteLeaseRef.current?.cancel();
      pasteLeaseRef.current = undefined;
    };
  }, [indexed.rowModel, history]);

  const handlePaste = useCallback(
    (event: ClipboardEvent) => {
      if (
        batchRef.current?.session() ||
        !commandsAllowed.current() ||
        staleCells.current
      )
        return;
      const onPasteFn = onPasteRef.current;
      const ownsExplicitWrites = model !== undefined;
      if (!onPasteFn && !ownsExplicitWrites && !history) return;
      if (
        history &&
        (event.defaultPrevented ||
          !(event.target instanceof Element) ||
          event.target.closest('[role="grid"],[role="treegrid"]') !==
            event.currentTarget)
      )
        return;
      const pasteSnapshot = editRowModelSnapshotRef.current;
      // A text-entry element inside the grid owns its own paste. This is a
      // blanket check, not a cell-editor check: the built-in filter menu's
      // fields live inside the surface too, and a paste aimed at one of them is
      // not a grid paste. Mirrors the Cmd+C guard's target check, plus an
      // activeElement check so an event that targets the grid root while such
      // an element holds focus is ignored too.
      //
      // `contenteditable` counts: a column's `renderEditor` is free to return
      // one (rich-text editors do), and it takes typed input like any other
      // field. `isContentEditable` is inherited, so it also covers a paste
      // landing on a node *inside* the editable region.
      const ownsItsOwnPaste = (node: unknown): boolean => {
        if (
          node instanceof HTMLInputElement ||
          node instanceof HTMLTextAreaElement
        ) {
          return true;
        }
        if (!(node instanceof HTMLElement)) return false;
        // `isContentEditable` is the authoritative answer in a browser — it
        // accounts for inheritance and designMode — but jsdom does not
        // implement it, so the attribute is checked too, walking up for the
        // inherited case. Either one saying yes is enough.
        return (
          node.isContentEditable ||
          node.closest('[contenteditable]:not([contenteditable="false"])') !==
            null
        );
      };
      if (ownsItsOwnPaste(event.target)) return;
      if (ownsItsOwnPaste(viewportRef.current?.ownerDocument.activeElement)) {
        return;
      }

      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text === "") return;
      const matrix = parseTsv(text);
      if (matrix.length === 0) return;

      const currentGridSnapshot = indexedGrid.getState();
      // Paste geometry walks columns left to right, so it walks the DRAWN
      // order: anchored on a column the user dragged rightward, the prop order
      // would run the block off its end (cells silently clipped) or land them
      // in columns to the left of where the user aimed.
      const columns = visualOrderColumnsRef.current;
      const lease = historyActions?.begin("paste");
      if (history && !lease) return;
      if (lease) {
        pasteLeaseRef.current = lease;
        // Anchor resolution and paste geometry both index visual columns.
        if (!lease.reserve(128 + columns.length * 64)) return;
      }
      const anchored = resolvePasteAnchor(
        acceptedCells.getState() ?? currentGridSnapshot.selection.ranges,
        currentGridSnapshot.focus,
        pasteSnapshot,
        columns,
      );
      if (!anchored) {
        lease?.cancel();
        return;
      }
      if (lease && historyActions) {
        event.preventDefault();
        void pasteWithHistory<
          TRow,
          PretableRowId,
          readonly PretableColumn<TRow>[]
        >(
          lease,
          { matrix, ...anchored, rowModelSnapshot: pasteSnapshot, columns },
          beforeRowChangeRef.current as unknown as Parameters<
            typeof pasteWithHistory<
              TRow,
              PretableRowId,
              readonly PretableColumn<TRow>[]
            >
          >[2],
          onPasteFn as
            | ((
                payload: PastePayload<TRow, PretableRowId>,
              ) => void | Promise<void>)
            | undefined,
          historyActions,
        )
          .catch(() => lease.cancel("refused"))
          .finally(() => {
            if (pasteLeaseRef.current === lease)
              pasteLeaseRef.current = undefined;
          });
        return;
      }

      const targets = mapPasteToTargets<
        TRow,
        PretableRowId,
        readonly PretableColumn<TRow>[]
      >({
        matrix,
        anchor: anchored.anchor,
        selectionSize: anchored.selectionSize,
        rowModelSnapshot: pasteSnapshot,
        columns,
      });

      // From here the grid owns this paste; the browser must not also insert it.
      event.preventDefault();

      let sourceColumns = 0;
      for (const row of matrix) {
        sourceColumns = Math.max(sourceColumns, row.length);
      }

      const myToken = (pasteTokenRef.current += 1);
      excelSlot.current.paste = myToken;
      excelSlot.current.session?.refresh();
      const operationModel = indexed.rowModel;
      const pasteCapability = operationModel.ɵquickFilter;
      const pasteWasRetired = () =>
        operationModel.ɵquickFilter !== pasteCapability ||
        myToken !== pasteTokenRef.current ||
        operationModel !== pasteModelIdentityRef.current;
      const pasteIsStale = () =>
        pasteWasRetired() || !commandsAllowed.current();
      const columnById = new Map(columns.map((c) => [c.id, c]));
      // One slot per target, so outcomes keep the block's row-major order.
      const outcomes = new Array<
        | PastedCell<TRow, PretableRowId>
        | RejectedPasteCell<PretableRowId>
        | null
      >(targets.cells.length).fill(null);
      const candidates: {
        index: number;
        target: (typeof targets.cells)[number];
        input: PretableEditInput<TRow>;
      }[] = [];

      targets.cells.forEach((target, index) => {
        const column = columnById.get(target.columnId);
        const rowIndex = pasteSnapshot.indexOf({
          kind: "data",
          rowId: target.rowId as unknown as string,
        });
        const candidateRow =
          rowIndex < 0 ? undefined : pasteSnapshot.rowAt(rowIndex);
        const row =
          candidateRow?.kind === "data" ? candidateRow.row : undefined;
        if (!column || !row) return;
        const input: PretableEditInput<TRow> = {
          rowId: target.rowId as unknown as string,
          columnId: target.columnId,
          row,
          column,
          value: resolveCellValue(row, column),
        };
        candidates.push({ index, target, input });
      });

      const gate = async (): Promise<void> => {
        // Within one candidate the order is `editable` → coercion →
        // `validate`:
        //  - `editable` first, so a cell the user could never write reports
        //    "not-editable" rather than a coercion complaint about a value that
        //    was never going to land ("abc" into a read-only number column).
        //  - `validate` last, so it sees the coerced, typed value.
        // Each candidate is wrapped on its own: one flaky `editable`/`validate`
        // rejects THAT cell as "invalid" instead of dropping the whole paste.
        const gateOne = async ({
          target,
          input,
        }: (typeof candidates)[number]): Promise<
          PastedCell<TRow, PretableRowId> | RejectedPasteCell<PretableRowId>
        > => {
          try {
            const editable = input.column.editable ?? false;
            const allowed =
              typeof editable === "function" ? await editable(input) : editable;
            if (!allowed || (typeof editable === "function" && pasteIsStale()))
              return { ...target, reason: "not-editable" };

            // Same coercion a committed edit gets: the column's
            // parseEditValue wins, otherwise the built-in per-type parse — so
            // number/date/enum columns yield typed values instead of clipboard
            // strings.
            let value: unknown;
            if (input.column.parseEditValue) {
              value = input.column.parseEditValue(target.raw, input);
            } else {
              const parsed = parseDraftForType(input.column, target.raw);
              if (!parsed.ok) {
                return {
                  ...target,
                  reason: "invalid",
                  message: parsed.message,
                };
              }
              value = parsed.value;
            }

            if (input.column.validate) {
              const result = await input.column.validate(value, input);
              if (result !== true) {
                return { ...target, reason: "invalid", message: result };
              }
            }
            return {
              rowId: target.rowId,
              columnId: target.columnId,
              raw: target.raw,
              value,
              row: input.row,
            };
          } catch (err) {
            return {
              ...target,
              reason: "invalid",
              message: err instanceof Error ? err.message : String(err),
            };
          }
        };

        // Gated in batches rather than all at once: `editable` and `validate`
        // may be async and may call a server, and a spreadsheet-sized block
        // would otherwise put every cell in flight simultaneously. Batches run
        // in order and results are stored by the candidate's own index, so
        // this is an execution detail — the payload is identical either way.
        // The staleness check sits between batches too, so a superseded paste
        // stops working instead of running to completion first.
        for (let i = 0; i < candidates.length; i += PASTE_GATE_BATCH_SIZE) {
          const batch = candidates.slice(i, i + PASTE_GATE_BATCH_SIZE);
          const resolved = await Promise.all(batch.map(gateOne));
          if (pasteIsStale()) return;
          batch.forEach((candidate, j) => {
            outcomes[candidate.index] = resolved[j]!;
          });
        }

        const cells: PastedCell<TRow, PretableRowId>[] = [];
        const rejected: RejectedPasteCell<PretableRowId>[] = [];
        for (const outcome of outcomes) {
          if (!outcome) continue;
          if ("reason" in outcome) rejected.push(outcome);
          else cells.push(outcome);
        }
        const pastePayload: PastePayload<TRow, PretableRowId> = {
          cells,
          rejected,
          source: { rows: matrix.length, columns: sourceColumns },
          clipped: targets.clipped,
        };
        if (ownsExplicitWrites) {
          const changes = cells.map((cell) => {
            const column = columnById.get(cell.columnId);
            if (column === undefined) {
              throw new Error(`Unknown paste column ${cell.columnId}`);
            }
            return deriveRowChange({
              rowId: cell.rowId,
              row: cell.row,
              column: column as unknown as {
                readonly id: string;
                readonly accessorKey?: Extract<keyof TRow, string>;
                readonly setValue?: (input: {
                  readonly row: TRow;
                  readonly value: unknown;
                }) => Partial<TRow>;
              },
              value: cell.value,
            });
          });
          await beforeRowChangeRef.current?.(
            changes as unknown as readonly PretableSurfaceRowChange<
              TRow,
              TRowId,
              TColumns
            >[],
          );
          if (pasteIsStale()) return;
          await (
            onPasteFn as
              | ((payload: PastePayload<TRow, TRowId>) => void | Promise<void>)
              | undefined
          )?.(pastePayload as PastePayload<TRow, TRowId>);
          if (pasteIsStale()) return;
          operationModel.applyTransaction({
            update: changes.map((change) => ({
              id: change.rowId,
              changes: change.changes,
            })),
          });
        } else if (onPasteFn !== undefined) {
          const settled = trackApplicationWrite();
          try {
            await (
              onPasteFn as unknown as (
                payload: PastePayload<TRow, PretableRowId>,
              ) => void | Promise<void>
            )(pastePayload);
          } finally {
            settled();
          }
        }

        // Announced only once `onPaste` has RESOLVED. The consumer owns the
        // write, and it may be async and may reject, so anything said before
        // then is a claim about state the app has not reached — "12 cells
        // pasted" followed by a throw would be a lie told to the one user who
        // cannot see that nothing changed. The cost is a delay the length of
        // the consumer's own update; the live region is polite and debounced
        // anyway, so it is not a perceptible one.
        // The write itself can publish a new snapshot synchronously. Only
        // a retired operation loses its right to announce a successful paste.
        if (pasteWasRetired()) return;
        // Nothing landed and nothing was refused: an inert paste, with the same
        // nothing to say that an empty-selection Cmd+C has.
        if (cells.length === 0 && rejected.length === 0) return;
        scheduleAnnouncement(
          effectiveMessagesRef.current.pasteAnnouncement({
            cellCount: cells.length,
            rejectedCount: rejected.length,
            clipped: targets.clipped,
          }),
        );
      };

      void gate()
        .finally(() => {
          if (excelSlot.current.paste === myToken)
            excelSlot.current.paste = undefined;
        })
        .catch((err) => {
          console.warn("[pretable] paste failed", err);
          // The hole `copyFailedAnnouncement` fills for copy: without this a
          // failed paste is indistinguishable from an ignored keystroke to
          // anyone not watching the grid. Suppressed when superseded, so a stale
          // failure cannot talk over a newer paste (or fire after unmount).
          if (pasteIsStale()) return;
          scheduleAnnouncement(
            effectiveMessagesRef.current.pasteFailedAnnouncement(),
          );
        });
    },
    [
      indexed.rowModel,
      indexedGrid,
      acceptedCells,
      model,
      scheduleAnnouncement,
      history,
      historyActions,
      trackApplicationWrite,
    ],
  );

  // Header popovers: one open-state for the whole surface, shared by the
  // funnel's filter dialog and the ⋮ column menu, so opening either closes the
  // other. See useHeaderPopover for why they cannot be independent.
  const {
    openState: headerPopover,
    toggle: togglePopover,
    close: closePopover,
  } = useHeaderPopover();
  const filterOpenState =
    headerPopover?.kind === "filter" ? headerPopover : null;
  const menuOpenState = headerPopover?.kind === "menu" ? headerPopover : null;
  const selectColumnMenuAction = useCallback(
    (action: "group" | "ungroup") => {
      if (!menuOpenState) return;
      const level = snapshot.rowGroups.indexOf(menuOpenState.columnId);
      applyRowGroups(
        action === "group"
          ? insertGroupLevel(
              snapshot.rowGroups,
              menuOpenState.columnId,
              snapshot.rowGroups.length,
            )
          : removeGroupLevel(snapshot.rowGroups, level),
        action === "group"
          ? { target: "chip", columnId: menuOpenState.columnId }
          : undefined,
      );
    },
    [applyRowGroups, menuOpenState, snapshot.rowGroups],
  );

  /**
   * Open a header popover from the KEYBOARD, on the column the focus cursor
   * is on.
   *
   * The anchor is the funnel / `⋮` button itself, not the header cell: the
   * popover positions off `anchor.getBoundingClientRect()`, so anchoring to
   * the whole header would park a 240px filter panel under the middle of a
   * wide column instead of under the control it belongs to. The buttons are
   * `tabIndex={-1}` now, which changes nothing about where they are.
   *
   * The anchor is REVEALED before the popover opens. A header scrolled out of
   * the window — or horizontally past the grid's own scroll viewport — is an
   * anchor `useHeaderPopover` refuses to place, and its layout effect would
   * close the popover on the same pass: the key would be consumed and nothing
   * would paint. The scroll is synchronous and `behavior: "instant"` for that
   * reason — a smooth scroll (the docs site sets `scroll-behavior: smooth` on
   * `html`) would still be in flight when that effect measures, so the
   * popover would close exactly as before. `nearest` keeps an already-visible
   * header where it is and leaves the grid's own scroller alone.
   *
   * Returns false when the column renders no such control — `filterable:
   * false`, or a grid with no group panel — and when the anchor still cannot
   * be placed even after the reveal, so in both cases the key falls through
   * instead of being swallowed into a popover that never opens. That second
   * case leaves one accepted wart: the page has already been scrolled by the
   * reveal, so the fall-through then also moves focus — two side effects from
   * one press, rare enough (an anchor that is unplaceable even when revealed)
   * that it beats swallowing the key.
   */
  const openHeaderPopover = useCallback(
    (kind: "filter" | "menu", columnId: string): boolean => {
      const anchor =
        kind === "menu"
          ? (columnMenuButtonNodesRef.current.get(columnId) ?? null)
          : // The funnel has no node registry of its own; it is found by the
            // same attributes the e2e specs select it with. `CSS.escape` is
            // not optional — a column id is consumer-supplied and may contain
            // a quote or a bracket.
            (viewportRef.current?.querySelector<HTMLElement>(
              `[data-pretable-filter-funnel][data-pretable-column-id="${CSS.escape(columnId)}"]`,
            ) ?? null);
      if (anchor === null) return false;
      // Optional call: jsdom implements no scrollIntoView at all.
      anchor.scrollIntoView?.({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
      if (!canPlaceAnchor(anchor)) return false;
      togglePopover(kind, columnId, anchor);
      return true;
    },
    [togglePopover],
  );

  // Focus restoration when a header popover closes.
  //
  // `useHeaderPopover` closes on Escape from a document-level listener and does
  // not restore focus, and FilterMenu focuses its own operator picker on open —
  // so Escape from a keyboard-opened filter left `document.activeElement` on a
  // node that had just been unmounted, i.e. on `<body>`. The user was outside
  // the grid with no way back except Tab. (ColumnMenu restores to its anchor
  // itself; this then agrees with it rather than fighting it.)
  //
  // Only fires when the engine's cursor is still on the header, and only when
  // nothing else has claimed focus — the same "is this ours to take" rule the
  // focus-follow effect uses.
  const headerPopoverWasOpenRef = useRef(false);
  useEffect(() => {
    const wasOpen = headerPopoverWasOpenRef.current;
    headerPopoverWasOpenRef.current = headerPopover !== null;
    if (!wasOpen || headerPopover !== null) return;
    const focusRef = snapshot.focus.ref;
    const columnId = snapshot.focus.columnId;
    if (focusRef?.kind !== "header" || columnId === null) return;
    const node = headerCellNodesRef.current.get(columnId);
    if (node === undefined || !node.isConnected) return;
    const active = node.ownerDocument.activeElement;
    if (
      active !== null &&
      active !== node.ownerDocument.body &&
      !node.parentElement?.contains(active) &&
      active !== viewportRef.current
    ) {
      return;
    }
    node.focus({ preventScroll: true });
  }, [headerPopover, snapshot.focus.columnId, snapshot.focus.ref]);

  // Pin state and pinned offsets are read from the PLANNED column
  // (`renderSnapshot.columns`), never from the prop column. The engine is the
  // single source of truth: controlled `state.columnPinned`, imperative
  // `grid.setColumnPinned` and drag-to-reorder all mutate engine state, and
  // `mergeColumnsFromProps` only re-runs on an id-list change (and gives
  // engine state precedence), so the `columns` prop can be permanently stale.
  // `PlannedColumn.left` is a left-pinned column's sticky offset — the summed
  // width of the left-pinned columns before it, measured with engine widths so
  // it also tracks resize and auto width.

  // Build per-column left/width arrays indexed by effectiveColumn index.
  // After a reorder, grid.options.columns (engine state, used to build
  // renderSnapshot) and effectiveColumns (prop-derived) diverge in order.
  // Look up columns by id so render aligns with the engine's order.
  const columnsById = useMemo(() => {
    const map = new Map<string, PretableColumn<TRow>>();
    for (const col of effectiveColumns) {
      map.set(col.id, col);
    }
    // The derived group column has no prop definition to look up — it is
    // engine state — and both the header and every body row resolve their
    // columns through this map, so without it a grouped grid draws no group
    // column at all.
    const groupColumn = drawnColumns.find((col) => col.id === GROUP_COLUMN_ID);
    if (groupColumn) {
      map.set(groupColumn.id, groupColumn);
    }
    return map;
  }, [drawnColumns, effectiveColumns]);

  const summarySnapshot = renderSnapshot.modelSnapshot ?? rowModelSnapshot;
  const { summaryAggregateIds, summaryEligibleColumns } = useMemo(() => {
    if (summaryCount === 0) return EMPTY_SUMMARY_ELIGIBILITY;
    // Metadata belongs to the committed derivations, independently of summary
    // demand: even server-only scopes must follow direct setDerivations calls.
    const effectiveIds = summarySnapshot.aggregateColumnIds;
    const ids = new Set<string>(effectiveIds);
    const eligible = authoritativeColumns.filter((column) => {
      if (effectiveIds !== undefined) return ids.has(column.id);
      // Compatibility for custom models without aggregate metadata. Engine
      // answers can still describe a newer aggregate vocabulary than schema.
      const override = indexedSnapshot.columnAggregates[column.id];
      if ((override === undefined ? column.aggregate : override) != null)
        ids.add(column.id);
      return (
        ids.has(column.id) ||
        (["filtered", "all"] as const).some(
          (scope) =>
            summaries?.[scope]?.authority === "engine" &&
            Object.hasOwn(
              summarySnapshot.getSummary?.(scope)?.values ?? {},
              column.id,
            ),
        )
      );
    });
    return { summaryAggregateIds: ids, summaryEligibleColumns: eligible };
  }, [
    authoritativeColumns,
    indexedSnapshot.columnAggregates,
    summaries,
    summaryCount,
    summarySnapshot,
  ]);
  const summaryLoadedOnly =
    resultMeta?.window !== undefined ||
    ((resultMeta?.total?.kind === "exact" ||
      resultMeta?.total?.kind === "estimate") &&
      resultMeta.total.count > summarySnapshot.sourceRowCount) ||
    (resultMeta?.total?.kind === "unknown" &&
      (resultMeta.total.atLeast ?? 0) > summarySnapshot.sourceRowCount) ||
    processing?.filter === "external" ||
    processing?.sort === "external";
  function selectSection(next: string | null) {
    if (controlledToolSection === undefined) setUncontrolledToolSection(next);
    toolPanelConfig?.onActiveSectionChange?.(next);
  }
  // Capture the DOM offsets before hiding the table. Its last native scroll
  // event may still be queued, and a display:none scrollport reports zeros.
  const tableScroll = useRef<{
    model: typeof indexed.rowModel;
    top: number;
    left: number;
  } | null>(null);
  const pivotView = usePivotView({
    options: pivot,
    source: indexed.rowModel,
    // Rows mode can extend or shrink the original column tuple through
    // setDerivations. Only explicit models own their schema independently.
    schema: pivot && model ? model.getColumns() : authoritativeColumns,
    complete:
      !summaryLoadedOnly &&
      !(model === undefined && rowsWriteRejected) &&
      indexed.rejectedWrites.derivations === null,
    panel: toolPanelEnabled,
    roster: toolPanelConfig?.sections,
    builtins: builtinToolPanelSections,
    active: activeToolSection,
    select: selectSection,
    width: toolLayoutWidth,
    paneWidth: appliedPaneWidth,
    viewportHeight,
    label: labelForColumn,
    columns: authoritativeColumns,
    numberFormats: valueFormatters.numbers,
    filters: rowModelSnapshot.query.filters,
    locale,
    beforeEnter: () => {
      if (batchRef.current?.session()) return false;
      const el = viewportRef.current;
      if (el)
        tableScroll.current = {
          model: indexed.rowModel,
          top: el.scrollTop,
          left: el.scrollLeft,
        };
      cancelControllerEdit();
      closePopover();
      historyActions?.cancelPaste();
      pasteTokenRef.current += 1;
      excelSlot.current.paste = undefined;
    },
  });
  useLayoutEffect(() => {
    if (pivotView.visible) return;
    const saved = tableScroll.current;
    tableScroll.current = null;
    const el = viewportRef.current;
    if (!saved || saved.model !== indexed.rowModel || !el) return;
    // Immediately after display:none, Chromium may still substitute the
    // viewport's intrinsic box for its scroll content under content-visibility:
    // auto. Resolve the real extent for this write, then restore host styling.
    const visibility = el.style.contentVisibility;
    if (visibility === "auto") el.style.contentVisibility = "visible";
    el.scrollTop = saved.top;
    el.scrollLeft = saved.left;
    // The browser clamps to the latest source size and the restored pane.
    // Keep the virtualizer in sync even when no new scroll event is fired.
    const viewport = {
      scrollTop: el.scrollTop,
      scrollLeft: logical ? Math.abs(el.scrollLeft) : el.scrollLeft,
      height: bodyViewportHeight,
      width: el.clientWidth,
    };
    if (visibility === "auto") el.style.contentVisibility = visibility;
    grid.setViewport(viewport);
  }, [logical, pivotView.visible, indexed.rowModel, grid, bodyViewportHeight]);
  const toolPanelSections = pivotView.sections;
  // One plan over the whole DRAWN column set, shared by the two features that
  // need to reason about columns `renderSnapshot.columns` does not carry:
  // reorder hit-testing (a scrolled-out column is still a legitimate drop
  // target) and scroll-into-view (an off-window column is the only reason it
  // runs). Both want identical geometry, so they read the same object rather
  // than each deriving one — see `planColumnLayout` for why that matters.
  // Drawn order, and each entry's `index` is its drawn-space index — what
  // grid.moveColumn takes.
  // Planned from the DRAWN columns, because both consumers compare it against
  // rendered pixels: a plan built from `options.columns` while grouped would
  // miss the group column entirely and put every other column's `left` a
  // group-column width away from where it is painted — and a hidden column
  // paints nothing, so it must not occupy a strip of the plan either.
  const columnLayout = useMemo(
    () => planColumnLayout([...drawnColumns]),
    [drawnColumns],
  );

  // Positions of the data columns as DRAWN. A selection range is a pair of
  // column ids with everything between them implied, so resolving membership
  // against the prop order after a reorder paints cells the user can see are
  // outside their selection — and mis-reports which rows are fully covered.
  const dataColumnIndex = useMemo(() => {
    const dataColumns = columnsInVisualOrder.filter(
      (c) => c.id !== ROW_SELECT_COLUMN_ID,
    );
    const idxById = new Map<string, number>();
    for (let i = 0; i < dataColumns.length; i += 1) {
      idxById.set(dataColumns[i]!.id, i);
    }
    // The order `indexedRangeContainsCell` resolves a range's column bounds
    // against. The synthetic row-select column is prepended unconditionally
    // rather than filtered out, because it is how a FULL-ROW range encodes
    // itself: one bound is `ROW_SELECT_COLUMN_ID`, and the columns it implies
    // are "from the far left to the other bound". Placing it at index 0 —
    // which is where it is drawn whenever it is drawn at all — makes ordinary
    // containment reproduce that meaning with no special case, and keeps it
    // meaningful even when the checkbox column is not currently rendered.
    const rangeColumnIds = [
      ROW_SELECT_COLUMN_ID,
      ...dataColumns.map((column) => column.id),
    ];
    return { dataColumns, idxById, rangeColumnIds };
  }, [columnsInVisualOrder]);

  const capability = indexed.rowModel.ɵquickFilter;
  const completeLocalTable =
    (checkStore !== undefined ||
      batchEdit !== undefined ||
      rangeEdit !== undefined ||
      selectionStatistics !== undefined ||
      find !== undefined ||
      capability !== undefined) &&
    !pivotView.visible &&
    completeInput &&
    (resultMeta?.total === undefined ||
      (resultMeta.total.kind === "exact" &&
        resultMeta.total.count === loadedRowCount)) &&
    (capability !== undefined || indexed.rowModel.canPivot?.() === true);
  // Losing coverage later revokes the session without taking down the table.
  useState(() => {
    if (restricted && !completeLocalTable)
      throw new TypeError(
        "eligibility requires a complete local table outside pivot mode.",
      );
    return null;
  });
  const showStatistics =
    selectionStatistics !== undefined && completeLocalTable;
  const showFind = find !== undefined && completeLocalTable;
  const showQuick =
    completeLocalTable &&
    capability !== undefined &&
    indexed.status.kind !== "disposed" &&
    (model !== undefined ||
      (!!rowsGrant &&
        sameGrant(capability.grant, rowsGrant as PretableQuickFilter<TRow>)));
  const showDock = showFind || showQuick;
  const findFormat = useMemo(() => {
    if (!showDock) return;
    const decimal = new Intl.NumberFormat(locale);
    return { decimal, locale: decimal.resolvedOptions().locale };
  }, [showDock, locale]);
  const rejectedWrites = indexed.rejectedWrites;
  const localPhase =
    rejectedWrites.rows ||
    rejectedWrites.derivations ||
    rejectedWrites.query ||
    indexed.status.kind === "error" ||
    indexed.status.kind === "disposed"
      ? "unavailable"
      : indexed.status.kind === "rebuilding" ||
          (summarySnapshot !== rowModelSnapshot &&
            // Releasing the final summary can leave the renderer holding
            // the previous object for exactly the same data revision.
            ((!capability &&
              !((batchEdit || rangeEdit || checkStore) && !summaryCount)) ||
              summarySnapshot.revision !== rowModelSnapshot.revision))
        ? "rebuilding"
        : "ready";
  const submitText = useCallback(
    (quickFilterText: string) => queryWith({ quickFilterText }),
    [queryWith],
  );
  // Layout writes are committed just before binding. Include newly folded
  // leaves in the exclusion set even on that first render.
  const folded =
    (showQuick || rangeEdit || batchEdit) && groupHeaders.collapsed.size
      ? groupMask(
          groupHeaders.tree.groups,
          groupHeaders.collapsed,
          indexedSnapshot.columnLayout,
        )
      : undefined;
  const quick = useQuickFilter(
    showQuick
      ? {
          model: indexed.rowModel,
          grant: capability.grant,
          schema: authoritativeColumns,
          displayed: folded
            ? columnsInVisualOrder.filter((column) => !folded.has(column.id))
            : columnsInVisualOrder,
          customBody: !!renderBodyCell,
          locale,
          formatters: valueFormatters,
        }
      : undefined,
    model && !completeInput && indexed.status.kind !== "disposed"
      ? indexed.rowModel
      : undefined,
    quickOwner,
    findFormat?.locale ?? "en",
    localQuery === undefined ? undefined : (localQuery.quickFilterText ?? ""),
    held,
    localPhase,
    submitText,
  );
  useInsertionEffect(() => {
    // A newly supplied array needs the incoming presentation before setRows,
    // even while the rejection of the previous array is still published.
    quickPresentation.current = rowsWriteRejected
      ? undefined
      : quick.presentation;
  }, [quick.presentation, rowsWriteRejected]);
  // The render controller may still hold the previous revision while the
  // model is notifying. Never paint a result from a retired authorization.
  const suppressResults =
    held ||
    quick.unsafe ||
    (!!capability &&
      ((!showQuick &&
        (!!rowModelSnapshot.query.quickFilterText ||
          rowModelSnapshot.matchingRowCount === undefined)) ||
        !!rejectedWrites.rows ||
        !!rejectedWrites.derivations)) ||
    (summarySnapshot !== rowModelSnapshot &&
      (!!summarySnapshot.ɵquickFilterScope ||
        !!rowModelSnapshot.ɵquickFilterScope));
  const basePhase =
    suppressResults || (quick.blocked && !quick.busy)
      ? "unavailable"
      : quick.busy
        ? "rebuilding"
        : localPhase;
  const scrollRevealRef = useRef<{
    /**
     * `visibleRowRefKey(focus.ref)`, not the flat `rowId`.
     *
     * A header cursor HAS no `rowId` — see the facade snapshot's derivation —
     * so keying this on one would take the `null` bail below and skip the
     * HORIZONTAL reveal, which the header needs just as much as the body:
     * arrowing right along the header must bring the column into view.
     */
    refKey: string;
    columnId: string;
    /** `scrollTop` writes made for this address; see MAX_SCROLL_REVEAL_WRITES. */
    writes: number;
    /** Vertically resolved — nothing this effect can usefully do any more. */
    settled: boolean;
  } | null>(null);
  const scrollRevealColumnIdRef = useRef<string | null>(null);

  const batch = useBatchEdit<TRow>({
    grant: batchEdit as PretableBatchEdit<PretableRowId> | undefined,
    model: indexed.rowModel,
    columns: authoritativeColumns,
    history: history as
      PretableHistoryController<TRow, PretableRowId> | undefined,
    identity: historySnapshot?.identityGeneration,
    beforeRowChange: beforeRowChange as BatchRequest<
      TRow,
      PretableRowId
    >["beforeRowChange"],
    snapshot: summarySnapshot,
    displayed: columnsInVisualOrder,
    folded,
    authorized:
      completeLocalTable &&
      !held &&
      !rowsWriteRejected &&
      !rejectedWrites.derivations &&
      indexed.status.kind !== "disposed",
    ready:
      basePhase === "ready" &&
      !rangeComposing &&
      !pivotView.drawer &&
      (!dataState || dataState.phase === "idle"),
    key: indexedSnapshot.columnLayout,
    current: () => {
      const current = indexed.rowModel.getState();
      const layout = indexedGrid.getState();
      return (
        current.status.kind === "ready" &&
        current.snapshot === rowModelSnapshot &&
        layout.columnLayout === indexedSnapshot.columnLayout &&
        layout.hideGroupedColumns === indexedSnapshot.hideGroupedColumns
      );
    },
    locale,
    format: effectiveMessages.batchEditLabel,
  });
  const batchController = batch.controller;
  useLayoutEffect(() => {
    if (batchController) return historyActions?.retireBatchReplay;
  }, [batchController, historyActions]);
  useInsertionEffect(() => {
    batchRef.current = batchController;
    return () => {
      batchRef.current = undefined;
    };
  }, [batchController]);
  const scrollToRow = grid.scrollToRow;
  const surfaceGrid = useMemo(() => {
    // Expose only the public methods. Prototype delegation would let a
    // retained handle mutate a new editor through the raw grid core.
    const facade = {
      get checkedRows() {
        return currentOwner() ? checkStore?.read() : undefined;
      },
    } as {
      -readonly [
        K in keyof PretableSurfaceGrid<TRow, TRowId, TColumns>
      ]?: PretableSurfaceGrid<TRow, TRowId, TColumns>[K];
    };
    if (batchController) facade.batchEdit = batchController.handle;
    const currentOwner = () =>
      batchRef.current === batchController &&
      (!batchController || batchController.current());
    facade.rowModel = indexedGrid.rowModel as typeof facade.rowModel;
    facade.setFocus = (target) => {
      if (!currentOwner()) return;
      batchController?.stopNavigation();
      indexedGrid.setFocus(target);
    };
    facade.moveFocus = (movement, options) => {
      if (!currentOwner()) return;
      batchController?.stopNavigation();
      indexedGrid.moveFocus(movement, options);
    };
    facade.setViewport = (...args) => {
      if (currentOwner()) indexedGrid.setViewport(...args);
    };
    facade.setColumnWidth = (...args) => {
      if (currentOwner()) indexedGrid.setColumnWidth(...args);
    };
    facade.setColumnAutoWidth = (...args) => {
      if (currentOwner()) indexedGrid.setColumnAutoWidth(...args);
    };
    facade.setAllColumnsAutoWidth = (...args) => {
      if (currentOwner()) indexedGrid.setAllColumnsAutoWidth(...args);
    };
    facade.setColumnPinned = (...args) => {
      if (currentOwner()) indexedGrid.setColumnPinned(...args);
    };
    facade.setColumnVisible = (...args) => {
      if (currentOwner()) indexedGrid.setColumnVisible(...args);
    };
    facade.setColumnOrder = (...args) => {
      if (currentOwner()) indexedGrid.setColumnOrder(...args);
    };
    facade.setColumnGroupMask = (...args) => {
      if (currentOwner()) indexedGrid.setColumnGroupMask(...args);
    };
    facade.setColumnAggregate = (...args) => {
      if (currentOwner()) indexedGrid.setColumnAggregate(...args);
    };
    facade.setHideGroupedColumns = (...args) => {
      if (currentOwner()) indexedGrid.setHideGroupedColumns(...args);
    };
    facade.measureRow = (...args) => {
      if (currentOwner()) indexedGrid.measureRow(...args);
    };
    facade.dispose = (...args) => {
      if (currentOwner()) indexedGrid.dispose(...args);
    };
    facade.getCellSelectionSummary = indexedGrid.getCellSelectionSummary;
    facade.getSelectionSummary = indexedGrid.getSelectionSummary;
    facade.isRowSelected = indexedGrid.isRowSelected;
    facade.subscribe = (listener) => {
      if (!currentOwner()) return () => {};
      const notify = () => {
        if (currentOwner()) listener();
      };
      const unsubscribe = indexedGrid.subscribe(notify);
      const off = checkStore?.subscribe(notify);
      return () => {
        unsubscribe();
        off?.();
      };
    };
    let retired: ReturnType<typeof indexedGrid.getState> | undefined;
    const readState = () => {
      const state = indexedGrid.getState();
      if (currentOwner()) return state;
      return (retired ??= Object.freeze({ ...state, editing: null }));
    };
    facade.getState = readState as typeof facade.getState;
    const canSelect = () =>
      currentOwner() &&
      activeChecks.current === checkStore &&
      commandsAllowed.current();
    facade.toggleMatchingGroup = (id) => {
      if (currentOwner()) checkStore?.matching(id);
    };
    facade.toggleAllMatching = () => {
      if (currentOwner()) checkStore?.matching();
    };
    facade.clearChecks = () => {
      if (currentOwner()) checkStore?.clear();
    };
    if (checkStore) {
      // Freeze and cache the projection. Passing these IDs into the core
      // would copy the entire checked population on every cell command.
      const project = (
        inner: ReturnType<typeof indexedGrid.getState>,
        rowIds: ReadonlySet<TRowId>,
      ) =>
        Object.freeze({
          ...inner,
          selection: Object.freeze({
            ...inner.selection,
            rows: Object.freeze({ kind: "explicit" as const, rowIds }),
          }),
        });
      const cache = new WeakMap<
        ReadonlySet<TRowId>,
        {
          inner: ReturnType<typeof indexedGrid.getState>;
          state: ReturnType<typeof project>;
        }
      >();
      facade.getState = (() => {
        const inner = readState();
        if (!currentOwner()) return inner;
        const ids = checkStore.read()?.ids;
        if (!ids) return inner;
        const hit = cache.get(ids);
        if (hit?.inner === inner) return hit.state;
        const state = project(inner, ids);
        cache.set(ids, { inner, state });
        return state;
      }) as typeof facade.getState;
      facade.isRowSelected = (id) => checkStore.read()?.ids.has(id) ?? false;
      facade.getSelectionSummary = () => {
        const current = checkStore.read();
        const selectedCount = current?.matching ?? 0;
        const visibleCount = current?.eligible ?? 0;
        return {
          selectedCount,
          visibleCount,
          state: !selectedCount
            ? "none"
            : selectedCount === visibleCount
              ? "all"
              : "some",
        };
      };
    }
    facade.setSelection = (selection) => {
      if (!canSelect()) return;
      if (!checkStore) return indexedGrid.setSelection(selection);
      const { rows } = selection;
      if (
        rows.kind !== "explicit" ||
        rows.rowIds !== checkStore.read()?.ids ||
        rows.ranges ||
        rows.excludedRanges
      )
        checkStore.replace(rows);
      indexedGrid.setSelection({
        ...selection,
        rows: indexedGrid.getState().selection.rows,
      });
    };
    facade.setRowSelection = (rows) => {
      if (canSelect()) {
        if (checkStore) checkStore.replace(rows);
        else indexedGrid.setRowSelection(rows);
      }
    };
    facade.toggleRowSelection = (rowId) => {
      if (canSelect()) {
        if (checkStore) checkStore.leaf(rowId);
        else indexedGrid.toggleRowSelection(rowId);
      }
    };
    facade.selectRowRange = (start, end) => {
      if (canSelect()) {
        if (checkStore) checkStore.add(start, end);
        else indexedGrid.selectRowRange(start, end);
      }
    };
    facade.selectAllVisibleRows = () => {
      if (canSelect()) {
        if (checkStore) checkStore.visible();
        else indexedGrid.selectAllVisibleRows();
      }
    };
    facade.clearSelection = () => {
      if (canSelect()) {
        checkStore?.clear();
        indexedGrid.clearSelection();
      }
    };
    facade.beginEdit = (input: Parameters<typeof indexedGrid.beginEdit>[0]) => {
      if (!currentOwner()) return;
      if (
        batchRef.current?.session() ||
        !commandsAllowed.current() ||
        staleCells.current
      )
        return;
      cancelControllerEdit();
      beginEditWithSession(input, false);
    };
    facade.setQuery = (query: Parameters<typeof indexedGrid.setQuery>[0]) => {
      if (!currentOwner()) return;
      // The indexed grid notifies observers before applying a request.
      // Never propose local text from a pivot or an unbound presentation.
      const text = query.quickFilterText;
      if (
        text &&
        (text.length > 512 || text.trim()) &&
        !quickPresentation.current?.columns.length
      )
        throw new TypeError(
          "Quick Filter requires a bound table presentation.",
        );
      // A consumer write is a THIRD writer against `pendingQueryRef`:
      // it goes straight to the engine, its transition SUPERSEDES any
      // chrome write still in flight — so the chrome query never
      // settles, never JSON-matches, and the pending record would never
      // clear. The next chrome write would then re-submit the stale
      // pending axes and silently revert this consumer write. Recording
      // the consumer's query as the NEW pending record closes that hole
      // the same way `queryWith` closes chrome-chrome races: every
      // engine query write owns the pending record while it settles.
      //
      // How the JSON-match clear works here: the settled snapshot's
      // `query` is NOT the object submitted — `captureQuery`
      // (row-model's compiled-query) deep-REBUILDS it into canonical
      // axis order (filters, sort, rowGroups), content-preserving. A
      // consumer submitting canonical key order (the common case, and
      // everything `PretableQueryFor` shapes produce naturally)
      // stringifies identically and clears on settle. Non-canonical
      // key order leaves the record uncleared but content-EQUIVALENT
      // to the settled truth — benign: `queryWith`'s unnamed axes
      // rebuild content-equal, so nothing reverts.
      //
      // Cloned, not aliased: the ref must not hold the CONSUMER'S live
      // object — a consumer mutating their query after this call would
      // otherwise corrupt the next chrome write's unnamed axes.
      const transition = indexedGrid.setQuery(query);
      pendingQueryRef.current =
        transition === undefined || indexed.rowModel.ɵquickFilter
          ? null
          : structuredClone(query);
      return transition;
    };
    facade.setEditDraft = (value) => {
      if (currentOwner() && !batchRef.current?.session())
        indexedGrid.setEditDraft(value);
    };
    facade.setEditStatus = (status, error) => {
      if (currentOwner() && !batchRef.current?.session())
        indexedGrid.setEditStatus(status, error);
    };
    facade.cancelEdit = () => {
      if (currentOwner()) cancelControllerEdit();
    };
    facade.scrollToRow = (...args) => {
      if (currentOwner()) scrollToRow(...args);
    };
    facade.exportCsv = (options) => {
      if (currentOwner()) exportCsv(options);
    };
    facade.openExcelExport = (trigger) =>
      currentOwner() && commandsAllowed.current()
        ? (excelSlot.current.session?.open(trigger) ?? "unavailable")
        : "unavailable";
    return facade as PretableSurfaceGrid<TRow, TRowId, TColumns>;
  }, [
    beginEditWithSession,
    cancelControllerEdit,
    checkStore,
    batchController,
    exportCsv,
    scrollToRow,
    indexed.rowModel,
    indexedGrid,
  ]);

  const showRange = rangeEdit !== undefined && completeLocalTable;
  const selectedRange =
    rangeEdit && hostSelection
      ? {
          ranges: hostSelection.ranges.map(inflateIndexedRange),
          anchor: hostSelection.anchor,
        }
      : indexedSnapshot.selection;
  function revealHandleSource() {
    const el = viewportRef.current;
    const ref = snapshot.focus.ref;
    if (!el || ref?.kind !== "data") return;
    const top = scrollTopToReveal({
      rowMetrics: renderSnapshot.rowMetrics,
      targetIndex: rowModelSnapshot.indexOf(ref),
      scrollTop: el.scrollTop,
      viewportHeight: bodyViewportHeight,
    });
    if (top != null) el.scrollTop = top;
    if (el.ownerDocument.activeElement === el) {
      el.querySelector<HTMLElement>(
        '[data-pretable-cell][data-pretable-focused="true"]',
      )?.focus({ preventScroll: true });
    }
  }
  const range = useRangeEdit<TRow>({
    grant: rangeEdit,
    model: indexed.rowModel,
    snapshot: rowModelSnapshot,
    displayed: columnsInVisualOrder,
    folded,
    completeLocalTable: showRange,
    composing: rangeComposing,
    publishingRows:
      basePhase !== "unavailable" && summarySnapshot !== rowModelSnapshot,
    ready:
      !batch.active &&
      basePhase === "ready" &&
      (!summaryCount || summarySnapshot === rowModelSnapshot) &&
      !snapshot.editing &&
      !pivotView.drawer &&
      (!dataState || dataState.phase === "idle"),
    history: history as
      PretableHistoryController<TRow, PretableRowId> | undefined,
    actions: historyActions as Parameters<
      typeof useRangeEdit<TRow>
    >[0]["actions"],
    status: historySnapshot,
    beforeRowChange: beforeRowChange as RangeEditRequest<
      TRow,
      PretableRowId
    >["beforeRowChange"],
    rows,
    selected: selectedRange,
    controlled: !!hostSelection,
    readSelection: () =>
      hostSelection ? selectedRange : indexedGrid.getState().selection,
    current:
      snapshot.focus.ref?.kind === "data" && snapshot.focus.columnId !== null
        ? { rowId: snapshot.focus.ref.rowId, columnId: snapshot.focus.columnId }
        : null,
    revealHandleSource,
    // A host may move the controlled cursor in layout or move DOM focus
    // without changing the cursor. Recycling parks focus on the viewport.
    isHandleFocusCurrent: () => {
      const el = viewportRef.current;
      if (
        !el ||
        surfaceFocusChanged(indexedGrid.getState().focus, snapshot.focus)
      )
        return false;
      const active = el.ownerDocument.activeElement;
      return (
        active === el ||
        (active === el.ownerDocument.body && focusLostToUnmountRef.current) ||
        (!!active &&
          el.contains(active) &&
          active.matches('[data-pretable-cell][data-pretable-focused="true"]'))
      );
    },
    isCurrent: () => {
      const state = indexed.rowModel.getState();
      const layout = indexedGrid.getState();
      return (
        !batchRef.current?.session() &&
        state.status.kind === "ready" &&
        state.snapshot === rowModelSnapshot &&
        !layout.editing &&
        layout.columnLayout === indexedSnapshot.columnLayout &&
        layout.hideGroupedColumns === indexedSnapshot.hideGroupedColumns
      );
    },
    publish: (next) => {
      if (!hostSelection)
        indexedGrid.setSelection({
          ...next,
          rows: indexedGrid.getState().selection.rows,
        });
      onSelectionChange?.({
        ranges: next.ranges.map(flattenIndexedRange),
        anchor: next.anchor,
      } as PretableSelectionFor<TColumns, TRowId>);
    },
    returnFocus: (target, park) => {
      if (park) {
        viewportRef.current?.focus({ preventScroll: true });
        focusFollowAddressRef.current = null;
        scrollRevealRef.current = null;
        scrollRevealColumnIdRef.current = null;
      }
      if (
        !target ||
        rowModelSnapshot.dataIndexOf({ kind: "data", rowId: target.rowId }) < 0
      )
        return;
      const ref = { kind: "data" as const, rowId: target.rowId };
      if (state?.focus === undefined)
        indexedGrid.setFocus({ ref, columnId: target.columnId });
      emitFocusChange(ref, target.columnId);
    },
    announce: announceHistory,
    label: effectiveMessages.rangeEditLabel,
    fillLabel: effectiveMessages.fillDownLabel,
    formatHistory: effectiveMessages.historyAnnouncement,
    track: trackApplicationWrite,
  });
  const commandsBlocked = suppressResults || quick.blocked || range.busy;
  const resultPhase = range.pending ? "rebuilding" : basePhase;
  useInsertionEffect(() => {
    const currentModel = indexed.rowModel;
    staleCells.current = range.staleSelection;
    commandsAllowed.current = () => {
      if (commandsBlocked || range.blocked()) return false;
      if (!capability) return true;
      const current = currentModel.getState();
      const layout = indexedGrid.getState();
      return (
        currentModel.ɵquickFilter === capability &&
        current.status.kind === "ready" &&
        current.snapshot === rowModelSnapshot &&
        layout.columnLayout === indexedSnapshot.columnLayout &&
        layout.hideGroupedColumns === indexedSnapshot.hideGroupedColumns
      );
    };
    return () => {
      commandsAllowed.current = () => false;
    };
  });
  // A new authorization can replace the same row IDs without any text
  // transition. Retire staged writes even if the new table is ready now.
  const writeCapability = useRef(capability);
  useLayoutEffect(() => {
    const changed = writeCapability.current !== capability;
    writeCapability.current = capability;
    if (!commandsBlocked && !changed) return;
    pendingRowsEditRef.current = null;
    if (indexedGrid.getState().editing) cancelControllerEdit();
    historyActions?.cancelPaste();
    pasteTokenRef.current += 1;
    excelSlot.current.paste = undefined;
  }, [
    commandsBlocked,
    capability,
    indexedGrid,
    cancelControllerEdit,
    historyActions,
  ]);

  const resolvedSummaries = useSummary({
    model: indexed.rowModel,
    snapshot: summarySnapshot,
    summaries,
    quickFilterActive: quick.active,
    columns: summaryEligibleColumns,
    processing,
    loadedOnly: summaryLoadedOnly,
  });

  const paintRows = suppressResults ? [] : renderSnapshot.rows;
  const finder = useFind(
    showFind && !batch.active && findFormat
      ? {
          model: indexed.rowModel,
          snapshot: rowModelSnapshot,
          schema: authoritativeColumns,
          columns: columnsInVisualOrder,
          // The internal indexed facade widens the public row ID to string | number.
          grant: find as PretableFind<
            TRow,
            PretableRowId,
            PretableSurfaceColumnId<TColumns>
          >,
          valueFormatters,
          locale: findFormat.locale,
          displayLocale: locale,
          customBody: !!renderBodyCell,
          phase: resultPhase,
        }
      : undefined,
  );

  // Read the engine after the host's layout write-back and column group
  // reconciliation. A declined or deferred callback leaves this slice intact,
  // without replacing the anchor the engine needs for the next drag event.
  const controlledSelection =
    showStatistics || showRange ? hostSelection : undefined;
  const fold = controlledSelection ? groupHeaders.collapsed : undefined;
  const priorFold = useRef(fold);
  const acceptedRanges = useSyncExternalStore(
    controlledSelection ? acceptedCells.subscribe : noopSubscribe,
    acceptedCells.getState,
    acceptedCells.getState,
  );
  useLayoutEffect(() => {
    // Re-entering Table, enabling the strip or folding headers can leave
    // an old proposal in the engine even though the host value is stable.
    if (fold && fold !== priorFold.current) writeHostSelection();
    priorFold.current = fold;
    acceptedCells.set(
      range.staleSelection
        ? EMPTY_RANGES
        : controlledSelection
          ? indexedGrid.getState().selection.ranges
          : undefined,
    );
  }, [
    acceptedCells,
    range.staleSelection,
    controlledSelection,
    indexedGrid,
    rowModelSnapshot,
    fold,
    writeHostSelection,
  ]);
  const paintRanges = range.staleSelection
    ? EMPTY_RANGES
    : ((controlledSelection && acceptedRanges) ??
      indexedSnapshot.selection.ranges);
  const { fullySelectedRowIds, indeterminateRowIds } = useMemo<{
    fullySelectedRowIds: Set<PretableRowId>;
    indeterminateRowIds: Set<PretableRowId>;
  }>(() => {
    const fullyRows = new Set<PretableRowId>();
    const indeterminateRows = new Set<PretableRowId>();
    const selectionRows = indexedSnapshot.selection.rows;
    // Membership is queried through the grid so the core keeps ownership of
    // its indexed snapshot. Reading this immutable slice makes row-selection
    // publications invalidate the rendered-row memo.
    void selectionRows;
    const lastDataColumnIndex = dataColumnIndex.dataColumns.length - 1;
    for (const rendered of renderSnapshot.rows) {
      if (rendered.ref.kind !== "data") continue;
      const checked = indexedGrid.isRowSelected(rendered.ref.rowId);
      if (checked) {
        fullyRows.add(rendered.ref.rowId);
        continue;
      }
      let intersects = false;
      for (const range of paintRanges) {
        // Row containment on DATASET position, so a row's own aria-selected
        // agrees with the cells inside it once the range's endpoints have
        // been evicted. Probing with the range's OWN start column makes the
        // column half of this test trivially true, leaving a pure row
        // question; the column span is judged on its own terms just below.
        if (
          !rangeContainsCell(
            range,
            rendered.ref,
            range.start.columnId,
            rowModelSnapshot,
            dataColumnIndex.rangeColumnIds,
            selectionWindow,
          )
        ) {
          continue;
        }
        intersects = true;
        const startColumn = dataColumnIndex.idxById.get(range.start.columnId);
        const endColumn = dataColumnIndex.idxById.get(range.end.columnId);
        if (
          startColumn !== undefined &&
          endColumn !== undefined &&
          Math.min(startColumn, endColumn) === 0 &&
          Math.max(startColumn, endColumn) === lastDataColumnIndex
        ) {
          fullyRows.add(rendered.ref.rowId);
          intersects = false;
          break;
        }
      }
      if (intersects) indeterminateRows.add(rendered.ref.rowId);
    }
    return {
      fullySelectedRowIds: fullyRows,
      indeterminateRowIds: indeterminateRows,
    };
  }, [
    dataColumnIndex,
    paintRanges,
    indexedSnapshot.selection.rows,
    indexedGrid,
    renderSnapshot.rows,
    rowModelSnapshot,
    selectionWindow,
  ]);

  // Resolve symbolic selections against this result only when copy or
  // export requests it. Keep the selection program itself intact on Clear.
  function checkedMatchingRows(): TRowId[] | undefined {
    const checked = indexedGrid.getState().selection.rows;
    if (checked.kind === "explicit" && !checked.ranges?.size) {
      // Only a genuinely empty, unfiltered selection can fall back to all
      // rows. A hidden check is still a constraint after Clear.
      if (
        !checked.rowIds.size &&
        !rowModelSnapshot.query.quickFilterText &&
        !rowModelSnapshot.query.filters.length
      )
        return undefined;
      return orderedSelectedRowIds(checked, (rowId) =>
        rowModelSnapshot.indexOf({ kind: "data", rowId }),
      ) as TRowId[];
    }
    const rows: TRowId[] = [];
    for (let i = 0; i < rowModelSnapshot.visibleDataRowCount; i++) {
      const row = rowModelSnapshot.dataRowAt(i);
      if (row && indexedGrid.isRowSelected(row.rowId))
        rows.push(row.rowId as TRowId);
    }
    return rows;
  }

  // The late-bound half of `exportCsv`, declared above the values it reads.
  // No dependency list on purpose: `csvOptions`/`onExport`/`saveFile` are
  // typically passed inline, so any list built from them would rebuild every
  // render anyway, and this only has to be current before an event handler
  // reads it. `useInsertionEffect` rather than a render-phase assignment so a
  // discarded concurrent render cannot publish its values.
  useInsertionEffect(() => {
    exportContextRef.current = {
      columns: columnsInVisualOrder,
      scope: dataScope,
      selectedRowIds() {
        if (capability) return checkedMatchingRows();
        const selected = orderedSelectedRowIds(
          indexedGrid.getState().selection.rows,
          (rowId) => rowModelSnapshot.indexOf({ kind: "data", rowId }),
        );
        return selected.length ? (selected as TRowId[]) : undefined;
      },
      locale,
      valueFormatters,
      csvOptions,
      onExport,
      saveFile,
      messages: effectiveMessages,
    };
  });

  // Fire only when the set actually changes. Selection is recomputed on every
  // render (and on every poll that hands down new rows), so a plain effect
  // dependency would call the consumer back constantly.
  const lastSelectedKeyRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    // Read the ENGINE, not the render-phase memo above. A controlled
    // `state.rowSelection` is written by an earlier effect of this same commit,
    // so the memo is a render behind it — priming this ref from the memo would
    // report a freshly mounted controlled selection straight back at the
    // consumer as though a user had ticked it.
    if (commandsBlocked || checkStore) return;
    const rows = indexedGrid.getState().selection.rows;
    const indexOf = (rowId: PretableRowId) =>
      rowModelSnapshot.indexOf({ kind: "data", rowId });
    let rowIds = orderedSelectedRowIds(rows, indexOf) as TRowId[];
    // A controlled host may echo these IDs straight back. Append hidden
    // checks from the live engine so a visible toggle keeps them and an
    // explicit clear never resurrects them. Export uses the visible slice.
    if (
      rows.kind === "explicit" &&
      state?.rowSelection?.kind === "explicit" &&
      rowModelSnapshot.ɵquickFilterScope
    ) {
      const hidden = Array.from(rows.rowIds).filter(
        (id) => indexOf(id) < 0 && rowModelSnapshot.ɵhasSourceRow?.(id),
      );
      if (hidden.length) rowIds = rowIds.concat(hidden as TRowId[]);
    }
    const key = selectedRowIdsKey(rows.kind, rowIds);
    const previous = lastSelectedKeyRef.current;
    lastSelectedKeyRef.current = key;
    // Skip the first pass: nothing has changed yet, and a consumer that
    // injected a selection through `state` already knows what it set.
    if (previous === null || previous === key) return;
    // A symbolic "all" is silent, as the header checkbox has always been:
    // select-all records "every row" rather than a list, so `rowIds` is empty
    // and firing would announce "nothing is selected" about a grid where
    // everything is. The `kind` in the key is what makes that a SKIP rather
    // than a miss — without it, ticking a row and then selecting all reads as
    // a change from `["b"]` to `[]`.
    if (rows.kind === "all") return;
    onRowSelectionChange?.(rowIds);
  }, [
    indexedGrid,
    indexedSnapshot.selection.rows,
    commandsBlocked,
    checkStore,
    state?.rowSelection,
    onRowSelectionChange,
    rowModelSnapshot,
  ]);

  // Per-cell selection check. Materializing a 27k-key Set on Cmd+A was the
  // bottleneck — instead, scan the (typically ≤3) ranges per visible cell,
  // and only the ~18 actually-rendered cells call this.
  const inCellRange = useCallback(
    (rowId: PretableRowId, columnId: string): boolean => {
      const ranges = paintRanges;
      if (ranges.length === 0) return false;
      // The synthetic row-select cell is never painted as part of a cell
      // range, only as a checkbox — the guard the old `idxById` lookup did.
      if (dataColumnIndex.idxById.get(columnId) === undefined) return false;
      const ref = { kind: "data", rowId } as const;
      for (const range of ranges) {
        // Containment on DATASET position, not on `indexOf`. Resolving both
        // endpoints in the snapshot used to be a precondition, so a range
        // whose endpoints had been evicted painted nothing at all — including
        // for the loaded rows in the middle of its span.
        if (
          rangeContainsCell(
            range,
            ref,
            columnId,
            rowModelSnapshot,
            dataColumnIndex.rangeColumnIds,
            selectionWindow,
          )
        ) {
          return true;
        }
      }
      return false;
    },
    [dataColumnIndex, rowModelSnapshot, selectionWindow, paintRanges],
  );

  // A grant or pivot switch can change the wrapper around the scrollport
  // without changing the model. Bind node-specific resources to the actual
  // element for both attachment and replacement (including React 18 refs).
  const detachViewport = useRef<(() => void) | undefined>(undefined);
  const attachViewport = useCallback(
    (node: HTMLDivElement | null) => {
      detachViewport.current?.();
      detachViewport.current = undefined;
      viewportRef.current = node;
      if (!node) return;
      const onPaste = (event: ClipboardEvent) => {
        if (!node.closest("[hidden]")) handlePaste(event);
      };
      node.addEventListener("paste", onPaste);
      const stopForwarding = forwardClipboardEvent(node, "paste");
      // Right-pinned insets and the horizontal render window both follow the
      // scrollport width. Preserve the table anchor while Pivot is visible.
      const resize = () => {
        if (!tableScroll.current && node === viewportRef.current)
          setViewportWidth(node.clientWidth);
      };
      const observer =
        typeof ResizeObserver === "undefined"
          ? undefined
          : new ResizeObserver(resize);
      observer?.observe(node);
      resize();
      const stopLateLayout = observeLateLayout(
        node,
        (targets) => {
          const keys = { ...measuredRowKeysRef.current };
          for (const [renderId, row] of rowNodesRef.current)
            for (const target of targets)
              if (row.contains(target)) delete keys[renderId];
          measuredRowKeysRef.current = keys;
          remeasure();
        },
        () => {
          measuredRowKeysRef.current = {};
          remeasure();
        },
      );
      const { scrollTop, scrollLeft } =
        surfaceContextRef.current.snapshot.viewport;
      node.scrollTop = scrollTop;
      node.scrollLeft =
        logical && node.matches(":dir(rtl)") ? -scrollLeft : scrollLeft;
      detachViewport.current = () => {
        observer?.disconnect();
        stopLateLayout();
        node.removeEventListener("paste", onPaste);
        stopForwarding();
        pasteTokenRef.current += 1;
      };
    },
    [handlePaste, logical],
  );

  useLayoutEffect(() => {
    onTelemetryChange?.(telemetry);
  }, [onTelemetryChange, telemetry]);

  /*
   * Identity compare against the last DELIVERED record, seeded with the mount
   * value: the record's identity only moves when a slot's fault changes (see
   * the memo in use-pretable.ts), so this fires exactly on reject/recover
   * transitions — not at mount, not on paging, not when only the callback prop
   * changes.
   */
  const lastRejectedWrites = useRef(rejectedWrites);
  useLayoutEffect(() => {
    if (lastRejectedWrites.current === rejectedWrites) return;
    lastRejectedWrites.current = rejectedWrites;
    onRejectedWriteChange?.(rejectedWrites);
  });

  useLayoutEffect(() => {
    const request = pendingGroupingFocusRef.current;
    if (request === null) return;
    if (!groupingListsEqual(snapshot.rowGroups, request.expectedRowGroups)) {
      return;
    }

    const requestedNode =
      request.intent.target === "chip"
        ? Array.from(
            groupPanelRef.current?.querySelectorAll<HTMLElement>(
              "[data-pretable-group-chip]",
            ) ?? [],
          ).find(
            (node) =>
              node.getAttribute("data-pretable-column-id") ===
              request.intent.columnId,
          )
        : columnMenuButtonNodesRef.current.get(request.intent.columnId);

    if (!requestedNode?.isConnected) return;
    pendingGroupingFocusRef.current = null;
    requestedNode.focus(
      request.intent.target === "chip" ? { preventScroll: true } : undefined,
    );
  });

  // An immediate controlled response to Close has already written the new
  // address in layout. Wait for that snapshot before focusing or revealing:
  // focusing the old node would dispatch a second request via keyboard entry.
  const controlledFind = (showFind || showRange) && state?.focus !== undefined;
  const staleFindFocus = useCallback(
    () =>
      controlledFind &&
      surfaceFocusChanged(indexedGrid.getState().focus, {
        ref: snapshot.focus.ref,
        columnId: focusedColumnId,
      }),
    [controlledFind, indexedGrid, snapshot.focus.ref, focusedColumnId],
  );

  // Programmatic focus follow: when the engine's focus address changes, move
  // browser focus to the corresponding cell DOM node so keyboard handlers
  // continue to fire and screen readers track the focused cell.
  //
  // The target is frequently NOT rendered on the commit that changed the
  // address — rows and columns are both virtualized, and Cmd+End / PageDown /
  // Cmd+Arrow all land far outside the window. The scroll effect below brings
  // it in, but that is a later commit, so this effect has to be able to finish
  // the job then. It therefore runs on the *rendered set* as well as on the
  // address, which means it can fire at essentially any time — including on
  // every streamed row patch. Two things keep that from turning into focus
  // theft:
  //
  //   1. `pendingFocusFollowRef` is set only when the address CHANGES, and is
  //      cleared the moment the move is applied or abandoned. A run with no
  //      pending move returns immediately, so the steady state (focus already
  //      on a rendered cell, rows streaming underneath it) can never grab
  //      anything.
  //   2. Even with a pending move, focus is only taken from somewhere it is
  //      ours to take — see `isFocusOursToMove` — and never while an edit is
  //      open.
  useLayoutEffect(() => {
    // The cursor's cell was torn out of the DOM in the commit this effect is
    // running for — an evicted row, or an ordinary scroll past the
    // virtualization window. The browser has already dropped focus to
    // `<body>`; park it on the scroll viewport instead, which is focusable,
    // owns the keydown handler and keeps a screen reader inside the grid's
    // `role="grid"` container. Done before the null-focus bail-out below,
    // because "the row was deleted, so the engine cleared the cursor" is
    // exactly a case where focus must still not be left on `<body>`.
    const lostToUnmount = focusLostToUnmountRef.current;
    focusLostToUnmountRef.current = false;
    if (lostToUnmount) {
      const viewport = viewportRef.current;
      const active = viewport?.ownerDocument.activeElement ?? null;
      if (
        viewport !== null &&
        viewport.isConnected &&
        // Nothing has claimed focus in between — if something has, it is
        // theirs and taking it would be the theft this whole effect avoids.
        (active === null || active === viewport.ownerDocument.body)
      ) {
        viewport.focus({ preventScroll: true });
      }
    }

    if (staleFindFocus()) return;
    const focusedRef = snapshot.focus.ref;
    if (focusedRef === null || focusedColumnId === null) {
      focusFollowAddressRef.current = null;
      pendingFocusFollowRef.current = null;
      return;
    }

    const address = `${visibleRowRefKey(focusedRef)}::${focusedColumnId}`;

    if (finder.isOpen) {
      // A host focus update is authoritative, but it does not schedule a
      // delayed transfer on outside blur. Explicit Close re-arms the cursor.
      focusFollowAddressRef.current = address;
      pendingFocusFollowRef.current = null;
      return;
    }
    if (focusFollowAddressRef.current !== address) {
      focusFollowAddressRef.current = address;
      pendingFocusFollowRef.current = address;
    } else if (lostToUnmount) {
      // Same address, but the node that was holding it is gone: re-arm, so the
      // cursor takes its cell back the moment the row is rendered again. This
      // is what makes a retained focus ref (see `reconcileIndexedFocus`) show
      // up as real DOM focus when the rows return, rather than as an attribute
      // nobody acts on.
      pendingFocusFollowRef.current = address;
    }

    if (pendingFocusFollowRef.current === null) {
      // Already applied (or deliberately abandoned) for this address. This is
      // the hot path under streaming: one ref read and out.
      return;
    }

    if (snapshot.editing) {
      // An edit owns the keyboard for its whole lifecycle — the editor input
      // lives *inside* the cell, so it would pass the containment check below.
      // Blurring it would also blur-commit the draft (use-editor-field.ts).
      // Keep the move pending: `snapshot.editing` is a dependency, so the
      // effect re-runs when the edit ends and the address is honoured then.
      return;
    }

    // A header cursor's node is the column-header `<button>`, which is not in
    // `renderSnapshot.rows` and never will be — the header is not a row.
    // Looking it up in its own registry is what makes ArrowUp off the first row
    // move REAL focus onto the header, rather than moving only the roving
    // `tabIndex` and the ring while `document.activeElement` stayed behind on
    // the data cell.
    const rendered =
      focusedRef.kind === "header"
        ? undefined
        : renderSnapshot.rows.find((row) =>
            visibleRowRefsEqual(row.ref, focusedRef),
          );
    const cellNode =
      focusedRef.kind === "header"
        ? headerCellNodesRef.current.get(focusedColumnId)
        : rendered === undefined
          ? undefined
          : cellNodesRef.current.get(`${rendered.id}::${focusedColumnId}`);

    if (!cellNode) {
      // Outside the virtualization window. Stay pending; the rendered-set
      // dependency re-runs this once the scroll effect has brought it in.
      return;
    }

    // One attempt per address, applied or not: a move that is refused because
    // the user is somewhere else is refused for good, not retried on the next
    // patch.
    pendingFocusFollowRef.current = null;

    if (document.activeElement === cellNode) {
      return;
    }

    if (!isFocusOursToMove(viewportRef.current, document.activeElement)) {
      return;
    }

    // `preventScroll` is deliberate, and must stay. The surface owns
    // scroll-into-view itself (the effect directly below), computed from
    // layout-core against the *unoccluded* band. The browser's native
    // focus-scroll knows nothing about the sticky header or the sticky
    // pinned column groups, so it would happily park the cell underneath one
    // — and, running after ours, it would overwrite the offset we just
    // computed. It also cannot help in the case that motivated all of this:
    // when the target cell is outside the virtualization window there is no
    // node here to scroll to at all.
    cellNode.focus({ preventScroll: true });
  }, [
    logical,
    staleFindFocus,
    range.focusSequence,
    batch.version,
    finder.isOpen,
    focusedColumnId,
    focusedRowId,
    // The rendered set. Both arrays are rebuilt whenever the virtualization
    // window moves, and nothing else can tell this effect that the target's
    // node has appeared — `cellNodesRef` is a ref, invisible to the scheduler.
    renderSnapshot.columns,
    renderSnapshot.rows,
    snapshot.editing,
    snapshot.focus.ref,
  ]);

  // Scroll-into-view for keyboard focus. The engine's focus address can move
  // to a cell that is outside the virtualization window, or behind a sticky
  // pinned column group; either way the browser will not move the viewport for
  // us (see the `preventScroll` note above), so we compute the minimal offset
  // and assign it ourselves.
  //
  // Deliberately does NOT call `grid.setViewport`: assigning scroll fires a
  // native `scroll` event, and the existing `onScroll` handler already feeds
  // the engine. Reporting it here as well would double-report.
  // Find borrows the two-axis reveal, never the engine cursor. Each new
  // request gets a fresh convergence budget, even on a repeated column.
  const findRevealRef = useRef<typeof scrollRevealRef.current>(null);
  const findColumnIdRef = useRef<string | null>(null);
  const measuredFindReveal = useRef<typeof finder.reveal>(null);
  const lastFindReveal = useRef<typeof finder.reveal>(null);
  // Keep only the visited identity through a same-query recheck. The scan
  // can replace both the address object and its rank without another reveal.
  const visitedFindCell = useRef<{
    rowId: PretableRowId;
    columnId: string;
  } | null>(null);
  useLayoutEffect(() => {
    visitedFindCell.current = null;
  }, [finder.isOpen, finder.query]);
  const findScroll = useRef<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    const hit = finder.reveal;
    const revealState = hit ? findRevealRef : scrollRevealRef;
    const revealedColumn = hit ? findColumnIdRef : scrollRevealColumnIdRef;
    if (hit !== lastFindReveal.current) {
      lastFindReveal.current = hit;
      if (hit)
        visitedFindCell.current = { rowId: hit.rowId, columnId: hit.columnId };
      findScroll.current = null;
      findRevealRef.current = null;
      findColumnIdRef.current = null;
    }
    if (!finder.isOpen && staleFindFocus()) return;
    if (finder.isOpen) {
      // Consume engine changes without scrolling to them after outside blur.
      // An explicit Close resets both latches for the accepted return address.
      scrollRevealColumnIdRef.current = focusedColumnId;
      scrollRevealRef.current =
        snapshot.focus.ref && focusedColumnId !== null
          ? {
              refKey: visibleRowRefKey(snapshot.focus.ref),
              columnId: focusedColumnId,
              writes: 0,
              settled: true,
            }
          : null;
      if (!hit) return;
    }
    const revealRef = hit
      ? { kind: "data" as const, rowId: hit.rowId }
      : snapshot.focus.ref;
    const targetColumn = hit?.columnId ?? focusedColumnId;

    if (!el || revealRef === null || targetColumn === null) {
      revealState.current = null;
      revealedColumn.current = null;
      return;
    }
    const revealRefKey = visibleRowRefKey(revealRef);

    // Runs on focus changes AND on every subsequent layout pass for the same
    // address, which is what lets a distant target be re-asserted once its
    // real height is measured. Everything below hinges on `pending` carrying
    // over across those passes: once an address is satisfied it is marked
    // settled and never scrolls again, so a user who scrolls the focused cell
    // out of view is not yanked back on the next measurement or row update.
    const previous = revealState.current;
    const pending =
      previous !== null &&
      previous.refKey === revealRefKey &&
      previous.columnId === targetColumn
        ? previous
        : {
            refKey: revealRefKey,
            columnId: targetColumn,
            writes: 0,
            settled: false,
          };
    revealState.current = pending;

    // Horizontal, only when the focused COLUMN changed — or when no earlier
    // pass managed to resolve it. Column geometry does not depend on row
    // measurement, so the vertical re-assert passes have nothing new to say
    // about it, and skipping keeps `scrollLeftToReveal`'s O(columns) scan off
    // the ArrowDown hot path, where the column never moves. The
    // trade-off is that a user who scrolls horizontally away from the focused
    // column is not dragged back by a later vertical move, which matches the
    // no-fighting rule the rest of this effect follows.
    //
    // "Resolved" is doing real work in that first sentence: the ref is the
    // latch, so it may only be consumed by a pass that actually decided
    // something. See the `undefined` branch below.
    if (revealedColumn.current !== targetColumn) {
      const nextScrollLeft = scrollLeftToReveal({
        plan: columnLayout,
        targetColumnId: targetColumn,
        scrollLeft: logical ? Math.abs(el.scrollLeft) : el.scrollLeft,
        // 0 before the scrollport is measured (SSR, the first commit, a grid
        // inside a `display: none` tab or a collapsed accordion). That is a
        // real state, not a bug: `scrollLeftToReveal` reports it as undecidable
        // rather than inventing an offset we would only have to undo.
        viewportWidth,
      });

      // Consume the ref only on a pass that could actually decide. `undefined`
      // means the band was empty — an unmeasured scrollport, or pinned groups
      // wider than it — and advancing on that would disarm this column for
      // good: `viewportWidth` is a dependency, so a later pass with a real
      // width re-runs this effect, but it would find the ref already spent and
      // skip. The bug that motivated this: focus moves to a far-right column
      // while the grid is in a hidden tab, the user opens the tab, and the
      // vertical reveal works while `scrollLeft` stays parked at 0.
      if (nextScrollLeft !== undefined) {
        revealedColumn.current = targetColumn;

        if (nextScrollLeft !== null) {
          el.scrollLeft =
            logical && el.matches(":dir(rtl)")
              ? -nextScrollLeft
              : nextScrollLeft;
          if (hit)
            findScroll.current = { top: el.scrollTop, left: el.scrollLeft };
        }
      }
    }

    if (pending.settled || pending.writes >= MAX_SCROLL_REVEAL_WRITES) {
      return;
    }

    // Vertical reveal only. The HORIZONTAL block above already ran, and must
    // have: arrowing right along the header scrolls the column into view
    // exactly as it does in the body.
    //
    // Vertically there is nothing to do — the header is sticky, so it is on
    // screen at every offset. Settling says so. Falling through to `indexOf`
    // would answer -1, which the branch below reads as "the row has not
    // streamed in yet" and deliberately does NOT settle, so a header cursor
    // would re-run this whole effect on every layout pass for as long as it
    // sat there.
    if (revealRef.kind === "header") {
      pending.settled = true;
      return;
    }
    const targetIndex = rowModelSnapshot.indexOf(revealRef);

    if (targetIndex < 0) {
      // The row model does not produce this row *yet*: an address set for a row
      // that arrives on a later streaming patch, or one a filter is currently
      // hiding. That is "nothing to reveal now", not "nothing to reveal ever",
      // so do NOT settle — settling here would mean the viewport never scrolls
      // to the row once it appears, even though focus and the DOM focus-follow
      // both land on it correctly.
      //
      // Retrying is free: the miss is the same O(1) `Map.get` above, with no
      // allocation, so a row id that never arrives costs one lookup per pass
      // rather than unbounded work.
      return;
    }

    const nextScrollTop = scrollTopToReveal({
      // Covers *every* visible row, not just the windowed ones, so this is
      // valid for a target that is nowhere in the DOM.
      rowMetrics: renderSnapshot.rowMetrics,
      targetIndex,
      // `rowMetrics` is LOCAL to the loaded window while `el.scrollTop` is
      // GLOBAL, and `scrollTopToReveal` compares the two directly (and clamps
      // against `rowMetrics.getTotalHeight()`). Cross into its space on the way
      // in and back out on the way down — see `leadingHeight` on the render
      // snapshot. On a non-windowed grid this term is 0 and both lines are
      // identities.
      scrollTop: toLocalRowOffset(el.scrollTop, renderSnapshot.leadingHeight),
      // The band below the sticky header — the same height fed to the row
      // planner, and the coordinate space row offsets live in.
      viewportHeight: bodyViewportHeight,
    });

    if (nextScrollTop === undefined) {
      // Band not resolvable yet (`viewportHeight <= headerHeight`). Same rule as
      // the horizontal axis: a pass that measured nothing must not latch.
      return;
    }

    if (nextScrollTop === null) {
      // An estimated jump can fit exactly on the first render of a new
      // window. Wait for measurement and for the controller to accept the
      // final offset, since a row anchor correction can still move it.
      pending.settled =
        !hit ||
        (measuredFindReveal.current === hit &&
          snapshot.viewport.scrollTop === el.scrollTop);
      return;
    }

    pending.writes += 1;
    el.scrollTop = toGlobalScrollTop(
      nextScrollTop,
      renderSnapshot.leadingHeight,
    );
    if (hit) findScroll.current = { top: el.scrollTop, left: el.scrollLeft };
  }, [
    logical,
    staleFindFocus,
    range.focusSequence,
    batch.version,
    finder.isOpen,
    finder.reveal,
    snapshot.viewport.scrollTop,
    bodyViewportHeight,
    columnLayout,
    focusedColumnId,
    focusedRowId,
    snapshot.focus.ref,
    // `renderSnapshot` is rebuilt whenever `measuredHeights` changes, which is
    // the signal the convergence re-assert waits for.
    renderSnapshot,
    viewportWidth,
    rowModelSnapshot,
  ]);

  useLayoutEffect(() => {
    const injectedSelectedRowId =
      state?.selection?.ranges[0]?.startRowId ?? null;

    if (injectedSelectedRowId === null) {
      return;
    }

    const currentSelectedRowId =
      snapshot.selection.ranges[0]?.startRowId ?? null;

    if (
      currentSelectedRowId !== injectedSelectedRowId &&
      commandsAllowed.current()
    ) {
      onSelectedRowIdChange?.(injectedSelectedRowId as TRowId);
    }
  }, [state, onSelectedRowIdChange, snapshot.selection.ranges]);

  useLayoutEffect(() => {
    if (checkTarget && !restricted) {
      for (const entry of renderSnapshot.rows) {
        if (entry.kind === "group" && entry.height !== rowHeightFloor)
          indexedGrid.measureRow(entry.ref, rowHeightFloor);
      }
    }
    // Measurement signatures include visible denial text. Keep them only for
    // the mounted window and discard the entire window when the grant ends.
    const mountedKeys: Record<string, string> | undefined = restricted
      ? {}
      : undefined;
    let nextKeys = measuredRowKeysRef.current;

    for (const [renderId, node] of rowNodesRef.current) {
      const rendered = renderSnapshot.rows.find((row) => row.id === renderId);
      if (rendered === undefined) continue;
      const plannedHeight = Number(
        node.getAttribute("data-pretable-row-height"),
      );
      const currentRowKey = getRowMeasurementKey(node, rowHeightFloor);
      const cachedRowKey = nextKeys[renderId];
      if (mountedKeys) mountedKeys[renderId] = currentRowKey;

      if (Number.isFinite(plannedHeight) && cachedRowKey === currentRowKey) {
        continue;
      }

      const measuredHeight = measureRenderedRowHeight(node, rowHeightFloor);
      indexedGrid.measureRow(rendered.ref, measuredHeight);
      if (!mountedKeys) nextKeys = { ...nextKeys, [renderId]: currentRowKey };
    }

    measuredRowKeysRef.current = mountedKeys ?? nextKeys;
    const hit = finder.reveal;
    measuredFindReveal.current =
      hit &&
      renderSnapshot.rows.some(
        (row) => row.ref.kind === "data" && row.ref.rowId === hit.rowId,
      )
        ? hit
        : null;
    // Runs after every render: row heights depend on the full rendered output
    // (row/cell classes from getRowClassName, cell content, etc.), not just the
    // grid snapshot — and a render-prop change can alter height without changing
    // any row data. The per-row key+height check above skips unchanged rows.
    // The key includes the applied height, so a changed row is measured again;
    // that converges because measureRenderedRowHeight only grows a row to a
    // height that does not depend on the applied one.
  });

  // ---------------------------------------------------------------------
  // Keyboard ENTRY: the roving tab stop when the engine has no focus address.
  //
  // The roving-tabindex pattern gives `tabIndex={0}` to the focused cell and
  // `-1` to every other one. That is correct once focus exists — but the engine
  // starts at `{ref: null, columnId: null}` and nothing seeds it without a
  // pointer event, so before this existed EVERY cell resolved to `-1`. Measured
  // cold, on the keyboard docs page: `tabindexZeroCount: 0` against
  // `gridcellCount: 96`, with the viewport itself at `tabIndex={-1}`. Tabbing
  // in from before the grid walked the 16 header buttons and straight out the
  // other side in Chromium, and skipped the grid entirely in WebKit. There was
  // no keyboard route to a data cell at all — not "until first interaction",
  // since no keyboard interaction could produce the first interaction.
  //
  // The fix is deliberately about being TABBABLE, not about having focus: the
  // first rendered cell gets the 0 while the engine's focus state stays null.
  // Seeding engine focus on mount instead would fire `onFocusChange` and run
  // scroll-into-view on page load, for a grid nobody has touched yet.
  //
  // Same treatment when a focus address exists but its cell is not rendered —
  // the user scrolled it out of the virtualization window — since otherwise the
  // grid silently loses its tab stop again for as long as it is off-screen.
  //
  // The row-select column is skipped for the same reason arrow keys snap off
  // it (see `handleSurfaceKeyDown`): it is a synthetic UI column, not a cell
  // the keyboard model treats as an address.
  const keyboardEntryTabStop = useMemo(() => {
    const focusedRef = snapshot.focus.ref;
    const focusedColumn = snapshot.focus.columnId;
    const focusIsRendered =
      focusedRef !== null &&
      focusedColumn !== null &&
      renderSnapshot.columns.some((col) => col.id === focusedColumn) &&
      // A HEADER address is rendered whenever its column is: the header row is
      // never virtualized away. Without this clause the header cursor would
      // fail the rows-contain-the-ref test below — no `renderSnapshot.rows`
      // entry can ever match it — and the fallback would hand a SECOND
      // `tabIndex={0}` to the first data cell while the header held one too.
      // That is the ten-tab-stops bug in miniature: two stops, not one.
      (focusedRef.kind === "header" ||
        renderSnapshot.rows.some((row) =>
          visibleRowRefsEqual(row.ref, focusedRef),
        ));
    if (focusIsRendered) return null;

    const firstRow = renderSnapshot.rows[0];
    const firstColumn = renderSnapshot.columns.find(
      (col) => col.id !== ROW_SELECT_COLUMN_ID,
    );
    if (firstRow === undefined || firstColumn === undefined) return null;
    return { renderId: firstRow.id, columnId: firstColumn.id };
  }, [
    renderSnapshot.columns,
    renderSnapshot.rows,
    snapshot.focus.columnId,
    snapshot.focus.ref,
  ]);

  // A pointer press moves DOM focus as its own default action, and the cell's
  // `onPointerDown` / `onClick` already own the engine's focus address for that
  // gesture (including the shift- and cmd-click range paths, which deliberately
  // route through `onClick`). The entry handler below must not race them, so it
  // stands down for the duration of a press. Cleared on a macrotask rather than
  // on `click` because a pointerdown does not always produce one.
  const pointerFocusRef = useRef(false);

  const openingFocus = useRef<typeof snapshot.focus | null>(null);
  function closeFind() {
    const start = openingFocus.current;
    const visited = visitedFindCell.current;
    const hit =
      visited &&
      finder.current?.rowId === visited.rowId &&
      finder.current.columnId === visited.columnId
        ? finder.current
        : null;
    const firstColumn = renderSnapshot.columns.find(
      (c) => c.id !== ROW_SELECT_COLUMN_ID,
    );
    const target = hit
      ? {
          ref: { kind: "data" as const, rowId: hit.rowId },
          columnId: hit.columnId,
        }
      : start?.ref &&
          start.columnId !== null &&
          (start.ref.kind === "header" ||
            rowModelSnapshot.indexOf(start.ref) >= 0) &&
          drawnColumns.some((column) => column.id === start.columnId)
        ? start
        : { ref: renderSnapshot.rows[0]?.ref, columnId: firstColumn?.id };
    finder.dismiss();
    // Park inside the grid until the committed focus address is mounted.
    // Re-arm even when closing on the cell that held focus at open.
    viewportRef.current?.focus({ preventScroll: true });
    focusFollowAddressRef.current = null;
    scrollRevealRef.current = null;
    scrollRevealColumnIdRef.current = null;
    if (!target.ref || target.columnId == null) return;
    if (state?.focus === undefined)
      indexedGrid.setFocus({ ref: target.ref, columnId: target.columnId });
    emitFocusChange(target.ref, target.columnId);
  }
  const [excelReviewOpen, setExcelReviewOpen] = useState(false);
  useLayoutEffect(() => {
    if ((!showDock && !checkStore && !batchController) || !excelExport) return;
    const session = excelSlot.current.session;
    if (!session) return;
    const update = () =>
      setExcelReviewOpen(session.getSnapshot().phase !== "closed");
    update();
    return session.subscribe(update);
  }, [showDock, excelExport, checkStore, batchController]);
  const findBar = findFormat ? (
    <FindBar
      finder={finder}
      showFind={showFind}
      disabledReason={
        batch.active
          ? batch.label("finish")
          : quick.blocked
            ? effectiveMessages.quickFilterLabel({
                part: "find-disabled",
                table: ariaLabel,
              })
            : undefined
      }
      quickFilter={
        quick.field &&
        ((trigger) => (
          <QuickFilterBar
            filter={quick.field!}
            table={ariaLabel}
            messages={effectiveMessages}
            decimal={findFormat.decimal}
            trigger={trigger}
            disabled={
              !!snapshot.editing ||
              pivotView.drawer ||
              (!!excelExport && excelReviewOpen)
            }
            showColumns={
              toolPanelEnabled &&
              toolPanelSections.some((section) => section.id === "columns")
                ? () => pivotView.selectSection("columns")
                : undefined
            }
            onExit={() => {
              const viewport = viewportRef.current;
              if (quick.busy || !rowModelSnapshot.visibleDataRowCount)
                viewport?.focus({ preventScroll: true });
              else
                (
                  viewport?.querySelector<HTMLElement>(
                    '[data-pretable-cell][tabindex="0"]',
                  ) ?? viewport
                )?.focus({ preventScroll: true });
            }}
          />
        ))
      }
      table={ariaLabel}
      messages={effectiveMessages}
      decimal={findFormat.decimal}
      labelForColumn={labelForColumn}
      disabled={
        batch.active ||
        range.busy ||
        quick.blocked ||
        !!snapshot.editing ||
        !!filterOpenState ||
        pivotView.drawer ||
        (!!excelExport && excelReviewOpen)
      }
      onHeightChange={setFindHeight}
      onOpen={() => {
        openingFocus.current = snapshot.focus;
        finder.open();
      }}
      onClose={closeFind}
    />
  ) : null;

  const fill = useFillHandle({
    enabled: !batch.active && rangeEdit?.fillHandle === true,
    range,
    grid: viewportRef,
    headerHeight,
    rows: paintRows,
    snapshot: rowModelSnapshot,
    pinnedLeftWidth: renderSnapshot.pinnedLeftWidth,
    pinnedRightWidth: renderSnapshot.pinnedRightWidth,
    cell: (key) => cellNodesRef.current.get(key),
    busy: () =>
      !!(
        batchRef.current?.session() ||
        dragAnchorRef.current ||
        resizeStateRef.current ||
        reorderStateRef.current ||
        headerPopover ||
        pivotView.visible ||
        finder.isOpen ||
        excelReviewOpen ||
        commandsBlocked
      ),
    reveal: revealHandleSource,
    announce: announceHistory,
  });

  const canStartBatch =
    batch.ctx.ready &&
    !snapshot.editing &&
    !headerPopover &&
    !excelReviewOpen &&
    !commandsBlocked &&
    !historySnapshot?.pending &&
    !range.dialog &&
    !pivotView.pivot.pending;
  useBatchBinding(batch, {
    canStart: () =>
      canStartBatch &&
      commandsAllowed.current() &&
      !indexedGrid.getState().editing &&
      !dragAnchorRef.current &&
      !reorderStateRef.current &&
      !resizeStateRef.current &&
      !fill.tracking() &&
      !excelSlot.current.paste &&
      !excelSlot.current.writes?.size &&
      (!excelSlot.current.session ||
        excelSlot.current.session.getSnapshot().phase === "closed"),
    start: () => {
      announceHistory("");
      if (finder.isOpen) finder.dismiss();
    },
    editing: () => !!indexedGrid.getState().editing,
    composing: () => composingEditor.current,
    sequence: () => editSessionSequenceRef.current,
    finish: (dir) => editController.commit(dir),
    announce: announceHistory,
    address: () => {
      const { ref, columnId } = indexedGrid.getState().focus;
      return ref?.kind === "data" && columnId
        ? { rowId: ref.rowId, columnId }
        : null;
    },
    focus: (target) => {
      viewportRef.current?.focus({ preventScroll: true });
      focusFollowAddressRef.current = null;
      scrollRevealRef.current = null;
      scrollRevealColumnIdRef.current = null;
      if (!target) return;
      const ref = { kind: "data" as const, rowId: target.rowId };
      if (state?.focus === undefined)
        indexedGrid.setFocus({ ref, columnId: target.columnId });
      emitFocusChange(ref, target.columnId);
    },
    exit: (forward) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const stops = Array.from(
        viewport.ownerDocument.querySelectorAll<HTMLElement>(
          "a[href],button,input,textarea,select,[tabindex]",
        ),
      ).filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled") &&
          !el.closest("[hidden],[inert]") &&
          !viewport.contains(el),
      );
      const target = forward
        ? stops.find(
            (el) =>
              viewport.compareDocumentPosition(el) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          )
        : stops
            .reverse()
            .find(
              (el) =>
                viewport.compareDocumentPosition(el) &
                Node.DOCUMENT_POSITION_PRECEDING,
            );
      target?.focus();
    },
  });
  useLayoutEffect(() => {
    if (!batch.active || !snapshot.editing?.error) return;
    viewportRef.current
      ?.querySelector<HTMLElement>('[data-pretable-cell] [aria-invalid="true"]')
      ?.focus();
  }, [batch.active, snapshot.editing]);
  const reasonPrefix = useId();
  const availability = restricted
    ? eligibilityLabels(
        effectiveMessages.eligibilityLabel,
        effectiveMessages.groupSelectionLabel,
      )
    : undefined;
  const checkLabel =
    availability?.checks ?? effectiveMessages.groupSelectionLabel;
  useLayoutEffect(() => {
    if (!restricted || !checkStore) return;
    const source = indexed.rowModel;
    return source.subscribe(() =>
      checkStore.observe(
        source.getState().snapshot as PretableRowModelSnapshot<
          TRow,
          TRowId,
          TColumns
        >,
      ),
    );
  }, [restricted, checkStore, indexed.rowModel]);
  const checkBusy =
    commandsBlocked ||
    basePhase !== "ready" ||
    rangeComposing ||
    !!snapshot.editing ||
    !!headerPopover ||
    !!pivotView.drawer ||
    excelReviewOpen ||
    !!(dataState && dataState.phase !== "idle");
  function groupPath(groupId: PretableGroupId, value: unknown) {
    const path = [groupLabel(value)];
    let parent = rowModelSnapshot.parentGroupOf({ kind: "group", groupId });
    while (parent) {
      path.unshift(groupLabel(parent.value));
      parent = rowModelSnapshot.parentGroupOf({
        kind: "group",
        groupId: parent.groupId,
      });
    }
    return path.join(", ");
  }
  const checkView = useCheckedRows(
    checkStore,
    {
      groupName(groupId) {
        const index = rowModelSnapshot.indexOf({ kind: "group", groupId });
        const row = index < 0 ? undefined : rowModelSnapshot.rowAt(index);
        if (row?.kind === "group") return groupPath(groupId, row.value);
        // An imperative command can still address a branch behind a closed
        // ancestor. Resolve its path from a single matching leaf without opening it.
        const source = rowModelSnapshot.ɵgroupSelection;
        if (!source) return;
        for (const slot of source.matchingSlots(groupId)) {
          const rowId = source.idAt(slot);
          if (rowId === undefined) return;
          let parent = rowModelSnapshot.parentGroupOf({ kind: "data", rowId });
          while (parent) {
            if (parent.groupId === groupId)
              return groupPath(groupId, parent.value);
            parent = rowModelSnapshot.parentGroupOf({
              kind: "group",
              groupId: parent.groupId,
            });
          }
          return;
        }
      },
      authority: capability,
      suspended: showQuick && suppressResults,
      allowed:
        completeLocalTable &&
        !held &&
        (!capability || showQuick) &&
        !rejectedWrites.derivations &&
        indexed.status.kind !== "disposed" &&
        !rowsWriteRejected,
      report: rowModelSnapshot as PretableRowModelSnapshot<
        TRow,
        TRowId,
        TColumns
      >,
      busy: checkBusy,
      current: () =>
        (!restricted || indexed.rowModel.getState().status.kind === "ready") &&
        indexed.rowModel.ɵquickFilter === capability &&
        indexed.rowModel.getState().snapshot === rowModelSnapshot &&
        indexed.rowModel.getState().status.kind !== "disposed",
      ready: () =>
        !checkBusy &&
        commandsAllowed.current() &&
        indexed.rowModel.getState().status.kind === "ready" &&
        !indexedGrid.getState().editing &&
        !dragAnchorRef.current &&
        !reorderStateRef.current &&
        !resizeStateRef.current &&
        !excelSlot.current.writes?.size &&
        !excelSlot.current.paste &&
        (!excelSlot.current.session ||
          excelSlot.current.session.getSnapshot().phase === "closed") &&
        !fill.tracking(),
      value: state?.checkedRows,
      change: onCheckedRowsChange,
      label: checkLabel,
      availability,
      eligibility: eligibility
        ? ({ row, rowId }) => eligibility({ row: row as TRow, rowId })
        : undefined,
      unsettled: restricted && basePhase !== "ready",
    },
    renderSnapshot.rows,
  );
  const checks = checkView?.snapshot;
  // Overscan can retain the heading even when a pinned column covers it.
  // Use only a mounted, readable heading or the leading selection area.
  const heading =
    restricted && isGrouped
      ? renderSnapshot.columns.find((c) => c.id === GROUP_COLUMN_ID)
      : undefined;
  const reasonColumn = !restricted
    ? undefined
    : heading &&
        (heading.pinned ||
          !viewportWidth ||
          (heading.left >=
            snapshot.viewport.scrollLeft + renderSnapshot.pinnedLeftWidth &&
            heading.left <
              snapshot.viewport.scrollLeft +
                viewportWidth -
                renderSnapshot.pinnedRightWidth))
      ? heading
      : renderSnapshot.columns.find((c) => c.id === ROW_SELECT_COLUMN_ID);
  // A narrow tree can fill the entire viewport. Repeat the first drawn plain
  // data cell inside the otherwise-empty leaf heading. Never read a hidden
  // column or bypass a host's custom renderer to construct a preview.
  const firstDrawn = dataColumnsInVisualOrder[0];
  const previewColumn =
    checks &&
    isGrouped &&
    viewportWidth > 0 &&
    viewportWidth <= 500 &&
    firstDrawn &&
    !firstDrawn.render &&
    !renderBodyCell &&
    !getBodyCellProps &&
    firstDrawn.type !== "boolean" &&
    renderSnapshot.columns.some((c) => c.id === firstDrawn.id)
      ? firstDrawn
      : undefined;
  useLayoutEffect(() => {
    onGridReady?.(surfaceGrid);
  }, [onGridReady, surfaceGrid]);
  const liveRegion = (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="pt-sr-only"
      data-pretable-live-region=""
      role="status"
    >
      {history ? <span key={historySequence}>{liveMessage}</span> : liveMessage}
    </div>
  );
  const scrollViewport = (
    <div
      aria-colcount={drawnColumns.length}
      aria-busy={
        batch.busy ||
        quick.busy ||
        range.pending ||
        (checkView && !checks && !checkView.failed) ||
        checks?.busy ||
        undefined
      }
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-multiselectable="true"
      aria-rowcount={ariaRowCount === -1 ? -1 : ariaRowCount + columnGroupDepth}
      data-pretable-data-phase={dataState?.phase}
      data-pretable-hydrated={hydrated ? "true" : "false"}
      data-pretable-scroll-viewport=""
      {...fill.events}
      data-pretable-find-enabled={showDock ? "" : undefined}
      data-pretable-checks-enabled={checks ? "" : undefined}
      data-pretable-eligibility={restricted ? "" : undefined}
      data-pretable-inline-table={logical ? "" : undefined}
      onWheel={finder.isOpen ? finder.manualScroll : undefined}
      onTouchMove={finder.isOpen ? finder.manualScroll : undefined}
      data-pretable-scrolled={scrolled ? "" : undefined}
      ref={attachViewport}
      // A grouped grid IS a tree, and the role is what makes Left/Right
      // expand/collapse discoverable to a screen-reader user rather than an
      // undocumented convention. It reverts the moment grouping clears.
      role={isGrouped ? "treegrid" : "grid"}
      tabIndex={-1}
      onPointerDown={() => {
        pointerFocusRef.current = true;
        setTimeout(() => {
          pointerFocusRef.current = false;
        }, 0);
      }}
      onFocus={(event) => {
        // Keyboard ENTRY. `keyboardEntryTabStop` made a cell tabbable without
        // claiming the engine's focus address; this is the moment the user
        // actually arrives on it, and the address has to catch up or the first
        // arrow key would move relative to nothing.
        //
        // Guarded to keyboard arrivals only. React's `onFocus` is delegated
        // from `focusin`, so it fires for pointer presses too — and a pointer
        // press fires `focus` BEFORE the `click` that shift-extends a range,
        // which would let this seed a plain focus address underneath a gesture
        // that was mid-way through meaning something else.
        if (pointerFocusRef.current) return;
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const cell = target.closest<HTMLElement>("[data-pretable-cell]");
        // Header sort/filter buttons live inside the viewport for layout, and
        // are not cells. Focusing one is not entering the body grid.
        if (cell === null) return;
        const columnId = cell.getAttribute("data-pretable-column-id");
        if (columnId === null || columnId === ROW_SELECT_COLUMN_ID) return;
        // Resolve the node back to a row REF rather than parsing an id out of
        // the DOM: a group row's address is a `groupId`, not a `rowId`, and
        // only the render snapshot knows which kind this row is.
        const entryRow = renderSnapshot.rows.find(
          (row) => cellNodesRef.current.get(`${row.id}::${columnId}`) === cell,
        );
        if (entryRow === undefined) return;
        const current = grid.getSnapshot().focus as PretableFocusState & {
          readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
        };
        if (
          current.ref !== null &&
          current.columnId === columnId &&
          visibleRowRefsEqual(current.ref, entryRow.ref)
        ) {
          return;
        }
        setSurfaceFocusRef(
          grid as unknown as SurfaceFacade<TRow>,
          entryRow.ref,
          columnId,
        );
        emitFocusChange(entryRow.ref, columnId);
      }}
      onCompositionStartCapture={(event) => {
        composition.onCompositionStart(event);
        composingEditor.current = !!indexedGrid.getState().editing;
        if (batchEdit || rangeEdit?.fillDown || checkStore)
          setRangeComposing(true);
      }}
      onCompositionEndCapture={() => {
        composingEditor.current = false;
        composition.onCompositionEnd();
        setRangeComposing(false);
      }}
      onKeyDown={(event) => {
        if (range.blocked()) {
          event.preventDefault();
          return;
        }
        if (pivotView.visible || composition.isComposing(event)) return;
        // Let the enclosing review consume Escape before grid selection does.
        if (
          batch.review &&
          !snapshot.editing &&
          !headerPopover &&
          event.key === "Escape"
        )
          return;
        if (
          checkStore &&
          event.target !== event.currentTarget &&
          event.target instanceof Element &&
          !event.target.matches("[data-pretable-cell]") &&
          !event.target.closest(
            "[data-pretable-header-cell][data-pretable-focused=true]",
          )
        )
          return;
        if (
          (event.key === "Escape" || event.key === "Esc") &&
          checkStore?.cancel()
        ) {
          event.preventDefault();
          return;
        }
        if (
          event.key === "ArrowUp" &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          groupNavigation.current &&
          event.target instanceof HTMLElement
        ) {
          const id = event.target.closest<HTMLElement>(
            "[data-pretable-header-cell]",
          )?.dataset.pretableColumnId;
          if (id !== undefined && groupNavigation.current.enter(id)) {
            event.preventDefault();
            return;
          }
        }
        // Esc during reorder drag cancels without engine mutation.
        if (
          (event.key === "Escape" || event.key === "Esc") &&
          reorderStateRef.current?.dragging
        ) {
          reorderStateRef.current = null;
          setReorderDrag(null);
          event.preventDefault();
          return;
        }
        // Esc cancels an in-flight marquee drag by restoring the pre-drag selection.
        if (
          (event.key === "Escape" || event.key === "Esc") &&
          dragAnchorRef.current !== null &&
          dragStartSelectionRef.current !== null
        ) {
          const before = grid.getSnapshot();
          grid.setSelection(dragStartSelectionRef.current);
          dragAnchorRef.current = null;
          dragStartSelectionRef.current = null;
          dragPointerTargetRef.current = null;
          dragLastHoverKeyRef.current = null;
          if (dragFrameRef.current !== null) {
            cancelAnimationFrame(dragFrameRef.current);
            dragFrameRef.current = null;
          }
          dragRemoveListenersRef.current?.();
          dragRemoveListenersRef.current = null;
          const after = grid.getSnapshot();
          if (
            JSON.stringify(before.selection) !== JSON.stringify(after.selection)
          ) {
            emitSelectionChange(
              after.selection as unknown as PretableSelectionState,
            );
          }
          event.preventDefault();
          return;
        }

        // What belongs to the grid's navigation model and what belongs to a
        // control's own native behavior.
        //
        // A body cell always belongs to the grid. The HEADER now does too —
        // but only while the engine's cursor is actually on it. That condition
        // is doing real work in two directions:
        //
        //  - With the cursor on the header, keys reaching the header <button>
        //    (or a funnel/menu button that a popover just restored focus to)
        //    drive the grid: arrows move the cursor, Enter sorts, Escape
        //    behaves. Without it, ArrowDown off the header would fall through
        //    to the browser and do nothing at all.
        //  - With the cursor NOT on the header — a pointer user who clicked a
        //    funnel, say — the popover's own keyboard handling is left alone,
        //    which is what it was before the header joined the model.
        const targetIsCell =
          event.target instanceof Element &&
          event.target.closest("[data-pretable-cell]") !== null;
        const targetIsHeader =
          event.target instanceof Element &&
          event.target.closest("[data-pretable-header-row]") !== null;
        if (
          event.target !== event.currentTarget &&
          !targetIsCell &&
          !(targetIsHeader && snapshot.focus.ref?.kind === "header")
        ) {
          return;
        }

        // While a cell edit is active the editor input owns the keyboard. Its
        // own keydown handler stop-propagates Enter/Tab/Escape; every other key
        // (typing, arrows, Home/End, Cmd+A) must drive the input, not the grid,
        // so bail before any copy/select/navigation handling. Do NOT
        // preventDefault — the input still needs default text behavior.
        // EXCEPTION: boolean edits have no editor input mounted (the cell
        // control commits directly), so nothing else can handle Escape after a
        // failed commit — cancel here or the failed edit is a dead-end.
        if (snapshot.editing) {
          if (event.key === "Escape" || event.key === "Esc") {
            const editingColumn = effectiveColumns.find(
              (c) => c.id === snapshot.editing?.columnId,
            );
            if (editingColumn?.type === "boolean") {
              editController.cancel();
              event.preventDefault();
            }
          }
          return;
        }

        if (
          checkStore &&
          (event.key === " " || event.key === "Space") &&
          (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
        ) {
          if (
            event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.defaultPrevented
          ) {
            const focus = indexedGrid.getState().focus.ref;
            if (focus && focus.kind !== "header") {
              event.preventDefault();
              if (focus.kind === "group") checkStore.matching(focus.groupId);
              else checkStore.leaf(focus.rowId as TRowId, false, true);
            }
          }
          return;
        }
        if (historyActions) {
          const direction = historyShortcut(event);
          if (direction === "cancel") {
            if (historyActions.cancelPaste()) {
              event.preventDefault();
              return;
            }
          } else if (direction) {
            if (
              batchRef.current?.session() ||
              !commandsAllowed.current() ||
              historyActions.replay(direction)
            )
              event.preventDefault();
            return;
          }
        }
        // Cmd/Ctrl+C copy. Skip if focus is in an editable input/textarea.
        if (
          (event.key === "c" || event.key === "C") &&
          (event.metaKey || event.ctrlKey) &&
          !event.shiftKey &&
          !event.altKey &&
          !(event.target instanceof HTMLInputElement) &&
          !(event.target instanceof HTMLTextAreaElement)
        ) {
          event.preventDefault();
          const copyBatch = batchRef.current?.session();
          const authorized = commandsAllowed.current;
          if (!authorized() || range.staleSelection) return;
          const currentSelection = indexedGrid.getState().selection;
          const copyColumns = columnsInVisualOrder.filter(
            (column) => column.id !== ROW_SELECT_COLUMN_ID,
          );
          const selectedRowRanges = (rowIds: readonly PretableRowId[]) =>
            rowIds
              .map((rowId) => ({
                rowId,
                index: rowModelSnapshot.indexOf({ kind: "data", rowId }),
              }))
              .filter((entry) => entry.index >= 0)
              .sort((left, right) => left.index - right.index)
              .map(({ rowId }) => ({
                start: {
                  rowId,
                  columnId: copyColumns[0]!.id,
                },
                end: {
                  rowId,
                  columnId: copyColumns.at(-1)!.id,
                },
              }));
          const currentRanges =
            acceptedCells.getState() ?? currentSelection.ranges;
          const deliveryScope = !currentRanges.length
            ? checkStore?.output()
            : undefined;
          if (!currentRanges.length && checkStore && !deliveryScope) return;
          const copyRanges =
            currentRanges.length > 0
              ? currentRanges
              : deliveryScope && copyColumns.length
                ? selectedRowRanges([...deliveryScope.ids])
                : capability && copyColumns.length
                  ? selectedRowRanges(checkedMatchingRows() ?? [])
                  : currentSelection.rows.kind === "all" &&
                      copyColumns[0] !== undefined &&
                      copyColumns.at(-1) !== undefined
                    ? selectedRowRanges(
                        Array.from(
                          { length: rowModelSnapshot.visibleDataRowCount },
                          (_, index) =>
                            rowModelSnapshot.dataRowAt(index)?.rowId,
                        ).filter(
                          (rowId): rowId is PretableRowId =>
                            rowId !== undefined,
                        ),
                      )
                    : currentSelection.rows.kind === "explicit" &&
                        copyColumns[0] !== undefined &&
                        copyColumns.at(-1) !== undefined
                      ? selectedRowRanges([...currentSelection.rows.rowIds])
                      : [];
          if (copyRanges.length === 0) {
            return;
          }
          const args: SerializeRangesArgs<
            TRow,
            PretableRowId,
            readonly PretableColumn<TRow>[]
          > = {
            ranges: copyRanges,
            rowModelSnapshot,
            // Drawn order, not the prop's: a range is bounded by the columns
            // the user highlighted, and resolving those bounds against the
            // declaration order after a reorder both reorders the TSV and
            // changes which columns fall inside the range.
            columns: columnsInVisualOrder,
            copyWithHeaders: copyWithHeaders ?? false,
            locale,
            scope: dataScope,
          };
          const payload = onCopy
            ? onCopy(
                args as unknown as SerializeRangesArgs<TRow, TRowId, TColumns>,
              )
            : serializeRangesWithValueFormatters(args, valueFormatters);
          if (
            copyBatch === batchRef.current?.session() &&
            payload &&
            authorized() &&
            commandsAllowed.current() &&
            (!deliveryScope || deliveryScope.current())
          ) {
            const extent = computeSelectionExtent(
              copyRanges,
              rowModelSnapshot,
              columnsInVisualOrder,
              selectionWindow,
            );
            // Same two fixes as `exportCsv`, and see its comment for why. The
            // synchronous call matters more here than there: `writeText` IS
            // transient-activation gated, so deferring it even one microtask
            // would put the clipboard write outside the keystroke that earned
            // the permission.
            const announceCopyFailure = (err: unknown) => {
              if (copyBatch !== batchRef.current?.session()) return;
              if (deliveryScope && !deliveryScope.current()) return;
              console.warn("[pretable] clipboard copy failed", err);
              scheduleAnnouncement(
                effectiveMessages.copyFailedAnnouncement(),
                deliveryScope?.announce,
              );
            };
            let write: void | Promise<void>;
            try {
              write = copyToClipboard
                ? copyToClipboard(payload)
                : defaultCopyToClipboard(payload, deliveryScope?.current);
            } catch (err) {
              announceCopyFailure(err);
              return;
            }
            Promise.resolve(write).then(() => {
              if (copyBatch !== batchRef.current?.session()) return;
              if (deliveryScope && !deliveryScope.current()) return;
              if (copyBatch) {
                batchRef.current?.copied(copyBatch);
                return;
              }
              try {
                scheduleAnnouncement(
                  effectiveMessages.copyAnnouncement({
                    rowCount: extent.rowCount,
                    columnCount: extent.columnCount,
                    scope: dataScope,
                  }),
                  deliveryScope?.announce,
                );
              } catch (err) {
                console.warn(
                  "[pretable] clipboard announcement failed; the copy succeeded",
                  err,
                );
              }
            }, announceCopyFailure);
          }
          return;
        }

        // Begin-edit triggers (Enter / F2 / type-to-replace). Only when no edit
        // is active and the focused cell's column is editable; otherwise fall
        // through so Enter/Space keep their row-selection behavior. When an edit
        // IS active the editor input owns keystrokes (Enter/Tab/Escape are
        // stop-propagated inside CellEditor), so this handler is not reached.
        if (
          !commandsAllowed.current() &&
          (event.key === "Escape" ||
            event.key === "Esc" ||
            event.key === "Enter" ||
            event.key === " " ||
            event.key === "Space" ||
            event.key === "F2" ||
            ((event.ctrlKey || event.metaKey) &&
              ["a", "x"].includes(event.key.toLowerCase())))
        ) {
          event.preventDefault();
          return;
        }
        if (
          !snapshot.editing &&
          commandsAllowed.current() &&
          !range.staleSelection
        ) {
          // Editing entry (Enter / F2 / type-to-replace). A HEADER cursor is
          // `-1` — there is no cell under it to edit — so `focusAddr` stays
          // null and every begin-edit trigger below declines. That is what
          // stops a printable key on the header from opening an editor on
          // whatever row the type test would otherwise have resolved.
          const focusedEntryIndex =
            snapshot.focus.ref === null || snapshot.focus.ref.kind === "header"
              ? -1
              : rowModelSnapshot.indexOf(snapshot.focus.ref);
          const focusedEntry =
            focusedEntryIndex < 0
              ? undefined
              : rowModelSnapshot.rowAt(focusedEntryIndex);
          const focusAddr: PretableCellAddress | null =
            snapshot.focus.rowId !== null &&
            snapshot.focus.columnId !== null &&
            focusedEntry &&
            focusedEntry.kind === "data"
              ? {
                  rowId: focusedEntry.rowId as unknown as string,
                  columnId: snapshot.focus.columnId,
                }
              : null;
          const focusedColumn = focusAddr
            ? effectiveColumns.find((c) => c.id === focusAddr.columnId)
            : undefined;
          if (focusAddr && focusedColumn?.editable) {
            const cmd = event.metaKey || event.ctrlKey;
            // Editable boolean columns toggle in place on Enter/Space; no
            // popover editing ever applies (F2/type-to-replace included).
            // Non-editable boolean columns skip this whole block, so
            // Enter/Space keep their row-selection behavior untouched.
            if (focusedColumn.type === "boolean") {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                void toggleBooleanCell(focusAddr.rowId, focusedColumn);
                return;
              }
              if (event.key === "F2") {
                event.preventDefault();
                return;
              }
              // Everything else (arrows, shortcuts) falls through to normal
              // grid handling — printable keys must not seed a popover draft.
            } else if (event.key === "Enter" || event.key === "F2") {
              event.preventDefault();
              void editController.begin(focusAddr);
              return;
            }
            // type-to-replace: a single printable, non-whitespace character
            // seeds the draft. Space is reserved for row selection. Never
            // applies to boolean columns (no popover draft to seed).
            if (
              focusedColumn.type !== "boolean" &&
              event.key.length === 1 &&
              event.key !== " " &&
              !cmd &&
              !event.altKey
            ) {
              event.preventDefault();
              void editController.begin(focusAddr, event.key, {
                seededFromTyping: true,
              });
              return;
            }
          }
        }

        const isSelectAll =
          (event.metaKey || event.ctrlKey) &&
          (event.key === "a" || event.key === "A") &&
          !event.shiftKey &&
          !event.altKey;

        const before = grid.getSnapshot();
        const handled = handleSurfaceKeyDown(event, {
          bodyViewportHeight,
          matchingChecks: !!checkStore,
          // Drawn order: Home/End and the full-row range this builds are
          // bounded by the first and last columns ON SCREEN.
          columns: columnsInVisualOrder,
          grid: grid as unknown as SurfaceFacade<TRow>,
          rowModelSnapshot,
          onRowActivate: onRowActivate as
            ((input: PretableRowActivateInput<TRow>) => void) | undefined,
          onSelectedRowIdChange: emitSelectedRowIdChange,
          openHeaderPopover,
          selectFocusedRowOnArrowKey:
            selectFocusedRowOnArrowKey && commandsAllowed.current(),
          tabBehavior,
        });

        if (handled) {
          event.preventDefault();
          const after = grid.getSnapshot();
          if (isSelectAll) {
            const indexedSelection = indexedGrid.getState().selection;
            const rowSummary = indexedGrid.getSelectionSummary();
            const extent =
              indexedSelection.rows.kind === "all"
                ? {
                    rowCount: rowSummary.selectedCount,
                    // Data columns, not drawn columns: the number is announced
                    // beside a copy/export the synthetics never reach. See
                    // `computeSelectionExtent`, which filters the same way.
                    columnCount: dataColumnsInVisualOrder.length,
                    isAll: rowSummary.state === "all",
                  }
                : computeSelectionExtent(
                    indexedSelection.ranges,
                    rowModelSnapshot,
                    columnsInVisualOrder,
                    selectionWindow,
                  );
            scheduleAnnouncement(
              effectiveMessages.selectAllAnnouncement({
                rowCount: extent.rowCount,
                columnCount: extent.columnCount,
                isAll: extent.isAll,
                scope: dataScope,
                loadedCount: rowModelSnapshot.sourceRowCount,
                ...(matchingTotal.kind === "exact"
                  ? { total: matchingTotal.count }
                  : {}),
              }),
            );
          }
          if (surfaceFocusChanged(before.focus, after.focus)) {
            const afterFocus = after.focus as PretableFocusState & {
              readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
            };
            emitFocusChange(afterFocus.ref, afterFocus.columnId);
          }
          if (
            JSON.stringify(before.selection) !== JSON.stringify(after.selection)
          ) {
            emitSelectionChange(
              after.selection as unknown as PretableSelectionState,
            );
          }
        }
      }}
      onScroll={(event) => {
        if (pivotView.visible) return;
        const el = event.currentTarget;
        const expected = findScroll.current;
        if (
          finder.isOpen &&
          (expected?.top !== el.scrollTop || expected.left !== el.scrollLeft) &&
          (snapshot.viewport.scrollTop !== el.scrollTop ||
            snapshot.viewport.scrollLeft !==
              (logical ? Math.abs(el.scrollLeft) : el.scrollLeft))
        )
          finder.manualScroll();
        setScrolled(el.scrollTop > 0);
        grid.setViewport({
          scrollTop: el.scrollTop,
          scrollLeft: logical ? Math.abs(el.scrollLeft) : el.scrollLeft,
          height: bodyViewportHeight,
          width: el.clientWidth,
        });
        if (el.clientWidth !== viewportWidth) {
          setViewportWidth(el.clientWidth);
        }
      }}
      // The frozen edges, for the seam grid.css draws once per plane. Both
      // planes (header row and scroll content) are descendants, so the two
      // custom properties are published here and inherit; the attributes are
      // what the stylesheet keys on, so a side with nothing pinned draws
      // nothing rather than a seam at x=0. AFTER the consumer's
      // `viewportStyle` on purpose: these are the surface's own layout math,
      // not skin, and a stray consumer style must not move a frozen edge off
      // the column it marks.
      data-pretable-pinned-left={
        renderSnapshot.pinnedLeftWidth > 0 ? "" : undefined
      }
      data-pretable-pinned-right={
        renderSnapshot.pinnedRightWidth > 0 && viewportWidth > 0
          ? ""
          : undefined
      }
      style={{
        ...getViewportStyle(scrollViewportHeight),
        // WebKit can skip the whole scrollport after a distant jump evicts
        // a controlled cursor. Keep Find's destination painted while open.
        ...(finder.isOpen ? { contentVisibility: "visible" } : {}),
        ...viewportStyle,
        ...getSeamStyle(
          renderSnapshot.pinnedLeftWidth,
          renderSnapshot.pinnedRightWidth,
          viewportWidth,
        ),
      }}
    >
      {history && pivotView.visible ? null : liveRegion}
      {columnGroupDepth > 0 ? (
        <ColumnGroupRows
          logical={logical}
          model={groupHeaders}
          layout={columnLayout}
          viewport={viewportRef}
          columns={renderSnapshot.columns}
          live={dragLiveWidth}
          height={groupHeight}
          totalWidth={renderSnapshot.totalWidth}
          viewportWidth={viewportWidth}
          pinnedLeft={renderSnapshot.pinnedLeftWidth}
          pinnedRight={renderSnapshot.pinnedRightWidth}
          scrollLeft={snapshot.viewport.scrollLeft}
          navigation={groupNavigation}
          headers={headerCellNodesRef}
        />
      ) : null}
      <div
        aria-rowindex={columnGroupDepth + 1}
        data-pretable-header-row=""
        role="row"
        style={{
          ...getHeaderRowStyle(renderSnapshot.totalWidth, leafHeaderHeight),
          top: groupOffset,
        }}
      >
        {renderSnapshot.columns.flatMap((plannedCol) => {
          const column = columnsById.get(plannedCol.id);

          if (!column) {
            return [];
          }

          const effWidth =
            dragLiveWidth?.columnId === column.id
              ? dragLiveWidth.width
              : plannedCol.width;

          if (column.id === ROW_SELECT_COLUMN_ID) {
            const pinnedRightEdge =
              plannedCol.pinned === "right" && plannedCol.right !== undefined
                ? getPinnedRightEdge(viewportWidth, plannedCol.right)
                : undefined;
            const positionStyle =
              plannedCol.pinned === "left"
                ? {
                    ...getHeaderCellStyle(plannedCol.left, plannedCol.width),
                    ...getPinnedCellStyle(plannedCol.left),
                  }
                : pinnedRightEdge !== undefined
                  ? {
                      ...getHeaderCellStyle(plannedCol.left, plannedCol.width),
                      ...getPinnedRightCellStyle(
                        pinnedRightEdge,
                        plannedCol.width,
                      ),
                    }
                  : getHeaderCellStyle(plannedCol.left, plannedCol.width);
            const selectionSummary = indexedGrid.getSelectionSummary();
            const dataRowCount = selectionSummary.visibleCount;
            const fullyCount = selectionSummary.selectedCount;
            const anySelected = fullyCount > 0;
            const allFullySelected =
              dataRowCount > 0 && fullyCount === dataRowCount;
            const headerCheckState: "true" | "false" | "mixed" =
              allFullySelected ? "true" : anySelected ? "mixed" : "false";
            const showHeaderCheckbox =
              rowSelectionColumn?.headerCheckbox !== false;

            // Note: data-pretable-column-id is intentionally absent here — the
            // row-select column is a synthetic UI column (ROW_SELECT_COLUMN_ID),
            // not a user data column, so it has no meaningful column id to expose.
            return (
              <div
                aria-colindex={plannedCol.index + 1}
                data-pretable-header-cell=""
                data-pretable-row-select-header=""
                data-pretable-pinned={plannedCol.pinned}
                key={column.id}
                role="columnheader"
                style={{
                  alignItems: "center",
                  display: "flex",
                  justifyContent: "center",
                  padding: 0,
                  ...inlinePosition(positionStyle, logical),
                }}
              >
                {showHeaderCheckbox && checkStore ? (
                  checks && (
                    <MatchingCheckbox
                      kind="all"
                      name={checkLabel({
                        part: "all",
                        remove:
                          !!checks.eligible &&
                          checks.matching === checks.eligible,
                        total: checks.total,
                        eligible: checks.eligible,
                        matching: checks.matching,
                      })}
                      description={
                        checks.total
                          ? checkLabel({
                              part: "count",
                              checked: checks.matching,
                              total: checks.total,
                              eligible: checks.eligible,
                            })
                          : checkLabel({ part: "none" })
                      }
                      checked={checks.matching}
                      total={checks.eligible}
                      disabled={checks.busy}
                      toggle={() => checkStore.matching()}
                    />
                  )
                ) : showHeaderCheckbox ? (
                  <Checkbox
                    site="row-select-all"
                    disabled={commandsBlocked}
                    checked={
                      headerCheckState === "true"
                        ? true
                        : headerCheckState === "mixed"
                          ? "mixed"
                          : false
                    }
                    aria-label={effectiveMessages.selectAllLabel({
                      scope: dataScope,
                    })}
                    data-pretable-row-select-all="true"
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                    onCheckedChange={(next) => {
                      const before = grid.getSnapshot();
                      const setting = next;
                      if (!commandsAllowed.current()) return;
                      grid.setSelectAllVisible(setting);
                      const after = grid.getSnapshot();
                      if (
                        JSON.stringify(before.selection) !==
                        JSON.stringify(after.selection)
                      ) {
                        emitSelectionChange(
                          after.selection as unknown as PretableSelectionState,
                        );
                      }
                      if (setting) {
                        const indexedSelection =
                          indexedGrid.getState().selection;
                        const rowSummary = indexedGrid.getSelectionSummary();
                        const extent =
                          indexedSelection.rows.kind === "all"
                            ? {
                                rowCount: rowSummary.selectedCount,
                                columnCount: dataColumnsInVisualOrder.length,
                                isAll: rowSummary.state === "all",
                              }
                            : computeSelectionExtent(
                                indexedSelection.ranges,
                                rowModelSnapshot,
                                columnsInVisualOrder,
                                selectionWindow,
                              );
                        scheduleAnnouncement(
                          effectiveMessages.selectAllAnnouncement({
                            rowCount: extent.rowCount,
                            columnCount: extent.columnCount,
                            isAll: extent.isAll,
                            scope: dataScope,
                            loadedCount: rowModelSnapshot.sourceRowCount,
                            ...(matchingTotal.kind === "exact"
                              ? { total: matchingTotal.count }
                              : {}),
                          }),
                        );
                      }
                    }}
                  />
                ) : null}
              </div>
            );
          }

          const label = column.header ?? column.id;
          const sortIndex = snapshot.sort.findIndex(
            (entry) => entry.columnId === column.id,
          );
          const sortEntry = sortIndex === -1 ? null : snapshot.sort[sortIndex];
          const sortDirection = sortEntry?.direction ?? null;
          const sortPriority =
            sortIndex !== -1 && snapshot.sort.length > 1 ? sortIndex + 1 : null;
          const headerProps =
            getHeaderCellProps?.({
              // The drawn order is resolved by the ENGINE at runtime, so a
              // drawn id is a bare `string` here. Re-tag it as what it is —
              // a schema id or one of the two synthetic ids — rather than
              // `as never`, which would keep compiling if this callback's
              // parameter changed to something unrelated.
              columnId:
                column.id as PretableSurfaceInteractionColumnId<TColumns>,
              column,
              sortDirection,
              pinned: plannedCol.pinned ?? null,
            }) ?? {};
          // `plannedCol.right` is the column's trailing-edge offset from the
          // viewport's right edge, and unlike `plannedCol.left` it has to be
          // resolved against the live viewport width, because right-pinning is
          // expressed as a sticky `left` inset (see getPinnedRightEdge).
          const pinnedRightEdge =
            plannedCol.pinned === "right" && plannedCol.right !== undefined
              ? getPinnedRightEdge(viewportWidth, plannedCol.right)
              : undefined;
          const positionStyle =
            plannedCol.pinned === "left"
              ? {
                  ...getHeaderCellStyle(plannedCol.left, effWidth),
                  ...getPinnedCellStyle(plannedCol.left),
                }
              : pinnedRightEdge !== undefined
                ? {
                    ...getHeaderCellStyle(plannedCol.left, effWidth),
                    ...getPinnedRightCellStyle(pinnedRightEdge, effWidth),
                  }
                : getHeaderCellStyle(plannedCol.left, effWidth);

          const ariaSort: "ascending" | "descending" | "none" =
            sortDirection === "asc"
              ? "ascending"
              : sortDirection === "desc"
                ? "descending"
                : "none";

          const showResizeHandle = column.resizable !== false;
          const showFilterFunnel = column.filterable !== false;
          // The menu's only items are grouping ones, so it is offered exactly
          // where grouping is: with the panel enabled, on a real data column.
          // The derived group column is excluded (grouping the tree column by
          // itself is meaningless) and so is the row-select checkbox column.
          const showColumnMenu =
            groupPanelEnabled &&
            column.id !== GROUP_COLUMN_ID &&
            column.id !== ROW_SELECT_COLUMN_ID;
          const isDragging = dragLiveWidth?.columnId === column.id;
          // Both header overlays hang off one zero-width anchor parked on the
          // column's trailing edge — `pinnedRightEdge` for a right-pinned
          // column, `plannedCol.left + effWidth` for every other column (that
          // is also a left-pinned overlay anchor's flow position, which is
          // exactly why the anchor holds at scrollLeft 0; see
          // getHeaderOverlayAnchorStyle).
          const overlayAnchorStyle = getHeaderOverlayAnchorStyle(
            pinnedRightEdge ?? plannedCol.left + effWidth,
            plannedCol.pinned === "left" || pinnedRightEdge !== undefined,
          );

          // What @pretable/ui needs to reach the column's LEADING edge from
          // the anchor above, where an end-aligned column's buttons go. The
          // drawn width, so the buttons follow a resize as it is dragged.
          const columnWidthStyle = {
            "--pretable-column-width": `${effWidth}px`,
          } as CSSProperties;

          // The header's half of the roving tabindex. Every header cell is
          // `-1` unless the engine's cursor is on THIS one — the same rule the
          // body cells follow, and the reason a five-column grid is one tab
          // stop rather than ten.
          //
          // There is deliberately no entry fallback here (the body has one,
          // `keyboardEntryTabStop`). Exactly one of the two regions may hold
          // the fallback or the grid is two stops again, and the body is the
          // right one to hold it: an untouched grid should hand a Tab press a
          // data cell, not a sort button.
          const headerIsFocused =
            snapshot.focus.ref?.kind === "header" &&
            snapshot.focus.columnId === column.id;

          return [
            <button
              {...headerProps}
              aria-colindex={plannedCol.index + 1}
              aria-label={`Sort ${label}`}
              aria-sort={ariaSort}
              className={getHeaderCellClassName?.({
                columnId:
                  column.id as PretableSurfaceInteractionColumnId<TColumns>,
                column,
                sortDirection,
                pinned: plannedCol.pinned ?? null,
              })}
              data-pretable-header-cell=""
              data-pretable-column-id={column.id}
              data-pretable-column-type={column.type}
              data-pretable-column-align={resolveColumnAlign(column)}
              data-pretable-focused={headerIsFocused ? "true" : "false"}
              data-pretable-pinned={plannedCol.pinned}
              key={column.id}
              ref={(node) => registerHeaderCell(column.id, node)}
              role="columnheader"
              tabIndex={headerIsFocused ? 0 : -1}
              onFocus={() => {
                // Seeds the engine when DOM focus arrives here without the
                // engine having sent it — a pointer press on the header, or a
                // popover restoring focus to its anchor. Without this, clicking
                // a header and then pressing ArrowDown would move relative to
                // wherever the cursor happened to be last, which is not where
                // the user is looking.
                //
                // A no-op when the engine already holds this address, which is
                // the common case: the focus-follow effect calls `.focus()`
                // here precisely because the cursor moved to it.
                const current = grid.getSnapshot().focus;
                if (
                  current.ref?.kind === "header" &&
                  current.columnId === column.id
                ) {
                  return;
                }
                setSurfaceFocusRef(
                  grid as unknown as SurfaceFacade<TRow>,
                  HEADER_FOCUS_REF,
                  column.id,
                );
                emitFocusChange(HEADER_FOCUS_REF, column.id);
              }}
              onClick={(event) => {
                if (wasReorderingRef.current) {
                  event.preventDefault();
                  wasReorderingRef.current = false;
                  return;
                }
                if (column.sortable === false) {
                  return;
                }
                let nextSort: PretableSortEntry[];
                const current = grid.getSnapshot().sort;
                if (event.shiftKey) {
                  // Shift-click mirrors the plain-click cycle per column:
                  // absent → append desc; desc → flip to asc in place;
                  // asc → remove just this entry (others keep positions).
                  const idx = current.findIndex(
                    (entry) => entry.columnId === column.id,
                  );
                  if (idx === -1) {
                    nextSort = [
                      ...current,
                      { columnId: column.id, direction: "desc" },
                    ];
                  } else if (current[idx].direction === "desc") {
                    nextSort = current.map((entry, i) =>
                      i === idx
                        ? { ...entry, direction: "asc" as const }
                        : entry,
                    );
                  } else {
                    nextSort = current.filter((_, i) => i !== idx);
                  }
                  grid.replaceSort(nextSort);
                } else {
                  const currentDirection =
                    current.find((entry) => entry.columnId === column.id)
                      ?.direction ?? null;
                  const nextDirection = getNextSortDirection(currentDirection);
                  nextSort =
                    nextDirection === null
                      ? []
                      : [{ columnId: column.id, direction: nextDirection }];
                  grid.setSort(column.id, nextDirection);
                }
              }}
              {...(column.id !== ROW_SELECT_COLUMN_ID &&
              column.reorderable !== false
                ? {
                    onPointerDown: (
                      event: ReactPointerEvent<HTMLButtonElement>,
                    ) => {
                      if (event.button !== 0) return;
                      if (event.shiftKey || event.metaKey || event.ctrlKey)
                        return;
                      reorderStateRef.current = {
                        columnId: column.id,
                        pointerId: event.pointerId,
                        startX: event.clientX,
                        startY: event.clientY,
                        dragging: false,
                      };
                    },
                    onPointerMove: (
                      event: ReactPointerEvent<HTMLButtonElement>,
                    ) => {
                      const drag = reorderStateRef.current;
                      if (!drag || drag.columnId !== column.id) return;
                      if (event.pointerId !== drag.pointerId) return;

                      const dx = event.clientX - drag.startX;
                      const dy = event.clientY - drag.startY;
                      const dist = Math.hypot(dx, dy);

                      // The scrollport is measured on every move rather than
                      // read from state: scrollLeft changes without a React
                      // render (wheel, trackpad, scrollbar), and a stale offset
                      // would put the drop index a scroll-distance away from
                      // the cursor.
                      const scrollport = viewportRef.current;
                      const rect = scrollport?.getBoundingClientRect();
                      const rtl = logical && scrollport?.matches(":dir(rtl)");
                      const offset = scrollport?.scrollLeft ?? 0;
                      const target = computeColumnDropTarget({
                        layout: columnLayout.columns,
                        // Indices in DRAWN space, matching `columnLayout`.
                        // `onPointerUp` translates the drop index back to an
                        // `options.columns` index for `moveColumn`.
                        draggedIndex: drawnColumns.findIndex(
                          (c) => c.id === column.id,
                        ),
                        cursorX: rtl
                          ? rect!.right - event.clientX
                          : event.clientX,
                        viewportLeft: rtl ? 0 : (rect?.left ?? 0),
                        viewportWidth: scrollport?.clientWidth ?? 0,
                        scrollLeft: logical ? Math.abs(offset) : offset,
                      });

                      // The second drop zone. `groupPanelRef` is null unless a
                      // panel is rendered, and the hit test rejects a hidden or
                      // zero-size one, so a collapsed panel cannot swallow a
                      // drop meant for the header underneath it.
                      const panelHit =
                        column.id === GROUP_COLUMN_ID
                          ? null
                          : hitTestGroupPanel(
                              groupPanelRef.current,
                              event.clientX,
                              event.clientY,
                            );
                      const groupInsertIndex = panelHit?.insertIndex ?? null;

                      if (!drag.dragging) {
                        if (dist < REORDER_THRESHOLD_PX) return;
                        drag.dragging = true;
                        try {
                          event.currentTarget.setPointerCapture(
                            event.pointerId,
                          );
                        } catch {
                          // jsdom — no-op
                        }
                        const headerEl = event.currentTarget as HTMLElement;
                        const rect = headerEl.getBoundingClientRect();
                        setReorderDrag({
                          columnId: column.id,
                          cursorX: event.clientX,
                          cursorY: event.clientY,
                          dropIndex: target.dropIndex,
                          groupInsertIndex,
                          indicatorLeft: target.indicatorLeft,
                          ghostWidth: rect.width || effWidth,
                          ghostHeight: rect.height || leafHeaderHeight,
                          ghostHeader: String(column.header ?? column.id),
                        });
                        return;
                      }

                      setReorderDrag((prev) =>
                        prev
                          ? {
                              ...prev,
                              cursorX: event.clientX,
                              cursorY: event.clientY,
                              dropIndex: target.dropIndex,
                              groupInsertIndex,
                              indicatorLeft: target.indicatorLeft,
                            }
                          : null,
                      );
                    },
                    onPointerUp: (
                      event: ReactPointerEvent<HTMLButtonElement>,
                    ) => {
                      const drag = reorderStateRef.current;
                      if (!drag || drag.columnId !== column.id) return;
                      if (event.pointerId !== drag.pointerId) return;

                      const current = reorderDrag;
                      if (drag.dragging && current) {
                        // The trailing click must not sort either way — this
                        // gesture was a drag, whichever zone it ended in.
                        wasReorderingRef.current = true;
                      }
                      if (
                        drag.dragging &&
                        current &&
                        current.groupInsertIndex !== null
                      ) {
                        // Dropped on the panel: group, and do NOT also move the
                        // column. This is the only place in the drag that
                        // mutates grouping — nothing ran on drag-enter or
                        // drag-leave, so Escape had something to cancel right
                        // up to this instant.
                        applyRowGroups(
                          insertGroupLevel(
                            snapshot.rowGroups,
                            column.id,
                            current.groupInsertIndex,
                          ),
                        );
                      } else if (drag.dragging && current) {
                        const beforePinned = buildPinnedMap(
                          grid as unknown as SurfaceFacade<TRow>,
                        );
                        grid.moveColumn(
                          column.id,
                          toEngineDropIndex(
                            drawnColumns,
                            grid.getColumns(),
                            column.id,
                            current.dropIndex,
                          ),
                        );
                        const afterOrder = grid
                          .getColumns()
                          .map((c) => c.id)
                          .filter((id) => id !== ROW_SELECT_COLUMN_ID);
                        onColumnOrderChange?.(
                          afterOrder as PretableSurfaceInteractionColumnId<TColumns>[],
                        );
                        const afterPinned = buildPinnedMap(
                          grid as unknown as SurfaceFacade<TRow>,
                        );
                        if (!pinnedMapsEqual(beforePinned, afterPinned)) {
                          onColumnPinnedChange?.(afterPinned);
                        }
                      }

                      try {
                        event.currentTarget.releasePointerCapture(
                          event.pointerId,
                        );
                      } catch {
                        // jsdom — no-op
                      }
                      reorderStateRef.current = null;
                      setReorderDrag(null);
                    },
                    onPointerCancel: () => {
                      reorderStateRef.current = null;
                      setReorderDrag(null);
                    },
                  }
                : {})}
              // Flex/center, matching `[data-pretable-header-cell]` in
              // @pretable/ui. These are inline styles, so they beat the skin no
              // matter how it is layered — a `grid` + `align-items: start`
              // default here quietly overrode it, and stacked any multi-node
              // `renderHeaderCell` into rows that overflow the header strip.
              //
              // Color is deliberately NOT here. It is skin, and inline would
              // beat `--pretable-text-header`; the skin resets the button's UA
              // color along with setting the token, the same way it does the
              // button border.
              style={{
                alignItems: "center",
                display: "flex",
                gap: 4,
                textAlign: logical ? "start" : "left",
                ...inlinePosition(positionStyle, logical),
                ...columnWidthStyle,
              }}
              type="button"
            >
              <MemoizedHeaderContent
                columnId={column.id}
                label={label}
                sortDirection={sortDirection}
                sortPriority={sortPriority}
                isSorted={sortDirection !== null}
                width={effWidth}
                isSortable={column.sortable !== false}
                pinned={plannedCol.pinned ?? null}
                renderHeaderRef={
                  (column.renderHeader as
                    | ((
                        input: PretableHeaderRenderInput<PretableRow>,
                      ) => ReactNode)
                    | undefined) ?? null
                }
                fallbackRenderHeaderRef={
                  (renderHeaderCell as
                    | ((input: {
                        columnId: string;
                        column: PretableColumn<PretableRow>;
                        label: string;
                        sortDirection: "asc" | "desc" | null;
                        pinned: "left" | "right" | null;
                      }) => ReactNode)
                    | undefined) ?? null
                }
                headerRenderInput={
                  {
                    columnId: column.id,
                    column,
                    label,
                    sortDirection,
                    isSorted: sortDirection !== null,
                    pinned: plannedCol.pinned ?? null,
                  } as unknown as PretableHeaderRenderInput<PretableRow>
                }
              />
            </button>,
            showResizeHandle || showFilterFunnel || showColumnMenu ? (
              // Header overlays — the resize strip and the filter funnel — are
              // NOT nested in the header <button> (interactive controls inside
              // a button is invalid HTML). They live in a zero-width anchor
              // parked on the column's trailing edge, so both are placed by
              // counting back from that edge and both hold their place at every
              // scroll offset, scrollLeft 0 included.
              <div
                key={`${column.id}::header-overlays`}
                data-pretable-header-overlays=""
                data-pretable-column-id={column.id}
                style={{
                  ...inlinePosition(overlayAnchorStyle, logical),
                  ...columnWidthStyle,
                }}
              >
                {showResizeHandle ? (
                  <div
                    data-pretable-resize-handle=""
                    data-pretable-column-id={column.id}
                    data-pretable-dragging={isDragging ? "true" : "false"}
                    style={{
                      position: "absolute",
                      top: 0,
                      height: "100%",
                      // The strip hugs the trailing edge from the inside: 4px
                      // back by default, and it spans from there to the edge.
                      //
                      // A token rather than the literal `-4`, for the reason
                      // the funnel and menu slots below carry one — an inline
                      // style beats every stylesheet rule, `!important` and
                      // `@layer` included, so a literal here would be the one
                      // piece of header geometry no theme could reach. The
                      // WIDTH is deliberately not written here at all:
                      // @pretable/ui derives it from this same offset, so the
                      // two cannot be themed into disagreeing.
                      [logical ? "insetInlineStart" : "left"]:
                        "var(--pretable-header-resize-slot)",
                      cursor: "col-resize",
                      touchAction: "none",
                      userSelect: "none",
                    }}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.stopPropagation();
                      // Start from the PLANNED width — the engine's committed
                      // width, which is what this column is currently rendering
                      // (`effWidth`). The `columns` prop is not a source of
                      // truth for width: the engine owns it after the first
                      // resize / auto width / controlled `state.columnWidths`
                      // apply, and `mergeColumnsFromProps` gives engine state
                      // precedence, so `column.widthPx` still reads as the
                      // ORIGINAL declared width forever. Anchoring to it made
                      // every drag after the first recompute from that stale
                      // origin instead of accumulating (drag +80 then +40
                      // landed on 140, not 220).
                      const startWidth = plannedCol.width;
                      resizeStateRef.current = {
                        columnId: column.id,
                        startX: event.clientX,
                        startWidth,
                        pointerId: event.pointerId,
                        widthSign:
                          (plannedCol.pinned === "right") !==
                          (logical && event.currentTarget.matches(":dir(rtl)"))
                            ? -1
                            : 1,
                      };
                      wasResizingRef.current = false;
                      try {
                        event.currentTarget.setPointerCapture(event.pointerId);
                      } catch {
                        // jsdom — no-op
                      }
                      setDragLiveWidth({
                        columnId: column.id,
                        width: startWidth,
                      });
                    }}
                    onPointerMove={(event) => {
                      const drag = resizeStateRef.current;
                      if (!drag || drag.columnId !== column.id) return;
                      const min = column.minWidthPx ?? 40;
                      const max = column.maxWidthPx ?? Infinity;
                      const next = Math.max(
                        min,
                        Math.min(
                          max,
                          drag.startWidth +
                            drag.widthSign * (event.clientX - drag.startX),
                        ),
                      );
                      if (Math.abs(next - drag.startWidth) > 0) {
                        wasResizingRef.current = true;
                      }
                      setDragLiveWidth({ columnId: column.id, width: next });
                    }}
                    onPointerUp={(event) => {
                      const drag = resizeStateRef.current;
                      if (!drag || drag.columnId !== column.id) return;
                      const finalWidth =
                        dragLiveWidth?.width ?? drag.startWidth;
                      try {
                        event.currentTarget.releasePointerCapture(
                          drag.pointerId,
                        );
                      } catch {
                        // jsdom — no-op
                      }
                      grid.setColumnWidth(column.id, finalWidth);
                      onColumnWidthsChange?.(
                        buildWidthsMap(grid as unknown as SurfaceFacade<TRow>),
                      );
                      resizeStateRef.current = null;
                      setDragLiveWidth(null);
                    }}
                    onPointerCancel={() => {
                      resizeStateRef.current = null;
                      setDragLiveWidth(null);
                      wasResizingRef.current = false;
                    }}
                    onDoubleClick={(event) => {
                      if (wasResizingRef.current) {
                        event.preventDefault();
                        wasResizingRef.current = false;
                        return;
                      }
                      // The pointer shortcut for the auto-width MODE BIT:
                      // hand this column's drawn width back to the grid. Not
                      // a content fit — nothing measures cells anywhere in
                      // the width path.
                      //
                      // No `onColumnWidthsChange` here, deliberately. That
                      // callback reports the ENGINE's stored widths, and
                      // this gesture moves none of them — auto merely
                      // withholds the stored width from the renderer. Firing
                      // it announced a change that had not happened, and
                      // under a controlled `state.columnWidths` the
                      // announcement came straight back through the
                      // write-back loop as a `setColumnWidth` replay.
                      grid.setColumnAutoWidth(column.id, true);
                    }}
                  />
                ) : null}
                {showFilterFunnel ? (
                  <div
                    data-pretable-filter-funnel-slot=""
                    style={{
                      position: "absolute",
                      top: 0,
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                      // 22px back from the trailing edge on a fine pointer —
                      // immediately left of the 4px resize strip — and 24px
                      // back on a coarse one, where there is no strip.
                      //
                      // A token rather than the literal because an inline style
                      // beats every stylesheet rule, `!important` and `@layer`
                      // included, so while this was `-22` no media query could
                      // re-space it. @pretable/ui declares both values (see the
                      // header overlay slot geometry in grid.css); the anchor
                      // arithmetic stays here.
                      [logical ? "insetInlineStart" : "left"]:
                        "var(--pretable-header-funnel-slot)",
                    }}
                  >
                    <FunnelButton
                      columnId={column.id}
                      label={label}
                      // Occurrence ANYWHERE in the tree, not a top-level
                      // leaf: a filter nested inside a group still removes
                      // this column's rows, so it still lights the funnel.
                      active={columnHasFilter(snapshot.filters, column.id)}
                      open={filterOpenState?.columnId === column.id}
                      onToggle={(id, anchor) =>
                        togglePopover("filter", id, anchor)
                      }
                    />
                  </div>
                ) : null}
                {showColumnMenu ? (
                  <div
                    data-pretable-column-menu-slot=""
                    style={{
                      position: "absolute",
                      top: 0,
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                      // Counted back from the trailing edge like the funnel:
                      // the resize strip, then the funnel's TAP TARGET when
                      // there is a funnel — 24px, not the 18px glyph — then
                      // this. Counting the glyph is what put the menu at -40
                      // and left it painting over the last 6px of the funnel's
                      // target. Tokens for the same reason — see the funnel
                      // slot above.
                      //
                      // With no funnel the menu takes the funnel's OWN slot
                      // rather than a third token: it is the same position, and
                      // a duplicate token would be one more thing a theme could
                      // set inconsistently.
                      [logical ? "insetInlineStart" : "left"]: showFilterFunnel
                        ? "var(--pretable-header-menu-slot)"
                        : "var(--pretable-header-funnel-slot)",
                    }}
                  >
                    <MenuButton
                      columnId={column.id}
                      label={label}
                      open={menuOpenState?.columnId === column.id}
                      onNodeChange={registerColumnMenuButton}
                      onToggle={(id, anchor) =>
                        togglePopover("menu", id, anchor)
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : null,
          ];
        })}
      </div>

      {showQuick &&
        dataState === undefined &&
        (suppressResults || quick.field?.count === 0) && (
          <div data-pretable-body-state={suppressResults ? "loading" : "empty"}>
            {suppressResults
              ? quick.field?.noColumns ||
                quick.field?.failed ||
                quick.field?.limited
                ? null
                : effectiveMessages.loadingStateMessage()
              : effectiveMessages.quickFilterState({
                  state: rowModelSnapshot.sourceRowCount ? "empty" : "no-rows",
                })}
          </div>
        )}
      <div
        data-pretable-scroll-content=""
        style={
          {
            ...getScrollContentStyle(
              renderSnapshot.totalHeight,
              renderSnapshot.totalWidth,
            ),
            // Every data row sits at the full grouping depth, so the leaf
            // indent is one value for the whole body — set it once here and let
            // it inherit. Group cells write their own `--pretable-group-depth`
            // inline, which shadows this for that cell only.
            "--pretable-group-depth": snapshot.rowGroups.length,
          } as CSSProperties
        }
      >
        {paintRows.map((renderRow) => {
          if (renderRow.kind === "group") {
            const group = renderRow.group;
            let check;
            if (checks && checkStore) {
              const { checked, total, eligible } = checks.group(group.groupId);
              const name = groupPath(group.groupId, group.value);
              const remove = !!eligible && checked === eligible;
              const description = checkLabel({
                part: "description",
                checked,
                total,
                eligible,
                remove,
              });
              check = {
                control: (
                  <MatchingCheckbox
                    kind="group"
                    name={checkLabel({
                      part: "group",
                      name,
                      remove,
                      checked,
                      total,
                      eligible,
                    })}
                    description={description}
                    checked={checked}
                    total={eligible}
                    disabled={checks.busy}
                    toggle={() => checkStore.matching(group.groupId, name)}
                  />
                ),
                count: checkLabel({ part: "count", checked, total, eligible }),
                available: !!eligible,
                description,
              };
            }
            return (
              <GroupRow
                logical={logical}
                measureRef={
                  restricted
                    ? (node) => {
                        if (node) rowNodesRef.current.set(renderRow.id, node);
                        else rowNodesRef.current.delete(renderRow.id);
                      }
                    : undefined
                }
                check={check}
                entryColumn={
                  checkStore && keyboardEntryTabStop?.renderId === renderRow.id
                    ? keyboardEntryTabStop.columnId
                    : undefined
                }
                columnGroupDepth={columnGroupDepth}
                columns={renderSnapshot.columns}
                columnsById={columnsById}
                expanded={group.expanded}
                focusedColumnId={snapshot.focus.columnId}
                group={group}
                height={renderRow.height}
                valueFormatters={valueFormatters}
                scope={dataScope}
                formatChildCount={effectiveMessages.groupChildCountLabel}
                isFocused={
                  snapshot.focus.ref?.kind === "group" &&
                  snapshot.focus.ref.groupId === group.groupId
                }
                key={renderRow.id}
                liveWidth={dragLiveWidth}
                onCellClick={(columnId, event) => {
                  event.preventDefault();
                  indexedGrid.setFocus({
                    ref: renderRow.ref,
                    columnId: columnId,
                  });
                  emitFocusChange(renderRow.ref, columnId);
                }}
                onToggle={() => {
                  grid.toggleGroup(group.groupId);
                }}
                registerCell={registerCell}
                renderId={renderRow.id}
                rowIndex={renderRow.rowIndex}
                top={renderRow.top}
                viewportWidth={viewportWidth}
              />
            );
          }

          if (renderRow.ref.kind !== "data") return null;
          const { height, id, row, rowIndex, top } = renderRow;
          const rowId = renderRow.ref.rowId;
          const isFocused =
            snapshot.focus.ref?.kind === "data" &&
            snapshot.focus.ref.rowId === rowId;
          const preview = previewColumn
            ? {
                value: resolveCellValue(row, previewColumn),
              }
            : undefined;
          const previewText =
            preview && previewColumn
              ? formatDataCellValue({
                  value: preview.value,
                  row,
                  column: previewColumn,
                  valueFormatters,
                  fallback: formatCellValue,
                })
              : undefined;
          const reason = checkView?.reasons?.get(rowId as TRowId);
          const reasonId = reason ? reasonPrefix + "-" + rowIndex : undefined;
          const leafChecked = !!checks?.ids.has(rowId as TRowId);
          const isSelected = leafChecked || fullySelectedRowIds.has(rowId);
          const rowProps =
            getRowProps?.({
              isFocused,
              isSelected,
              row,
              rowId: rowId as TRowId,
              rowIndex,
            }) ?? {};

          return (
            <div
              {...rowProps}
              aria-rowindex={rowIndexOffset + rowIndex + 2 + columnGroupDepth}
              onClick={(event) => {
                // rowProps is spread above, so this would shadow a consumer's
                // onClick — call it explicitly rather than dropping it.
                rowProps.onClick?.(event);
                if (!onRowActivate || !commandsAllowed.current()) return;
                // Modifier clicks build cell ranges; so does the click that
                // ends a drag. Neither means "open this row".
                if (
                  event.shiftKey ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey
                ) {
                  return;
                }
                if (dragExtendedRef.current) {
                  dragExtendedRef.current = false;
                  return;
                }
                // A click inside a cell being edited belongs to the editor.
                if (
                  event.target instanceof Element &&
                  event.target.closest("[data-pretable-edit-status]")
                ) {
                  return;
                }
                onRowActivate({ row, rowId: rowId as TRowId, rowIndex });
              }}
              aria-selected={isSelected ? "true" : undefined}
              data-pretable-checked-row={leafChecked ? "" : undefined}
              className={getRowClassName?.({
                isFocused,
                isSelected,
                row,
                rowId: rowId as TRowId,
                rowIndex,
              })}
              data-pretable-focused={isFocused ? "true" : "false"}
              data-pretable-row=""
              data-pretable-row-height={height}
              data-pretable-row-id={String(rowId)}
              data-pretable-row-index={rowIndex}
              data-pretable-selected={isSelected ? "true" : "false"}
              data-testid="pretable-row"
              key={id}
              role="row"
              ref={(node) => {
                if (node) {
                  rowNodesRef.current.set(id, node);
                } else {
                  rowNodesRef.current.delete(id);
                }
              }}
              style={getRowStyle(top, height)}
            >
              {reasonId && !reasonColumn && (
                <span hidden id={reasonId}>
                  {reason}
                </span>
              )}
              {renderSnapshot.columns.map((plannedCol) => {
                const column = columnsById.get(plannedCol.id);

                if (!column) {
                  return null;
                }

                const draft = batch.drafts.get(rowId)?.get(column.id);
                // Keep host callbacks consistent with the report row. Only
                // built-in cell content and controls see the private overlay.
                const value =
                  preview && column.id === previewColumn?.id
                    ? preview.value
                    : resolveCellValue(row, column);
                const displayValue = draft ? draft.value : value;
                const cellKey = `${id}::${column.id}`;
                const cellIsFocused =
                  isFocused && snapshot.focus.columnId === column.id;
                // The roving `tabIndex={0}`. Normally the focused cell — but
                // when there is no focused cell to give it to (cold start, or
                // the focused row scrolled out of the render window) it falls
                // to the first rendered cell so the grid keeps exactly one tab
                // stop instead of none. See `keyboardEntryTabStop`.
                const cellIsTabStop =
                  cellIsFocused ||
                  (keyboardEntryTabStop !== null &&
                    keyboardEntryTabStop.renderId === id &&
                    keyboardEntryTabStop.columnId === column.id);
                // Checked rows share the selection fill, never the range outline.
                const checked = indexedGrid.isRowSelected(rowId);
                const outline =
                  range.outline?.column.id === column.id
                    ? range.outline
                    : undefined;
                const inRange =
                  (!checked || !!outline) && inCellRange(rowId, column.id);
                const cellIsSelected = checked || inRange;
                const sourceLabel =
                  inRange && rowId === outline?.firstId
                    ? range.sourceLabel
                    : undefined;
                const cellEdit =
                  snapshot.editing &&
                  snapshot.editing.rowId === rowId &&
                  snapshot.editing.columnId === column.id
                    ? snapshot.editing
                    : null;
                const formattedValue =
                  previewText !== undefined && column.id === previewColumn?.id
                    ? previewText
                    : formatDataCellValue({
                        value,
                        row,
                        column,
                        valueFormatters,
                        fallback: formatCellValue,
                      });
                const match =
                  finder.isOpen && !cellEdit
                    ? finder.decorate(row, rowId, column.id, formattedValue)
                    : null;
                const bodyInput = {
                  columnId: column.id,
                  column,
                  formattedValue,
                  isFocused: cellIsFocused,
                  isSelected: cellIsSelected,
                  pinned: plannedCol.pinned ?? null,
                  row,
                  rowId,
                  rowIndex,
                  value,
                } as PretableSurfaceBodyCellInput<TRow, TRowId, TColumns>;
                const bodyProps = getBodyCellProps?.(bodyInput) ?? {};
                const cellEffWidth =
                  dragLiveWidth?.columnId === column.id
                    ? dragLiveWidth.width
                    : plannedCol.width;
                const positionStyle = getPositionedCellStyle(
                  plannedCol,
                  cellEffWidth,
                  viewportWidth,
                );

                const draftDescription = draft
                  ? batch.label(
                      "draft",
                      undefined,
                      formatBatchValue(
                        batch,
                        valueFormatters,
                        column.id,
                        draft.original,
                      ),
                    )
                  : undefined;
                const isRowSelectCell = column.id === ROW_SELECT_COLUMN_ID;
                const rowCheckState: "true" | "false" | "mixed" =
                  fullySelectedRowIds.has(rowId)
                    ? "true"
                    : indeterminateRowIds.has(rowId)
                      ? "mixed"
                      : "false";

                return (
                  <div
                    {...bodyProps}
                    data-pretable-batch-draft={
                      draft ? (draft.issue ? "issue" : "draft") : undefined
                    }
                    aria-description={
                      reason
                        ? [
                            bodyProps["aria-description"],
                            draftDescription,
                            reason,
                          ]
                            .filter(Boolean)
                            .join(". ")
                        : (draftDescription ?? bodyProps["aria-description"])
                    }
                    aria-describedby={
                      reasonId && bodyProps["aria-describedby"]
                        ? bodyProps["aria-describedby"] + " " + reasonId
                        : bodyProps["aria-describedby"]
                    }
                    aria-label={
                      draft
                        ? formatBatchValue(
                            batch,
                            valueFormatters,
                            column.id,
                            draft.value,
                          )
                        : (bodyProps["aria-label"] ??
                          (match?.spans ? formattedValue : undefined))
                    }
                    data-pretable-find-match={
                      match ? (match.spans ? "text" : "custom") : undefined
                    }
                    data-pretable-find-current={match?.current ? "" : undefined}
                    aria-colindex={plannedCol.index + 1}
                    aria-selected={cellIsSelected ? "true" : undefined}
                    className={getBodyCellClassName?.(bodyInput)}
                    data-pretable-column-id={column.id}
                    data-pretable-column-type={column.type}
                    data-pretable-column-align={resolveColumnAlign(column)}
                    data-pretable-focused={cellIsFocused ? "true" : "false"}
                    data-pretable-pinned={plannedCol.pinned}
                    data-pretable-cell=""
                    data-pretable-wrap={column.wrap ? "true" : undefined}
                    // A data row's cell in the group column. It carries no
                    // value — it is the hook the stylesheet indents leaf
                    // content by one twisty-width so it lines up with sibling
                    // group labels instead of hanging a chevron to the left.
                    data-pretable-group-leaf={
                      column.id === GROUP_COLUMN_ID ? "" : undefined
                    }
                    data-pretable-row-select-cell={
                      isRowSelectCell ? "true" : undefined
                    }
                    data-pretable-has-reason={
                      reason && column.id === reasonColumn?.id ? "" : undefined
                    }
                    data-pretable-selected={cellIsSelected ? "true" : "false"}
                    data-pretable-range-source={sourceLabel}
                    data-pretable-range-edge={
                      inRange && outline
                        ? rowId === outline.firstId
                          ? "start"
                          : rowId === outline.lastId
                            ? "end"
                            : "middle"
                        : undefined
                    }
                    data-pretable-edit-status={cellEdit?.status}
                    key={`${id}:${column.id}`}
                    onClick={(event) => {
                      if (column.id === ROW_SELECT_COLUMN_ID) {
                        if (reason) event.stopPropagation();
                        return;
                      }
                      // The click that ends a cross-cell drag must not
                      // collapse the range it just built. Whichever cell the
                      // drag physically ended over receives both the
                      // pointerup and the trailing click (there is no
                      // pointer capture retargeting either to the anchor
                      // now — see ./marquee-drag.ts) — so without this guard
                      // a plain-click reset would fire right after every
                      // marquee drag, on the cell the range was just
                      // extended to. Checked, not reset, here: the row's
                      // onClick (below) still needs to see this flag true
                      // to suppress `onRowActivate` for the very same click,
                      // and it runs after this handler in the same bubble —
                      // resetting here would blind it. The flag clears on
                      // the next pointerdown regardless of whether anything
                      // resets it in between.
                      if (dragExtendedRef.current) return;
                      handleCellClick({
                        cmd: event.metaKey || event.ctrlKey,
                        columnId: column.id,
                        columns: columnsInVisualOrder,
                        grid: grid as unknown as SurfaceFacade<TRow>,
                        onFocusChange: emitFocusChange,
                        onSelectedRowIdChange: emitSelectedRowIdChange,
                        onSelectionChange: emitSelectionChange,
                        rowId: rowId as unknown as string,
                        rowRef: renderRow.ref,
                        shift: event.shiftKey,
                      });
                    }}
                    onDoubleClick={() => {
                      if (
                        batchRef.current?.session() &&
                        indexedGrid.getState().editing
                      )
                        return;
                      if (column.id === ROW_SELECT_COLUMN_ID) return;
                      // Boolean cells never popover-edit; the control's own
                      // click toggles (a hidden begin() here would strand an
                      // active edit with no editor rendered).
                      if (column.type === "boolean") return;
                      if (
                        column.editable &&
                        !range.staleSelection &&
                        commandsAllowed.current()
                      ) {
                        void editController.begin({
                          rowId: rowId as unknown as string,
                          columnId: column.id,
                        });
                      }
                    }}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      if (column.id === ROW_SELECT_COLUMN_ID) return;
                      const cmd = event.metaKey || event.ctrlKey;
                      if (event.shiftKey || cmd) return;

                      dragStartSelectionRef.current = grid.getSnapshot()
                        .selection as unknown as PretableSelectionState;
                      dragExtendedRef.current = false;
                      dragAnchorRef.current = {
                        rowId: rowId as unknown as string,
                        columnId: column.id,
                      };
                      // Seeded to the anchor's own key so the first
                      // pointermove — which fires even for a sub-pixel jitter
                      // that never left the anchor cell — does not immediately
                      // re-run extension against the cell it is already at.
                      dragLastHoverKeyRef.current = `${rowId as unknown as string}::${column.id}`;
                      handleCellClick({
                        cmd: false,
                        columnId: column.id,
                        columns: columnsInVisualOrder,
                        grid: grid as unknown as SurfaceFacade<TRow>,
                        onFocusChange: emitFocusChange,
                        onSelectedRowIdChange: emitSelectedRowIdChange,
                        onSelectionChange: emitSelectionChange,
                        rowId: rowId as unknown as string,
                        rowRef: renderRow.ref,
                        shift: false,
                      });

                      // Deliberately NOT `event.currentTarget.setPointerCapture(...)`
                      // here — see ./marquee-drag.ts for why a multi-cell
                      // range drag cannot rely on capture retargeting
                      // behaving the same way across engines. Instead this
                      // attaches window-level listeners for the rest of the
                      // gesture: window listeners keep receiving events
                      // regardless of capture (so a release outside the
                      // grid, or even outside the document, still ends the
                      // drag), and with no capture engaged, `event.target`
                      // on those listeners is the real element under the
                      // pointer, which `cellAddressFromElement` can walk
                      // directly. `pointerId` is checked on every window
                      // event (capture used to give that scoping for free,
                      // by construction) so a second, unrelated pointer —
                      // e.g. a two-finger touch — cannot redirect or end a
                      // drag it did not start.
                      const { pointerId } = event;
                      const resolveHover = () => {
                        dragFrameRef.current = null;
                        if (!dragAnchorRef.current) return;
                        const addr = cellAddressFromElement(
                          dragPointerTargetRef.current,
                        );
                        // Nothing resolved — most commonly the pointer is
                        // over a non-cell part of the page (or the drag has
                        // run past the grid/window edge). Auto-scroll on
                        // that condition does not exist; the range simply
                        // holds at its last successfully resolved cell until
                        // the pointer comes back over a cell.
                        if (!addr) return;
                        const hoverKey = `${addr.rowId}::${addr.columnId}`;
                        if (hoverKey === dragLastHoverKeyRef.current) return;
                        dragLastHoverKeyRef.current = hoverKey;

                        dragExtendedRef.current = true;
                        if (addr.columnId === ROW_SELECT_COLUMN_ID) return;

                        const before = grid.getSnapshot();
                        grid.extendRangeFromAnchor(addr);
                        setSurfaceFocusRef(
                          grid as unknown as SurfaceFacade<TRow>,
                          {
                            kind: "data",
                            rowId: addr.rowId as unknown as PretableRowId,
                          },
                          addr.columnId,
                        );
                        const after = grid.getSnapshot();
                        if (surfaceFocusChanged(before.focus, after.focus)) {
                          const afterFocus =
                            after.focus as PretableFocusState & {
                              readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
                            };
                          emitFocusChange(afterFocus.ref, afterFocus.columnId);
                        }
                        if (
                          JSON.stringify(before.selection) !==
                          JSON.stringify(after.selection)
                        ) {
                          emitSelectionChange(
                            after.selection as unknown as PretableSelectionState,
                          );
                          const beforeFullRow = singleFullRowSelection(
                            before.selection as unknown as PretableSelectionState,
                            dataColumnsInVisualOrder,
                          );
                          const afterFullRow = singleFullRowSelection(
                            after.selection as unknown as PretableSelectionState,
                            dataColumnsInVisualOrder,
                          );
                          if (beforeFullRow !== afterFullRow) {
                            emitSelectedRowIdChange(afterFullRow);
                          }
                        }
                      };

                      const handleWindowPointerMove = (
                        moveEvent: PointerEvent,
                      ) => {
                        if (moveEvent.pointerId !== pointerId) return;
                        if (!dragAnchorRef.current) return;
                        dragPointerTargetRef.current =
                          moveEvent.target instanceof Element
                            ? moveEvent.target
                            : null;
                        if (dragFrameRef.current !== null) return;
                        dragFrameRef.current =
                          requestAnimationFrame(resolveHover);
                      };

                      // Shared teardown, also reachable from the Esc-cancel
                      // handler and the unmount effect via
                      // dragRemoveListenersRef — neither of those has a
                      // PointerEvent to check, so this half takes no
                      // argument and is not itself a listener.
                      const detachDragListeners = () => {
                        dragAnchorRef.current = null;
                        dragPointerTargetRef.current = null;
                        dragLastHoverKeyRef.current = null;
                        if (dragFrameRef.current !== null) {
                          cancelAnimationFrame(dragFrameRef.current);
                          dragFrameRef.current = null;
                        }
                        window.removeEventListener(
                          "pointermove",
                          handleWindowPointerMove,
                          DRAG_LISTENER_OPTIONS,
                        );
                        window.removeEventListener(
                          "pointerup",
                          handleWindowPointerUp,
                          DRAG_LISTENER_OPTIONS,
                        );
                        window.removeEventListener(
                          "pointercancel",
                          handleWindowPointerCancel,
                          DRAG_LISTENER_OPTIONS,
                        );
                        window.removeEventListener(
                          "selectstart",
                          suppressNativeSelection,
                          DRAG_LISTENER_OPTIONS,
                        );
                        dragRemoveListenersRef.current = null;
                      };

                      // A frame scheduled by the last `handleWindowPointerMove`
                      // may not have ticked yet when the gesture ends —
                      // CI's headless Linux WebKit was observed (via
                      // temporary window.__pretableMarqueeDebug instrumentation,
                      // PR #362) to never tick a single rAF across an entire
                      // 18-move drag, so `resolveHover` ran zero times and
                      // only the anchor cell ever got selected.
                      // `detachDragListeners` above only cancels a pending
                      // frame; it never runs it, which loses whatever
                      // position that frame would have resolved.
                      // `dragPointerTargetRef` was already updated
                      // synchronously by every move regardless of whether a
                      // frame was pending, so the correct final target is
                      // sitting there unused. `extendRangeFromAnchor`
                      // replaces the range wholesale (anchor -> given
                      // address) rather than accumulating it, so running the
                      // one outstanding frame synchronously here is enough
                      // to land the correct final rectangle even if no
                      // intermediate frame ever ran — it does not need to
                      // recover the moves in between, only the last one.
                      const flushPendingHover = () => {
                        if (dragFrameRef.current === null) return;
                        cancelAnimationFrame(dragFrameRef.current);
                        dragFrameRef.current = null;
                        resolveHover();
                      };

                      const handleWindowPointerUp = (upEvent: PointerEvent) => {
                        if (upEvent.pointerId !== pointerId) return;
                        flushPendingHover();
                        detachDragListeners();
                      };

                      const handleWindowPointerCancel = (
                        cancelEvent: PointerEvent,
                      ) => {
                        if (cancelEvent.pointerId !== pointerId) return;
                        flushPendingHover();
                        detachDragListeners();
                      };

                      window.addEventListener(
                        "pointermove",
                        handleWindowPointerMove,
                        DRAG_LISTENER_OPTIONS,
                      );
                      window.addEventListener(
                        "pointerup",
                        handleWindowPointerUp,
                        DRAG_LISTENER_OPTIONS,
                      );
                      window.addEventListener(
                        "pointercancel",
                        handleWindowPointerCancel,
                        DRAG_LISTENER_OPTIONS,
                      );
                      window.addEventListener(
                        "selectstart",
                        suppressNativeSelection,
                        DRAG_LISTENER_OPTIONS,
                      );
                      dragRemoveListenersRef.current = detachDragListeners;
                    }}
                    ref={(node) => {
                      registerCell(cellKey, node);
                    }}
                    role="gridcell"
                    style={{
                      // No `outline: none` here. It was added alongside
                      // keyboard nav to suppress the user-agent focus ring
                      // while the cell drew its own ring as an inset
                      // box-shadow. The ring is an `outline` now, and an
                      // inline declaration beats a `@layer` + `:where()` rule
                      // at any specificity — so suppressing it here erased the
                      // ring grid.css declares, in every consuming app, while
                      // leaving `outline-offset` applied so the rule still
                      // looked live. grid.css rings on
                      // data-pretable-focused="true", which is exactly the
                      // cells that hold the engine's focus address — NOT the
                      // wider set with tabIndex 0, which also includes the
                      // untouched-grid entry stop that is deliberately
                      // tabbable without being focused. A consumer without grid.css now
                      // gets the user-agent ring instead of nothing, which is
                      // the accessible default rather than a silent loss.
                      overflowWrap: column.wrap ? "anywhere" : "normal",
                      whiteSpace: column.wrap ? "pre-wrap" : "nowrap",
                      ...inlinePosition(positionStyle, logical),
                    }}
                    tabIndex={cellIsTabStop ? 0 : -1}
                  >
                    {column.type === "boolean" && !isRowSelectCell ? (
                      // Boolean cells render the toggle control instead of
                      // cell content AND instead of the CellEditor popover —
                      // an active boolean edit shows as the busy control. A
                      // failed commit (validation reject / change callback throw)
                      // renders the same error element CellEditor uses, since
                      // this branch always wins over the popover branch.
                      <>
                        <BooleanCellControl
                          checked={toBooleanCell(displayValue)}
                          editable={
                            Boolean(column.editable) &&
                            (!batch.active ||
                              (!batch.busy &&
                                !!batch.ctx.grant?.columnIds.includes(
                                  column.id,
                                )))
                          }
                          status={cellEdit ? cellEdit.status : null}
                          errorId={
                            cellEdit?.error
                              ? `pretable-edit-error-${id}-${column.id}`
                              : undefined
                          }
                          label={column.header ?? column.id}
                          onToggle={() => void toggleBooleanCell(rowId, column)}
                        />
                        {cellEdit?.error ? (
                          <div
                            id={`pretable-edit-error-${id}-${column.id}`}
                            data-pretable-edit-error
                            role={history ? undefined : "alert"}
                            title={cellEdit.error}
                          >
                            {cellEdit.error}
                          </div>
                        ) : null}
                      </>
                    ) : cellEdit ? (
                      <CellEditor
                        batch={batch.active}
                        announceError={!history || batch.active}
                        key={editSession.activeToken ?? "edit"}
                        input={
                          {
                            rowId,
                            columnId: column.id,
                            row,
                            column,
                            value: displayValue,
                            status: cellEdit.status,
                            error: cellEdit.error,
                            draft: cellEdit.draft,
                            setDraft: (v: unknown) => grid.setEditDraft(v),
                            commit: (dir?: PretableFocusDirection) => {
                              if (batch.active)
                                void batchController?.finish(dir);
                              else void editController.commit(dir);
                            },
                            cancel: () => editController.cancel(),
                            seededFromTyping:
                              editSession.activeToken !== null &&
                              editSession.activeToken ===
                                editSession.typedToken,
                          } as unknown as PretableEditorInput
                        }
                      />
                    ) : isRowSelectCell && checkStore ? (
                      checks && (
                        <MatchingCheckbox
                          kind="leaf"
                          name={checkLabel({
                            part: "leaf",
                            name: String(rowId),
                            remove: leafChecked,
                          })}
                          description={
                            reason ??
                            checkLabel({
                              part: "description",
                              checked: Number(leafChecked),
                              total: 1,
                              remove: leafChecked,
                            })
                          }
                          checked={Number(leafChecked)}
                          total={
                            checkView?.reasons?.has(rowId as TRowId) ? 0 : 1
                          }
                          disabled={checks.busy}
                          toggle={(shift) =>
                            checkStore.leaf(rowId as TRowId, shift)
                          }
                        />
                      )
                    ) : isRowSelectCell ? (
                      // Two write paths, one for each gesture: the plain
                      // toggle in `onCheckedChange`, the shift range in
                      // `onClick`. Both write the engine's `rows` slice and
                      // nothing else — neither `toggleIndexedRowSelection`
                      // nor `selectIndexedRowRange` touches `ranges` or
                      // `anchor`, which is the whole of what
                      // `PretableSelectionFor` (and therefore
                      // `onSelectionChange`) can carry. So neither path emits
                      // `onSelectionChange`: the only value it could pass is
                      // the one the consumer already holds, and reporting an
                      // unchanged selection as a change is worse than
                      // silence. `onRowSelectionChange` is the channel for
                      // this gesture; it fires from the `selectedRowIds`
                      // effect instead.
                      <Checkbox
                        site="row-select"
                        disabled={commandsBlocked}
                        checked={
                          rowCheckState === "true"
                            ? true
                            : rowCheckState === "mixed"
                              ? "mixed"
                              : false
                        }
                        aria-label="Select row"
                        data-pretable-row-select="true"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (
                            commandsAllowed.current() &&
                            event.shiftKey &&
                            lastCheckedRowAnchorRef.current !== null
                          ) {
                            const anchorId = lastCheckedRowAnchorRef.current;
                            indexedGrid.selectRowRange(anchorId, rowId);
                            lastCheckedRowAnchorRef.current = rowId;
                            // The range IS the write. `preventDefault` vetoes
                            // the kit's plain toggle, which would otherwise
                            // land on top of it and unselect the row just
                            // clicked.
                            event.preventDefault();
                          }
                        }}
                        onCheckedChange={() => {
                          if (!commandsAllowed.current()) return;
                          grid.toggleRowSelection(rowId);
                          lastCheckedRowAnchorRef.current = rowId;
                        }}
                        // Out of the sequential tab order, matching
                        // BooleanCellControl and the roving-tabindex pattern:
                        // controls inside a cell are reached by navigating to
                        // the cell, not by Tab. Left tabbable, one of these
                        // sits in every rendered row, so Tab out of a body cell
                        // had to walk the whole virtualization window's worth
                        // of checkboxes before it could leave the grid — and in
                        // WebKit, where a bare <button> is not in the tab order
                        // at all, it was never reachable anyway. The keyboard
                        // route to this control is Space on the focused row
                        // (see `handleSurfaceKeyDown`), which works in both
                        // engines.
                        tabIndex={-1}
                      />
                    ) : column.id === GROUP_COLUMN_ID && previewText ? (
                      <span
                        dir="auto"
                        aria-hidden="true"
                        data-pretable-leaf-preview=""
                      >
                        {previewText}
                      </span>
                    ) : draft ? (
                      formatWithNative(
                        draft.value,
                        valueFormatters.dates.get(column.id),
                        valueFormatters.numbers.get(column.id),
                        formatCellValue,
                      )
                    ) : match?.spans ? (
                      <FindText text={formattedValue} spans={match.spans} />
                    ) : sourceLabel && !column.render && !renderBodyCell ? (
                      <span data-pretable-source-text="">{formattedValue}</span>
                    ) : (
                      <MemoizedCellContent
                        rowId={rowId}
                        columnId={column.id}
                        value={value}
                        formattedValue={formattedValue}
                        isFocused={cellIsFocused}
                        isSelected={cellIsSelected}
                        pinned={plannedCol.pinned ?? null}
                        renderRef={
                          (column.render as
                            | ((
                                input: PretableCellRenderInput<PretableRow>,
                              ) => ReactNode)
                            | undefined) ?? null
                        }
                        fallbackRenderRef={
                          (renderBodyCell as
                            | ((
                                input: PretableCellRenderInput<PretableRow>,
                              ) => ReactNode)
                            | undefined) ?? null
                        }
                        cellRenderInput={
                          bodyInput as unknown as PretableCellRenderInput<PretableRow>
                        }
                      />
                    )}
                    {reason && reasonId && column.id === reasonColumn?.id && (
                      <CheckReason id={reasonId} reason={reason} />
                    )}
                    {cellIsFocused && fill.handle}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {reorderDrag ? (
        <>
          {/* The ghost is `position: fixed` at cursor (viewport) coordinates.
              The scroll viewport's `contain: content` would make it the
              containing block AND clip the ghost, so it must be portaled to
              document.body. The drop indicator below is `position: absolute`
              in content coordinates and must stay inside the viewport. */}
          <OverlayPortal>
            <div
              data-pretable-reorder-ghost=""
              style={{
                left: reorderDrag.cursorX + 8,
                top: reorderDrag.cursorY + 8,
                width: reorderDrag.ghostWidth,
                height: reorderDrag.ghostHeight,
                display: "flex",
                alignItems: "center",
                paddingLeft: 12,
              }}
            >
              {reorderDrag.ghostHeader}
            </div>
          </OverlayPortal>
          {/* Over the panel the drop would group, not reorder, so the column
              insertion line would be promising something that will not happen.
              The panel shows its own gap indicator instead. */}
          {reorderDrag.groupInsertIndex === null ? (
            <div
              data-pretable-reorder-drop-indicator=""
              style={{
                [logical ? "insetInlineStart" : "left"]:
                  reorderDrag.indicatorLeft,
                height: reorderDrag.ghostHeight + bodyViewportHeight,
              }}
            />
          ) : null}
        </>
      ) : null}
      {filterOpenState
        ? (() => {
            const col = effectiveColumns.find(
              (c) => c.id === filterOpenState.columnId,
            );
            if (!col) return null;
            const options = resolveColumnOptions(col, () => [], processing);
            return (
              <FilterMenu
                anchor={filterOpenState.anchor}
                key={filterOpenState.columnId}
                columnId={filterOpenState.columnId}
                label={col.header ?? filterOpenState.columnId}
                type={col.type ?? "text"}
                allowedOperators={col.filterOperators}
                options={options}
                initialFilter={topLevelColumnFilter(
                  snapshot.filters,
                  filterOpenState.columnId,
                )}
                {...(col.type === "enum" && col.options === undefined
                  ? { loadDistinctValues }
                  : {})}
                style={popoverStyle(filterOpenState.rect)}
                onChange={(id, filter) => {
                  grid.setColumnFilter(id, filter);
                }}
                onClose={closePopover}
              />
            );
          })()
        : null}
      {menuOpenState
        ? (() => {
            const col = effectiveColumns.find(
              (c) => c.id === menuOpenState.columnId,
            );
            if (!col) return null;
            return (
              <ColumnMenu
                key={menuOpenState.columnId}
                anchor={menuOpenState.anchor}
                columnId={menuOpenState.columnId}
                grouped={snapshot.rowGroups.includes(menuOpenState.columnId)}
                label={col.header ?? menuOpenState.columnId}
                style={menuPopoverStyle(menuOpenState.rect)}
                onClose={closePopover}
                onSelect={selectColumnMenuAction}
              />
            );
          })()
        : null}
    </div>
  );

  const bodyState =
    bodyStateKind === null || dataState === undefined ? null : (
      <div
        data-pretable-body-state={bodyStateKind}
        style={
          bodyStateKind === "error-strip"
            ? undefined
            : getBodyStateOverlayStyle(headerHeight)
        }
      >
        {renderBodyState?.({
          kind: bodyStateKind,
          phase: dataState.phase,
          loadedRowCount: rowModelSnapshot.sourceRowCount,
        }) ??
          (bodyStateKind === "loading"
            ? effectiveMessages.loadingStateMessage()
            : bodyStateKind === "empty"
              ? effectiveMessages.emptyStateMessage()
              : effectiveMessages.dataErrorAnnouncement({
                  message:
                    dataState.phase === "error" ? dataState.message : undefined,
                }))}
      </div>
    );

  const viewportWithDataState = !dataStateWrapperEnabled ? (
    scrollViewport
  ) : (
    <div
      data-pretable-data-state-wrapper=""
      data-pretable-data-phase={dataState?.phase}
      style={getDataStateWrapperStyle()}
    >
      {bodyStateKind === "error-strip" ? bodyState : null}
      {scrollViewport}
      {bodyStateKind !== "error-strip" ? bodyState : null}
    </div>
  );

  // Without the group panel or summaries the stack IS the scroll viewport — no
  // wrapper, so a consumer's DOM, CSS selectors and layout are untouched by
  // SP3 existing.
  //
  // With it, the viewport keeps every attribute it had and gains a parent. The
  // panel cannot live inside the viewport: that element carries
  // `role="grid"`/`"treegrid"` (whose children must be rows and rowgroups, so a
  // listbox of chips there is invalid ARIA) and `minWidth: totalWidth` on its
  // content, which would scroll the panel sideways with the data.
  const statisticsStrip = showStatistics ? (
    <SelectionStatisticsStrip
      savedLabel={batch.active ? batch.label("saved") : undefined}
      request={{
        model: indexed.rowModel,
        grid: indexedGrid,
        snapshot: rowModelSnapshot,
        ranges: paintRanges,
        controlled: !!controlledSelection,
        schema: authoritativeColumns,
        columns: columnsInVisualOrder,
        grant: selectionStatistics,
        phase: resultPhase,
      }}
      viewportRef={viewportRef}
      numberFormats={valueFormatters.numbers}
      locale={locale}
      messages={effectiveMessages}
      onHeightChange={setStatisticsHeight}
    />
  ) : null;
  const checkControls = checkView && checkStore && (
    <CheckControls
      checks={checks}
      failed={checkView.failed}
      availability={availability}
      retry={checkStore.retry}
      label={checkLabel}
      header={rowSelectionColumn?.headerCheckbox !== false}
      clear={checkStore.clear}
      all={() => checkStore.matching()}
      cancel={checkStore.cancel}
      progress={checkView.progress}
      message={checkView.message}
      speech={checkView.speech}
      onHeightChange={setChecksHeight}
    />
  );
  const bare = !groupPanelEnabled && summaryCount === 0;
  const verticalStack = bare ? (
    viewportWithDataState
  ) : (
    <div
      data-pretable-group-panel-wrapper={groupPanelEnabled ? "" : undefined}
      data-pretable-summary-wrapper={summaryCount > 0 ? "" : undefined}
      data-pretable-find-wrapper={showDock ? "" : undefined}
      data-pretable-statistics-wrapper={showStatistics ? "" : undefined}
      style={getGroupPanelWrapperStyle(viewportHeight)}
    >
      {groupPanelEnabled ? (
        <GroupPanel
          containerRef={groupPanelRef}
          // Only a header drag reports in from out here; the panel's own chip
          // drag tracks its insertion index internally.
          dropIndicatorIndex={reorderDrag?.groupInsertIndex ?? null}
          emptyMessage={groupPanel?.emptyMessage}
          focusManagedExternally
          height={groupPanelHeight}
          labelForColumn={labelForColumn}
          onChange={applyRowGroups}
          rowGroups={snapshot.rowGroups}
        />
      ) : null}
      {findBar}
      {viewportWithDataState}
      {summaryCount > 0 && summaries ? (
        <SummaryRows
          savedLabel={batch.active ? batch.label("saved") : undefined}
          logical={logical}
          summaries={suppressResults || range.pending ? {} : resolvedSummaries}
          descriptors={summaries}
          columnCount={drawnColumns.length}
          columns={renderSnapshot.columns}
          columnsById={columnsById}
          aggregateIds={summaryAggregateIds}
          viewportRef={viewportRef}
          viewportWidth={viewportWidth}
          totalWidth={renderSnapshot.totalWidth}
          rowHeight={rowHeightFloor}
          liveWidth={dragLiveWidth}
          valueFormatters={valueFormatters}
          messages={effectiveMessages}
          loadedOnly={summaryLoadedOnly}
          onHeightChange={onSummaryHeightChange}
        />
      ) : null}
      {checkControls}
      {statisticsStrip}
    </div>
  );

  // `sections: []` means "no sections" — rail hidden, pane closed, the panel
  // effectively off (spec: equivalent to `toolPanel={false}`, reachable from a
  // dynamic roster without switching prop shapes). An empty rail — a bare
  // vertical strip with no tabs — serves nobody.
  // The components provider wraps everything the surface returns, on both
  // paths. It sits outside every popover's React parent, and context crosses
  // a portal — so the filter dialog and the column menus, which
  // `OverlayPortal` mounts into document.body, read the same resolved map as
  // the inline chrome.
  const ExcelReview = excelExport?.ɵReview;
  const review = ExcelReview && (
    <ExcelReview
      surface={
        {
          slot: excelSlot,
          viewport: viewportRef,
          model: indexed.rowModel,
          grid: indexedGrid,
          faults: readLocalRejectedWrites(indexed.rowModel),
          history,
          columns: authoritativeColumns,
          paths: groupHeaders.tree.paths,
          summaries,
          locale,
          mode: model === undefined ? "rows" : "model",
          aggregateFilteredRows: modelAggregateFilteredRows,
          quickFilter: quick.presentation,
          complete:
            !remote &&
            !indexed.rejectedWrites.rows &&
            !indexed.rejectedWrites.derivations &&
            !indexed.rejectedWrites.query,
          busy:
            !!(dataState && dataState.phase !== "idle") ||
            commandsBlocked ||
            !!pivotView.pivot.pending,
          view: pivotView.visible ? "pivot" : "table",
          report: pivotView.pivot.report,
          authority: pivotView.pivot.authority,
          readPivot: pivotView.pivot.getSnapshot,
          pivotScope: pivot?.scope,
          pivotMessages: pivot?.messages,
          savedLabel: batch.active ? batch.label("savedOnly") : undefined,
          dirty: pivotView.visible && pivotView.pivot.dirty,
          modal: pivotView.drawer,
        } satisfies ExcelSurface<TRow>
      }
    />
  );
  const pivotDisabled = batch.active
    ? batch.label("finish")
    : !pivotView.visible && (quick.active || commandsBlocked)
      ? effectiveMessages.quickFilterLabel({
          part: "pivot-disabled",
          table: ariaLabel,
        })
      : undefined;
  const controls =
    !pivotView.visible && historyActions && historySnapshot ? (
      <HistoryControls
        rangeAction={
          showRange ? (
            <>
              <RangeEditAction state={range} />
              {fill.feedback}
            </>
          ) : undefined
        }
        rangeRefusal={batch.active || range.refused}
        snapshot={
          batch.active || commandsBlocked
            ? { ...historySnapshot, canUndo: false, canRedo: false }
            : historySnapshot
        }
        actions={historyActions}
        messages={effectiveMessages}
      />
    ) : null;
  const tableArea = (
    <>
      {bare && findBar}
      {pivotView.area(
        verticalStack,
        history ? liveRegion : null,
        pivotDisabled,
      )}
      {bare && checkControls}
      {bare && statisticsStrip}
    </>
  );
  const table = batchController ? (
    <BatchLayout
      batch={batch}
      formatters={valueFormatters}
      columnName={labelForColumn}
      enabled={canStartBatch}
    >
      {tableArea}
    </BatchLayout>
  ) : (
    tableArea
  );
  if (
    !toolPanelEnabled ||
    (toolPanelSections.length === 0 &&
      !toolPanelConfig?.sections?.includes("pivot"))
  ) {
    return (
      <PretableComponentsProvider value={resolvedComponents}>
        {controls}
        {review}
        {table}
      </PretableComponentsProvider>
    );
  }

  // The tool panel row: [vertical stack][pane?][rail], all inside one wrapper
  // that carries the card chrome (grid.css moves the border/radius/shadow up
  // from the viewport under `[data-pretable-tool-layout]`) so the docked rail
  // sits inside the card rather than hanging off it. The pane and rail arrive
  // as fragment siblings from the shell — the surface owns this row's layout.
  // Opening the pane narrows the grid area; the viewport's ResizeObserver
  // (which re-derives `viewportWidth` from `clientWidth`) reflows the columns
  // and the right-pinned insets, exactly as it does for a container resize.
  return (
    <PretableComponentsProvider value={resolvedComponents}>
      {controls}
      {review}
      <div
        data-pretable-tool-layout=""
        {...batchInteractions(batchController, true)}
        ref={observeToolLayout}
        style={getToolPanelLayoutStyle()}
      >
        <div
          data-pretable-tool-grid-area=""
          style={
            (showStatistics || showDock || checkView) && bare && !pivot
              ? {
                  ...getToolPanelGridAreaStyle(),
                  maxHeight: viewportHeight,
                  overflowY: "auto",
                }
              : getToolPanelGridAreaStyle()
          }
        >
          {table}
        </div>
        {toolPanelSections.length > 0 && (
          <ToolPanel
            railLabel={effectiveMessages.toolPanelLabel()}
            resizeLabel={effectiveMessages.toolPanelResizeLabel()}
            sections={toolPanelSections}
            activeSection={pivotView.overlay ? null : activeToolSection}
            onActiveSectionChange={pivotView.selectSection}
            paneWidthPx={appliedPaneWidth}
            paneBounds={paneBounds}
            // Every write path clamps then reports — the shell hands over raw
            // gesture output, and this is the one place the bounds are applied
            // so the controlled and uncontrolled forms cannot drift.
            onPaneWidthChange={(next) => {
              const clamped =
                next === null ? null : clampPaneWidth(next, paneBounds);
              if (controlledPaneWidth === undefined) {
                setUncontrolledPaneWidth(clamped);
              }
              toolPanelConfig?.onPaneWidthChange?.(clamped);
            }}
            // Reset (double-click / Enter on the handle): back to
            // `defaultPaneWidthPx` when the consumer gave one, else to `null` —
            // the untouched state, which clears the inline style and restores the
            // stylesheet width (spec A5).
            onPaneWidthReset={() => {
              const fallback = toolPanelConfig?.defaultPaneWidthPx;
              const next =
                fallback === undefined
                  ? null
                  : clampPaneWidth(fallback, paneBounds);
              if (controlledPaneWidth === undefined) {
                setUncontrolledPaneWidth(next);
              }
              toolPanelConfig?.onPaneWidthChange?.(next);
            }}
          />
        )}
      </div>
    </PretableComponentsProvider>
  );
}

/**
 * Whether the surface may move DOM focus away from `active`.
 *
 * Two things count as ours:
 *
 * - **Nothing is focused.** `null` and `<body>` both mean the document has no
 *   focus owner. This is not an edge case — it is the *normal* state at the
 *   moment a distant focus move completes, because scrolling to the target
 *   unmounts the cell that had focus and the browser drops focus to `<body>`
 *   when a focused element is removed. Refusing it would break exactly the
 *   case this exists for. It is safe because a move is only ever pending
 *   immediately after the engine's focus address changed; a user who parked
 *   focus on `<body>` by clicking the page background is never disturbed,
 *   since there is no pending move to apply.
 * - **Focus is already inside the scroll viewport**, i.e. on the viewport
 *   itself, on a cell, or on a control *inside* a cell.
 *
 * That last clause is load-bearing and used to be missing. The test was
 * `active.hasAttribute("data-pretable-cell")` — the element itself had to be
 * the cell — but the row-select checkbox is a `<button role="checkbox">`
 * nested inside its cell, and in Chromium clicking it leaves it holding DOM
 * focus. Every subsequent arrow key then moved the engine's focus address (and
 * with it the roving `tabIndex={0}` and `data-pretable-focused="true"`) while
 * `document.activeElement` stayed pinned to that button: the visible ring and
 * the real focus marched apart, and because the follow effect is "one attempt
 * per address, applied or not", it never retried. Measured before this changed:
 * three ArrowDowns moved the ring r1 → r2 → r3 with `activeElement` still on
 * r1's checkbox. `closest()` covers the whole in-cell subtree, so any control a
 * cell renders — today's checkbox, tomorrow's link — is followed.
 *
 * Containment in the viewport is now checked explicitly rather than implied.
 * `closest()` would otherwise happily match a cell in a *different* grid on the
 * page, which the old identity test could not do.
 *
 * Everything else is someone else's: a filter popover or a typed-editor
 * overlay (both portaled to `document.body` by `OverlayPortal`, so they are
 * deliberately *not* inside the viewport subtree), a header sort/filter button
 * (inside the viewport, but not inside any cell), or any part of the host page
 * that has nothing to do with the grid.
 *
 * Note the cell editor's input is NOT covered here — it lives inside the cell,
 * so it is inside the viewport. The `snapshot.editing` bail-out guards it.
 */
function isFocusOursToMove(
  viewport: HTMLElement | null,
  active: Element | null,
): boolean {
  if (active === null || active === document.body) {
    return true;
  }

  if (viewport === null) return false;
  if (active === viewport) return true;

  return (
    viewport.contains(active) &&
    // A column header is a cell of the grid's focus model, so focus sitting on
    // one is ours to move — that is what lets ArrowDown off the header put real
    // DOM focus back on a data cell. Before the header joined the model this
    // was correctly excluded: a header <button> was then page chrome that
    // happened to live inside the viewport for layout, and taking focus from it
    // would have been theft.
    (active.closest("[data-pretable-cell]") !== null ||
      active.closest("[data-pretable-header-cell]") !== null)
  );
}

function replaceSelectionWithFullRow<TRow extends PretableRow>(
  grid: SurfaceFacade<TRow>,
  rowId: string,
  columns: PretableColumn<TRow>[],
): void {
  const firstColumn = columns[0];
  const lastColumn = columns[columns.length - 1];

  if (!firstColumn || !lastColumn) {
    grid.setSelection({ ranges: [], anchor: null });
    return;
  }

  grid.setSelection({
    ranges: [
      {
        startRowId: rowId,
        endRowId: rowId,
        startColumnId: firstColumn.id,
        endColumnId: lastColumn.id,
      },
    ],
    anchor: { rowId, columnId: firstColumn.id },
  });
}

interface HandleCellClickArgs<TRow extends PretableRow> {
  cmd: boolean;
  columnId: string;
  columns: PretableColumn<TRow>[];
  grid: SurfaceFacade<TRow>;
  onFocusChange?: (
    ref: PretableIndexedFocusRef<PretableRowId> | null,
    columnId: string | null,
  ) => void;
  onSelectedRowIdChange?: (rowId: string | null) => void;
  onSelectionChange?: (next: PretableSelectionState) => void;
  rowId: string;
  rowRef: PretableIndexedFocusRef<PretableRowId>;
  shift: boolean;
}

function handleCellClick<TRow extends PretableRow>(
  args: HandleCellClickArgs<TRow>,
): void {
  const {
    cmd,
    columnId,
    columns,
    grid,
    onFocusChange,
    onSelectedRowIdChange,
    onSelectionChange,
    rowId,
    rowRef,
    shift,
  } = args;

  const before = grid.getSnapshot();
  const addr: PretableCellAddress = { rowId, columnId };

  if (shift && !cmd && before.selection.anchor) {
    grid.extendRangeFromAnchor(addr);
    setSurfaceFocusRef(grid, rowRef, columnId);
  } else if (cmd) {
    grid.addRange({
      startRowId: rowId,
      endRowId: rowId,
      startColumnId: columnId,
      endColumnId: columnId,
    });
    setSurfaceFocusRef(grid, rowRef, columnId);
  } else {
    // Plain click (or shift+click with no anchor — falls back to plain click).
    setSurfaceFocusRef(grid, rowRef, columnId);
    grid.setSelection({
      ranges: [
        {
          startRowId: rowId,
          endRowId: rowId,
          startColumnId: columnId,
          endColumnId: columnId,
        },
      ],
      anchor: addr,
    });
  }

  const after = grid.getSnapshot();

  const beforeFocus = before.focus as PretableFocusState & {
    readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
  };
  const afterFocus = after.focus as PretableFocusState & {
    readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
  };
  if (
    !nullableVisibleRowRefsEqual(beforeFocus.ref, afterFocus.ref) ||
    beforeFocus.columnId !== afterFocus.columnId
  ) {
    onFocusChange?.(afterFocus.ref, afterFocus.columnId);
  }

  const selectionChanged =
    JSON.stringify(before.selection) !== JSON.stringify(after.selection);

  if (selectionChanged) {
    onSelectionChange?.(after.selection);

    // `columns` has already dropped the checkbox; the group column is dropped
    // here for the same reason. A "full row" is every column the user can put a
    // value in — the group column renders a twisty, never a value — so counting
    // it means a range over every real column stops reading as a full row the
    // moment grouping turns on, and `onSelectedRowIdChange` goes silent.
    const dataColumns = columns.filter((c) => !isSyntheticColumnId(c.id));
    const beforeFullRow = singleFullRowSelection(before.selection, dataColumns);
    const afterFullRow = singleFullRowSelection(after.selection, dataColumns);

    if (beforeFullRow !== afterFullRow) {
      onSelectedRowIdChange?.(afterFullRow);
    }
  }
}

function singleFullRowSelection<TRow extends PretableRow>(
  selection: PretableSelectionState,
  columns: PretableColumn<TRow>[],
): string | null {
  if (selection.ranges.length !== 1 || columns.length === 0) {
    return null;
  }
  const range = selection.ranges[0];
  if (!range) return null;
  if (range.startRowId !== range.endRowId) return null;

  const firstColumn = columns[0];
  const lastColumn = columns[columns.length - 1];
  if (!firstColumn || !lastColumn) return null;

  const startMatchesFirst = range.startColumnId === firstColumn.id;
  const endMatchesLast = range.endColumnId === lastColumn.id;
  const startMatchesLast = range.startColumnId === lastColumn.id;
  const endMatchesFirst = range.endColumnId === firstColumn.id;

  const coversAllColumns =
    (startMatchesFirst && endMatchesLast) ||
    (startMatchesLast && endMatchesFirst);

  return coversAllColumns ? range.startRowId : null;
}

/**
 * Where a clipboard block should land: the top-left of the active selection,
 * or the focused cell when nothing is selected.
 *
 * Multi-range selections are not replayed (Excel refuses multi-area paste and
 * ag-grid's replay is documented as lossy) — the range holding the focused
 * cell wins, falling back to the first range. Row-select bounds resolve to the
 * full data-column span, which is how a full-row selection encodes itself.
 * Returns null when there is nothing to anchor on.
 */
function resolvePasteAnchor<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns,
>(
  ranges: readonly {
    readonly start: { readonly rowId: TRowId; readonly columnId: string };
    readonly end: { readonly rowId: TRowId; readonly columnId: string };
  }[],
  focus: {
    readonly ref: PretableIndexedFocusRef<TRowId> | null;
    readonly columnId: string | null;
  },
  rowModelSnapshot: PretableRowModelSnapshot<TRow, TRowId, TColumns>,
  /** Columns in DRAWN order — paste geometry counts across them. */
  columns: readonly PretableColumn<TRow>[],
): {
  anchor: {
    readonly ref: PretableVisibleRowRef<TRowId>;
    readonly columnId: string;
  };
  selectionSize: { rows: number; columns: number };
} | null {
  // The same column space `mapPasteToTargets` tiles across: real data columns
  // only. Counting a synthetic column here would make `selectionSize.columns`
  // one wider than the space the block lands in, so a full-row selection would
  // report a phantom clipped column.
  const dataColumns = columns.filter((c) => !isSyntheticColumnId(c.id));
  if (dataColumns.length === 0 || rowModelSnapshot.visibleRowCount === 0) {
    return null;
  }

  if (ranges.length === 0) {
    // A HEADER cursor is not a paste target — there is no cell under it to
    // write into, and the block would have to land *somewhere*. `null` is this
    // function's existing "nothing to anchor on" answer and the caller already
    // treats it as "not ours to handle", so Cmd+V on the header is inert
    // rather than pasting into row 0 behind the user's back.
    return focus.ref !== null &&
      focus.ref.kind !== "header" &&
      focus.columnId !== null
      ? {
          anchor: { ref: focus.ref, columnId: focus.columnId },
          selectionSize: { rows: 1, columns: 1 },
        }
      : null;
  }

  const colOrder = new Map<string, number>();
  for (let i = 0; i < dataColumns.length; i += 1) {
    colOrder.set(dataColumns[i]!.id, i);
  }

  const resolve = (
    range: (typeof ranges)[number],
  ): {
    rowLo: number;
    rowHi: number;
    colLo: number;
    colHi: number;
  } | null => {
    const r1 = rowModelSnapshot.indexOf({
      kind: "data",
      rowId: range.start.rowId,
    });
    const r2 = rowModelSnapshot.indexOf({
      kind: "data",
      rowId: range.end.rowId,
    });
    if (r1 < 0 || r2 < 0) return null;
    // The row-select column MEANS the whole row, so a range bounded on it
    // expands to the full data-column span. The derived group column does not
    // mean that — it is one drawn column that simply holds no data — so a bound
    // on it resolves to the first data column, exactly as `mapPasteToTargets`
    // re-anchors it. Expanding it to the whole row instead would turn a click
    // on a group cell plus Cmd+V into a value tiled across every column.
    const startSelect = range.start.columnId === ROW_SELECT_COLUMN_ID;
    const endSelect = range.end.columnId === ROW_SELECT_COLUMN_ID;
    const resolveBound = (columnId: string): number | undefined =>
      isSyntheticColumnId(columnId) ? 0 : colOrder.get(columnId);
    let colLo: number;
    let colHi: number;
    if (startSelect && endSelect) {
      colLo = 0;
      colHi = dataColumns.length - 1;
    } else if (startSelect || endSelect) {
      const other = resolveBound(
        startSelect ? range.end.columnId : range.start.columnId,
      );
      if (other === undefined) return null;
      colLo = 0;
      colHi = other;
    } else {
      const c1 = resolveBound(range.start.columnId);
      const c2 = resolveBound(range.end.columnId);
      if (c1 === undefined || c2 === undefined) return null;
      colLo = Math.min(c1, c2);
      colHi = Math.max(c1, c2);
    }
    return { rowLo: Math.min(r1, r2), rowHi: Math.max(r1, r2), colLo, colHi };
  };

  // Which of several ranges the paste anchors in — "the one holding the
  // focused cell" — falls back to the first range when focus is not in any of
  // them. A HEADER cursor is in none of them by construction, so `undefined`
  // is the honest answer and the fallback is the correct behaviour: paste
  // still lands in the existing selection rather than being dropped.
  const focusRow =
    focus.ref === null || focus.ref.kind === "header"
      ? undefined
      : rowModelSnapshot.indexOf(focus.ref);
  const focusCol =
    focus.columnId === null ? undefined : colOrder.get(focus.columnId);

  let chosen: ReturnType<typeof resolve> = null;
  for (const range of ranges) {
    const box = resolve(range);
    if (!box) continue;
    if (!chosen) chosen = box;
    if (
      focusRow !== undefined &&
      focusCol !== undefined &&
      focusRow >= box.rowLo &&
      focusRow <= box.rowHi &&
      focusCol >= box.colLo &&
      focusCol <= box.colHi
    ) {
      chosen = box;
      break;
    }
  }
  if (!chosen) return null;

  // Measure the selection in data rows: group rows are not paste targets, so a
  // selection spanning one covers fewer writable rows than its span suggests,
  // and `mapPasteToTargets` decides tiling against that count. A selection that
  // covers only group rows has nothing to paste into.
  // Both range endpoints are data rows. Data-only ranks exclude intervening
  // group headers without materializing a possibly million-row selection.
  const anchorRow = rowModelSnapshot.rowAt(chosen.rowLo);
  const lastRow = rowModelSnapshot.rowAt(chosen.rowHi);
  if (anchorRow?.kind !== "data" || lastRow?.kind !== "data") return null;
  const selectionRows =
    rowModelSnapshot.dataIndexOf({ kind: "data", rowId: lastRow.rowId }) -
    rowModelSnapshot.dataIndexOf({ kind: "data", rowId: anchorRow.rowId }) +
    1;

  return {
    anchor: {
      ref: { kind: "data", rowId: anchorRow.rowId },
      columnId: dataColumns[chosen.colLo]!.id,
    },
    selectionSize: {
      rows: selectionRows,
      columns: chosen.colHi - chosen.colLo + 1,
    },
  };
}

function getRowMeasurementKey(rowNode: HTMLDivElement, rowHeightFloor: number) {
  const rowParts = [
    // Not part of the row's markup, and that is exactly why it belongs here.
    // A density switch changes the floor without changing a single attribute
    // this key otherwise reads, so leaving it out pins every already-measured
    // row at its old height and lets only newly rendered rows adopt the new
    // density — a grid split between two densities down its scroll position.
    String(rowHeightFloor),
    rowNode.getAttribute("class") ?? "",
    normalizeStyleSignature(rowNode.getAttribute("style") ?? ""),
    rowNode.getAttribute("aria-selected") ?? "",
    rowNode.getAttribute("data-pretable-focused") ?? "",
    rowNode.getAttribute("data-pretable-selected") ?? "",
  ];

  const cellParts = [
    ...rowNode.querySelectorAll<HTMLElement>("[data-pretable-cell]"),
  ].map((cell) =>
    [
      cell.getAttribute("data-pretable-column-id") ?? "",
      cell.getAttribute("class") ?? "",
      cell.getAttribute("style") ?? "",
      cell.getAttribute("data-pretable-wrap") ?? "",
      cell.getAttribute("data-pretable-focused") ?? "",
      cell.getAttribute("data-pretable-selected") ?? "",
      cell.textContent ?? "",
    ].join(":"),
  );

  return [...rowParts, ...cellParts].join("|");
}

function normalizeStyleSignature(styleValue: string) {
  return styleValue
    .split(";")
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .filter((declaration) => !/^top\s*:/i.test(declaration))
    .join(";");
}

/**
 * One range bound resolved to a DATA-column ordinal, or `undefined` when it
 * names no column at all.
 *
 * The derived group column is not in `dataOrder`, and a bound landing on it
 * means "the start of the visible row" — dragging across the tree cell selects
 * the row's first data column. That is `resolveRangeBounds`' rule verbatim, and
 * the two must agree: one decides what the clipboard receives, the other
 * decides what the user is told they copied.
 */
function boundToDataColumn(
  columnId: string,
  dataOrder: ReadonlyMap<string, number>,
): number | undefined {
  if (isSyntheticColumnId(columnId)) return 0;
  return dataOrder.get(columnId);
}

function computeSelectionExtent<
  TRow extends PretableRow,
  TRowId extends PretableRowId,
  TColumns,
>(
  ranges: readonly {
    readonly start: { readonly rowId: TRowId; readonly columnId: string };
    readonly end: { readonly rowId: TRowId; readonly columnId: string };
    readonly datasetRowSpan?: PretableIndexedDatasetRowSpan;
  }[],
  rowModelSnapshot: PretableRowModelSnapshot<TRow, TRowId, TColumns>,
  /**
   * Columns in DRAWN order. A range's bounds are column ids with everything
   * between them implied, so the span — and therefore the count announced —
   * only means what the user sees if this is the order on screen.
   */
  columns: readonly PretableColumn<TRow>[],
  /**
   * The honesty-gated loaded window, when there is one. Rows are counted over
   * dataset spans through it, so an announced extent keeps naming every row
   * the user selected once some of them are evicted. `null` restricts the
   * count to what the snapshot can resolve — byte-for-byte the pre-eviction
   * arithmetic, which is what local mode and grouping still get.
   */
  loadedWindow: PretableIndexedSelectionWindow | null,
): { rowCount: number; columnCount: number; isAll: boolean } {
  // The extent is announced as "N rows × M columns", so it counts data cells:
  // group headers carry none, and leaving them in would both inflate `rowCount`
  // and make `isAll` unreachable after a select-all.
  //
  // Rows come from `getIndexedCellSelectionSummary` — the same span union the
  // engine answers `getCellSelectionSummary()` with — so the count a screen
  // reader hears and the count a consumer reads can never diverge. Columns are
  // derived here instead of being folded into that summary: they are ordinals
  // on the drawn order, window-independent, and cheap.
  //
  // BOTH synthetics are excluded, on `isSyntheticColumnId` — the same predicate
  // `serializeRanges`, `serializeCsv` and `mapPasteToTargets` filter on. This
  // number is announced as a statement ABOUT the clipboard or the file, so a
  // count that includes the derived group column describes a block one column
  // wider than the one that was actually written. Ungrouped the two predicates
  // are the same test, which is why filtering only the checkbox looked right
  // for as long as nothing was grouped.
  const dataColumns = columns.filter((c) => !isSyntheticColumnId(c.id));

  const dataRowCount = rowModelSnapshot.visibleDataRowCount;
  if (ranges.length === 0 || dataRowCount === 0 || dataColumns.length === 0) {
    return { rowCount: 0, columnCount: 0, isAll: false };
  }

  // Ordinals over the DATA columns, so a span resolved through this map is the
  // span the serializers tile. Data ordinals stay monotonic in drawn order, so
  // the two agree wherever both bounds are real columns.
  const dataOrder = new Map<string, number>();
  for (let i = 0; i < dataColumns.length; i += 1) {
    const c = dataColumns[i];
    if (c) dataOrder.set(c.id, i);
  }

  // Ranges that cover at least one data column. A range covering only the
  // synthetic checkbox column selects no data cells, so it must not
  // contribute rows either — which is why the row count is taken over this
  // list rather than over `ranges`.
  const countableRanges: (typeof ranges)[number][] = [];
  const coveredCols = new Set<string>();

  for (const range of ranges) {
    // Resolve column span. The synthetic row-select column expands to "all
    // data columns" when it appears as a range bound (this is how full-row
    // selections encode themselves).
    const startSynth = range.start.columnId === ROW_SELECT_COLUMN_ID;
    const endSynth = range.end.columnId === ROW_SELECT_COLUMN_ID;
    let colsForRange: PretableColumn<TRow>[];

    if (startSynth && endSynth) {
      // Range spans only the synthetic column — no data cells covered.
      continue;
    }

    if (startSynth || endSynth) {
      colsForRange = dataColumns.slice();
    } else {
      // Ordinals in DATA space, not drawn space, and a group-column bound
      // collapses to data column 0 — byte-for-byte `resolveRangeBounds`, which
      // is what decides the block the clipboard actually receives. Resolving
      // against drawn ordinals instead would count the group column as a
      // covered column whenever a range spanned it.
      const c1 = boundToDataColumn(range.start.columnId, dataOrder);
      const c2 = boundToDataColumn(range.end.columnId, dataOrder);
      if (c1 === undefined || c2 === undefined) continue;
      colsForRange = dataColumns.slice(Math.min(c1, c2), Math.max(c1, c2) + 1);
    }

    if (colsForRange.length === 0) continue;

    countableRanges.push(range);
    for (const col of colsForRange) {
      coveredCols.add(col.id);
    }
  }

  const rowCount = cellSelectionRowCount(
    countableRanges,
    rowModelSnapshot,
    loadedWindow,
  );
  const columnCount = coveredCols.size;
  const isAll = rowCount === dataRowCount && columnCount === dataColumns.length;

  return { rowCount, columnCount, isAll };
}

const ARROW_DIRECTIONS: Record<string, PretableFocusDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

function rowRefOf<TRowId extends PretableRowId>(
  row:
    | { readonly kind: "data"; readonly rowId: TRowId }
    | {
        readonly kind: "group";
        readonly groupId: Extract<
          PretableVisibleRowRef<TRowId>,
          { readonly kind: "group" }
        >["groupId"];
      },
): PretableVisibleRowRef<TRowId> {
  return row.kind === "data"
    ? { kind: "data", rowId: row.rowId }
    : { kind: "group", groupId: row.groupId };
}

/**
 * The focus-follow effect's address key. Length-prefixed so no two refs can
 * collide through their string content — and `"header"` is its own literal for
 * the same reason: it must not read as a data row whose id happens to be
 * "header".
 */
function visibleRowRefKey(ref: PretableIndexedFocusRef<PretableRowId>): string {
  if (ref.kind === "header") {
    return "header";
  }
  if (ref.kind === "group") {
    return `group:${ref.groupId.length}:${ref.groupId}`;
  }
  return typeof ref.rowId === "number"
    ? `data:number:${ref.rowId}`
    : `data:string:${ref.rowId.length}:${ref.rowId}`;
}

function visibleRowRefsEqual(
  left: PretableIndexedFocusRef<PretableRowId>,
  right: PretableIndexedFocusRef<PretableRowId>,
): boolean {
  // The header is a singleton address — the kind is the whole of it, since the
  // column travels beside the ref on the focus state. Left to the data branch
  // below, `left.rowId === right.rowId` would compare `undefined === undefined`
  // and report every ref pair as equal to every other one.
  if (left.kind === "header" || right.kind === "header") {
    return left.kind === right.kind;
  }
  return left.kind === "group"
    ? right.kind === "group" && left.groupId === right.groupId
    : right.kind === "data" && left.rowId === right.rowId;
}

function nullableVisibleRowRefsEqual(
  left: PretableIndexedFocusRef<PretableRowId> | null,
  right: PretableIndexedFocusRef<PretableRowId> | null,
): boolean {
  return left === null || right === null
    ? left === right
    : visibleRowRefsEqual(left, right);
}

function surfaceFocusChanged(
  left: {
    readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
    readonly columnId: string | null;
  },
  right: {
    readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
    readonly columnId: string | null;
  },
): boolean {
  return (
    !nullableVisibleRowRefsEqual(left.ref, right.ref) ||
    left.columnId !== right.columnId
  );
}

function setSurfaceFocusRef<TRow extends PretableRow>(
  grid: SurfaceFacade<TRow>,
  ref: PretableIndexedFocusRef<PretableRowId>,
  columnId: string,
): void {
  (
    grid as unknown as {
      setFocusRef(
        ref: PretableIndexedFocusRef<PretableRowId>,
        columnId: string,
      ): void;
    }
  ).setFocusRef(ref, columnId);
}

interface SurfaceKeyDownContext<TRow extends PretableRow> {
  bodyViewportHeight: number;
  matchingChecks?: boolean;
  columns: PretableColumn<TRow>[];
  grid: SurfaceFacade<TRow>;
  rowModelSnapshot: PretableRowModelSnapshot<
    TRow,
    PretableRowId,
    readonly PretableColumn<TRow>[]
  >;
  onRowActivate?: (input: PretableRowActivateInput<TRow>) => void;
  onSelectedRowIdChange?: (rowId: string | null) => void;
  /**
   * Open the focused column's filter popover / column menu, from the keyboard.
   * Returns false when the column has no such control rendered, so the key can
   * fall through rather than being consumed into nothing.
   */
  openHeaderPopover: (kind: "filter" | "menu", columnId: string) => boolean;
  selectFocusedRowOnArrowKey: boolean;
  tabBehavior: "wrap-rows" | "exit";
}

function handleSurfaceKeyDown<TRow extends PretableRow>(
  event: ReactKeyboardEvent<HTMLDivElement>,
  ctx: SurfaceKeyDownContext<TRow>,
): boolean {
  const {
    bodyViewportHeight,
    matchingChecks,
    columns: allColumns,
    grid,
    rowModelSnapshot,
    onRowActivate,
    onSelectedRowIdChange,
    openHeaderPopover,
    selectFocusedRowOnArrowKey,
    tabBehavior,
  } = ctx;
  // For keyboard navigation purposes treat the synthetic row-select column as
  // non-existent: Home/End/Tab boundaries and full-row selections operate on
  // data columns only.
  const columns = allColumns.filter((c) => c.id !== ROW_SELECT_COLUMN_ID);
  const { key } = event;
  const cmd = event.metaKey || event.ctrlKey;
  const shift = event.shiftKey;
  const snapshot = grid.getSnapshot();
  const focus = snapshot.focus as PretableFocusState & {
    readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
  };
  // Row targets are every visible row, group headers included — the same flat
  // list the engine's `moveFocus` walks. Home/End/Page/Tab index into this list,
  // so a group row is a landing spot for them exactly as it is for an arrow key.
  // (Selection and editing remain data-rows-only; only focus changed.)
  const firstColumn = columns[0];
  const lastColumn = columns[columns.length - 1];

  // The cursor is on a column header. Named once here because it gates three
  // separate things below: the two header-only bindings, and the two places
  // that would otherwise hand a header ref to `rowModelSnapshot.indexOf`.
  const onHeader = focus.ref?.kind === "header";

  if (onHeader && focus.columnId !== null) {
    // Alt+ArrowDown opens the FILTER popover — the binding Excel and Google
    // Sheets both use on a header cell, so it is the one a spreadsheet user
    // already has in their fingers.
    //
    // It cannot collide with anything keyboard.mdx documents. Every arrow
    // binding on that page is bare, `Shift+`, `Cmd/Ctrl+` or
    // `Cmd/Ctrl+Shift+`; `Alt` appears in no row of the table. In this file
    // `altKey` is read in exactly two places before now — as a NEGATIVE guard
    // in the copy path and in type-to-replace — so nothing loses a binding.
    // And it is scoped to the header regardless: on a data cell Alt+ArrowDown
    // still falls through to the plain arrow move it has always been.
    if (
      key === "ArrowDown" &&
      event.altKey &&
      !cmd &&
      !shift &&
      openHeaderPopover("filter", focus.columnId)
    ) {
      return true;
    }
    // Shift+F10 opens the COLUMN MENU. The platform-standard context-menu
    // chord, and the one the ARIA APG names for opening a menu on a focused
    // widget; `ContextMenu` is the same request from the dedicated key, which
    // is why both land here. F10 is untouched anywhere else in the grid — F2
    // is the edit key and is the only function key this file reads.
    if (
      ((key === "F10" && shift) || key === "ContextMenu") &&
      openHeaderPopover("menu", focus.columnId)
    ) {
      return true;
    }
    // Enter and Space are DELIBERATELY not handled here.
    //
    // The header cell is a real <button>, and the focus-follow effect puts DOM
    // focus on it whenever the cursor lands there, so both keys already fire
    // its native activation — which is the same `onClick` a mouse user gets,
    // shift-click multi-sort included. Sorting here as well would sort twice
    // per press unless `preventDefault` reliably suppressed the activation in
    // both engines, and a binding that depends on that is a binding that will
    // eventually double-fire.
    //
    // The fall-through is safe because `focus.rowId` is `null` for a header
    // (see the facade snapshot): the Enter/Space branch at the foot of this
    // function needs a row id and returns false without one, so it can neither
    // select a row nor call `preventDefault` on the activation.
  }

  // Expand/collapse, per the ARIA APG treegrid model. It comes first because
  // Left/Right/Enter/Space mean something different on a group row than they do
  // anywhere else — and only in the group column for the arrows, so a group's
  // aggregate cells stay reachable by keyboard instead of being stranded behind
  // a rule that consumed Left/Right outright.
  //
  // A header cursor resolves to no row: `-1` is what `indexOf` would mean if it
  // could take one, and it keeps the header out of the group-row branch below
  // as well as out of `rowAt`.
  const focusedRowIndex =
    focus.ref === null || focus.ref.kind === "header"
      ? -1
      : rowModelSnapshot.indexOf(focus.ref);
  const focusedRow =
    focusedRowIndex < 0 ? undefined : rowModelSnapshot.rowAt(focusedRowIndex);

  if (focusedRow && focusedRow.kind === "group") {
    const expandable = focusedRow.childCount > 0;
    const expanded = focusedRow.expanded;
    const inGroupColumn = focus.columnId === GROUP_COLUMN_ID;

    // Toggle from anywhere on the row, aggregate cells included. Consumed even
    // when there is nothing to toggle, so Enter/Space never fall through to the
    // data-row path and select a group header.
    if (key === "Enter" || key === " " || key === "Space") {
      if (expandable) {
        grid.setGroupExpanded(focusedRow.groupId, !expanded);
      }
      return true;
    }

    if (inGroupColumn && key === "ArrowRight" && expandable && !expanded) {
      grid.setGroupExpanded(focusedRow.groupId, true);
      return true;
    }

    if (inGroupColumn && key === "ArrowLeft") {
      if (expandable && expanded) {
        grid.setGroupExpanded(focusedRow.groupId, false);
        return true;
      }

      // Already collapsed: Left walks OUT one level. At the top level there is
      // nowhere to go, and the key is still consumed — moving left out of the
      // first column is not a fallback anyone asked for.
      const parent = findParentGroupRow(rowModelSnapshot, {
        kind: "group",
        groupId: focusedRow.groupId,
      });

      if (parent && focus.columnId) {
        (
          grid as unknown as {
            setFocusRef(
              ref: PretableIndexedFocusRef<PretableRowId>,
              columnId: string,
            ): void;
          }
        ).setFocusRef(
          { kind: "group", groupId: parent.groupId },
          focus.columnId,
        );
      }

      return true;
    }

    // Everything else — including Left/Right on an aggregate cell, and Right on
    // an already-expanded group — falls through to ordinary navigation below.
  }

  // Arrow keys
  const direction = ARROW_DIRECTIONS[key];
  if (direction) {
    grid.moveFocus(direction, {
      extend: shift,
      jumpToEdge: cmd,
    });

    // Snap off the synthetic row-select column if we landed there.
    const after = grid.getSnapshot();
    const afterFocus = after.focus as PretableFocusState & {
      readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
    };
    if (afterFocus.columnId === ROW_SELECT_COLUMN_ID && firstColumn) {
      if (afterFocus.ref !== null) {
        setSurfaceFocusRef(grid, afterFocus.ref, firstColumn.id);
      }
    }

    if (selectFocusedRowOnArrowKey) {
      const nextFocus = grid.getSnapshot().focus as PretableFocusState & {
        readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
      };
      // `selectFocusedRowOnArrowKey`. Landing on the HEADER selects nothing —
      // it is `-1` here, `landed` is undefined, and the `kind === "data"` test
      // below already declines. Arrowing up off the first row therefore leaves
      // the previous row selected instead of clearing the selection, which is
      // exactly what arrowing onto a GROUP header already does.
      const landedIndex =
        nextFocus.ref === null || nextFocus.ref.kind === "header"
          ? -1
          : rowModelSnapshot.indexOf(nextFocus.ref);
      const landed =
        landedIndex < 0 ? undefined : rowModelSnapshot.rowAt(landedIndex);
      // Focus can now land on a group header, and a group header is not a
      // selectable row — arrowing onto one leaves the previous row selected
      // rather than emitting a selection the engine would refuse to derive.
      if (landed?.kind === "data") {
        replaceSelectionWithFullRow(
          grid,
          landed.rowId as unknown as string,
          columns,
        );
        onSelectedRowIdChange?.(landed.rowId as unknown as string);
      }
    }
    return true;
  }

  // Home / End
  if (key === "Home") {
    if (!firstColumn) return false;
    if (cmd) {
      const firstRow = rowModelSnapshot.rowAt(0);
      if (!firstRow) return false;
      setSurfaceFocusRef(grid, rowRefOf(firstRow), firstColumn.id);
    } else if (focus.ref !== null) {
      setSurfaceFocusRef(grid, focus.ref, firstColumn.id);
    } else {
      const firstRow = rowModelSnapshot.rowAt(0);
      if (!firstRow) return false;
      setSurfaceFocusRef(grid, rowRefOf(firstRow), firstColumn.id);
    }
    return true;
  }

  if (key === "End") {
    if (!lastColumn) return false;
    if (cmd) {
      const lastRow = rowModelSnapshot.rowAt(
        rowModelSnapshot.visibleRowCount - 1,
      );
      if (!lastRow) return false;
      setSurfaceFocusRef(grid, rowRefOf(lastRow), lastColumn.id);
    } else if (focus.ref !== null) {
      setSurfaceFocusRef(grid, focus.ref, lastColumn.id);
    } else {
      const firstRow = rowModelSnapshot.rowAt(0);
      if (!firstRow) return false;
      setSurfaceFocusRef(grid, rowRefOf(firstRow), lastColumn.id);
    }
    return true;
  }

  // Page Up / Page Down
  if (key === "PageUp" || key === "PageDown") {
    if (rowModelSnapshot.visibleRowCount === 0 || !firstColumn) return false;
    // DELEGATED, not resolved here.
    //
    // This branch used to walk the loaded rows itself: ask `indexOf` where the
    // cursor is, read `-1` as "base the step at row 0", clamp, and write the
    // landing ref back. That `-1` was an OVERLOADED sentinel. It meant "the
    // cursor is on the header, or there is none" — where basing at row 0 is
    // deliberate — and it also meant "this ref did not resolve", which is
    // precisely what an EVICTED cursor returns. The two collapsed into one
    // branch, so a page key pressed while the cursor's row was released
    // teleported it a page into the loaded window, across however many rows
    // had been let go, and `Shift+Page` dragged the selection along with it.
    //
    // `moveFocus` already models `page-up`/`page-down`, already receives the
    // loaded window, and already answers all three cases separately: a header
    // cursor goes into the body at row 0, an absent one seeds at row 0, and an
    // unloaded one HOLDS (see `moveIndexedFocus`). Re-deriving any of that
    // here is what let the surface and the engine disagree in the first place.
    //
    // The one thing the engine cannot know is the step: a page is a screen's
    // worth of the BODY viewport, in *rendered* rows — group headers occupy
    // visual space, so they count — which only the surface has measured.
    const pageRows = Math.max(1, Math.floor(bodyViewportHeight / 32));
    grid.moveFocus(key === "PageUp" ? "up" : "down", {
      byPage: true,
      extend: shift,
      pageRows,
    });

    // Snap off the synthetic row-select column if we landed there — the same
    // rule the arrow branch applies, and reachable the same way: with no
    // cursor at all the engine seeds one at the first NAVIGABLE column, which
    // is the checkbox column when it is enabled.
    const after = grid.getSnapshot();
    const afterFocus = after.focus as PretableFocusState & {
      readonly ref: PretableIndexedFocusRef<PretableRowId> | null;
    };
    if (
      afterFocus.columnId === ROW_SELECT_COLUMN_ID &&
      afterFocus.ref !== null
    ) {
      setSurfaceFocusRef(grid, afterFocus.ref, firstColumn.id);
    }
    return true;
  }

  // Tab
  if (key === "Tab") {
    if (tabBehavior === "exit") {
      return false;
    }
    // `wrap-rows` is spreadsheet-style entry across the BODY. From the header
    // there is no cell to walk to and back from, so Tab is released to the
    // browser — the grid stays one tab stop and focus leaves in one press,
    // exactly as it does at the two body corners. Consuming it here to walk
    // header columns would be the kind of configuration-dependent trap #423
    // removed; releasing cannot trap.
    if (onHeader) {
      return false;
    }
    if (rowModelSnapshot.visibleRowCount === 0 || columns.length === 0) {
      return false;
    }
    // Narrowed by the `onHeader` release above — `focus.ref` is a ROW ref here.
    const currentRowIdx =
      focus.ref === null ? -1 : rowModelSnapshot.indexOf(focus.ref);
    const currentColIdx = focus.columnId
      ? columns.findIndex((c) => c.id === focus.columnId)
      : -1;
    const baseRowIdx = currentRowIdx === -1 ? 0 : currentRowIdx;
    const baseColIdx = currentColIdx === -1 ? 0 : currentColIdx;

    let nextRowIdx = baseRowIdx;
    let nextColIdx = baseColIdx;
    if (shift) {
      if (baseColIdx === 0) {
        if (baseRowIdx === 0) {
          // Top-left corner: RELEASE rather than clamp. Clamping here is what
          // made wrap-rows a WCAG 2.1.2 keyboard trap — Shift+Tab sat on the
          // first cell forever, consumed but doing nothing, with no key that
          // could get focus back out of the grid.
          return false;
        }
        nextColIdx = columns.length - 1;
        nextRowIdx = baseRowIdx - 1;
      } else {
        nextColIdx = baseColIdx - 1;
      }
    } else {
      if (baseColIdx === columns.length - 1) {
        if (baseRowIdx === rowModelSnapshot.visibleRowCount - 1) {
          // Bottom-right corner: the forward release, mirroring the above.
          return false;
        }
        nextColIdx = 0;
        nextRowIdx = baseRowIdx + 1;
      } else {
        nextColIdx = baseColIdx + 1;
      }
    }
    const nextRow = rowModelSnapshot.rowAt(nextRowIdx);
    const nextCol = columns[nextColIdx];
    if (!nextRow || !nextCol) return false;
    setSurfaceFocusRef(grid, rowRefOf(nextRow), nextCol.id);
    return true;
  }

  // Cmd/Ctrl + A
  if (cmd && (key === "a" || key === "A")) {
    grid.selectAll();
    return true;
  }

  // Esc
  if (key === "Escape" || key === "Esc") {
    grid.clearSelection();
    return true;
  }

  // Enter / Space on a DATA row — preserve Phase 1 row-selection behavior. A
  // group row never reaches here; the expand/collapse branch at the top of this
  // function consumes both keys.
  if (key === "Enter" || key === " " || key === "Space") {
    const focusedRowId = focus.rowId;
    if (focusedRowId !== null) {
      replaceSelectionWithFullRow(grid, focusedRowId, columns);
      onSelectedRowIdChange?.(focusedRowId);
      // Space additionally ticks the row's CHECKBOX — a different slice from
      // the cell range above (see selection-slice-boundary.test.tsx), reported
      // by `onRowSelectionChange`. This is the only keyboard route to it: the
      // checkbox is a control inside a cell and therefore `tabIndex={-1}`, and
      // arrow keys deliberately snap off the synthetic row-select column, so
      // without this the slice was mouse-only — and in WebKit, where a bare
      // <button> is out of the tab order, it was mouse-only already.
      // Enter is left alone: it is the row-ACTIVATION key (`onRowActivate`),
      // and overloading it with a toggle would make "open this row" also
      // change what is checked.
      if (
        (key === " " || key === "Space") &&
        !matchingChecks &&
        allColumns.some((c) => c.id === ROW_SELECT_COLUMN_ID)
      ) {
        grid.toggleRowSelection(focusedRowId);
      }
      if (onRowActivate) {
        // `rowIndex` stays an index into the full flat list, because that is
        // the position the row is rendered at.
        // Unreachable with a header cursor — this whole branch is gated on
        // `focus.rowId !== null`, which a header never has — but written as a
        // branch rather than a cast so `onRowActivate` can never be handed a
        // row index resolved from a non-row address.
        const ref = focus.ref;
        const index =
          ref === null || ref.kind === "header"
            ? -1
            : rowModelSnapshot.indexOf(ref);
        const activated = index < 0 ? undefined : rowModelSnapshot.rowAt(index);
        if (activated?.kind === "data") {
          onRowActivate({
            row: activated.row,
            rowId: activated.rowId,
            rowIndex: index,
          } as unknown as PretableRowActivateInput<TRow>);
        }
      }
      return true;
    }
    return false;
  }

  return false;
}

/**
 * Translate a drop index from DRAWN column space into an `options.columns`
 * index, which is what `grid.moveColumn` takes.
 *
 * The two spaces are the same array while ungrouped, and this returns
 * `dropIndex` unchanged. Grouped they differ in BOTH directions: the derived
 * group column is drawn but is not an engine column, and every grouped column
 * is an engine column that is not drawn (`hideGroupedColumns` defaults on).
 *
 * Counting positions in the drawn list therefore cannot answer the question —
 * it has no slot for the columns that dropped out, so an index taken from it is
 * short by however many of them precede the drop. Measured, before this was
 * written the right way: grouping by one column and dragging a header ONTO
 * ITSELF (a drop index that should be a no-op) moved that column to engine
 * index 0, silently reordering `options.columns` while the drawn header row
 * did not visibly change and `onColumnOrderChange` reported an order the user
 * never asked for.
 *
 * So the drop is resolved by NEIGHBOUR instead of by count: the drawn order
 * says which column the dragged one now sits after, and that column's position
 * in the engine array — which does have a slot for everything — says where it
 * goes. The returned index is in post-removal space, which is what
 * `moveColumn`'s splice-out-then-splice-in takes.
 *
 * Hidden columns need no case here: `getColumns()` excludes them, so both
 * inputs are drawn-vocabulary lists and `moveColumn` itself owns splicing the
 * hidden ids back into the engine's full roster.
 */
function toEngineDropIndex<TRow extends PretableRow>(
  drawn: readonly PretableColumn<TRow>[],
  engineColumns: readonly PretableColumn<TRow>[],
  columnId: string,
  dropIndex: number,
): number {
  const engineIds = engineColumns.map((c) => c.id);
  const known = new Set(engineIds);

  const ids = drawn.map((c) => c.id).filter((id) => id !== columnId);
  ids.splice(dropIndex, 0, columnId);
  // Drop the derived group column: it is drawn but the engine has never heard
  // of it, so it can be neither an anchor nor an offset.
  const ordered = ids.filter((id) => known.has(id));

  const position = ordered.indexOf(columnId);
  const rest = engineIds.filter((id) => id !== columnId);

  const predecessor = ordered[position - 1];
  if (predecessor !== undefined) return rest.indexOf(predecessor) + 1;

  // Nothing drawn before it. Anchor to what follows instead — the two differ
  // when hidden grouped columns sit at the head of the engine array, and
  // "before the first drawn column" must not mean "before those".
  const successor = ordered[position + 1];
  if (successor !== undefined) return rest.indexOf(successor);

  return 0;
}

/**
 * Rebuild a FULL-roster column order from a DRAWN-vocabulary one by splicing
 * the layout's hidden ids back in at their prior relative positions.
 *
 * Each hidden id follows the nearest visible column that preceded it in the
 * old layout, wherever that column moved to; a hidden id with no visible
 * predecessor stays at the front. Runs of hidden columns sharing an anchor
 * keep their own relative order.
 */
function withHiddenIdsSpliced(
  layout: readonly {
    readonly id: string;
    readonly hidden?: boolean;
  }[],
  visibleOrder: readonly string[],
): readonly string[] {
  const anchors: { readonly id: string; readonly after: string | null }[] = [];
  let lastVisible: string | null = null;
  for (const entry of layout) {
    if (entry.hidden === true) {
      anchors.push({ id: entry.id, after: lastVisible });
    } else {
      lastVisible = entry.id;
    }
  }
  const result = [...visibleOrder];
  const inserted = new Set<string>();
  for (const { id, after } of anchors) {
    let index = after === null ? 0 : result.indexOf(after) + 1;
    // Step over hidden ids already re-seated at this anchor so a run of
    // hidden columns lands in its original order, not reversed.
    while (index < result.length && inserted.has(result[index]!)) index += 1;
    result.splice(index, 0, id);
    inserted.add(id);
  }
  return result;
}

function buildWidthsMap<TRow extends PretableRow>(
  grid: SurfaceFacade<TRow>,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const col of grid.getColumns()) {
    if (col.id === ROW_SELECT_COLUMN_ID) continue;
    if (typeof col.widthPx === "number") {
      result[col.id] = col.widthPx;
    }
  }
  return result;
}

function buildPinnedMap<TRow extends PretableRow>(
  grid: SurfaceFacade<TRow>,
): Record<string, "left" | "right" | null> {
  const result: Record<string, "left" | "right" | null> = {};
  for (const col of grid.getColumns()) {
    if (col.id === ROW_SELECT_COLUMN_ID) continue;
    result[col.id] = col.pinned ?? null;
  }
  return result;
}

function pinnedMapsEqual(
  a: Record<string, "left" | "right" | null>,
  b: Record<string, "left" | "right" | null>,
): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}
