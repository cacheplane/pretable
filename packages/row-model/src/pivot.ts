import type { PretableRowId } from "./column-types";
import type { CooperativeTransitionRuntime } from "./cooperative-transition";
import { sameAccessor } from "./direct-accessor";
import type { RevisionRoot } from "./internal-types";
import {
  inspect,
  project,
  pivotPlan,
  PivotBudget,
  PivotError,
  type Projection,
  type PivotInput,
  type DetailData,
  type DetailCursor,
} from "./pivot-projection";
import type {
  PretableMultiPivotConfig,
  PretableMultiPivotReport,
  PretablePivotScope,
  PretablePivotScopeSnapshot,
  PretablePivotSession,
  PretablePivotReport,
  PretablePivotConfig,
  PretablePivotRequest,
  PretablePivotFailure,
  PretablePivotDetailPage,
  PretablePivotDetailResult,
} from "./pivot-types";
import { cleanup, failed, PivotJob } from "./pivot-work";

const EMPTY = Object.freeze([]);
const EMPTY_CONFIG = Object.freeze({
  rows: "",
  columns: "",
  measure: Object.freeze({ kind: "count" as const }),
});

const EMPTY_MULTI_CONFIG: PretableMultiPivotConfig = Object.freeze({
  rows: "",
  columns: "",
  measures: Object.freeze([
    EMPTY_CONFIG.measure,
    Object.freeze({ kind: "sum", field: "" }),
  ] as const),
});

// The handle only points at its owner while live. A host may keep a closed
// page or an old request indefinitely without pinning the model or its rows.
interface Link<T> {
  current?: T;
}
interface ReportOwner {
  read(): Projection<never> | undefined;
  details(
    row: string | null,
    column: string | null,
    measureIndex: number,
    size: number,
  ): PretablePivotRequest<PretablePivotDetailResult>;
}
function reportHandle(link: Link<ReportOwner>): PretablePivotReport {
  const read = () => link.current?.read();
  return Object.freeze({
    status: "ready",
    get valid() {
      return !!read();
    },
    get revision() {
      return read()?.revision ?? -1;
    },
    get config() {
      const config = read()?.plan.config;
      return config && "measure" in config ? config : EMPTY_CONFIG;
    },
    get rows() {
      return read()?.rows ?? EMPTY;
    },
    get columns() {
      return read()?.columns ?? EMPTY;
    },
    lookup(row: string | null, column: string | null) {
      return read()?.lookup(row, column, 0);
    },
    details(row: string | null, column: string | null, size = 100) {
      return link.current?.details(row, column, 0, size) ?? failed("stale");
    },
  });
}
function multiReportHandle(link: Link<ReportOwner>): PretableMultiPivotReport {
  const read = () => link.current?.read();
  return Object.freeze({
    status: "ready",
    get valid() {
      return !!read();
    },
    get revision() {
      return read()?.revision ?? -1;
    },
    get config() {
      const config = read()?.plan.config;
      return config && "measures" in config ? config : EMPTY_MULTI_CONFIG;
    },
    get measures() {
      return read()?.plan.measures ?? EMPTY;
    },
    get rows() {
      return read()?.rows ?? EMPTY;
    },
    get columns() {
      return read()?.columns ?? EMPTY;
    },
    lookup(row: string | null, column: string | null, key: string) {
      const report = read();
      return report?.lookup(
        row,
        column,
        report.plan.measures.findIndex((m) => m.key === key),
      );
    },
    details(
      row: string | null,
      column: string | null,
      key: string,
      size = 100,
    ) {
      const report = read();
      if (!report) return failed("stale");
      const index = report.plan.measures.findIndex((m) => m.key === key);
      return link.current?.details(row, column, index, size) ?? failed("stale");
    },
  });
}
interface PageOwner {
  read(): DetailData | undefined;
  move(backwards: boolean): PretablePivotRequest<PretablePivotDetailResult>;
  close(): void;
}
function pageHandle(link: Link<PageOwner>): PretablePivotDetailPage {
  const read = () => link.current?.read();
  const next = () => link.current?.move(false) ?? failed("stale");
  const previous = () => link.current?.move(true) ?? failed("stale");
  return Object.freeze({
    status: "ready",
    get valid() {
      return !!read();
    },
    get start() {
      return read()?.cursor.start ?? 0;
    },
    get records() {
      return read()?.records ?? EMPTY;
    },
    get next() {
      const page = read();
      return page && page.cursor.start + page.cursor.size < page.cursor.count
        ? next
        : undefined;
    },
    get previous() {
      return read()?.cursor.start ? previous : undefined;
    },
    close() {
      link.current?.close();
    },
  });
}

