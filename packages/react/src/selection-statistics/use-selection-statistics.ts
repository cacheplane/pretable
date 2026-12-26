import {
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { PretableRowId } from "@pretable/core";
import type { PretableModel } from "../pretable-model";
import type { PretableSelectionStatistics } from "../pretable-surface";
import type { PretableColumn } from "../types";
import {
  createSelectionStatisticsCalculation,
  type SelectionStatisticsInput,
  type SelectionStatisticsResult,
} from "./calculate";
import { scheduleSelectionStatistics } from "./schedule";

type Columns<Row extends object> = SelectionStatisticsInput<
  Row,
  PretableRowId
>["columns"];
type Surface<Row extends object> = PretableModel<
  Row,
  PretableRowId,
  readonly PretableColumn<Row>[]
>;

export interface StatisticsRequest<Row extends object> {
  model: Surface<Row>["rowModel"];
  grid: Surface<Row>["grid"];
  snapshot: Surface<Row>["rowModelSnapshot"];
  ranges: SelectionStatisticsInput<Row, PretableRowId>["ranges"];
  columns: Columns<Row>;
  schema: Columns<Row>;
  grant: PretableSelectionStatistics;
  controlled: boolean;
  phase: "ready" | "rebuilding" | "unavailable";
}

function sameSchema<Row extends object>(
  { model, snapshot, schema: previous }: StatisticsRequest<Row>,
  next: Columns<Row>,
) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  const oldReaders = new Map<string, unknown>();
  const newReaders = new Map<string, unknown>();
  for (let i = 0; i < previous.length; i++) {
    const before = previous[i]!;
    const after = next[i]!;
    if (before.id !== after.id || before.type !== after.type) return false;
    const oldRead = before.accessor ?? before.value;
    const newRead = after.accessor ?? after.value;
    if (oldRead === newRead) continue;
    oldReaders.set(before.id, oldRead);
    newReaders.set(after.id, newRead);
  }
  if (!oldReaders.size) return true;
  // A freshly built helper column may read exactly the same property. Only
  // the model can verify that identity, since accessorKey can be copied.
  const before = model.ɵcolumnSources?.(snapshot.revision, oldReaders);
  const after = model.ɵcolumnSources?.(snapshot.revision, newReaders);
  for (const id of oldReaders.keys()) {
    if (!before?.get(id)?.direct || !after?.get(id)?.direct) return false;
  }
  return true;
}

// Keep formatting and geometry changes outside calculation identity. React
// discards the in-progress render on replacement, before committing old text.
function sameRequest<Row extends object>(
  a: StatisticsRequest<Row>,
  b: StatisticsRequest<Row>,
) {
  return (
    a.model === b.model &&
    a.grid === b.grid &&
    a.snapshot === b.snapshot &&
    a.ranges === b.ranges &&
    a.controlled === b.controlled &&
    a.phase === b.phase &&
    (a.grant === b.grant ||
      (a.grant?.generation === b.grant?.generation &&
        a.grant?.coverage === b.grant?.coverage &&
        Array.isArray(a.grant?.columns) &&
        Array.isArray(b.grant?.columns) &&
        a.grant.columns.length === b.grant.columns.length &&
        a.grant.columns.every((id, i) => id === b.grant.columns[i]))) &&
    (a.columns === b.columns ||
      (a.columns.length === b.columns.length &&
        a.columns.every((column, i) => column.id === b.columns[i]!.id))) &&
    sameSchema(a, b.schema)
  );
}

function authorize<Row extends object>({
  model,
  snapshot,
  schema,
  grant,
}: StatisticsRequest<Row>) {
  const allowed = new Set<string>();
  if (
    grant?.coverage !== "complete" ||
    !Number.isSafeInteger(grant.generation) ||
    grant.generation < 0 ||
    !Array.isArray(grant.columns)
  )
    return;
  const readers = new Map(schema.map((c) => [c.id, c.accessor ?? c.value]));
  const evidence = model.ɵcolumnSources?.(snapshot.revision, readers);
  if (!evidence) return;
  for (const id of grant.columns) {
    if (!readers.has(id) || !evidence.has(id)) return;
    allowed.add(id);
  }
  return allowed;
}

type Result = SelectionStatisticsResult | { kind: "pending" };
const pending = { kind: "pending" } as const;
const unavailable = { kind: "unavailable" } as const;
const idle = { kind: "idle" } as const;

export function useSelectionStatistics<Row extends object>(
  next: StatisticsRequest<Row>,
) {
  const [request, replace] = useState(next);
  if (!sameRequest(request, next)) replace(next);

  // A model can replace an unused reader without publishing a new revision.
  // Check the painted readers again on subscription and on every such event.
  const access = useMemo(() => {
    const read = () => {
      if (request.phase !== "ready" || !request.ranges.length) return;
      try {
        return authorize(request);
      } catch {
        return;
      }
    };
    let allowed = read();
    return {
      current: () => allowed,
      subscribe(listener: () => void) {
        const check = () => {
          const value = read();
          if (!!value === !!allowed) return;
          allowed = value;
          listener();
        };
        const unsubscribe = request.model.ɵsubscribeColumnSources?.(check);
        check();
        return () => unsubscribe?.();
      },
    };
  }, [request]);
  const allowedColumns = useSyncExternalStore(
    access.subscribe,
    access.current,
    access.current,
  );
  const job = useMemo(
    () => ({ request, allowedColumns }),
    [request, allowedColumns],
  );
  const [answer, setAnswer] = useState<{
    job: typeof job;
    result: Result;
    silentDenial: boolean;
  }>();
  if (answer && answer.job !== job) setAnswer(undefined);
  useLayoutEffect(() => {
    const { request, allowedColumns } = job;
    if (!allowedColumns) return;
    const { model, grid, snapshot, ranges, columns } = request;
    const calculation = createSelectionStatisticsCalculation({
      snapshot,
      ranges,
      columns,
      allowedColumns,
    });
    return scheduleSelectionStatistics(
      calculation,
      () => {
        const state = model.getState();
        return (
          state.status.kind === "ready" &&
          state.snapshot === snapshot &&
          (request.controlled || grid.getState().selection.ranges === ranges) &&
          access.current() === allowedColumns
        );
      },
      (result) =>
        setAnswer({ job, result, silentDenial: calculation.silentDenial }),
    );
  }, [access, job]);

  const result = !request.ranges.length
    ? idle
    : request.phase === "rebuilding"
      ? pending
      : !allowedColumns
        ? unavailable
        : answer?.job === job
          ? answer.result
          : pending;
  const first = request.ranges[0];
  const multiple =
    request.ranges.length > 1 ||
    (!!first &&
      (first.start.rowId !== first.end.rowId ||
        first.start.columnId !== first.end.columnId));
  return { result, job, multiple: multiple && !answer?.silentDenial };
}
