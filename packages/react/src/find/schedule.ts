import type { PretableRowId } from "@pretable/core";
import type { FindJob } from "./scan";
import {
  prepareFind,
  type FindAddress,
  type FindRequest,
  type FindSource,
} from "./source";

export type Direction = 1 | -1;
type Announcement =
  | { kind: "empty" }
  | {
      kind: "match";
      ordinal: number;
      total: number;
      row: number;
      columnId: string;
      wrapped: Direction | null;
    };

export interface FindAnswer<Row, RowId extends PretableRowId> {
  status:
    | "idle"
    | "waiting"
    | "searching"
    | "first"
    | "ready"
    | "no-columns"
    | "unavailable";
  total: number | null;
  current: FindAddress<RowId> | null;
  reveal: FindAddress<RowId> | null;
  announcement: Announcement | null;
  beginPaint?: FindSource<Row, RowId>["beginPaint"];
}

export const blank = {
  total: null,
  current: null,
  reveal: null,
  announcement: null,
} as const;

export interface FindSession<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
> {
  request: FindRequest<Row, RowId, Id>;
  query: string;
  composing: boolean;
  automatic: boolean;
  preferred: FindAddress<RowId> | null;
}

// Only a single turn can be queued. Lookup reuses the scan's channel and
// cumulative counts. No paint or speech timer can outlive the session.
export function scheduleFind<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(
  { request, query, preferred, automatic }: FindSession<Row, RowId, Id>,
  publish: (answer: FindAnswer<Row, RowId>) => void,
) {
  const preparation = prepareFind(request, query, preferred);
  let source: FindSource<Row, RowId> | undefined;
  let job: FindJob | undefined;
  let answer: FindAnswer<Row, RowId> = { ...blank, status: "waiting" };
  let stopped = false;
  let pending: { direction: Direction; reveal: boolean } | undefined;
  let requested: number | undefined;
  let wrapped: Direction | null = null;
  let channel: MessageChannel | undefined;
  let queued = false;
  let timer: ReturnType<typeof setTimeout>;
  let speech: ReturnType<typeof setTimeout> | undefined;
  let progress: ReturnType<typeof setTimeout> | undefined;

  function active() {
    if (stopped) return false;
    const state = request.model.getState();
    return state.status.kind === "ready" && state.snapshot === request.snapshot;
  }

  function cancel() {
    stopped = true;
    source?.scan.cancel();
    job?.cancel();
    clearTimeout(timer);
    clearTimeout(progress);
    clearTimeout(speech);
    channel?.port1.close();
    channel?.port2.close();
  }

  function update(next: FindAnswer<Row, RowId>) {
    if (!active()) return;
    answer = next;
    publish(next);
  }
  function finish(status: "unavailable" | "no-columns") {
    update({ ...blank, status });
    cancel();
  }

  function enqueue() {
    if (queued || stopped) return;
    queued = true;
    if (typeof MessageChannel === "undefined") {
      timer = setTimeout(run, 0);
    } else {
      channel ??= new MessageChannel();
      channel.port1.onmessage = run;
      channel.port2.postMessage(null);
    }
  }

  function step(direction: Direction, reveal = true) {
    if (!active()) return;
    if (answer.total === null) {
      pending = { direction, reveal };
      return;
    }
    if (!source || !answer.current || answer.total <= 1) return;
    const target = (requested ?? answer.current.ordinal) + direction;
    wrapped = target > answer.total || target < 1 ? direction : null;
    job?.cancel();
    requested = wrapped ? (direction === 1 ? 1 : answer.total) : target;
    job = source.scan.locate(requested);
    clearTimeout(speech);
    automatic = reveal;
    if (answer.announcement) update({ ...answer, announcement: null });
    enqueue();
  }

  function advance() {
    if (!source) {
      const next = preparation.next();
      if (!next.done) return true;
      if (!next.value)
        return finish(next.value === null ? "no-columns" : "unavailable");
      source = next.value;
      job = source.scan;
      return true;
    }
    const result = job!.step(1);
    if (!result) return true;
    if (!active()) return cancel();
    if (result.kind === "first") {
      if (!preferred) {
        clearTimeout(progress);
        const current = source.address(result.hit);
        update({
          ...answer,
          status: "first",
          current,
          reveal: automatic ? current : null,
          beginPaint: source.beginPaint,
        });
      }
      enqueue();
      return;
    }
    clearTimeout(progress);
    if (result.kind !== "ready") return finish("unavailable");
    const lookup = job !== source.scan;
    job = undefined;
    const current =
      !lookup && answer.current
        ? answer.current
        : result.current && source.address(result.current);
    const { total } = result;
    update({
      status: "ready",
      current,
      total,
      reveal: automatic ? current : null,
      announcement: null,
      beginPaint: total ? source.beginPaint : undefined,
    });
    if (pending && total > 1) {
      const { direction, reveal } = pending;
      pending = undefined;
      // A queued key is relative to the first hit even when a revision
      // would otherwise restore the previous cursor.
      requested = 1;
      return step(direction, reveal);
    }
    speech = setTimeout(() => {
      if (!active()) return;
      const announcement: Announcement = current
        ? {
            kind: "match",
            ordinal: current.ordinal,
            total,
            row: current.rank + 1,
            columnId: current.columnId,
            wrapped,
          }
        : { kind: "empty" };
      update({ ...answer, announcement });
    }, 300);
  }

  function run() {
    queued = false;
    if (!active()) return cancel();
    const deadline = performance.now() + 2;
    try {
      for (let i = 0; i < 8192; i++) {
        if (!advance()) return;
        if (stopped || performance.now() >= deadline) break;
      }
      enqueue();
    } catch {
      finish("unavailable");
    }
  }

  timer = setTimeout(
    () => {
      progress = setTimeout(() => {
        if (answer.status === "waiting")
          update({ ...answer, status: "searching" });
      }, 150);
      run();
    },
    automatic ? 120 : 0,
  );

  return {
    cancel,
    current: () => answer.current,
    active,
    step,
    manualScroll() {
      automatic = false;
      if (pending) pending.reveal = false;
      if (answer.reveal) update({ ...answer, reveal: null });
    },
  };
}
