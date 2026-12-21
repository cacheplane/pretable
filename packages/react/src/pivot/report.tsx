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
  PretablePivotReport,
} from "@pretable/core";
import { Details, type Inspection, type Target } from "./details";
import { measureLabel, type PretablePivotMessages } from "./messages";
import type { Pivot } from "./runtime";
import type { PretableLocale } from "../locale";

interface Props {
  pivot: Pivot;
  drawer: ReactElement | null;
  liveRegion: ReactElement | null;
  onInspectionClose: () => void;
  m: PretablePivotMessages;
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
) {
  if (!axis) return total;
  const v = axis.value;
  // Bound text before trimming, quoting or joining. Put the differentiating
  // rank first so it remains visible even in a narrow numeric column.
  const text = typeof v === "string" ? v : String(v);
  if (text.length > 64) {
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
  return v.trim() !== v || v === total || /[()"…]/.test(v) || /\s{2,}/.test(v)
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
function locate(report: PretablePivotReport, target: Target) {
  if (report.lookup(target.row, target.column)?.address !== target.address)
    return;
  return {
    r:
      target.row === null
        ? report.rows.length
        : report.rows[target.r]?.key === target.row
          ? target.r
          : report.rows.findIndex((a) => a.key === target.row),
    c:
      target.column === null
        ? report.columns.length
        : report.columns[target.c]?.key === target.column
          ? target.c
          : report.columns.findIndex((a) => a.key === target.column),
  };
}

export function Report({
  pivot,
  drawer,
  liveRegion,
  onInspectionClose,
  m,
  label,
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
  const rows = report?.rows ?? [],
    cols = report?.columns ?? [];
  const config = report?.config;
  const rowLabel = config ? label(config.rows) : "";
  const columnLabel = config ? label(config.columns) : "";
  const allRows = m.all(rowLabel),
    allCols = m.all(columnLabel);
  const measure = config ? measureLabel(m, label, config.measure) : "";
  const axes = config ? m.axes(rowLabel, columnLabel) : "";
  const matrix = !!rows.length;
  const first = Math.min(
    Math.max(0, rows.length - 1),
    Math.max(0, Math.floor(window.top / ROW) - BUFFER),
  );
  const end = Math.min(
    rows.length,
    first + Math.ceil(window.height / ROW) + 2 * BUFFER,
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
      if (pos.r < rows.length) {
        const top = pos.r * ROW;
        const bottom =
          top + ROW - Math.max(ROW, (el.clientHeight || 320) - ROW - FOOT);
        el.scrollTop = Math.max(bottom, Math.min(top, el.scrollTop));
        setWindow({ top: el.scrollTop, height: el.clientHeight || 320 });
      }
      focusNext.current = true;
      setCursor(pos);
    },
    [rows.length],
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
    const pos = locate(report, target.current);
    if (!pos) {
      target.current = null;
      if (restore.current) {
        (empty.current ?? grid.current)?.focus({ preventScroll: true });
        say(m.vanished);
      }
      setCursor({ r: 0, c: 0 });
    } else if (restore.current) {
      if (!report.lookup(target.current.row, target.current.column)?.matchCount)
        say(m.noMatch);
      move(pos);
    } else setCursor(pos);
  }, [inspection, report, m.noMatch, m.vanished, move]);

  function key(event: KeyboardEvent, pos: Position, inspect: () => void) {
    let { r, c } = pos;
    const edge = event.ctrlKey || event.metaKey;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = Math.max(1, Math.floor((window.height - ROW - FOOT) / ROW));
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
        c += (rtl ? -1 : 1) * (edge ? cols.length : 1);
        break;
      case "ArrowLeft":
        c += (rtl ? 1 : -1) * (edge ? cols.length : 1);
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
        c = cols.length;
        if (edge) r = rows.length;
        break;
      default:
        return;
    }
    event.preventDefault();
    move({
      r: Math.min(rows.length, Math.max(0, r)),
      c: Math.min(cols.length, Math.max(0, c)),
    });
  }
  function describe(
    row: PretablePivotAxis | undefined,
    col: PretablePivotAxis | undefined,
    cell: PretablePivotCell,
  ) {
    return [
      axisTitle(row, allRows, m),
      axisTitle(col, allCols, m),
      !row && !col ? m.grand : "",
      measure,
      display(cell, m, format),
      m.counts(cell.matchCount, cell.contributorCount),
    ]
      .filter(Boolean)
      .join(", ");
  }
  function select(address: Target) {
    target.current = address;
    restore.current = true;
    if (cursor.r !== address.r || cursor.c !== address.c)
      setCursor({ r: address.r, c: address.c });
  }
  function inspect(address: Target, name: string) {
    if (!report?.valid) return;
    select(address);
    if (!report.lookup(address.row, address.column)?.matchCount) {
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
    format,
    describe,
    tabRow,
    cursor,
    select,
    inspect,
    navigate: key,
  };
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
        aria-rowcount={matrix ? rows.length + 2 : 0}
        aria-colcount={matrix ? cols.length + 2 : 0}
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
        style={{ display: matrix ? undefined : "none" }}
      >
        {matrix && (
          <div
            className="pt-pivot-sheet"
            style={{
              minWidth:
                "calc(var(--pt-label, 144px) + " +
                (cols.length + 1) +
                " * var(--pt-number, 128px))",
            }}
          >
            <div
              role="row"
              aria-rowindex={1}
              className="pt-pivot-row pt-pivot-header"
            >
              <div role="columnheader">{rowLabel}</div>
              {[...cols, undefined].map((col, c) => {
                const title = axisTitle(col, allCols, m);
                return (
                  <div key={c} role="columnheader" title={title}>
                    {title}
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
          inspection={inspection}
          current={report}
          fields={pivot.authority!.detailFields}
          label={label}
          numeric={numeric}
          title={
            axisTitle(rows[inspection.r], allRows, m) +
            " × " +
            axisTitle(cols[inspection.c], allCols, m)
          }
          measure={measure}
          value={(cell) => display(cell, m, format)}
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
            const pos = locate(report, inspection);
            if (!pos) return;
            const cell = report.lookup(inspection.row, inspection.column);
            if (!cell?.matchCount) return;
            setInspection({
              ...inspection,
              ...pos,
              owner: report,
              name: describe(rows[pos.r], cols[pos.c], cell),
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
  format,
  describe,
  tabRow,
  cursor,
  select,
  inspect,
  navigate,
  r,
}: {
  report: PretablePivotReport | undefined;
  allRows: string;
  m: PretablePivotMessages;
  format: Intl.NumberFormat;
  describe: (
    row: PretablePivotAxis | undefined,
    col: PretablePivotAxis | undefined,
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
  const { rows, columns: cols } = report;
  const row = rows[r];
  const rowName = axisTitle(row, allRows, m);
  return (
    <div
      role="row"
      aria-rowindex={r + 2}
      className={row ? "pt-pivot-row" : "pt-pivot-row pt-pivot-footer"}
    >
      <div role="rowheader" title={rowName}>
        {rowName}
      </div>
      {[...cols, undefined].map((col, c) => {
        const cell = report.lookup(row?.key ?? null, col?.key ?? null);
        if (!cell) return null;
        const name = describe(row, col, cell);
        const selected = tabRow === r && cursor.c === c;
        // Only the active target keeps a full structural address. React's
        // sibling keys are compact viewport coordinates, never source keys.
        function activate(open: boolean) {
          const rowKey = row?.key ?? null;
          const column = col?.key ?? null;
          const found = report?.lookup(rowKey, column);
          if (!found) return;
          const target = { r, c, row: rowKey, column, address: found.address };
          if (open) inspect(target, name);
          else select(target);
        }
        return (
          <div
            key={c}
            role="gridcell"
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
            {cell.matchCount ? display(cell, m, format) : "—"}
          </div>
        );
      })}
    </div>
  );
}