interface Controller extends PretablePivotSession {
  invalidate(): void;
  scopeChanged(): void;
}
function sessionHandle(link: Link<Controller>) {
  const dispose = () => link.current?.dispose();
  const session: PretablePivotSession = Object.freeze({
    build: (config: PretablePivotConfig) =>
      link.current?.build(config) ?? failed("unavailable"),
    buildMulti: (config: PretableMultiPivotConfig) =>
      link.current?.buildMulti(config) ?? failed("unavailable"),
    dispose,
  });
  return {
    session,
    get attached() {
      return !!link.current;
    },
    dispose,
    invalidate: () => link.current?.invalidate(),
    scopeChanged: () => link.current?.scopeChanged(),
  };
}

export function pivotAccessorsChanged(
  previous: readonly { readonly accessor: unknown }[],
  next: readonly { readonly accessor: unknown }[],
) {
  return next.some(
    (column, index) => !sameAccessor(column.accessor, previous[index].accessor),
  );
}

interface PivotSource<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  runtime: CooperativeTransitionRuntime;
  root: () => RevisionRoot<TRow, TRowId, TColumns>;
  local: () => boolean;
  columns: () => readonly unknown[];
}

export function createPivotSession<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(source: PivotSource<TRow, TRowId, TColumns>, scope: PretablePivotScope) {
  const budget = new PivotBudget();
  let authority: PretablePivotScopeSnapshot | undefined;
  let generation = -1;
  let latest: PretablePivotScopeSnapshot | undefined;
  let observingNotification = false;
  let reading = false;
  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  let building: Pick<PivotJob<Projection<TRow>, unknown>, "stop"> | undefined;
  let inspecting: PivotJob<DetailData, PretablePivotDetailPage> | undefined;
  let accepted:
    | { link: Link<ReportOwner>; report: Projection<TRow>; budget: PivotBudget }
    | undefined;
  let page:
    | { link: Link<PageOwner>; data?: DetailData; budget: PivotBudget }
    | undefined;
  let epoch = 0;

  function close(reason: "stale" | "cancelled") {
    const pending = inspecting;
    inspecting = undefined;
    if (page) {
      page.link.current = undefined;
      page.budget.close();
      page = undefined;
    }
    pending?.stop(reason);
  }
  function detachReport() {
    if (accepted) {
      accepted.link.current = undefined;
      accepted.budget.close();
      accepted = undefined;
    }
  }
  function invalidate() {
    epoch++;
    const pending = building;
    building = undefined;
    detachReport();
    close("stale");
    pending?.stop("stale");
  }
  function revoke() {
    authority = undefined;
    invalidate();
  }

  // Record every observed generation, including revocations for which the
  // host never requests a report. Only the original snapshot for the highest
  // generation may authorize work.
  function observe() {
    const snapshot = scope.getSnapshot();
    const version = snapshot?.generation;
    if (Number.isSafeInteger(version) && version > generation) {
      generation = version;
      latest = snapshot;
    }
    return snapshot === latest ? snapshot : undefined;
  }

  // Snapshot identity is the constant-time authorization check. Changed
  // generations require a fresh build even when source revision is unchanged.
  function current(fresh = false) {
    if (disposed || reading || !unsubscribe) return;
    const before = epoch;
    reading = true;
    try {
      const snapshot = observe();
      if (before !== epoch || disposed) return;
      if (snapshot !== authority) {
        revoke();
        if (!fresh || !snapshot || snapshot !== latest || disposed) return;
        if (
          typeof snapshot.sourceId !== "string" ||
          !snapshot.sourceId ||
          snapshot.coverage !== "complete" ||
          snapshot.canInspect !== true ||
          !Array.isArray(snapshot.pivotFields) ||
          !Array.isArray(snapshot.detailFields) ||
          !snapshot.detailFields.length
        )
          return;
        authority = snapshot;
      }
      if (!source.local()) {
        invalidate();
        return;
      }
      return authority;
    } catch {
      revoke();
      return;
    } finally {
      reading = false;
    }
  }

  function open(
    cursor: DetailCursor,
    previous?: Link<PageOwner>,
  ): PretablePivotRequest<PretablePivotDetailResult> {
    if (!current() || !accepted) return failed("stale");
    const owner = accepted;
    if (previous && page?.link !== previous) return failed("stale");
    const link: Link<PageOwner> = {};
    const job = new PivotJob<DetailData, PretablePivotDetailPage>(
      source.runtime,
    );
    if (previous && page) {
      page.data = undefined;
      page.budget.close();
    } else close("cancelled");
    if (accepted !== owner || inspecting) return failed("stale");
    const allocation = new PivotBudget(budget);
    inspecting = job;
    const valid = () => !!current() && inspecting === job && accepted === owner;
    const check = () => {
      if (inspecting !== job) throw new PivotError("stale");
    };
    job.start({
      scan: inspect(
        source.root(),
        owner.report.plan,
        cursor,
        allocation,
        check,
      ),
      valid,
      publish(data) {
        inspecting = undefined;
        if (previous) previous.current = undefined;
        page = { link, data, budget: allocation };
        const read = () =>
          current() && page?.link === link ? page.data : undefined;
        link.current = {
          read,
          move(backwards) {
            const origin = read();
            if (!origin) return failed("stale");
            const { cursor } = origin;
            return open(
              {
                ...cursor,
                start: cursor.start + (backwards ? -cursor.size : cursor.size),
                sourceIndex: backwards ? origin.first - 1 : origin.last + 1,
                backwards,
              },
              link,
            );
          },
          close() {
            if (page?.link === link) close("cancelled");
          },
        };
        return pageHandle(link);
      },
      discard() {
        allocation.close();
        if (inspecting === job) {
          inspecting = undefined;
          if (previous) {
            previous.current = undefined;
            page = undefined;
          }
        }
      },
    });
    return job.request;
  }

  function publish(report: Projection<TRow>, allocation: PivotBudget) {
    const link: Link<ReportOwner> = {};
    const read = () =>
      current() && accepted?.link === link ? accepted.report : undefined;
    link.current = {
      read,
      details(row, column, measureIndex, size) {
        const report = read();
        if (!report) return failed("stale");
        if (!Number.isSafeInteger(size) || size < 1 || size > 100)
          return failed("invalid-config");
        const count = report.lookup(row, column, measureIndex)?.matchCount;
        if (!count) return failed("unavailable");
        return open({
          measureIndex,
          row,
          column,
          size,
          count,
          start: 0,
          sourceIndex: 0,
          backwards: false,
        });
      },
    };
    accepted = { link, report, budget: allocation };
    return link;
  }

  function build<R>(
    input: PivotInput,
    handle: (link: Link<ReportOwner>) => R,
  ): PretablePivotRequest<R | PretablePivotFailure> {
    const auth = current(true);
    if (!auth) return failed("unavailable");
    const before = epoch;
    building?.stop("cancelled");
    if (epoch !== before || building) return failed("stale");
    const allocation = new PivotBudget(budget);
    const root = source.root();
    try {
      const plan = pivotPlan<TRow>(input, auth, source.columns(), allocation);
      if (!current() || epoch !== before || building)
        throw new PivotError("stale");
      const job = new PivotJob<Projection<TRow>, R>(source.runtime);
      building = job;
      const valid = () => !!current() && building === job && epoch === before;
      const check = () => {
        if (building !== job) throw new PivotError("stale");
      };
      job.start({
        scan: project(root, plan, allocation, check),
        valid,
        publish(report) {
          // Scheduler cleanup may cancel this build or start another drill-through.
          // Finish all callbacks before the atomic report swap.
          close("stale");
          if (!valid() || inspecting || page) throw new PivotError("stale");
          detachReport();
          building = undefined;
          return handle(publish(report, allocation));
        },
        discard() {
          if (building === job) building = undefined;
          allocation.close();
        },
      });
      return job.request;
    } catch (error) {
      allocation.close();
      return failed(
        error instanceof PivotError ? error.reason : "invalid-config",
      );
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    controller.current = undefined;
    revoke();
    const detach = unsubscribe;
    unsubscribe = undefined;
    cleanup(detach);
  }
  const controller: Link<Controller> = {
    current: {
      build: (single) => build({ single }, reportHandle),
      buildMulti: (multi) => build({ multi }, multiReportHandle),
      dispose,
      invalidate,
      scopeChanged() {
        // An earlier subscriber may already have started work for this generation.
        if (!reading && unsubscribe) {
          current();
          return;
        }
        // getSnapshot or subscribe may itself synchronously notify. Capture
        // the newer policy without permitting nested reads or unbounded recursion.
        if (observingNotification) return;
        observingNotification = true;
        try {
          observe();
        } catch {
          /* An unreadable store still expires all work. */
        } finally {
          revoke();
          observingNotification = false;
        }
      },
    },
  };
  const handle = sessionHandle(controller);
  try {
    const stop = scope.subscribe(handle.scopeChanged);
    if (typeof stop === "function") {
      unsubscribe = stop;
      current();
    }
  } catch {
    dispose();
  }
  return handle;
}
