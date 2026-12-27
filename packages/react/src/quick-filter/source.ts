import type {
  PretableQuickFilter,
  PretableRowId,
  PretableRowModel,
} from "@pretable/core";
import { isSyntheticColumnId } from "../constants";
import { sameColumn } from "../find/source";
import type { PretableLocale } from "../locale";
import { formatCellValue, resolveCellValue } from "../rendering";
import type { PretableColumn } from "../types";
import {
  formatDataCellValue,
  type ValueFormatterRegistry,
} from "../value-formatting";

type Column<Row extends object> = PretableColumn<Row> & {
  readonly accessor?: (row: Row) => unknown;
};

export interface QuickFilterSource<Row extends object, Columns> {
  model: PretableRowModel<Row, PretableRowId, Columns>;
  grant: PretableQuickFilter<Row>;
  schema: readonly Column<Row>[];
  displayed: readonly Column<Row>[];
  customBody: boolean;
  locale?: PretableLocale;
  formatters: ValueFormatterRegistry;
}

export interface Presentation<Row extends object> {
  scope: object;
  locale: string;
  displayLocale?: PretableLocale;
  grant: PretableQuickFilter<Row>;
  invalid: boolean;
  columns: readonly {
    id: string;
    accessor: unknown;
    definition: Column<Row>;
    custom: boolean;
    read?: (row: Row) => string | null;
  }[];
}

// Use grant order so moving or pinning a leaf cannot change the predicate.
// Verify the entire grant before constructing any readers, including hidden
// leaves that can reappear without the host replacing its grant.
export function presentationFor<Row extends object, Columns>(
  {
    model,
    grant,
    schema,
    displayed,
    customBody,
    locale: displayLocale,
    formatters,
  }: QuickFilterSource<Row, Columns>,
  locale: string,
  previous: Presentation<Row> | undefined,
): Presentation<Row> {
  const definitions = new Map(schema.map((column) => [column.id, column]));
  const visible = new Map(displayed.map((column) => [column.id, column]));
  const readers = new Map(
    schema.map((column) => [column.id, column.accessor ?? column.value]),
  );
  const { snapshot, status } = model.getState();
  const evidence =
    status.kind === "ready"
      ? model.ɵcolumnSources?.(snapshot.revision, readers)
      : undefined;
  // Errors and in-flight rebuilds cannot certify new readers. Keep only
  // previously verified accessors until the committed schema can check
  // replacements. A failed reader still needs its existing scope for Retry.
  const retained =
    !evidence && previous?.grant === grant
      ? new Map(previous.columns.map((column) => [column.id, column]))
      : undefined;
  const invalid = {
    scope: {},
    locale,
    displayLocale,
    grant,
    invalid: true,
    columns: [],
  };
  if (definitions.size !== schema.length || visible.size !== displayed.length)
    return invalid;
  const columns: Presentation<Row>["columns"][number][] = [];
  for (const rule of grant.columns) {
    const { id } = rule;
    const column = definitions.get(id);
    const accessor = readers.get(id);
    if (
      !column ||
      isSyntheticColumnId(id) ||
      typeof accessor !== "function" ||
      (evidence && !evidence.has(id)) ||
      (column.value === undefined
        ? evidence && !evidence.get(id)?.direct
        : column.value !== accessor) ||
      (rule.source === "display" && (column.render || customBody))
    )
      return invalid;
    const drawn = visible.get(id);
    if (!drawn || column.filterable === false || column.type === "boolean")
      continue;
    if (!evidence) {
      const prior = retained?.get(id);
      if (
        !prior ||
        prior.accessor !== accessor ||
        prior.definition.value !== column.value
      )
        return invalid;
    }
    if (!sameColumn(column, drawn)) return invalid;
    // Both callbacks receive the whole row. Excel must authorize their
    // dependencies even when the column accessor is a direct field.
    const source = {
      id,
      accessor,
      definition: column,
      custom: !!rule.getText || !!column.format,
    };
    if (rule.getText) columns.push(source);
    else
      columns.push({
        ...source,
        read(row) {
          const value = resolveCellValue(row, column);
          if (value === null || value === undefined || value === "")
            return null;
          return formatDataCellValue({
            value,
            row,
            column,
            valueFormatters: formatters,
            fallback: formatCellValue,
          });
        },
      });
  }
  return { scope: {}, locale, displayLocale, grant, invalid: false, columns };
}

export function samePresentation<Row extends object>(
  a: Presentation<Row>,
  b: Presentation<Row>,
) {
  return (
    a.grant === b.grant &&
    a.locale === b.locale &&
    a.displayLocale === b.displayLocale &&
    a.invalid === b.invalid &&
    a.columns.length === b.columns.length &&
    a.columns.every((column, i) =>
      sameColumn(column.definition, b.columns[i]!.definition),
    )
  );
}

export function overLimit(text: string, locale: string) {
  if (text.length > 512) return true;
  return (
    new Set(
      text
        .trim()
        .split(/\s+/)
        .map((term) => term.normalize("NFC").toLocaleLowerCase(locale)),
    ).size > 32
  );
}
