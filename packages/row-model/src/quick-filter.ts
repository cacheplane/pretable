import type { PretableRowId } from "./column-types";
import { sameAccessor } from "./direct-accessor";
import {
  PretableReentrantMutationError,
  PretableRowModelError,
} from "./errors";

/** One authorized data column. Custom text must be pure and synchronous. @public */
export type PretableQuickFilterColumn<
  Row extends object,
  RowId extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> = { readonly id: ColumnId } & (
  | { readonly source: "display"; readonly getText?: never }
  | {
      readonly source?: never;
      getText(input: {
        readonly row: Row;
        readonly rowId: RowId;
        readonly columnId: ColumnId;
      }): string | null;
    }
);

/** Authorizes Quick Filter over the complete local input. @public */
export interface PretableQuickFilter<
  Row extends object,
  RowId extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> {
  readonly coverage: "complete";
  readonly columns: readonly PretableQuickFilterColumn<Row, RowId, ColumnId>[];
  /** Advance when access, masks or reader semantics change. */
  readonly generation: number;
}

export function captureGrant<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(
  grant: PretableQuickFilter<Row, RowId, Id>,
  schema: readonly unknown[],
): PretableQuickFilter<Row, RowId, Id> {
  if (
    grant?.coverage !== "complete" ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.columns)
  )
    throw new TypeError("Invalid Quick Filter grant.");
  const ids = new Set(schema.map((column) => (column as { id: string }).id));
  const columns = Array.from(
    grant.columns,
    ({ id, source, getText }: PretableQuickFilterColumn<Row, RowId, Id>) => {
      if (!ids.delete(id))
        throw new TypeError("Unknown or duplicate Quick Filter column.");
      if (source === "display" && getText === undefined)
        return Object.freeze({ id, source });
      if (source === undefined && typeof getText === "function")
        return Object.freeze({ id, getText });
      throw new TypeError("Invalid Quick Filter text source.");
    },
  );
  return Object.freeze({
    coverage: "complete",
    generation: grant.generation,
    columns: Object.freeze(columns),
  });
}

export function captureQuickFilterText(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== "string" || value.length > 512)
    throw new TypeError("Quick Filter requires at most 512 UTF-16 code units.");
  return value.trim() ? value : undefined;
}

type Reader = (row: object, rowId: PretableRowId) => string | null;
type Schema = readonly { readonly id: string; readonly accessor: unknown }[];

export interface QuickFilterBinding {
  readonly scope: object;
  readonly locale: string;
  readonly readers: readonly Reader[];
  validate(schema: Schema): void;
  retire(): void;
}

/** A held initial request admits no rows, even if a caller acquires summaries. */
export const awaitingBinding: QuickFilterBinding = {
  scope: {},
  locale: "en",
  readers: [],
  validate() {},
  retire() {},
};

export function createBinding<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(
  grant: PretableQuickFilter<Row, RowId, Id>,
  presentation: {
    readonly scope: object;
    readonly locale: string;
    readonly columns: readonly {
      readonly id: string;
      readonly accessor: unknown;
      readonly read?: (row: Row, rowId: RowId) => string | null;
    }[];
  },
  schema: Schema,
): QuickFilterBinding {
  const { scope, locale } = presentation;
  if (!scope || typeof scope !== "object" || typeof locale !== "string")
    throw new TypeError("Invalid Quick Filter presentation.");
  "".toLocaleLowerCase(locale);
  const rules = new Map<string, PretableQuickFilterColumn<Row, RowId, Id>>(
    grant.columns.map((column) => [column.id, column]),
  );
  const accessors = new Map<string, unknown>();
  const readers = Array.from(
    presentation.columns,
    ({ id, accessor, read }): Reader => {
      const rule = rules.get(id);
      if (!rule || accessors.has(id))
        throw new TypeError("Invalid Quick Filter column.");
      accessors.set(id, accessor);
      if (rule.source === "display" && typeof read === "function")
        return read as Reader;
      if (rule.getText && read === undefined)
        return (row, rowId) =>
          rule.getText({
            row: row as Row,
            rowId: rowId as RowId,
            columnId: rule.id,
          });
      throw new TypeError("Invalid Quick Filter reader.");
    },
  );
  const binding = Object.freeze({
    scope,
    locale,
    readers,
    validate(columns: Schema) {
      for (const [id, accessor] of accessors) {
        if (
          typeof accessor !== "function" ||
          !sameAccessor(
            accessor,
            columns.find((column) => column.id === id)?.accessor,
          )
        )
          throw new TypeError(
            "Quick Filter reader does not match the current column.",
          );
      }
    },
    retire() {
      readers.length = 0;
      accessors.clear();
    },
  });
  binding.validate(schema);
  return binding;
}

const ascii = /^[\u0000-\u007f]*$/;

export function compileQuickFilter(text: string, binding: QuickFilterBinding) {
  if (binding === awaitingBinding) return () => false;
  const { locale, readers } = binding;
  if (!readers.length) throw new TypeError("No filterable columns.");
  const simple = "I".toLocaleLowerCase(locale) === "i";
  const fold = (value: string) =>
    simple && ascii.test(value)
      ? value.toLowerCase()
      : value.normalize("NFC").toLocaleLowerCase(locale);
  const terms = [...new Set(text.trim().split(/\s+/).map(fold))];
  if (terms.length > 32)
    throw new TypeError("Quick Filter accepts at most 32 distinct terms.");
  // One bit per missing term. Bitwise operators are signed, including bit 31.
  const mask = terms.length === 32 ? -1 : (1 << terms.length) - 1;
  return (row: object, rowId: PretableRowId): boolean => {
    let missing = mask;
    try {
      for (const read of readers) {
        const value = read(row, rowId);
        if (value === null || value === "") continue;
        if (typeof value !== "string") throw new TypeError();
        const cell = fold(value);
        for (let bits = missing; bits; bits &= bits - 1) {
          const bit = bits & -bits;
          if (cell.includes(terms[31 - Math.clz32(bit)]!)) missing ^= bit;
        }
        if (!missing) return true;
      }
    } catch (error) {
      if (error instanceof PretableReentrantMutationError) throw error;
      throw new PretableRowModelError(
        "accessor-failed",
        "Quick Filter text unavailable.",
        { operation: "set-query" },
      );
    }
    return false;
  };
}
