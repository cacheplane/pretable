import { useRemoteScrollMirror } from "./use-remote-scroll-mirror";
import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
  PretableSummaryScope,
} from "@pretable/core";
import {
  createElement,
  useEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import { resolveColumnAlign } from "../column-align";
import { defaultCoerceForCopy } from "../copy";
import { defaultMessages as messages } from "../messages";
import {
  formatSummaryValue,
  type ValueFormatterRegistry,
} from "../value-formatting";
import type { ReadColumn } from "./remote-text";

interface SummaryProps<Row extends object, Columns> {
  model: PretableRemoteModel<Row, Columns>;
  snapshot: PretableRemoteModelSnapshot<Row>;
  columns: readonly ReadColumn<Row>[];
  formatters: ValueFormatterRegistry;
  aggregateId: (id: string) => string;
  track: CSSProperties;
  viewportRef: RefObject<HTMLDivElement | null>;
}

export function RemoteSummaries<Row extends object, Columns>({
  scopes,
  ...props
}: SummaryProps<Row, Columns> & { scopes: readonly PretableSummaryScope[] }) {
  return (
    <div
      data-pretable-remote-content=""
      data-pretable-summaries=""
      style={{ minWidth: 0, overflow: "hidden" }}
    >
      {Array.from(new Set(scopes), (scope) => (
        <SummaryTable key={scope} scope={scope} {...props} />
      ))}
    </div>
  );
}

function SummaryTable<Row extends object, Columns>({
  model,
  snapshot,
  scope,
  columns,
  formatters,
  aggregateId,
  track,
  viewportRef,
}: SummaryProps<Row, Columns> & { scope: PretableSummaryScope }) {
  const { acceptedGeneration, status } = snapshot;
  const answer = snapshot.getSummary(scope);
  // The model owns request coalescing, supported scopes, retries and provenance.
  // Width changes, range publications and capacity refusals must not refetch.
  useEffect(() => {
    if (status.state !== "ready") return;
    const current = model.getSnapshot();
    if (
      current.status.state === "ready" &&
      current.acceptedGeneration === acceptedGeneration &&
      current.getSummary(scope).state === "unavailable"
    )
      void model.requestSummary(scope);
  }, [model, acceptedGeneration, status.state, scope]);

  const mirror = useRef<HTMLTableSectionElement>(null);
  useRemoteScrollMirror(viewportRef, mirror);
  const summary = answer.state === "ready" ? answer.summary : undefined;
  const stale = status.state === "stale";
  const caption = messages.summaryCaption({ scope, loaded: false });
  const staleLabel = "Previous result";
  const requestKey =
    summary &&
    JSON.stringify([
      summary.queryKey,
      summary.resultToken,
      summary.sessionId,
      scope,
    ]);
  function cell(column: ReadColumn<Row>) {
    if (!summary || !requestKey) return "";
    const id = aggregateId(column.id);
    if (!Object.hasOwn(summary.values, id)) return "";
    const entry = summary.values[id]!;
    if (entry.state !== "ready")
      return messages.summaryStateMessage({ state: entry.state });
    const partial =
      entry.completeness === "partial" || summary.completeness === "partial";
    const value = formatSummaryValue({
      column,
      valueFormatters: formatters,
      fallback: defaultCoerceForCopy,
      summary: {
        scope,
        caption,
        authority: "server",
        ...(stale ? { state: "stale", label: staleLabel } : { state: "ready" }),
        requestKey,
        aggregateDefinitionKey: entry.aggregateDefinitionKey,
        completeness: partial ? "partial" : "complete",
        dataScope: partial ? "partial" : "all",
        values: { [column.id]: entry.value },
      },
    });
    return entry.completeness === "partial" ? value + " (partial)" : value;
  }
  return (
    <table
      role="table"
      data-pretable-summary-scope={scope}
      data-pretable-summary-state={summary && stale ? "stale" : answer.state}
      style={{ display: "block", width: "100%", borderSpacing: 0 }}
    >
      <caption style={{ display: "block", textAlign: "start" }}>
        {[
          caption,
          messages.summaryServerLabel(),
          summary?.completeness === "partial" && messages.summaryPartialLabel(),
          summary && stale && messages.summaryStaleLabel({ label: staleLabel }),
          answer.state !== "ready" &&
            messages.summaryStateMessage({ state: answer.state }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </caption>
      <thead
        role="rowgroup"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
        }}
      >
        <tr role="row">
          {columns.map((column) => (
            <th role="columnheader" scope="col" key={column.id}>
              {column.header ?? column.id}
            </th>
          ))}
        </tr>
      </thead>
      <tbody
        ref={mirror}
        role="rowgroup"
        data-pretable-summary-scroll=""
        style={{ display: "block", overflow: "hidden" }}
      >
        <tr role="row" style={track}>
          {columns.map((column) => (
            <td
              key={column.id}
              role="cell"
              data-pretable-summary-column={column.id}
              style={{
                textAlign: resolveColumnAlign(column),
                justifyContent: resolveColumnAlign(column),
                padding: "7px 10px",
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              {cell(column)}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}
