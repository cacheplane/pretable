import {
  createElement,
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import type {
  PretablePivotAxis,
  PretablePivotCell,
  PretablePivotMeasure,
} from "@pretable/core";
import { Details, type Inspection } from "./details";
import { locate, resolveTarget, targetAt, type Target } from "./position";
import { measureLabel, type PretablePivotMessages } from "./messages";
import type { Pivot, PivotReport } from "./runtime";
import type { PretableLocale } from "../locale";

interface Props {
  pivot: Pivot;
  drawer: ReactElement | null;
  liveRegion: ReactElement | null;
  onInspectionClose: () => void;
  m: Required<PretablePivotMessages>;
  numberFormats: ReadonlyMap<string, Intl.NumberFormat>;
  label: (id: string) => string;
  numeric: ReadonlySet<string>;
  filter: string;
  locale: PretableLocale | undefined;
  openSettings?: (() => void) | undefined;
  openFilters?: (() => void) | undefined;
}
const ROW = 40;
const FOOT = 56;
const BUFFER = 3;

// Distinguish text from non-text keys without traversing an entire axis.
// A literal margin, surrounding whitespace and empty strings are also marked.
function axisTitle(
  axis: PretablePivotAxis | undefined,
  total: string,
  m: PretablePivotMessages,
  full = false,
) {
  if (!axis) return total;
  const v = axis.value;
  // Bound text before trimming, quoting or joining. Put the differentiating
  // rank first so it remains visible even in a narrow numeric column.
  const text = typeof v === "string" ? v : String(v);
  if (text.length > 64) {
    if (full) return typeof v === "string" ? v : m.typed(text, typeof v);
    const prefix = text.slice(0, 48);
    const hint =
      typeof v === "string"
        ? JSON.stringify(prefix)
        : m.typed(prefix, typeof v);
    return "#" + (axis.index + 1) + " " + hint + "…";
  }
  if (v == null || v === "")
    return m.typed(m.blank, v === null ? "null" : typeof v);
  if (typeof v !== "string") return m.typed(text, typeof v);
  // Reserve quotes and generated hints for display, even if a raw value
  // looks exactly like a typed key ("1 (number)") or a blank label.
  return v.trim() !== v ||
    v === total ||
    v === m.total ||
    /[()"…]/.test(v) ||
    /\s{2,}/.test(v)
    ? JSON.stringify(v)
    : v;
}
function display(
  cell: PretablePivotCell,
  m: PretablePivotMessages,
  format: Intl.NumberFormat,
) {
  if (!cell.matchCount) return m.noMatch;
  if (cell.value === null) return m.noNumbers;
  return Number.isNaN(cell.value) ? m.indeterminate : format.format(cell.value);
}
type Position = { r: number; c: number };
interface Leaf {
  column: PretablePivotAxis | undefined;
  key: string | undefined;
  name: string;
  format: Intl.NumberFormat;
  start: boolean;
}
function lookup(report: PivotReport, row: string | null, leaf: Leaf) {
  const column = leaf.column?.key ?? null;
  return "measures" in report
    ? report.lookup(row, column, leaf.key!)
    : report.lookup(row, column);
}

export function Report({
  pivot,
  drawer,
  liveRegion,
  onInspectionClose,
  m,
  label,
  numberFormats,
  numeric,
  filter,
  locale,
  openSettings,
  openFilters,
}: Props) {
  const report = pivot.report?.valid ? pivot.report : undefined;
  const grid = useRef<HTMLDivElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const [inspection, setInspection] = useState<Inspection>();
  const [cursor, setCursor] = useState<Position>({ r: 0, c: 0 });
  const [window, setWindow] = useState({ top: 0, height: 320 });
  const [announcement, say] = useState("");
  const target = useRef<Target | null>(null);
  const restore = useRef(false);
  const focusNext = useRef(false);
  const format = useMemo(
    () =>
      new Intl.NumberFormat(
        typeof locale === "string" ? locale : locale?.slice(),
        { maximumSignificantDigits: 15 },
      ),
    [locale],
  );
  const rows = report?.rows ?? [];
  const config = report?.config;
  const rowLabel = config ? label(config.rows) : "";
  const columnLabel = config ? label(config.columns) : "";
  const allRows = m.all(rowLabel),
    allCols = m.all(columnLabel);
  const grouped = !!report && "measures" in report;
  const span = grouped ? report.measures.length : 1;
  const tiers = grouped ? 2 : 1;
  const headerHeight = tiers * ROW;
  // Always leave room for a data row. A released footer scrolls as a
  // regular row, then on the shortest reports the headers scroll too.
  const pinnedFooter =
    !grouped || window.height >= headerHeight + ROW + FOOT ? FOOT : 0;
  const pinnedHeader =
    !grouped || window.height >= headerHeight + ROW ? headerHeight : 0;
  const bodyOffset = headerHeight - pinnedHeader;
  const bodyHeight = Math.max(ROW, window.height - pinnedHeader - pinnedFooter);
  function value(measure: PretablePivotMeasure, key?: string) {
    return {
      key,
      name:
        grouped && measure.kind === "count"
          ? m.countRecords
          : measureLabel(m, label, measure),
      format:
        measure.kind === "count"
          ? format
          : (numberFormats.get(measure.field) ?? format),
    };
  }
  const values = !report
    ? []
    : grouped
      ? report.measures.map((measure) => value(measure, measure.key))
      : [value(report.config.measure)];
  const leaves: Leaf[] = [];
  if (report) {
    for (const column of [...report.columns, undefined])
      values.forEach((entry, index) =>
        leaves.push({ ...entry, column, start: index === 0 }),
      );
  }
  const last = leaves.length - 1;
  const measure = values.map((entry) => entry.name).join(" · ");
  const axes = config ? m.axes(rowLabel, columnLabel) : "";
  const matrix = !!rows.length;
  const first = Math.min(
    Math.max(0, rows.length - 1),
    Math.max(0, Math.floor((window.top - bodyOffset) / ROW) - BUFFER),
  );
  const end = Math.min(
    rows.length,
    Math.ceil((window.top - bodyOffset + bodyHeight) / ROW) + BUFFER,
  );
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    function measureGrid() {
      if (el) setWindow({ top: el.scrollTop, height: el.clientHeight || 320 });
    }
    measureGrid();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureGrid);
    observer.observe(el);
    return () => observer.disconnect();
  }, [matrix]);

  const move = useCallback(
    (pos: Position) => {
      const el = grid.current;
      if (!el) return;
      if (pos.r < rows.length || !pinnedFooter) {
        const top = bodyOffset + pos.r * ROW;
        const bottom = top + ROW - bodyHeight;
        el.scrollTop = Math.max(bottom, Math.min(top, el.scrollTop));
        setWindow({ top: el.scrollTop, height: el.clientHeight || 320 });
      }
      focusNext.current = true;
      setCursor(pos);
    },
    [rows.length, pinnedFooter, bodyOffset, bodyHeight],
  );
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const el = grid.current?.querySelector<HTMLElement>(
      '[role="gridcell"][tabindex="0"]',
    );
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [cursor]);

  useLayoutEffect(() => {
    if (inspection || !target.current) return;
    if (!report) {
      if (restore.current) grid.current?.focus({ preventScroll: true });
      return;
    }
    const previous = target.current;
    const { pos, match } = locate(report, previous);
    if (!match) {
      target.current = null;
      if (restore.current) {
        say(m.vanished);
        if (report.rows.length && (grouped || previous.measureKey)) {
          // Focusing an already focused node won't fire onFocus again.
          target.current = targetAt(report, pos.r, pos.c);
          move(pos);
          return;
        }
        (empty.current ?? grid.current)?.focus({ preventScroll: true });
      }
      setCursor({ r: 0, c: 0 });
      return;
    }
    // Even an exact address can move between the two APIs without changing
    // the focused DOM node. Remember its current coordinates and key.
    target.current = { ...previous, ...pos, measureKey: match.measureKey };
    if (restore.current) {
      if (!match.cell.matchCount) say(m.noMatch);
      move(pos);
    } else setCursor(pos);
  }, [inspection, report, grouped, m.noMatch, m.vanished, move]);

  function key(event: KeyboardEvent, pos: Position, inspect: () => void) {
    let { r, c } = pos;
    const edge = event.ctrlKey || event.metaKey;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = Math.floor(bodyHeight / ROW);
    switch (event.key) {
      case "Enter":
      case " ":
        event.preventDefault();
        inspect();
        return;
      case "ArrowDown":
        r += edge ? rows.length : 1;
        break;
      case "ArrowUp":
        r -= edge ? rows.length : 1;
        break;
      case "ArrowRight":
        c += (rtl ? -1 : 1) * (edge ? last : 1);
        break;
      case "ArrowLeft":
        c += (rtl ? 1 : -1) * (edge ? last : 1);
        break;
      case "PageDown":
        r += step;
        break;
      case "PageUp":
        r -= step;
        break;
      case "Home":
        c = 0;
        if (edge) r = 0;
        break;
      case "End":
        c = last;
        if (edge) r = rows.length;
        break;
      default:
        return;
    }
    event.preventDefault();
    move({
      r: Math.min(rows.length, Math.max(0, r)),
      c: Math.min(last, Math.max(0, c)),
    });
  }
  function describe(
    row: PretablePivotAxis | undefined,
    leaf: Leaf,
    cell: PretablePivotCell,
  ) {
    return [
      axisTitle(row, allRows, m),
      axisTitle(leaf.column, allCols, m),
      !row && !leaf.column ? m.grand : "",
      leaf.name,
      display(cell, m, leaf.format),
      m.counts(cell.matchCount, cell.contributorCount),
    ]
      .filter(Boolean)
      .join(", ");
  }
  function select(address: Target) {
    // Closing a native dialog can focus the DOM element at the old coordinates.
    if (inspection) return;
    target.current = address;
    restore.current = true;
    if (cursor.r !== address.r || cursor.c !== address.c)
      setCursor({ r: address.r, c: address.c });
  }
  function inspect(address: Target, name: string) {
    if (!report?.valid) return;
    select(address);
    if (!resolveTarget(report, address)?.cell.matchCount) {
      say(m.noMatch);
      return;
    }
    setInspection({ ...address, owner: report, name });
  }
  const tabRow =
    cursor.r === rows.length || (cursor.r >= first && cursor.r < end)
      ? cursor.r
      : first;
  const rowProps = {
    report,
    allRows,
    m,
    leaves,
    tiers,
    describe,
    tabRow,
    cursor,
    select,
    inspect,
    navigate: key,
  };
  // Only the active owner's coordinates may address its rendered leaves.
  // Recompute display text on label and numberFormat changes without reloading a page.
  const inspected =
    inspection && inspection.owner === report
      ? leaves[inspection.c]
      : undefined;
  const result =
    inspection && report && inspected
      ? lookup(report, inspection.row, inspected)
      : undefined;
  const visible = [];
  for (let r = first; r < end; r++)
    visible.push(<Row key={r} {...rowProps} r={r} />);
  return (
    <div data-pretable-pivot="report">
      <div role="status" className="pt-pivot-caption">
        {report && (
          <>
            <div className="pt-pivot-heading">
              <strong>{measure}</strong>
              <span>{axes}</span>
            </div>
          </>
        )}
        {pivot.pending && <span>{m.preparing}</span>}
        {!drawer && pivot.failure && (
          <span role="alert">{m.failure(pivot.failure)}</span>
        )}
        <span className="pt-sr-only">{announcement}</span>
      </div>
      <div
        ref={grid}
        role="grid"
        aria-readonly="true"
        aria-label={[m.pivot, measure, axes].join(" ")}
        aria-rowcount={matrix ? rows.length + tiers + 1 : 0}
        aria-colcount={matrix ? leaves.length + 1 : 0}
        className="pt-pivot-grid"
        tabIndex={-1}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            !event.relatedTarget.closest("dialog")
          )
            restore.current = false;
        }}
        onScroll={(event) =>
          setWindow({
            top: event.currentTarget.scrollTop,
            height: event.currentTarget.clientHeight || 320,
          })
        }
        style={{
          display: matrix ? undefined : "none",
          scrollPaddingBlockStart: pinnedHeader,
          scrollPaddingBlockEnd: pinnedFooter,
        }}
      >
        {matrix && (
          <div
            className="pt-pivot-sheet"
            data-grouped={grouped ? "" : undefined}
            data-scroll-footer={!pinnedFooter ? "" : undefined}
            data-scroll-header={!pinnedHeader ? "" : undefined}
            style={{
              ["--pt-leaves" as string]: leaves.length,
              minWidth:
                "calc(var(--pt-label, 144px) + " +
                leaves.length +
                " * var(--pt-number, 128px))",
            }}
          >
            {grouped && (
              <div
                role="row"
                aria-rowindex={1}
                className="pt-pivot-row pt-pivot-header pt-pivot-groups"
              >
                <div role="columnheader" aria-colindex={1} title={columnLabel}>
                  {columnLabel}
                </div>
                {leaves.map(({ column, start }, c) => {
                  if (!start) return null;
                  const title = axisTitle(column, m.total, m);
                  const full = axisTitle(column, m.total, m, true);
                  return (
                    <div
                      key={c}
                      role="columnheader"
                      aria-colindex={c + 2}
                      aria-colspan={span}
                      style={{ gridColumn: "span " + span }}
                      data-total={!column ? "" : undefined}
                      title={full}
                      aria-label={full}
                    >
                      <span>{title}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div
              role="row"
              aria-rowindex={tiers}
              className="pt-pivot-row pt-pivot-header"
              style={{ top: headerHeight - ROW }}
            >
              <div role="columnheader" aria-colindex={1} title={rowLabel}>
                {rowLabel}
              </div>
              {leaves.map(({ column, name, start }, c) => {
                const title = grouped ? name : axisTitle(column, allCols, m);
                return (
                  <div
                    key={c}
                    role="columnheader"
                    aria-colindex={c + 2}
                    title={title}
                    data-start={start ? "" : undefined}
                    data-total={!column ? "" : undefined}
                  >
                    {grouped ? <span>{title}</span> : title}
                  </div>
                );
              })}
            </div>
            <div style={{ height: first * ROW }} />
            {visible}
            <div style={{ height: (rows.length - end) * ROW }} />
            <Row {...rowProps} r={rows.length} />
          </div>
        )}
      </div>
      {!matrix && !pivot.pending && !pivot.failure && (
        <div ref={empty} className="pt-pivot-empty" tabIndex={-1}>
          {report ? m.empty : m.setup}
          {report && openFilters && (
            <button type="button" onClick={openFilters}>
              {m.filters}
            </button>
          )}
          {!report && openSettings && (
            <button type="button" onClick={openSettings}>
              {m.settings}
            </button>
          )}
        </div>
      )}
      {inspection ? (
        <Details
          liveRegion={liveRegion}
          inspection={
            inspected && result
              ? {
                  ...inspection,
                  name: describe(rows[inspection.r], inspected, result),
                }
              : inspection
          }
          current={report}
          fields={pivot.authority!.detailFields}
          label={label}
          numeric={numeric}
          title={
            axisTitle(rows[inspection.r], allRows, m) +
            " × " +
            axisTitle(inspected?.column, allCols, m)
          }
          measure={inspected?.name ?? ""}
          value={(cell) => display(cell, m, inspected?.format ?? format)}
          formatNumber={format.format}
          filter={filter}
          m={m}
          dismiss={() => {
            restore.current = true;
            onInspectionClose();
            setInspection(undefined);
          }}
          reopen={() => {
            if (!report) return;
            const { pos, match } = locate(report, inspection);
            if (!match?.cell.matchCount) return;
            const reopened: Target = {
              row: inspection.row,
              column: inspection.column,
              address: inspection.address,
              ...pos,
              measureKey: match.measureKey,
            };
            target.current = reopened;
            setInspection({
              ...reopened,
              owner: report,
              name: describe(rows[pos.r], leaves[pos.c]!, match.cell),
            });
          }}
        />
      ) : (
        // Native dialogs make all outside live regions inert.
        (drawer ?? liveRegion)
      )}
    </div>
  );
}

function Row({
  report,
  allRows,
  m,
  leaves,
  tiers,
  describe,
  tabRow,
  cursor,
  select,
  inspect,
  navigate,
  r,
}: {
  report: PivotReport | undefined;
  allRows: string;
  m: PretablePivotMessages;
  leaves: readonly Leaf[];
  tiers: number;
  describe: (
    row: PretablePivotAxis | undefined,
    leaf: Leaf,
    cell: PretablePivotCell,
  ) => string;
  tabRow: number;
  cursor: Position;
  select: (address: Target) => void;
  inspect: (address: Target, name: string) => void;
  navigate: (event: KeyboardEvent, pos: Position, inspect: () => void) => void;
  r: number;
}) {
  if (!report) return null;
  const { rows } = report;
  const row = rows[r];
  const rowName = axisTitle(row, allRows, m);
  return (
    <div
      role="row"
      aria-rowindex={r + tiers + 1}
      className={row ? "pt-pivot-row" : "pt-pivot-row pt-pivot-footer"}
    >
      <div role="rowheader" aria-colindex={1} title={rowName}>
        {rowName}
      </div>
      {leaves.map((leaf, c) => {
        const cell = lookup(report, row?.key ?? null, leaf);
        if (!cell) return null;
        const name = describe(row, leaf, cell);
        const selected = tabRow === r && cursor.c === c;
        // Only the active target keeps a full structural address. React's
        // sibling keys are compact viewport coordinates, never source keys.
        function activate(open: boolean) {
          const target = report && targetAt(report, r, c);
          if (!target) return;
          if (open) inspect(target, name);
          else select(target);
        }
        return (
          <div
            key={c}
            role="gridcell"
            aria-colindex={c + 2}
            data-start={leaf.start ? "" : undefined}
            data-total={!leaf.column ? "" : undefined}
            aria-label={name}
            title={name}
            tabIndex={selected ? 0 : -1}
            data-populated={cell.matchCount > 0 ? "" : undefined}
            onFocus={() => activate(false)}
            onClick={(event) => {
              event.currentTarget.focus();
              activate(true);
            }}
            onKeyDown={(event) =>
              navigate(event, { r, c }, () => activate(true))
            }
          >
            {cell.matchCount ? display(cell, m, leaf.format) : "—"}
          </div>
        );
      })}
    </div>
  );
}
