import type { PretablePivotMeasure } from "@pretable/core";
import {
  asSurfaceNodes,
  isSurfaceFilterGroup,
  type SurfaceFilterNode,
} from "../filter-tree";
import {
  defaults,
  measureLabel,
  type PretablePivotMessages,
} from "../pivot/messages";
import { sameMeasure } from "../pivot/runtime";
import {
  ExcelError,
  type ExcelCell,
  type ExcelColumn,
  type ExcelFormat,
  type ExcelGroup,
  type ExcelLabels,
  type ExcelLayout,
  type ExcelNotices,
  type ExcelPreview,
  type ExcelScopeSnapshot,
  type ExcelSheet,
  type ExcelSnapshot,
  type ExcelSource,
} from "./types";
import {
  checkedFormat,
  checkedText,
  createNotices,
  excelValue,
  sheetName,
} from "./values";

const english: ExcelLabels = {
  tableSheet: "Table",
  pivotSheet: "Pivot",
  scope: "Scope",
  record: "Record",
  report: "Report",
  column: (n) => "Column " + n,
  filtered: "Matching rows",
  all: "All input rows",
};

function dimensions(layout: ExcelLayout) {
  const { rows, columns } = layout;
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows > 100000 ||
    columns > 512 ||
    rows * columns > 1200000
  )
    throw new ExcelError("too-large");
  return layout;
}

