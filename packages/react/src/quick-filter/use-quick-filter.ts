import {
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  presentationFor,
  samePresentation,
  overLimit,
  type Presentation,
  type QuickFilterSource,
} from "./source";

type Draft = {
  session: object | undefined;
  accepted: string;
  value: string;
  composing: boolean;
  proposed?: string;
  rejected?: boolean;
  failed?: boolean;
};

function initial(session: object | undefined, accepted: string): Draft {
  return { session, accepted, value: accepted, composing: false };
}

export function useQuickFilter<Row extends object, Columns>(
  source: QuickFilterSource<Row, Columns> | undefined,
  retire: QuickFilterSource<Row, Columns>["model"] | undefined,
  owner: object,
  locale: string,
  controlled: string | undefined,
  held: boolean,
  phase: "ready" | "rebuilding" | "unavailable",
  submit: (text: string) => void,
) {
  const model = source?.model;
  const capability = model?.ɵquickFilter;
  const snapshot = model?.getState().snapshot;
  const [previous, setPresentation] = useState<Presentation<Row>>();
  const next = source && presentationFor(source, locale, previous);
  const presentation =
    previous && next && samePresentation(previous, next) ? previous : next;
  if (previous !== presentation) setPresentation(presentation);

  // Reconfigure in place. Detaching on each presentation update would reset
  // ownership and make same-generation replacements indistinguishable from
  // the end of a session.
  const attached = useRef<typeof capability>(undefined);
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  useLayoutEffect(() => {
    if (!model || !capability) return;
    const unsubscribe = model.ɵsubscribeColumnSources?.(refresh);
    return () => {
      unsubscribe?.();
      capability.detach(owner);
    };
  }, [model, capability, owner]);
  useLayoutEffect(() => {
    // Only the presenter that just detached from this exact model may
    // clear it on a switch to incomplete input. Ordinary unmounts leave
    // the host-owned query intact for its next authorized presentation.
    if (
      retire &&
      attached.current &&
      attached.current === retire.ɵquickFilter
    ) {
      const { quickFilterText, filters, sort, rowGroups } =
        attached.current.requestedQuery;
      if (quickFilterText || retire.getState().snapshot.query.quickFilterText)
        void retire
          .setQuery({ filters, sort, rowGroups })
          .finished.catch(() => undefined);
    }
    if (presentation && capability) capability.bind(owner, presentation);
    attached.current = capability;
    // An asynchronous schema change may have deferred the presentation
    // until commit. Rebinding the same scope is a model no-op.
  }, [capability, owner, presentation, retire, snapshot?.revision]);

  const applied = snapshot?.query.quickFilterText ?? "";
  const requested = capability?.requestedQuery.quickFilterText ?? "";
  const hostText =
    controlled !== undefined && controlled.length <= 512 && !controlled.trim()
      ? ""
      : controlled;
  const accepted = capability ? (hostText ?? requested) : "";
  const [draft, replace] = useState(() => initial(capability, accepted));
  // Resolve the proposal in the very next render, including the render we
  // schedule ourselves when a controlled owner elects to do nothing.
  if (draft.session !== capability || draft.accepted !== accepted) {
    replace(initial(capability, accepted));
  } else if (draft.proposed !== undefined) {
    replace({
      ...initial(capability, accepted),
      rejected: draft.proposed !== accepted,
    });
  }

  const noColumns = presentation?.columns.length === 0 && !presentation.invalid;
  const unavailable =
    held || !!presentation?.invalid || phase === "unavailable";
  const unsafe =
    !!source &&
    (held ||
      (!!hostText &&
        (overLimit(hostText, locale) || !presentation?.columns.length)) ||
      snapshot?.matchingRowCount === undefined ||
      (!!applied && snapshot?.ɵquickFilterScope !== presentation?.scope) ||
      (!!applied && (noColumns || presentation?.invalid)));
  const limited = !!source && !!draft.value && overLimit(draft.value, locale);
  const dirty = draft.value !== accepted;
  const failed = unavailable || !!draft.failed;
  const busy =
    !!source &&
    !limited &&
    !failed &&
    !noColumns &&
    (dirty ||
      draft.composing ||
      accepted !== applied ||
      requested !== applied ||
      phase === "rebuilding" ||
      unsafe);
  const blocked =
    !!source &&
    (busy || unsafe || limited || failed || (noColumns && !!draft.value));
  const pending =
    dirty && !draft.composing && !limited && !noColumns && !draft.failed;
  const request = useCallback(
    (value: string, retry = false) => {
      if (!capability || (!retry && value === accepted)) {
        replace(initial(capability, accepted));
        return;
      }
      if (value && (noColumns || overLimit(value, locale))) return;
      replace({ ...draft, value, proposed: value, composing: false });
      try {
        submit(value);
      } catch {
        replace({ ...draft, value, failed: true, composing: false });
      }
    },
    [accepted, capability, draft, locale, noColumns, submit],
  );
  function change(value: string, composing = draft.composing) {
    if (!composing && value.length <= 512 && !value.trim()) request("");
    else replace({ session: capability, value, accepted, composing });
  }
  const flush = useCallback(() => {
    if (pending) request(draft.value);
  }, [pending, request, draft.value]);
  // Use the latest committed query writer, even if another axis changes
  // while this timer is armed.
  const latestFlush = useRef(flush);
  useInsertionEffect(() => {
    latestFlush.current = flush;
  }, [flush]);
  useLayoutEffect(() => {
    if (!pending || !capability) return;
    const timer = setTimeout(() => latestFlush.current(), 200);
    return () => clearTimeout(timer);
  }, [pending, draft.value, capability]);
  return {
    presentation,
    active: !!source && !!(draft.value || requested || applied),
    unsafe,
    blocked,
    busy,
    field:
      source && snapshot && presentation
        ? {
            value: draft.value,
            composing: draft.composing,
            applied: unsafe ? undefined : applied,
            total: snapshot.sourceRowCount,
            count: blocked ? undefined : snapshot.matchingRowCount,
            noColumns,
            limited,
            failed,
            busy,
            rejected: !!draft.rejected,
            change,
            flush,
            cancel: () => replace(initial(capability, accepted)),
            clear: () => request("", failed || (!!applied && !accepted)),
            retry: () => request(draft.value, true),
          }
        : undefined,
  };
}
