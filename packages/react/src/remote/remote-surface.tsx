import { resolveColumnAlign } from "../column-align";
import { useRemoteScrollMirror } from "./use-remote-scroll-mirror";
import { RemoteSummaries } from "./remote-summaries";
import { RemoteExport } from "./remote-export";
import { forwardClipboardEvent } from "../forward-clipboard-event";
import { useRemoteTransfer } from "./use-remote-transfer";
import type { PretableCsvFile } from "../csv";
import type {
  PretableRemoteModel,
  PretableRemoteExportOptions,
} from "@pretable/core";
import {
  createElement,
  Fragment,
  useEffect,
  useMemo,
  useState,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { remoteText, groupText, type ReadColumn } from "./remote-text";
import type { PretableLocale } from "../locale";
import { RemoteUpdates } from "../remote-updates";

import { compileValueFormatters } from "../value-formatting";
import { useRemoteModel, type PretableRemoteInput } from "./use-remote-model";
import { useRemoteNavigation } from "./use-remote-navigation";
import { useRemoteSelection } from "./use-remote-selection";
import { useRemoteReadAdapter } from "./remote-read-adapter";

/** Read-only remote surface. The provider owns identity, totals and processing.
 * Pass either an external model or a provider and query. @public */
export type PretableRemoteSurfaceProps<
  Row extends object,
  Columns extends readonly { readonly id: string }[],
> = PretableRemoteInput<Row, Columns> & {
  readonly columns: Columns;
  readonly ariaLabel: string;
  readonly ariaDescribedBy?: string;
  readonly viewportHeight: number;
  readonly viewportStyle?: CSSProperties;
  readonly overscan?: number;
  readonly locale?: PretableLocale;
  /** Map visible column IDs to server aggregate IDs for groups and totals. */
  readonly remoteAggregateIds?: Readonly<Record<string, string>>;
  /** Request server totals for these scopes, in display order. */
  readonly remoteSummaries?: readonly ("filtered" | "all")[];
  /** Offer CSV for loaded rows and loaded selected rows. */
  readonly remoteLoadedCsv?: boolean;
  /** Deliver a loaded CSV instead of the default browser download. */
  readonly saveFile?: (file: PretableCsvFile) => void | Promise<void>;
  /** Enable full-result export using the model's adapter and server registry. */
  readonly remoteExport?: Omit<PretableRemoteExportOptions, "idempotencyKey">;
  readonly state?: never;
  readonly rowSelectionColumn?: never;
  readonly onCheckedRowsChange?: never;
  readonly dataState?: never;
  readonly initialExpansion?: never;
  readonly aggregateFilteredRows?: never;
  readonly onEdit?: never;
  readonly onCellEdit?: never;
  readonly onRowsChange?: never;
  readonly onCommit?: never;
  readonly onWrite?: never;
  readonly onRowEdit?: never;
  readonly onEditChange?: never;
  readonly window?: never;
  readonly windowGap?: never;
  readonly rows?: never;
  readonly getRowId?: never;
  readonly model?: never;
  readonly resultMeta?: never;
  readonly processing?: never;
  readonly query?: never;
  readonly onQueryChange?: never;
  readonly batchEdit?: never;
  readonly rangeEdit?: never;
  readonly history?: never;
  readonly find?: never;
  readonly quickFilter?: never;
  readonly selectionStatistics?: never;
  readonly pivot?: never;
  readonly excelExport?: never;
  readonly onPaste?: never;
  readonly onRowChange?: never;
  readonly beforeRowChange?: never;
  readonly onRejectedWriteChange?: never;
  readonly onTelemetryChange?: never;
};
/** Drop-in remote grid with preset viewport dimensions. @public */
export type PretableRemoteProps<
  Row extends object,
  Columns extends readonly { readonly id: string }[],
> = PretableRemoteInput<Row, Columns> &
  Omit<
    PretableRemoteSurfaceProps<Row, Columns>,
    "viewportHeight" | "viewportStyle" | keyof PretableRemoteInput<Row, Columns>
  >;

const incompatible = [
  "rows",
  "model",
  "getRowId",
  "batchEdit",
  "history",
  "onPaste",
  "onRowChange",
  "beforeRowChange",
  "onRejectedWriteChange",
  "onTelemetryChange",
  "resultMeta",
  "processing",
  "query",
  "onQueryChange",
  "pivot",
  "state",
  "initialExpansion",
  "aggregateFilteredRows",
  "dataState",
  "onEdit",
  "onCellEdit",
  "onRowsChange",
  "onCommit",
  "onWrite",
  "onRowEdit",
  "onEditChange",
  "window",
  "windowGap",
] as const;
export function RemoteSurface<
  Row extends object,
  Columns extends readonly { readonly id: string }[],
>(props: PretableRemoteSurfaceProps<Row, Columns>) {
  const inputs: Record<string, unknown> = props;
  if (
    incompatible.some((k) => inputs[k] !== undefined) ||
    (props.remoteModel !== undefined
      ? props.remoteProvider !== undefined ||
        props.remoteQuery !== undefined ||
        props.remoteOptions !== undefined
      : !props.remoteQuery || !props.remoteProvider)
  )
    throw new TypeError(
      "Remote grids require one remote owner and do not accept local, manual window or write inputs.",
    );
  if (
    !props.columns.length ||
    new Set(props.columns.map((c) => c.id)).size !== props.columns.length
  )
    throw new TypeError("Remote columns need unique IDs.");
  return <RemoteOwner {...props} />;
}
function RemoteOwner<
  Row extends object,
  Columns extends readonly { readonly id: string }[],
>(props: PretableRemoteSurfaceProps<Row, Columns>) {
  const model = useRemoteModel<Row, Columns>(props);
  return model ? <RemoteView options={props} model={model} /> : null;
}
function RemoteView<
  Row extends object,
  Columns extends readonly { readonly id: string }[],
>({
  options,
  model,
}: {
  options: PretableRemoteSurfaceProps<Row, Columns>;
  model: PretableRemoteModel<Row, Columns>;
}) {
  const observed = useSyncExternalStore(
    model.subscribe,
    model.getSnapshot,
    model.getSnapshot,
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const headings = useRef<HTMLDivElement>(null);
  useRemoteScrollMirror(viewportRef, headings);
  const columns: readonly ReadColumn<Row>[] = options.columns;
  const formatters = useMemo(
    () => compileValueFormatters(columns, options.locale),
    [columns, options.locale],
  );
  const template = columns
    .map(
      (c) =>
        `minmax(${c.widthPx ?? c.minWidthPx ?? 120}px, ${c.widthPx !== undefined ? c.widthPx + "px" : "1fr"})`,
    )
    .join(" ");
  const track = {
    display: "grid",
    gridTemplateColumns: template,
    minWidth: columns.reduce(
      (sum, c) => sum + (c.widthPx ?? c.minWidthPx ?? 120),
      0,
    ),
  };
  const {
    snapshot,
    state,
    domHeight,
    rowTop,
    capacity,
    budget,
    reveal,
    retry,
  } = useRemoteReadAdapter({
    model,
    snapshot: observed,
    viewportRef,
    estimate: 36,
    keyboard: false,
    scopes: options.remoteSummaries,
    measurementKey: template,
    overscan: options.overscan,
    viewportHeight: options.viewportHeight,
  });
  const columnKey = JSON.stringify(columns.map((c) => c.id));
  const selection = useRemoteSelection({
    model,
    snapshot,
    budget,
    columnCount: columns.length,
    columnKey,
  });
  const nav = useRemoteNavigation({
    model,
    snapshot,
    viewportRef,
    reveal,
    columnCount: columns.length,
    columnKey,
    viewportHeight: options.viewportHeight,
    identityRevision: budget?.identityRevision,
    selectRange: selection.selectRange,
    clearRange: selection.clearRange,
    toggle: selection.toggle,
    selectAll: () => selection.selectLoaded(true),
  });
  const [jobMessage, setJobMessage] = useState("");
  const aggregateId = (id: string) =>
    options.remoteAggregateIds?.[id] ?? snapshot.getAggregateId?.(id) ?? id;
  const source = { snapshot, columns, formatters, aggregateId };
  const transfer = useRemoteTransfer(
    model,
    source,
    selection,
    nav.focused,
    options.saveFile,
  );
  useEffect(() => forwardClipboardEvent(viewportRef.current!, "copy"), []);
  const ready = snapshot.status.state === "ready";
  const denied =
    snapshot.status.state === "error" &&
    snapshot.status.error.code === "unauthorized";
  const retries = new Set<string>();
  function onRetry(event: MouseEvent<HTMLButtonElement>) {
    if (snapshot !== model.getSnapshot()) return;
    const button = event.currentTarget;
    // Retrying can remove the focused button synchronously.
    if (button.ownerDocument.activeElement === button)
      viewportRef.current?.focus({ preventScroll: true });
    void retry();
  }
  const { range } = selection;
  const unavailable = capacity || snapshot.capacity;
  return (
    <div data-pretable-remote="" style={{ minWidth: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <RemoteUpdates
          model={model}
          onNotification={selection.onNotification}
          feedback={[
            nav.announcement,
            selection.announcement,
            transfer.announcement,
            options.remoteExport && jobMessage,
          ]}
        />
        {!denied && (
          <div data-pretable-remote-content="" style={{ display: "contents" }}>
            {selection.selectedIds.length > 0 && (
              <>
                <span>
                  {selection.selectedIds.length} selected ·{" "}
                  {selection.selectedLoadedCount} loaded
                </span>
                <button type="button" onClick={selection.clear}>
                  Clear selection
                </button>
              </>
            )}
            {options.remoteLoadedCsv && (
              <>
                <button
                  type="button"
                  disabled={!ready}
                  data-pretable-remote-version-action=""
                  onClick={() => void transfer.exportLoaded(false)}
                >
                  Export loaded rows
                </button>
                <button
                  type="button"
                  disabled={!ready}
                  data-pretable-remote-version-action=""
                  onClick={() => void transfer.exportLoaded(true)}
                >
                  Export loaded selected rows
                </button>
              </>
            )}
            {options.remoteExport && (
              <RemoteExport
                model={model}
                snapshot={snapshot}
                options={options.remoteExport}
                announce={setJobMessage}
              />
            )}
            {unavailable && <span>View limit reached</span>}
            {(unavailable || snapshot.status.state === "error") &&
              snapshot.refreshState !== "unavailable" && (
                <button type="button" onClick={onRetry}>
                  Retry
                </button>
              )}
          </div>
        )}
      </div>
      <div
        data-pretable-remote-content=""
        hidden={denied}
        role="treegrid"
        aria-label={options.ariaLabel}
        aria-describedby={options.ariaDescribedBy}
        aria-readonly="true"
        aria-multiselectable="true"
        aria-colcount={columns.length}
        aria-rowcount={
          snapshot.acceptedGeneration === undefined
            ? -1
            : snapshot.displayCount + 1
        }
        aria-busy={snapshot.status.state === "loading"}
      >
        <div ref={headings} style={{ overflow: "hidden" }}>
          <div
            data-pretable-header-row=""
            role="row"
            aria-rowindex={1}
            style={{ ...track, minHeight: 36 }}
          >
            {columns.map((c, i) => (
              <div
                key={c.id}
                data-pretable-header-cell=""
                role="columnheader"
                aria-colindex={i + 1}
                style={{
                  display: "flex",
                  alignItems: "center",
                  paddingInline: 10,
                }}
              >
                {i === 0 && (
                  <input
                    type="checkbox"
                    aria-label="Select loaded rows in this view"
                    ref={(el) => {
                      if (el) el.indeterminate = selection.someLoaded;
                    }}
                    disabled={!ready || !selection.loadedCount}
                    checked={selection.allLoaded}
                    onChange={(event) =>
                      selection.selectLoaded(event.currentTarget.checked)
                    }
                  />
                )}
                {(c.header ?? c.id) as ReactNode}
              </div>
            ))}
          </div>
        </div>
        <div
          ref={viewportRef}
          data-pretable-scroll-viewport=""
          {...nav.viewportProps}
          onCopy={transfer.onCopy}
          style={{
            ...options.viewportStyle,
            overflow: "auto",
            height: options.viewportHeight,
            position: "relative",
            overflowAnchor: "none",
          }}
        >
          <div
            role="rowgroup"
            style={{
              height: domHeight,
              position: "relative",
              minWidth: track.minWidth,
            }}
          >
            {state?.rows.map(({ index, value, top, height }) => {
              const { slot } = value;
              const node = slot.kind === "loaded" ? slot.node : undefined;
              const group = node?.kind === "group" ? node : undefined;
              const position = snapshot.getRowPosition?.(index);
              const retryKey =
                slot.kind === "error" && ready
                  ? JSON.stringify([
                      snapshot.getAncestorIds?.(index),
                      position?.rangeStart ?? index,
                    ])
                  : undefined;
              const retry = retryKey !== undefined && !retries.has(retryKey);
              if (retry) retries.add(retryKey);
              const selected =
                node?.kind === "leaf"
                  ? selection.isSelected(node.id)
                  : undefined;
              const expanded =
                group && snapshot.getAncestorIds?.(index + 1)?.[0] === group.id;
              return (
                <div
                  key={value.presentationKey}
                  role="row"
                  aria-rowindex={index + 2}
                  aria-selected={selected}
                  aria-posinset={
                    node && position ? position.ordinal + 1 : undefined
                  }
                  aria-setsize={node ? position?.siblingCount : undefined}
                  data-pretable-selected={selected ? "" : undefined}
                  aria-expanded={group?.childCount ? expanded : undefined}
                  aria-level={
                    node
                      ? (snapshot.getAncestorIds?.(index)?.length ?? 0) + 1
                      : undefined
                  }
                  data-pretable-remote-index={index}
                  data-pretable-row=""
                  data-pretable-group-row={group ? "" : undefined}
                  style={{
                    ...track,
                    position: "absolute",
                    top: rowTop(top),
                    width: "100%",
                    height,
                    boxSizing: "border-box",
                    overflow: "hidden",
                  }}
                >
                  {node ? (
                    columns.map((c, i) => {
                      const focused =
                        nav.focused?.row === index && nav.focused.column === i;
                      const inRange =
                        range &&
                        index >= range.startRow &&
                        index <= range.endRow &&
                        i >= range.startColumn &&
                        i <= range.endColumn;
                      return (
                        <div
                          {...nav.cellProps(index, i)}
                          key={c.id}
                          role="gridcell"
                          aria-colindex={i + 1}
                          data-pretable-cell=""
                          data-pretable-column-id={c.id}
                          data-pretable-selected={inRange ? "" : undefined}
                          style={{
                            outline: focused
                              ? "2px solid currentColor"
                              : undefined,
                            outlineOffset: -2,
                            background:
                              inRange || selected
                                ? "color-mix(in srgb, currentColor 10%, transparent)"
                                : undefined,
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "7px 10px",
                            whiteSpace: c.wrap ? "normal" : "nowrap",
                            overflowWrap: "anywhere",
                            overflow: "hidden",
                            justifyContent: resolveColumnAlign(c),
                          }}
                        >
                          {node.kind === "leaf" ? (
                            <>
                              {i === 0 && (
                                <input
                                  type="checkbox"
                                  tabIndex={-1}
                                  disabled={!ready}
                                  checked={selected}
                                  aria-label={`Select row ${index + 1}`}
                                  onChange={() => selection.toggle(node.id)}
                                />
                              )}
                              {remoteText(node.row, c, formatters)}
                            </>
                          ) : (
                            <>
                              {i === 0 && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  disabled={
                                    !node.childCount ||
                                    snapshot.status.state !== "ready"
                                  }
                                  aria-expanded={
                                    node.childCount ? expanded : undefined
                                  }
                                  onClick={() => {
                                    if (snapshot === model.getSnapshot())
                                      model.setExpanded(node.id, !expanded);
                                  }}
                                >
                                  <span aria-hidden="true">
                                    {node.childCount
                                      ? expanded
                                        ? "▾ "
                                        : "▸ "
                                      : ""}
                                  </span>
                                  {node.label} ({node.childCount})
                                </button>
                              )}
                              <span>
                                {groupText(
                                  node,
                                  !!expanded,
                                  c,
                                  aggregateId(c.id),
                                  formatters,
                                )}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div
                      role="gridcell"
                      aria-colspan={columns.length}
                      style={{ gridColumn: "1/-1" }}
                    >
                      {!ready ? (
                        "Refresh to load this row"
                      ) : slot.kind === "error" ? (
                        <span>Could not load</span>
                      ) : (
                        "Loading…"
                      )}
                      {retry && (
                        <button type="button" onClick={onRetry}>
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {snapshot.status.state === "ready" && !snapshot.displayCount && (
            <div>No matching rows</div>
          )}
        </div>
      </div>
      {!denied && !!options.remoteSummaries?.length && (
        <RemoteSummaries
          {...source}
          model={model}
          scopes={options.remoteSummaries}
          track={track}
          viewportRef={viewportRef}
        />
      )}
    </div>
  );
}
