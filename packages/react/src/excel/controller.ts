import type { ExcelOpenResult, ExcelSurface } from "./bridge";
import { sameMeasure } from "../pivot/runtime";
import { hasExcelSource, projectSheet, previewSheet } from "./projection";
import { prepareWorkbook } from "./transport";
import {
  ExcelError,
  type ExcelLabels,
  type ExcelLayout,
  type ExcelNotices,
  type ExcelPreview,
  type ExcelReason,
  type ExcelScope,
  type ExcelScopeSnapshot,
  type ExcelSheet,
} from "./types";
import { fileStem } from "./values";

/** Completed rows include header tiers and margins. @public */
export interface ExcelProgress {
  readonly phase: "checking" | "writing" | "finishing";
  readonly completedRows: number;
  readonly totalRows: number;
}

/** Safe completion metadata. Bytes are only available at delivery. @public */
export interface ExcelReady {
  readonly status: "ready";
  readonly filename: string;
  readonly sheet: string;
  readonly size: number;
  readonly notices: Readonly<ExcelNotices>;
}

/** Preparation settles once, including when the surface unmounts. @public */
export type ExcelResult =
  | ExcelReady
  | { readonly status: "cancelled" | "stale" }
  | { readonly status: "unavailable" | "failed"; readonly reason: ExcelReason };

/** A browser or host handoff cannot confirm persistence. @public */
export type ExcelDownload = "requested" | "unavailable" | "failed";

/** A single preparation owned by its surface. Download requires a fresh user gesture. @public */
export interface ExcelJob {
  readonly finished: Promise<ExcelResult>;
  getProgress(): ExcelProgress;
  subscribe(listener: (progress: ExcelProgress) => void): () => void;
  cancel(): void;
  /** Call synchronously from a fresh native click or Enter/Space keydown after ready.
   * In React, pass the handler's `event.nativeEvent`. */
  download(event: MouseEvent | KeyboardEvent): Promise<ExcelDownload>;
}

/** Shared configuration. Every mounted surface owns a separate review. @public */
export interface ExcelOptions {
  /** Must match both the export grant and any applied pivot authority. */
  readonly sourceId: string;
  readonly scope: ExcelScope;
  readonly reportName?: string;
  readonly createWorker: () => Worker;
  readonly labels?: Partial<ExcelLabels>;
  readonly onJob?: (job: ExcelJob) => void;
  /** The first invocation consumes the file, even if delivery rejects. */
  readonly deliver?: (
    blob: Blob,
    filename: string,
    metadata: ExcelReady,
  ) => void | Promise<void>;
}

interface Review {
  readonly layout: ExcelLayout;
  readonly records: number;
  readonly measures: readonly string[];
  readonly allInput: boolean;
  readonly stem: string;
}
export type ExcelState =
  | { phase: "closed"; requested?: boolean }
  | { phase: "checking" }
  | { phase: "error"; reason: ExcelReason }
  | (Review & { phase: "review"; preview: ExcelPreview })
  | (Review & { phase: "preparing"; progress: ExcelProgress })
  | (Review & { phase: "ready" | "delivering"; metadata: ExcelReady });

// A single activation cannot authorize multiple jobs during event bubbling.
const consumed = new WeakSet<Event>();
function activation(event: MouseEvent | KeyboardEvent, readyAt: number) {
  if (
    event?.isTrusted !== true ||
    !event.currentTarget ||
    event.eventPhase === Event.NONE ||
    !Number.isFinite(event.timeStamp) ||
    event.timeStamp < readyAt ||
    consumed.has(event)
  )
    return false;
  return (
    (event instanceof MouseEvent && event.type === "click") ||
    (event instanceof KeyboardEvent &&
      event.type === "keydown" &&
      !event.repeat &&
      (event.key === "Enter" || event.key === " "))
  );
}

