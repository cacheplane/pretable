import type { PretableRowId } from "@pretable/core";
import { useLayoutEffect, useRef, useState } from "react";
import {
  blank,
  scheduleFind,
  type Direction,
  type FindAnswer,
  type FindSession,
} from "./schedule";
import { sameGrant, sameView, type FindRequest } from "./source";

export type { FindRequest } from "./source";

export function useFind<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(next?: FindRequest<Row, RowId, Id>) {
  type Session = FindSession<Row, RowId, Id>;
  type Answer = FindAnswer<Row, RowId>;
  type Run = ReturnType<typeof scheduleFind<Row, RowId, Id>>;
  const [session, replace] = useState<Session | null>(null);
  const [published, publish] = useState<{
    session: Session;
    answer: Answer;
    run: Run;
  }>();
  const running = useRef<Run | null>(null);
  let result = published?.session === session ? published : undefined;
  if (published && !result) publish(undefined);

  // Retire stale output during render, before the viewport can paint it.
  if (session) {
    const { request } = session;
    if (
      !next ||
      request.model !== next.model ||
      !sameGrant(request.grant, next.grant)
    ) {
      result = undefined;
      replace(null);
    } else if (!sameView(request, next)) {
      replace({
        ...session,
        request: next,
        automatic: false,
        preferred: result?.answer.current ?? session.preferred,
      });
      result = undefined;
    }
  }

  useLayoutEffect(() => {
    if (
      !session ||
      !session.query ||
      session.composing ||
      session.request.phase !== "ready"
    )
      return;
    const run = scheduleFind(session, (answer) =>
      publish({ session, run, answer }),
    );
    running.current = run;
    // An unused reader may change without advancing the model revision.
    const unsubscribe = session.request.model.ɵsubscribeColumnSources?.(() => {
      const preferred = run.current() ?? session.preferred;
      run.cancel();
      replace((previous) =>
        previous === session
          ? { ...session, preferred, automatic: false }
          : previous,
      );
    });
    return () => {
      unsubscribe?.();
      run.cancel();
      running.current = null;
    };
  }, [session]);

  const answer: Answer = result?.answer ?? {
    ...blank,
    status:
      !session?.query || session.composing
        ? "idle"
        : session.request.phase === "unavailable"
          ? "unavailable"
          : "waiting",
  };
  const frame = answer.beginPaint?.();
  useLayoutEffect(() => frame?.commit());
  function decorate(
    row: Row,
    rowId: RowId,
    columnId: string,
    formatted: string,
  ) {
    if (!result || !frame || !result.run.active()) return null;
    try {
      const spans = frame.paint(row, rowId, columnId, formatted);
      const current =
        answer.current?.rowId === rowId && answer.current.columnId === columnId;
      return spans === false ? null : { current, spans };
    } catch {
      // Called during surface render. Discard this paint and its partial
      // announcements before React commits the failed window.
      result.run.cancel();
      publish({ ...result, answer: { ...blank, status: "unavailable" } });
      return null;
    }
  }

  return {
    isOpen: !!session,
    query: session?.query ?? "",
    composing: !!session?.composing,
    status: answer.status,
    total: answer.total,
    current: answer.current,
    reveal: answer.reveal,
    announcement: answer.announcement,
    decorate,
    open() {
      if (next)
        replace({
          request: next,
          query: "",
          composing: false,
          preferred: null,
          automatic: true,
        });
    },
    dismiss() {
      replace(null);
    },
    setQuery(query: string) {
      replace((previous) =>
        !previous || previous.query === query
          ? previous
          : { ...previous, query, preferred: null, automatic: true },
      );
    },
    setComposing(composing: boolean) {
      replace((previous) =>
        !previous || previous.composing === composing
          ? previous
          : { ...previous, composing, preferred: null, automatic: true },
      );
    },
    step(direction: Direction) {
      running.current?.step(direction);
    },
    manualScroll() {
      running.current?.manualScroll();
    },
  };
}