function own<T>(record: Readonly<Record<string, T>> | undefined, key: string) {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

type ApprovedReader<TRow extends object> = ExcelColumn<TRow> & {
  readonly direct?: boolean;
};
function requireField<TRow extends object>(
  columns: ReadonlyMap<string, ApprovedReader<TRow>>,
  grant: ExcelScopeSnapshot,
  requireKnownInputs: boolean,
) {
  const allowed = new Set(grant.fields);
  const approved = new Set<string>();
  const visiting = new Set<string>();
  function check(id: string) {
    if (approved.has(id)) return;
    if (!allowed.has(id) || visiting.has(id)) throw new ExcelError("denied");
    const column = columns.get(id);
    const dependencies = own(grant.computed, id);
    if ((column || requireKnownInputs) && column?.direct === undefined)
      throw new ExcelError("denied");
    if (
      (column?.direct === false || dependencies !== undefined) &&
      !Array.isArray(dependencies)
    )
      throw new ExcelError("denied");
    if (dependencies) {
      visiting.add(id);
      for (const key of dependencies) check(key);
      visiting.delete(id);
    }
    approved.add(id);
  }
  return (id: string) => {
    if (!columns.has(id)) throw new ExcelError("denied");
    check(id);
  };
}

function headers<TRow extends object>(
  columns: readonly ExcelColumn<TRow>[],
  labels: ExcelLabels,
  reserved?: string,
) {
  const used = new Set([reserved]);
  const suffixes = new Map<string, number>();
  const names = new Map<string, string>();
  for (const [i, column] of columns.entries()) {
    const raw = column.header;
    const base = checkedText(
      typeof raw === "string" && raw.trim() ? raw : labels.column(i + 1),
    );
    let title = base;
    let suffix = suffixes.get(base) ?? 2;
    while (used.has(title)) title = base + " (" + suffix++ + ")";
    suffixes.set(base, suffix);
    used.add(title);
    names.set(column.id, checkedText(title));
  }
  return (id: string) => names.get(id)!;
}

// The report uses typed keys and quotes literal margins and lookalikes.
// Keep complete labels here, even for keys truncated on the grid.
function axis(
  value: unknown,
  total: string,
  m: PretablePivotMessages,
  notices?: ExcelNotices,
) {
  if (value == null || value === "")
    return m.typed(m.blank, value === null ? "null" : typeof value);
  if (typeof value === "string") {
    checkedText(value);
    return value.trim() !== value ||
      value === total ||
      value === m.total ||
      /[()"…]|\s{2,}/.test(value)
      ? JSON.stringify(value)
      : value;
  }
  if (
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "bigint"
  ) {
    // Axis labels keep the original spelling, even for fractional keys.
    excelValue(value, { kind: "text" }, notices);
    return m.typed(String(value), typeof value);
  }
  throw new ExcelError("value");
}

interface Presentation {
  format?: ExcelFormat;
  different?: boolean;
}
function presentation<TRow extends object>(
  column: ExcelColumn<TRow>,
  grant: ExcelScopeSnapshot,
  locale: ExcelSource["locale"],
): Presentation {
  const override = own(grant.formats, column.id);
  if (override) return { format: checkedFormat(override) };
  if (column.type === "date") return { format: { kind: "date" } };
  const options = column.numberFormat;
  if (!options) return {};
  if (options.currencySign && options.currencySign !== "standard")
    return { different: true };
  const allowed = [
    "style",
    "currency",
    "currencySign",
    "maximumFractionDigits",
    "minimumFractionDigits",
  ];
  if (Object.keys(options).some((key) => !allowed.includes(key)))
    return { different: true };
  const kind = options.style ?? "decimal";
  if (kind !== "decimal" && kind !== "percent" && kind !== "currency")
    return { different: true };
  try {
    const resolved = new Intl.NumberFormat(
      typeof locale === "string" || !locale ? locale : [...locale],
      options,
    ).resolvedOptions();
    const digits = resolved.maximumFractionDigits;
    if (
      digits === undefined ||
      digits > 6 ||
      digits !== resolved.minimumFractionDigits
    )
      return { different: true };
    if (kind === "currency" && resolved.currency)
      return { format: { kind, currency: resolved.currency, digits } };
    if (kind !== "currency") return { format: { kind, digits } };
  } catch {
    /* Unsupported display options leave the underlying number intact. */
  }
  return { different: true };
}

function convert(value: unknown, style: Presentation, notices?: ExcelNotices) {
  if (notices && style.different && value != null) notices.format++;
  return excelValue(value, style.format, notices);
}

function pivotSheet<TRow extends object>(
  source: ExcelSource<TRow>,
  snapshot: ExcelSnapshot<TRow>,
  columns: ReadonlyMap<string, ExcelColumn<TRow>>,
  check: (id: string) => void,
  grant: ExcelScopeSnapshot,
  labels: ExcelLabels,
): ExcelSheet {
  const { report, authority } = source;
  if (
    !report ||
    !report.valid ||
    report.revision !== snapshot.revision ||
    !report.rows.length ||
    !report.columns.length
  )
    throw new ExcelError("unavailable");
  if (
    !authority ||
    authority.sourceId !== grant.sourceId ||
    authority.coverage !== "complete" ||
    !Array.isArray(authority.pivotFields) ||
    authority.canInspect !== true
  )
    throw new ExcelError("denied");
  const multi = "measures" in report;
  const values: readonly PretablePivotMeasure[] = multi
    ? report.measures
    : [report.config.measure];
  const headerRows = multi ? 2 : 1;
  const layout = dimensions({
    view: "pivot",
    name: sheetName(labels.pivotSheet),
    rows: headerRows + report.rows.length + 1,
    columns: 1 + (report.columns.length + 1) * values.length,
    headerRows,
    totalRows: 1,
    totalColumns: values.length,
  });
  const used = new Set([report.config.rows, report.config.columns]);
  for (const measure of values) {
    if (!grant.measures?.some((allowed) => sameMeasure(allowed, measure)))
      throw new ExcelError("denied");
    if (measure.kind !== "count") used.add(measure.field);
  }
  for (const id of used) {
    check(id);
    if (!authority.pivotFields.includes(id)) throw new ExcelError("denied");
  }
  const label = headers(
    Array.from(used, (id) => columns.get(id)!),
    labels,
  );
  const m = { ...defaults, ...source.pivotMessages };
  const measures = values.map((v) =>
    checkedText(
      multi && v.kind === "count"
        ? (source.pivotMessages?.countRecords ??
            source.pivotMessages?.count ??
            defaults.countRecords)
        : measureLabel(m, label, v),
    ),
  );
  const styles: Presentation[] = values.map((v) =>
    v.kind === "count"
      ? { format: { kind: "integer" } }
      : presentation(columns.get(v.field)!, grant, source.locale),
  );
  const rowLabel = label(report.config.rows);
  const all = m.all(rowLabel);
  const total = multi ? m.total : m.all(label(report.config.columns));
  // Capture the existing arrays by reference. Each report getter independently
  // checks live authority. A lookup does the same for numeric positions.
  const axes = { rows: report.rows, columns: report.columns };
  const valuesWithKeys = multi ? report.measures : [];
  const lookup = multi
    ? (x: string | null, y: string | null, i: number) =>
        report.lookup(x, y, valuesWithKeys[i]!.key)
    : (x: string | null, y: string | null) => report.lookup(x, y);
  const corner = multi
    ? label(report.config.columns)
    : rowLabel + " · " + measures[0];
  const cell = (r: number, c: number, notices?: ExcelNotices): ExcelCell => {
    if ((r < headerRows || !c) && !report.valid) throw new ExcelError("stale");
    const row = axes.rows[r - headerRows];
    const column = axes.columns[Math.floor((c - 1) / values.length)];
    const index = (c - 1) % values.length;
    if (r < headerRows) {
      if (!c) return excelValue(r === 0 ? corner : rowLabel);
      return excelValue(
        r === 1
          ? measures[index]
          : column
            ? axis(column.value, total, m, notices)
            : total,
      );
    }
    if (!c) return excelValue(row ? axis(row.value, all, m, notices) : all);
    const x = row?.key ?? null;
    const y = column?.key ?? null;
    const result = lookup(x, y, index);
    if (!result) throw new ExcelError("stale");
    if (!result.matchCount) return { kind: "blank" };
    if (result.value === null || !result.contributorCount)
      return excelValue(m.noNumbers);
    if (Number.isNaN(result.value)) {
      if (notices) notices.nonFinite++;
      return excelValue(m.indeterminate);
    }
    return convert(result.value, styles[index]!, notices);
  };
  return {
    layout,
    records: report.rows.length,
    measures,
    allInput: false,
    *validate() {
      if (!report.valid) throw new ExcelError("stale");
    },
    cell,
  };
}

function tableSheet<TRow extends object>(
  source: ExcelSource<TRow>,
  snapshot: ExcelSnapshot<TRow>,
  columns: ReadonlyMap<string, ExcelColumn<TRow>>,
  check: (id: string) => void,
  grant: ExcelScopeSnapshot,
  labels: ExcelLabels,
  guard?: () => void,
): ExcelSheet {
  const grouped = snapshot.query.rowGroups;
  const aggregateIds = snapshot.aggregateColumnIds;
  if (grouped.length) {
    const policy =
      source.mode === "rows"
        ? (source.aggregateFilteredRows ?? false)
        : grant.groups?.revision === snapshot.revision
          ? grant.groups.aggregateFilteredRows
          : undefined;
    if (
      typeof policy !== "boolean" ||
      !aggregateIds ||
      (policy && aggregateIds.length)
    )
      throw new ExcelError("group-scope");
  }
  const scopes = (["filtered", "all"] as const).filter(
    (scope) => source.summaries?.[scope],
  );
  const scopeColumn = Number(grouped.length > 0 || scopes.length > 0);
  const visible: ExcelColumn<TRow>[] = [];
  let headerRows = 1;
  for (const pin of ["left", undefined, "right"] as const) {
    for (const entry of source.layout) {
      if (entry.hidden || entry.pinned !== pin) continue;
      const column = columns.get(entry.id);
      if (
        !column ||
        (source.hideGroupedColumns &&
          grouped.some((g) => g.columnId === entry.id))
      )
        continue;
      check(entry.id);
      visible.push(column);
      if (visible.length + scopeColumn > 512) throw new ExcelError("too-large");
      headerRows = Math.max(
        headerRows,
        (source.paths?.get(entry.id)?.length ?? 0) + 1,
      );
    }
  }
  if (!visible.length) throw new ExcelError("unavailable");
  const layout = dimensions({
    view: "table",
    name: sheetName(labels.tableSheet),
    rows: snapshot.visibleRowCount + headerRows + scopes.length,
    columns: visible.length + scopeColumn,
    headerRows,
    totalRows: scopes.length,
    totalColumns: 0,
  });

  if (grouped.length || scopes.length) {
    for (const column of visible) {
      // A custom reducer receives the whole row. A grant for its value
      // accessor is insufficient to approve everything the reducer reads.
      if (column.aggregate === "custom") throw new ExcelError("denied");
      if (
        column.aggregate === "count" &&
        !grant.measures?.some((v) => v.kind === "count")
      )
        throw new ExcelError("denied");
    }
  }
  for (const scope of scopes) {
    if (!grant.summaries?.includes(scope)) throw new ExcelError("denied");
    const descriptor = source.summaries![scope]!;
    if (
      descriptor.authority !== "engine" ||
      descriptor.completeness === "partial"
    )
      throw new ExcelError("unavailable");
  }
  const captions = scopes.map((scope) => {
    const custom = source.summaries?.[scope]?.label;
    return custom?.trim() ? custom : labels[scope];
  });
  const collision = captions.length === 2 && captions[0] === captions[1];
  const summaries = scopes.map((scope, index) => {
    const answer = snapshot.getSummary?.(scope);
    if (
      !answer ||
      answer.scope !== scope ||
      aggregateIds?.some((id) => !Object.hasOwn(answer.values, id))
    )
      throw new ExcelError("unavailable");
    return {
      values: answer.values,
      label: collision ? labels[scope] : captions[index]!,
    };
  });
  const label = headers(
    visible,
    labels,
    scopeColumn ? labels.scope : undefined,
  );
  const groupName = headers(
    grouped.map((g) => columns.get(g.columnId)!),
    labels,
  );
  const m = { ...defaults, ...source.pivotMessages };
  const styles = visible.map((column) => {
    const base = presentation(column, grant, source.locale);
    const custom: Presentation =
      column.type === "date"
        ? { different: true, format: { kind: "date" } }
        : { different: true };
    const aggregate: Presentation =
      column.aggregate === "count" ? { format: { kind: "integer" } } : base;
    const customAggregate: Presentation =
      column.aggregate === "count" ? { ...aggregate, different: true } : custom;
    const override = own(grant.formats, column.id);
    return {
      data: column.format && !override ? custom : base,
      summary: column.formatSummary && !override ? customAggregate : aggregate,
      group: column.formatAggregate && !override ? customAggregate : aggregate,
    };
  });
  const read = (index: number) => {
    const row = snapshot.rowAt(index);
    if (!row) throw new ExcelError("stale");
    if (row.kind === "group") {
      if (!row.expanded) throw new ExcelError("collapsed");
      if (!grouped.some((g) => g.columnId === row.columnId))
        throw new ExcelError("denied");
    }
    return row;
  };
  function groupPath(row: ExcelGroup, notices?: ExcelNotices) {
    const parts: string[] = [];
    let part: ExcelGroup | undefined = row;
    let length = 0;
    while (part) {
      const name = groupName(part.columnId);
      if (!name || parts.length >= grouped.length)
        throw new ExcelError("unavailable");
      const title = name + " · " + axis(part.value, labels.record, m, notices);
      if ((length += title.length) > 32767) throw new ExcelError("value");
      parts.push(title);
      part = snapshot.parentGroupOf({ kind: "group", groupId: part.groupId });
    }
    return parts.reverse().join(" / ");
  }
  let validated = !grouped.length;
  let lastIndex = -1;
  let lastRow: ReturnType<typeof read> | undefined;
  return {
    layout,
    records: snapshot.visibleDataRowCount,
    measures: [],
    allInput: scopes.includes("all"),
    *validate() {
      if (validated) return;
      for (let i = 0; i < snapshot.visibleRowCount; i++) {
        read(i);
        yield;
      }
      validated = true;
    },
    cell(row, column, notices) {
      if (!validated) throw new ExcelError("busy");
      const index = column - scopeColumn;
      const leaf = visible[index];
      if (row < headerRows) {
        if (!leaf) return excelValue(labels.scope);
        const path = source.paths?.get(leaf.id);
        const ancestor =
          row === headerRows - 1
            ? undefined
            : path?.[Math.min(row, path.length - 1)];
        const heading = ancestor?.header ?? label(leaf.id);
        return excelValue(heading || labels.report);
      }
      const offset = row - headerRows;
      const summary = summaries[offset - snapshot.visibleRowCount];
      if (!summary && offset !== lastIndex) {
        lastRow = read(offset);
        lastIndex = offset;
      }
      const body = summary ? undefined : lastRow;
      if (!leaf) {
        const result = excelValue(
          summary?.label ??
            (body?.kind === "group" ? groupPath(body, notices) : labels.record),
        );
        if (body?.kind === "group") result.margin = true;
        return result;
      }
      const style = styles[index]!;
      if (body?.kind === "data") {
        const accessor = leaf.accessor ?? leaf.value;
        if (!accessor) throw new ExcelError("unavailable");
        let value;
        try {
          value = accessor(body.row);
        } catch {
          throw new ExcelError("value");
        }
        guard?.();
        return convert(value, style.data, notices);
      }
      const values =
        summary?.values ??
        (body?.kind === "group" ? body.aggregates : undefined);
      const value = own(values, leaf.id);
      if (notices && Number.isNaN(value)) notices.nonFinite++;
      const result = Number.isNaN(value)
        ? excelValue(m.indeterminate)
        : convert(value, summary ? style.summary : style.group, notices);
      result.margin = true;
      return result;
    },
  };
}

// canPivot() normally certifies local authority. A committed Quick Filter
// deliberately disables Pivot, but its bound table can still be exported.
export function hasExcelSource<Row extends object>(
  source: Pick<ExcelSource<Row>, "model" | "view" | "quickFilter">,
) {
  const { snapshot } = source.model.getState();
  if (!snapshot.query.quickFilterText)
    return source.model.canPivot?.() === true;
  return (
    source.view === "table" &&
    !!source.quickFilter?.columns.length &&
    source.quickFilter.scope === snapshot.ɵquickFilterScope
  );
}

export function projectSheet<TRow extends object>(
  source: ExcelSource<TRow>,
  grant: ExcelScopeSnapshot,
  labels?: Partial<ExcelLabels>,
  guard?: () => void,
): ExcelSheet {
  if (
    !source.sourceId?.trim() ||
    grant.sourceId !== source.sourceId ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.views) ||
    !grant.views.includes(source.view) ||
    !Array.isArray(grant.fields) ||
    (grant.measures !== undefined && !Array.isArray(grant.measures)) ||
    (grant.summaries !== undefined && !Array.isArray(grant.summaries))
  )
    throw new ExcelError("denied");
  if (
    source.complete !== true ||
    grant.coverage !== "complete" ||
    !hasExcelSource(source)
  )
    throw new ExcelError("unavailable");
  const { snapshot, status } = source.model.getState();
  if (source.busy || status.kind === "rebuilding") throw new ExcelError("busy");
  if (status.kind !== "ready") throw new ExcelError("unavailable");
  // Capture each reader once. A copied accessorKey is presentation metadata,
  // and getColumns() can predate changes to the committed derivations.
  const readers = new Map(
    source.columns.map((c) => [c.id, c.accessor ?? c.value]),
  );
  const evidence = source.model.ɵcolumnSources?.(snapshot.revision, readers);
  if (!evidence) throw new ExcelError("unavailable");
  const columns = new Map<string, ApprovedReader<TRow>>();
  for (const column of source.columns) {
    const id = column.id;
    const current = evidence.get(id);
    columns.set(id, {
      ...column,
      accessor: readers.get(id),
      direct: current?.direct,
      aggregate: current?.aggregate,
    });
  }
  const filtered = !!snapshot.query.quickFilterText;
  const check = requireField(columns, grant, filtered);
  if (filtered) {
    for (const { id, custom } of source.quickFilter!.columns) {
      if (custom && !Array.isArray(own(grant.computed, id)))
        throw new ExcelError("denied");
      check(id);
    }
  }
  function filter(node: SurfaceFilterNode) {
    if (isSurfaceFilterGroup(node)) node.children.forEach(filter);
    else check(node.columnId);
  }
  asSurfaceNodes(snapshot.query.filters).forEach(filter);
  for (const item of snapshot.query.sort) check(item.columnId);
  for (const item of snapshot.query.rowGroups) check(item.columnId);
  const names = { ...english, ...labels };
  const sheet =
    source.view === "pivot"
      ? pivotSheet(source, snapshot, columns, check, grant, names)
      : tableSheet(source, snapshot, columns, check, grant, names, guard);
  const { rows, columns: width, totalRows, totalColumns } = sheet.layout;
  guard?.();
  return {
    ...sheet,
    cell(row, column, notices) {
      if (
        !Number.isInteger(row) ||
        row < 0 ||
        row >= rows ||
        !Number.isInteger(column) ||
        column < 0 ||
        column >= width
      )
        throw new ExcelError("unavailable");
      const result = sheet.cell(row, column, notices);
      if (row >= rows - totalRows || column >= width - totalColumns)
        result.margin = true;
      return result;
    },
  };
}

function sample(length: number, limit: number, totals: number) {
  const count = Math.min(length, limit);
  return Array.from({ length: count }, (_, i) =>
    i < count - totals ? i : length - count + i,
  );
}
export function previewSheet(
  sheet: ExcelSheet,
  guard?: () => void,
): ExcelPreview {
  const layout = sheet.layout;
  const rows = sample(
    layout.rows,
    layout.headerRows + 5 + layout.totalRows,
    layout.totalRows,
  );
  const columns = sample(layout.columns, 8, layout.totalColumns);
  const notices = createNotices();
  const cells = rows.map((r) =>
    columns.map((c) => {
      guard?.();
      return sheet.cell(r, c, notices);
    }),
  );
  guard?.();
  return {
    rows,
    columns,
    cells,
    notices,
    omittedRows: layout.rows - rows.length,
    omittedColumns: layout.columns - columns.length,
  };
}