// Detach callbacks on retirement so retaining a finished job cannot keep its
// grid, source rows, preview, or file alive.
function createJob(
  totalRows: number,
  cancel: () => void,
  download: () => Promise<ExcelDownload>,
) {
  let progress: ExcelProgress = {
    phase: "checking",
    completedRows: 0,
    totalRows,
  };
  const listeners = new Set<(p: ExcelProgress) => void>();
  let settle!: (result: ExcelResult) => void;
  const finished = new Promise<ExcelResult>((resolve) => {
    settle = resolve;
  });
  let done = false;
  let readyAt = Infinity;
  const job: ExcelJob = {
    finished,
    getProgress: () => progress,
    subscribe(listener) {
      if (!done) listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel: () => cancel(),
    download(event) {
      if (!activation(event, readyAt)) return Promise.resolve("unavailable");
      consumed.add(event);
      return download();
    },
  };
  function finish(result: ExcelResult) {
    if (done) return;
    done = true;
    if (result.status === "ready") readyAt = performance.now();
    listeners.clear();
    settle(result);
  }
  return {
    job,
    finish,
    update(next: ExcelProgress) {
      progress = next;
      for (const listener of listeners) listener(progress);
    },
    release(result: ExcelResult) {
      readyAt = Infinity;
      cancel = () => {};
      download = async () => "unavailable";
      finish(result);
    },
  };
}

function defaultName(options: ExcelOptions, pivot: boolean) {
  const suffix = pivot ? "-pivot" : "";
  try {
    return fileStem(fileStem(options.reportName ?? "report") + suffix);
  } catch {
    return "report" + suffix;
  }
}

function browserDownload(blob: Blob, name: string, guard: () => void) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = name;
    guard();
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

const lifetime = 120000;
interface Capture {
  abort: AbortController;
  detach: (() => void)[];
  check?: () => void;
  sheet?: ExcelSheet;
  task?: ReturnType<typeof createJob>;
  blob?: Blob;
  deadline?: number;
  timer?: ReturnType<typeof setTimeout>;
}

export function createController<TRow extends object>(
  options: ExcelOptions,
  read: () => ExcelSurface<TRow>,
  onSlice?: (milliseconds: number) => void,
) {
  const { scope } = options;
  let highest: ExcelScopeSnapshot | undefined;
  let current: Capture | undefined;
  let state: ExcelState = { phase: "closed" };
  const listeners = new Set<() => void>();
  let trigger: HTMLElement | undefined;
  function publish(next: ExcelState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function retire(next: ExcelState) {
    const token = current;
    current = undefined;
    if (token) {
      token.blob = undefined;
      token.sheet = undefined;
      token.check = undefined;
      clearTimeout(token.timer);
      token.task?.release(
        next.phase !== "error"
          ? { status: "cancelled" }
          : next.reason === "denied" || next.reason === "stale"
            ? { status: "stale" }
            : {
                status:
                  next.reason === "busy" || next.reason === "unavailable"
                    ? "unavailable"
                    : "failed",
                reason: next.reason,
              },
      );
      token.abort.abort();
      for (const detach of token.detach) {
        try {
          detach();
        } catch {
          /* Already invalid. Continue releasing the other subscriptions. */
        }
      }
    }
    publish(next);
  }
  function close() {
    trigger = undefined;
    retire({ phase: "closed" });
  }
  function fail(token: Capture, reason: ExcelReason) {
    if (current === token) retire({ phase: "error", reason });
  }
  function guard(token: Capture) {
    if (current !== token) throw new ExcelError("stale");
    token.check?.();
    if (
      current !== token ||
      (token.deadline !== undefined && performance.now() >= token.deadline)
    )
      throw new ExcelError("stale");
  }
  function refresh() {
    const token = current;
    if (!token) return;
    try {
      guard(token);
    } catch (error) {
      fail(token, error instanceof ExcelError ? error.reason : "denied");
    }
  }
  function observe(token: Capture, detach: () => void) {
    if (typeof detach !== "function") throw new ExcelError("unavailable");
    if (current !== token) {
      detach();
      throw new ExcelError("stale");
    }
    token.detach.push(detach);
  }
  function readGrant() {
    try {
      const grant = scope.getSnapshot();
      if (
        !grant ||
        grant.sourceId !== options.sourceId ||
        !Number.isSafeInteger(grant.generation) ||
        grant.generation < 0
      )
        throw new ExcelError("denied");
      if (!highest || grant.generation > highest.generation) highest = grant;
      if (grant !== highest) throw new ExcelError("denied");
      return grant;
    } catch {
      throw new ExcelError("denied");
    }
  }
  function validate(token: Capture, sheet: ExcelSheet) {
    const walk = sheet.validate();
    function advance() {
      try {
        guard(token);
        const deadline = performance.now() + 3;
        while (!walk.next().done) {
          if (performance.now() >= deadline) {
            token.timer = setTimeout(advance, 0);
            return;
          }
        }
        guard(token);
        const preview = previewSheet(sheet, () => guard(token));
        guard(token);
        token.sheet = sheet;
        const { layout, records, measures, allInput } = sheet;
        publish({
          phase: "review",
          layout,
          records,
          measures,
          allInput,
          preview,
          stem: defaultName(options, layout.view === "pivot"),
        });
      } catch (error) {
        fail(token, error instanceof ExcelError ? error.reason : "value");
      }
    }
    advance();
  }
  function review() {
    if (state.phase !== "error" && state.phase !== "closed") return;
    const token: Capture = { abort: new AbortController(), detach: [] };
    current = token;
    publish({ phase: "checking" });
    try {
      const surface = read();
      const { model, grid, history, report, view, faults } = surface;
      if (typeof options.createWorker !== "function")
        throw new ExcelError("unavailable");
      let subscribed = false;
      function changed() {
        if (current !== token) return;
        if (!subscribed) return fail(token, "denied");
        try {
          const next = readGrant();
          const fields = new Set(next.fields);
          const retains =
            next !== grant &&
            next.coverage === "complete" &&
            next.views.includes(view) &&
            grant.fields.every((id) => fields.has(id)) &&
            !grant.summaries?.some(
              (scope) => !next.summaries?.includes(scope),
            ) &&
            !grant.measures?.some(
              (measure) =>
                !next.measures?.some((item) => sameMeasure(item, measure)),
            ) &&
            (!grant.groups ||
              next.groups?.aggregateFilteredRows ===
                grant.groups.aggregateFilteredRows) &&
            (!grant.computed ||
              Object.keys(grant.computed).every((id) =>
                Object.hasOwn(next.computed ?? {}, id),
              ));
          fail(token, retains ? "stale" : "denied");
        } catch {
          fail(token, "denied");
        }
      }
      // Even a synchronous notification inside subscribe retires this capture.
      observe(token, scope.subscribe(changed));
      observe(token, model.subscribe(refresh));
      if (faults) {
        observe(
          token,
          faults.subscribe(() => fail(token, "stale")),
        );
        const { rows, derivations } = faults.getSnapshot();
        if (rows || derivations) throw new ExcelError("unavailable");
      }
      if (model.ɵsubscribeColumnSources)
        observe(
          token,
          model.ɵsubscribeColumnSources(() => fail(token, "stale")),
        );
      observe(token, grid.subscribe(refresh));
      if (history) observe(token, history.subscribe(refresh));
      if (view === "pivot" && surface.pivotScope)
        observe(
          token,
          surface.pivotScope.subscribe(() => fail(token, "denied")),
        );
      const grant = readGrant();
      subscribed = true;
      const { snapshot } = model.getState();
      const { columnLayout: layout, hideGroupedColumns = true } =
        grid.getState();
      function busy() {
        return (
          surface.busy ||
          !!surface.slot?.current.paste ||
          !!surface.slot?.current.writes?.size ||
          !!history?.getSnapshot().pending ||
          !!grid.getState().editing ||
          !!surface.readPivot?.().pending
        );
      }
      if (busy() || model.getState().status.kind === "rebuilding")
        throw new ExcelError("busy");
      if (model.getState().status.kind !== "ready" || !hasExcelSource(surface))
        throw new ExcelError("unavailable");
      token.check = () => {
        if (readGrant() !== grant) {
          changed();
          throw new ExcelError("denied");
        }
        const latest = read();
        const active = surface.readPivot?.();
        const layoutState = grid.getState();
        const data = model.getState();
        if (view === "pivot" && active?.authority !== surface.authority)
          throw new ExcelError("denied");
        if (
          latest.model !== model ||
          latest.grid !== grid ||
          latest.history !== history ||
          latest.columns !== surface.columns ||
          latest.paths !== surface.paths ||
          latest.locale !== surface.locale ||
          latest.summaries !== surface.summaries ||
          latest.aggregateFilteredRows !== surface.aggregateFilteredRows ||
          latest.pivotMessages !== surface.pivotMessages ||
          latest.view !== view ||
          latest.report !== report ||
          latest.complete !== surface.complete ||
          latest.busy ||
          latest.modal ||
          busy() ||
          (active &&
            (!!active.active !== (view === "pivot") ||
              active.report !== report)) ||
          data.snapshot !== snapshot ||
          data.status.kind !== "ready" ||
          (report && !report.valid) ||
          latest.quickFilter?.scope !== surface.quickFilter?.scope ||
          !hasExcelSource(latest) ||
          layoutState.columnLayout !== layout ||
          (layoutState.hideGroupedColumns ?? true) !== hideGroupedColumns
        )
          throw new ExcelError("stale");
      };
      guard(token);
      // Give the dialog a chance to paint before running any user accessor.
      token.timer = setTimeout(() => {
        try {
          guard(token);
          const sheet = projectSheet(
            {
              ...surface,
              layout,
              hideGroupedColumns,
              sourceId: options.sourceId,
            },
            grant,
            options.labels,
            () => {
              if (current !== token) throw new ExcelError("stale");
            },
          );
          validate(token, sheet);
        } catch (error) {
          fail(token, error instanceof ExcelError ? error.reason : "value");
        }
      }, 0);
    } catch (error) {
      fail(token, error instanceof ExcelError ? error.reason : "unavailable");
    }
  }
  function open(from?: HTMLElement): ExcelOpenResult {
    if (state.phase !== "closed") return "already-open";
    const surface = read();
    const doc = surface.viewport?.current?.ownerDocument;
    if (
      surface.modal ||
      // A modal would take focus and implicitly commit the live editor.
      surface.grid.getState().editing ||
      doc?.querySelector("dialog[open][data-pretable-pivot]")
    )
      return "unavailable";
    trigger =
      from ??
      (doc?.activeElement instanceof HTMLElement
        ? doc.activeElement
        : undefined);
    review();
    return "opened";
  }
  async function download(token: Capture): Promise<ExcelDownload> {
    if (current !== token || !token.blob || state.phase !== "ready")
      return "unavailable";
    const { metadata } = state;
    const blob = token.blob;
    token.blob = undefined;
    publish({ ...state, phase: "delivering" });
    refresh();
    if (current !== token) return "unavailable";
    try {
      const deliver = options.deliver;
      const handoff = () => {
        guard(token);
        // The ready lifetime ends at handoff. A host may take longer to
        // acknowledge the download after it already owns the file.
        clearTimeout(token.timer);
        token.deadline = undefined;
      };
      if (deliver) {
        handoff();
        await deliver(blob, metadata.filename, metadata);
      } else browserDownload(blob, metadata.filename, handoff);
      if (current === token) {
        trigger = undefined;
        retire({ phase: "closed", requested: true });
      }
      return "requested";
    } catch {
      fail(token, "delivery");
      return "failed";
    }
  }
  function prepare(input: string): ExcelJob | undefined {
    refresh();
    const token = current;
    if (!token?.sheet || state.phase !== "review") return;
    const sheet = token.sheet;
    let stem: string;
    try {
      stem = fileStem(input);
    } catch {
      return;
    }
    const { layout, records, measures, allInput } = state;
    const review = { layout, records, measures, allInput, stem };
    const task = createJob(
      layout.rows,
      () => {
        if (current === token) close();
      },
      () => download(token),
    );
    token.task = task;
    const progress = (next: ExcelProgress) => {
      guard(token);
      task.update(next);
      guard(token);
      publish({ ...review, phase: "preparing", progress: next });
      guard(token);
    };
    const run = async () => {
      try {
        progress(task.job.getProgress());
        options.onJob?.(task.job);
        guard(token);
        await Promise.resolve();
        progress({
          phase: "writing",
          completedRows: 0,
          totalRows: layout.rows,
        });
        const result = await prepareWorkbook(sheet, {
          onSlice,
          createWorker: options.createWorker,
          signal: token.abort.signal,
          isCurrent: () => current === token,
          checkBatch: () => guard(token),
          onProgress: (completedRows, totalRows) =>
            progress({
              phase: completedRows === totalRows ? "finishing" : "writing",
              completedRows,
              totalRows,
            }),
        });
        guard(token);
        const finalStart = onSlice ? performance.now() : 0;
        const metadata: ExcelReady = Object.freeze({
          status: "ready",
          filename: stem + ".xlsx",
          sheet: layout.name,
          size: result.blob.size,
          notices: Object.freeze(result.notices),
        });
        token.blob = result.blob;
        token.sheet = undefined;
        token.deadline = performance.now() + lifetime;
        token.timer = setTimeout(() => fail(token, "stale"), lifetime);
        task.finish(metadata);
        publish({ ...review, phase: "ready", metadata });
        onSlice?.(performance.now() - finalStart);
      } catch (error) {
        fail(token, error instanceof ExcelError ? error.reason : "worker");
      }
    };
    void run();
    return task.job;
  }
  return {
    open,
    close,
    review,
    prepare,
    refresh,
    getTrigger: () => trigger,
    download: (event: MouseEvent | KeyboardEvent) =>
      current?.task?.job.download(event) ??
      Promise.resolve<ExcelDownload>("unavailable"),
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type ExcelController = ReturnType<typeof createController>;
