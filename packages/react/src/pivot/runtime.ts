import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type {
  PretablePivotScope,
  PretablePivotScopeSnapshot,
  PretablePivotSession,
  PretableMultiPivotReport,
  PretableMultiPivotConfig,
  PretablePivotMeasure,
  PretablePivotReport,
  PretablePivotConfig,
  PretablePivotRequest,
  PretablePivotFailure,
} from "@pretable/core";

interface Source {
  canPivot?(): boolean;
  createPivot?(scope: PretablePivotScope): PretablePivotSession;
  readonly ɵquickFilter?: {
    readonly requestedQuery: { readonly quickFilterText?: string };
  };
  getState(): {
    readonly status: { readonly kind: string };
    readonly snapshot?: {
      readonly query: { readonly quickFilterText?: string };
    };
  };
  subscribe(listener: () => void): () => void;
}

type Schema = ReadonlyMap<string, string | undefined>;
type Config = PretablePivotConfig | PretableMultiPivotConfig;
export type PivotReport = PretablePivotReport | PretableMultiPivotReport;

export interface State {
  authority?: PretablePivotScopeSnapshot;
  active?: boolean;
  applied?: Config;
  report?: PivotReport;
  draft?: Config;
  pending?: "apply" | "refresh";
  failure?: PretablePivotFailure["reason"];
}
const unavailable: State = {};
const blank: PretablePivotConfig = {
  rows: "",
  columns: "",
  measure: { kind: "count" },
};

function isMulti(config: Config): config is PretableMultiPivotConfig {
  return "measures" in config && config.measures !== undefined;
}

export function measuresOf(config: Config): readonly PretablePivotMeasure[] {
  return isMulti(config) ? config.measures : [config.measure];
}

export function sameMeasure(a: PretablePivotMeasure, b: PretablePivotMeasure) {
  return (
    a.kind === b.kind &&
    (a.kind === "count" || (b.kind !== "count" && a.field === b.field))
  );
}

function equal(a: Config | undefined, b: Config | undefined) {
  if (!a || !b) return a === b;
  const left = measuresOf(a),
    right = measuresOf(b);
  return (
    a.rows === b.rows &&
    a.columns === b.columns &&
    left.length === right.length &&
    left.every((measure, i) => sameMeasure(measure, right[i]!))
  );
}

