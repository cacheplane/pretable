import type {
  PretableHistoryController,
  PretableRowId,
  PretableRowModel,
} from "@pretable/core";
import type { BatchBridge } from "@pretable-internal/row-model";
import { isValidDateValue } from "@pretable-internal/calendar-date";
import { isSyntheticColumnId } from "../constants";
import type { PretableColumn } from "../types";
import type { PretableBatchEdit } from "./types";

type Column<Row extends object> = PretableColumn<Row> & {
  readonly accessor?: (row: Row) => unknown;
  readonly accessorKey?: string;
  readonly setValue?: unknown;
};

function readable<Row extends object>(column: Column<Row>, id: string) {
  return (
    column.id === id &&
    (column.accessorKey ?? id) === id &&
    !!column.accessor &&
    column.value === column.accessor &&
    column.setValue === undefined &&
    column.render === undefined &&
    column.format === undefined &&
    column.parseEditValue === undefined &&
    column.formatEditValue === undefined &&
    column.renderEditor === undefined
  );
}

export function assertBatchEdit<Row extends object, Id extends PretableRowId>(
  grant: PretableBatchEdit<Id>,
  schema: readonly Column<Row>[],
  history: PretableHistoryController<Row, Id> | undefined,
) {
  if (
    grant?.coverage !== "complete" ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.columnIds) ||
    !grant.columnIds.length ||
    typeof grant.rowLabel !== "function" ||
    (typeof grant.owner !== "string" && !Number.isFinite(grant.owner))
  ) {
    throw new TypeError(
      "batchEdit requires complete coverage, an owner, nonnegative generation, column IDs and an authorized rowLabel.",
    );
  }
  const bridge = history as Partial<BatchBridge<Row, Id>> | undefined;
  const access =
    history?.supportsBatchEdit === true &&
    bridge?.ɵcaptureBatchAccess?.(grant.owner);
  if (!access)
    throw new TypeError(
      "batchEdit requires a matching history owner with atomic batch support.",
    );
  const fields = new Map<string, Column<Row>>();
  for (const id of grant.columnIds) {
    const column = schema.find((c) => c.id === id);
    if (
      !column ||
      !id ||
      typeof id !== "string" ||
      id === "id" ||
      isSyntheticColumnId(id) ||
      fields.has(id) ||
      !readable(column, id) ||
      (column.editable !== true && typeof column.editable !== "function") ||
      !["text", "number", "date", "enum", "boolean"].includes(
        column.type ?? "text",
      ) ||
      (column.type === "enum" && !column.options?.length)
    )
      throw new TypeError(
        "batchEdit.columnIds must name unique editable direct data fields with built-in editors and formatting.",
      );
    fields.set(id, column);
  }
  // Keep independent evidence even if a consumer mutates a column or grant in place.
  const { generation, owner, rowLabel } = grant;
  const proof = Array.from(fields, ([id, column]) => ({
    id,
    column,
    position: schema.indexOf(column),
    accessor: column.accessor,
    type: column.type,
    options: column.options?.map((o) => o.value),
  }));
  // An ungranted column can become a second writer in place. Check the
  // schema once per guard, independently of the number of draft cells.
  const positions = new Map(proof.map(({ id, position }) => [id, position]));
  function uniqueWriters() {
    if (schema.length === fields.size) return true; // every slot is pinned by proof
    for (let index = 0; index < schema.length; index++) {
      const column = schema[index]!;
      const granted = positions.get(column.id);
      if (granted !== undefined) {
        if (granted !== index) return false;
      } else if (column.editable && fields.has(column.accessorKey ?? column.id))
        return false;
    }
    return true;
  }
  if (!uniqueWriters())
    throw new TypeError(
      "batchEdit requires one writable column for each granted field.",
    );
  function current() {
    return (
      grant.generation === generation &&
      Object.is(grant.owner, owner) &&
      grant.rowLabel === rowLabel &&
      grant.coverage === "complete" &&
      proof.length === grant.columnIds.length &&
      uniqueWriters() &&
      proof.every(
        ({ id, column, position, accessor, type, options }, i) =>
          grant.columnIds[i] === id &&
          schema[position] === column &&
          readable(column, id) &&
          column.type === type &&
          column.accessor === accessor &&
          options?.length === column.options?.length &&
          (!options ||
            options.every((v, j) => column.options?.[j]?.value === v)),
      )
    );
  }
  return { access, fields, current };
}

export function directFields<Row extends object, Id extends PretableRowId>(
  model: Pick<PretableRowModel<Row, Id, unknown>, "ɵcolumnSources">,
  revision: number,
  fields: ReadonlyMap<string, Column<Row>>,
) {
  const readers = new Map<string, unknown>();
  for (const [id, column] of fields) readers.set(id, column.accessor);
  const sources = model.ɵcolumnSources?.(revision, readers);
  for (const id of readers.keys()) if (!sources?.get(id)?.direct) return false;
  return true;
}

export type Scalar = string | number | boolean | null;

export function validValue<Row extends object>(
  column: Column<Row>,
  value: unknown,
): value is Scalar {
  switch (column.type) {
    case "number":
      return value === null || Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return (
        value === null || (typeof value === "string" && isValidDateValue(value))
      );
    case "enum":
      return (
        value === null ||
        (typeof value === "string" &&
          column.options?.some((o) => o.value === value) === true)
      );
    default:
      return typeof value === "string";
  }
}
