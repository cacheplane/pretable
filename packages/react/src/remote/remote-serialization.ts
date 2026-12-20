import type {
  PretableRemoteModelSnapshot,
  PretableRemoteNode,
} from "@pretable/core";
import { isSyntheticColumnId } from "../constants";
import {
  clipboardHtml,
  clipboardHtmlCell,
  clipboardHtmlTable,
  escapeTsvField,
} from "../copy";
import {
  CSV_BOM,
  DEFAULT_CSV_OPTIONS,
  escapeCsvField,
  writeCsvField,
  type PretableCsvFile,
  type PretableCsvOmission,
} from "../csv";
import { buildExportFileName } from "../save-file";
import type { ValueFormatterRegistry } from "../value-formatting";
import { groupText, remoteCell, type ReadColumn } from "./remote-text";
import {
  loadedRectangle,
  selectionKey,
  type Cell,
  type LeafId,
  type Rectangle,
} from "./selection";

interface Options<Row extends object> {
  snapshot: PretableRemoteModelSnapshot<Row>;
  columns: readonly ReadColumn<Row>[];
  formatters: ValueFormatterRegistry;
  aggregateId(id: string): string;
}

// A range starting on an aggregate must preserve that value, even in its first cell.
function serializeCell<Row extends object>(
  { formatters, aggregateId }: Options<Row>,
  node: PretableRemoteNode<Row>,
  expanded: boolean,
  column: ReadColumn<Row>,
  labelColumn: boolean,
) {
  if (node.kind === "leaf") return remoteCell(node.row, column, formatters);
  const aggregate = groupText(
    node,
    expanded,
    column,
    aggregateId(column.id),
    formatters,
  );
  const text = labelColumn
    ? [node.label, aggregate].filter(Boolean).join(" · ")
    : aggregate;
  return { text, raw: undefined };
}

export function remoteCopy<Row extends object>(
  options: Options<Row> & {
    range: Rectangle | undefined;
    focused: Cell | undefined;
  },
) {
  const { snapshot, range, focused } = options;
  if (snapshot.status.state !== "ready") return;
  const start = range
    ? { row: range.startRow, column: range.startColumn }
    : focused;
  const end = range ? { row: range.endRow, column: range.endColumn } : focused;
  if (!start || !end) return;
  const bounds = loadedRectangle(snapshot, start, end, options.columns.length);
  if (!bounds) return;
  const columns = options.columns
    .slice(bounds.startColumn, bounds.endColumn + 1)
    .filter((c) => !isSyntheticColumnId(c.id));
  if (!columns.length) return;
  const lines: string[] = [];
  let body = "";
  for (let row = bounds.startRow; row <= bounds.endRow; row++) {
    const slot = snapshot.readSlot(row);
    if (slot?.kind !== "loaded") return;
    const { node } = slot;
    const expanded =
      node.kind === "group" &&
      snapshot.getAncestorIds?.(row + 1)[0] === node.id;
    const fields: string[] = [];
    body += "<tr>";
    for (const column of columns) {
      const { text } = serializeCell(
        options,
        node,
        expanded,
        column,
        column === options.columns[0],
      );
      fields.push(escapeTsvField(text));
      body += clipboardHtmlCell(text, column.type);
    }
    body += "</tr>";
    lines.push(fields.join("\t"));
  }
  return {
    text: lines.join("\n"),
    html: clipboardHtml([clipboardHtmlTable(body)]),
  };
}

export function remoteCsv<Row extends object>(
  options: Options<Row> & {
    selectedIds?: readonly LeafId[];
  },
) {
  const { snapshot, selectedIds } = options;
  if (snapshot.status.state !== "ready" || selectedIds?.length === 0) return;
  const columns = options.columns.filter((c) => !isSyntheticColumnId(c.id));
  if (!columns.length) return;
  const selected = selectedIds && new Set(selectedIds.map(selectionKey));
  const { delimiter } = DEFAULT_CSV_OPTIONS;
  const lines = [
    columns
      .map((c) => escapeCsvField(c.header || c.id, delimiter))
      .join(delimiter),
  ];
  let loaded = 0;
  let collapsed = 0;
  // Only visible materialized entries count. Cached descendants of a collapsed
  // group cannot fill a gap elsewhere in the expanded projection.
  for (const { index, node } of snapshot.loadedEntries()) {
    loaded++;
    const expanded =
      node.kind === "group" &&
      snapshot.getAncestorIds?.(index + 1)[0] === node.id;
    if (node.kind === "group" && node.childCount > 0 && !expanded) collapsed++;
    if (
      selected &&
      (node.kind !== "leaf" || !selected.delete(selectionKey(node.id)))
    )
      continue;
    const fields = columns.map((column, i) => {
      const { text, raw } = serializeCell(
        options,
        node,
        expanded,
        column,
        i === 0,
      );
      return writeCsvField(
        text,
        { type: column.type, raw, columnId: column.id },
        delimiter,
      );
    });
    lines.push(fields.join(delimiter));
  }
  const rowCount = lines.length - 1;
  if (!rowCount && (selected || snapshot.displayCount)) return;
  const omissions: PretableCsvOmission[] = [];
  const reasons: string[] = [];
  if (loaded < snapshot.displayCount || selected?.size) {
    omissions.push({ kind: "unloaded-rows", scope: "loaded" });
    reasons.push(
      selected?.size
        ? `${selected.size} unloaded selected ${selected.size === 1 ? "row" : "rows"} omitted`
        : "unloaded rows omitted",
    );
  }
  if (collapsed) {
    omissions.push({
      kind: "collapsed-groups",
      expansionOverrideCount: collapsed,
    });
    reasons.push("rows in collapsed groups omitted");
  }
  const file: PretableCsvFile = {
    text: CSV_BOM + lines.join("\r\n"),
    scope: omissions.length ? "loaded" : "all",
    rowCount,
    omissions,
    complete: omissions.length === 0,
  };
  const filename = buildExportFileName({
    name: selected ? "selected" : "export",
    date: new Date(),
    complete: file.complete,
  });
  const scope = selected ? "loaded selected" : "loaded";
  const message =
    `${rowCount} ${scope} ${rowCount === 1 ? "row" : "rows"} exported.` +
    (file.complete ? "" : ` Partial file with ${reasons.join(" and ")}.`);
  return { file, filename, message };
}