// A model notification can invalidate a handle even without advancing the revision.
// Keep one session and let the handle, not the revision number, decide what survives.
function createStore(source: Source, scope: PretablePivotScope | undefined) {
  let state: State = {};
  let schema: Schema | undefined;
  let highest: PretablePivotScopeSnapshot | undefined;
  let session: PretablePivotSession | undefined;
  let request:
    PretablePivotRequest<PivotReport | PretablePivotFailure> | undefined;
  let notify: (() => void) | undefined;
  let supplied: Config | undefined;
  let external = false;
  let superseded = false;
  let reading = false;
  function publish(next: State) {
    state = next;
    notify?.();
  }
  function cancel() {
    const old = request;
    request = undefined;
    old?.cancel();
  }
  function reset(next: State) {
    superseded = false;
    cancel();
    session?.dispose();
    session = undefined;
    publish(next);
  }
  function authority() {
    if (!scope || !source.createPivot) return;
    try {
      const next = scope.getSnapshot();
      if (
        Number.isSafeInteger(next?.generation) &&
        next.generation > (highest?.generation ?? -1)
      )
        highest = next;
      if (
        !next ||
        next !== highest ||
        // Keep the disabled switch visible with its explanation. An
        // existing report loses authority immediately on a text request.
        (!source.canPivot?.() &&
          (state.active ||
            !source.ɵquickFilter ||
            !(
              source.ɵquickFilter.requestedQuery.quickFilterText ||
              source.getState().snapshot?.query.quickFilterText
            ))) ||
        typeof next.sourceId !== "string" ||
        !next.sourceId ||
        next.coverage !== "complete" ||
        next.canInspect !== true ||
        !Array.isArray(next.detailFields) ||
        !Array.isArray(next.pivotFields) ||
        !next.detailFields.length
      )
        return;
      if (state.authority === next) return next;
      if (!schema || source.getState().status.kind !== "ready") return;
      const allowed = new Set(next.detailFields);
      if (allowed.size !== next.detailFields.length) return;
      for (const id of allowed) if (!schema.has(id)) return;
      let axes = 0;
      for (const id of new Set(next.pivotFields)) if (schema.has(id)) axes++;
      if (axes < 2) return;
      return next;
    } catch {
      return;
    }
  }
  function refresh(sourceChanged = false) {
    if (reading || !notify) return;
    reading = true;
    try {
      const current = authority();
      if (current !== state.authority) {
        reset(current ? { authority: current } : {});
        return;
      }
      if (!state.active) return;
      const target = external ? supplied : state.applied;
      // A failed automatic rebuild has no live handle to invalidate. Retry
      // only on a later model notification, never on candidate completion.
      if (!state.report) {
        if (sourceChanged && target && !request) build(target, "refresh");
        return;
      }
      if (state.report.valid) return;
      state = { ...state, report: undefined };
      if (!request && target) build(target, "refresh");
      else notify();
    } finally {
      reading = false;
    }
  }
  function build(config: Config, kind: "refresh" | "apply") {
    if (!session || !state.active) return;
    cancel();
    const previous = { ...state, failure: undefined };
    const owner = session;
    const candidate = isMulti(config)
      ? owner.buildMulti(config)
      : owner.build(config);
    if (session !== owner) {
      candidate.cancel();
      return;
    }
    request = candidate;
    publish({
      ...previous,
      pending: kind,
      ...(kind === "apply" ? { draft: config } : {}),
    });
    void candidate.finished.then((result) => {
      if (request !== candidate) return;
      refresh();
      if (request !== candidate) return;
      request = undefined;
      const report = state.report;
      const rest = { ...state, report: undefined, pending: undefined };
      if (result.status === "ready" && result.valid) {
        if (kind === "apply") superseded = false;
        publish({ ...rest, report: result, applied: result.config });
      } else if (result.status === "stale" || result.status === "ready") {
        // Invalidation during a cooperative scan: restart only the latest intent.
        build(config, kind);
      } else {
        publish({
          ...rest,
          ...(report?.valid ? { report } : {}),
          failure: result.reason,
        });
      }
    });
  }
  function enter() {
    refresh();
    if (
      !scope ||
      !state.authority ||
      !source.createPivot ||
      state.active ||
      !source.canPivot?.()
    )
      return;
    const expected = state.authority;
    const candidate = source.createPivot(scope);
    if (state.authority !== expected) {
      candidate.dispose();
      return;
    }
    session = candidate;
    const { applied } = state;
    publish({ authority: expected, active: true, applied });
    const initial = applied ?? supplied;
    if (initial) build(initial, "apply");
  }
  function exit() {
    // The report's frozen config survives disposal independently of its handle.
    reset({
      authority: state.authority,
      applied: external || superseded ? undefined : state.applied,
    });
  }
  function discard() {
    const { pending } = state;
    const rest = {
      ...state,
      pending: undefined,
      draft: undefined,
      failure: undefined,
    };
    if (pending === "apply") cancel();
    publish({
      ...rest,
      ...(pending === "refresh" ? { pending } : {}),
      ...(state.applied ? { draft: state.applied } : {}),
    });
    if (!request && !state.report && state.applied)
      build(state.applied, "refresh");
  }
  return {
    // Mask cached UI state during a render that races a host publication.
    // Cleanup belongs to the subscription or the next layout effect.
    getSnapshot() {
      if (!state.authority) return state;
      try {
        if (scope?.getSnapshot() === state.authority) return state;
      } catch {
        // Unreadable authority is never authorization.
      }
      return unavailable;
    },
    refresh,
    subscribe(listener: () => void) {
      if (!scope || !source.createPivot) return () => {};
      notify = listener;
      let detach: () => void;
      try {
        detach = scope.subscribe(refresh);
        if (typeof detach !== "function") throw new Error();
      } catch {
        notify = undefined;
        state = {};
        return () => {};
      }
      const stop = source.subscribe(() => refresh(true));
      refresh();
      return () => {
        notify = undefined;
        stop();
        detach();
        reset({});
      };
    },
    // A schema change invalidates the projection, not the scope generation
    // high-water mark. Labels, presentation order and object identity do not.
    setSchema(next: Schema | undefined) {
      if (!next || schema === next) return;
      const previous = schema;
      schema = next;
      if (
        previous?.size === next.size &&
        Array.from(next).every(
          ([id, type]) => previous.has(id) && previous.get(id) === type,
        )
      )
        return;
      if (state.authority) reset({});
      refresh();
    },
    configure(config: Config | undefined, enabled: boolean, settings: boolean) {
      const changed = !equal(supplied, config);
      const takingControl = !settings && !external;
      supplied = config;
      external = !settings;
      // A new host default in Table supersedes the remembered layout, even
      // if its first build is interrupted. External controls own every retry.
      if (
        !enabled ||
        takingControl ||
        (changed && (!config || !state.active))
      ) {
        const reopen = enabled && state.active;
        if (state.active || state.applied)
          reset({ authority: state.authority });
        if (reopen) enter();
      } else if (changed && config) {
        // The old report can stay visible until replacement, but its
        // settings no longer apply to the next session.
        superseded = true;
        build(config, "apply");
      }
    },
    enter,
    exit,
    discard,
    change(draft: Config) {
      publish({ ...state, failure: undefined, draft });
    },
    apply() {
      if (state.draft) build(state.draft, "apply");
    },
  };
}

export function usePivot(
  source: Source,
  scope: PretablePivotScope | undefined,
  config: Config | undefined,
  enabled: boolean,
  settings: boolean,
  columns: readonly { id: string; type?: string }[],
) {
  const schema = useMemo(
    () => (scope ? new Map(columns.map((c) => [c.id, c.type])) : undefined),
    [scope, columns],
  );
  const store = useMemo(() => createStore(source, scope), [source, scope]);
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  useLayoutEffect(() => {
    store.setSchema(schema);
    if (state === unavailable) store.refresh();
    store.configure(config, enabled, settings);
  }, [store, config, enabled, settings, state, schema]);
  const draft = state.draft ?? state.applied ?? blank;
  return {
    ...store,
    ...state,
    draft,
    eligible: enabled && !!state.authority,
    dirty: !equal(draft, state.applied ?? blank),
  };
}
export type Pivot = ReturnType<typeof usePivot>;
