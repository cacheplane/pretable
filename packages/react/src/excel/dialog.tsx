import {
  createElement,
  Fragment,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Modal } from "../pivot/modal";
import type { ExcelDialogProps } from "./adapter";
import type { ExcelMessages } from "./messages";
import { Preview } from "./preview";
import type { ExcelNotices } from "./types";
import { fileStem } from "./values";

function WorkbookIcon() {
  return (
    <svg
      className="pt-excel-mark"
      aria-hidden="true"
      viewBox="0 0 42 46"
      fill="none"
    >
      <path
        d="M11 2h17l10 10v28a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z"
        fill="var(--pt-leaf)"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M28 2v8a2 2 0 0 0 2 2h8M19 18h14v18H19m0-12h14m-14 6h14m-6-12v18"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <rect x="1" y="15" width="21" height="22" rx="4" fill="currentColor" />
      <path
        d="m8 21 7 10m0-10L8 31"
        stroke="var(--pretable-bg-grid)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Note({ text, warning = false }: { text: string; warning?: boolean }) {
  return (
    <div className="pt-excel-note" data-warning={warning || undefined}>
      <svg
        width="15"
        height="15"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      >
        <circle cx="8" cy="8" r="6.5" />
        <path d="M8 4v1m0 1.5v5" />
      </svg>
      <span dir="auto">{text}</span>
    </div>
  );
}

function valid(value: string) {
  try {
    fileStem(value);
    return true;
  } catch {
    return false;
  }
}

export function ExcelDialog({
  controller,
  state,
  savedLabel,
  dirty,
  filtered,
  locale,
  viewport,
  messages: m,
}: ExcelDialogProps & { messages: ExcelMessages }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const download = useRef<HTMLButtonElement>(null);
  const explanation = useRef<HTMLDivElement>(null);
  const [invalid, setInvalid] = useState(false);
  // Capture on mount. The controller releases its trigger before closing.
  const [restore] = useState(() => {
    const trigger = controller.getTrigger();
    return () => {
      if (trigger?.isConnected && trigger !== trigger.ownerDocument.body) {
        trigger.focus();
        if (trigger.ownerDocument.activeElement === trigger) return;
      }
      const grid = viewport?.current;
      // The active pivot hides the source viewport. Keep this lookup scoped
      // to its adjacent switcher, even on a page with several grids.
      const toolbar = grid?.closest("[hidden]")?.previousElementSibling;
      if (toolbar?.matches('[data-pretable-pivot="toolbar"]'))
        toolbar.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
      else grid?.focus();
    };
  });
  const { phase } = state;
  useLayoutEffect(() => {
    const target =
      phase === "review"
        ? input.current
        : phase === "error"
          ? explanation.current
          : phase === "ready"
            ? download.current
            : cancel.current;
    if (!target) return;
    const doc = target.ownerDocument;
    if (
      doc.activeElement === doc.body ||
      target.closest("dialog")?.contains(doc.activeElement)
    )
      target.focus();
  }, [phase]);

  const report = "layout" in state ? state : undefined;
  const pivot = report?.layout.view === "pivot";
  const scope = pivot ? m.pivot : filtered ? m.filtered : m.table;
  const retry =
    phase === "error" &&
    (state.reason === "stale" ||
      state.reason === "worker" ||
      state.reason === "delivery");
  const action =
    phase !== "error"
      ? phase === "ready" || phase === "delivering"
        ? m.close
        : m.cancel
      : state.reason === "busy" || state.reason === "collapsed"
        ? m.backToTable
        : state.reason === "too-large"
          ? m.backToReport
          : m.close;
  const numbers = useMemo(() => {
    try {
      return new Intl.NumberFormat(
        typeof locale === "string" || !locale ? locale : [...locale],
      );
    } catch {
      return new Intl.NumberFormat();
    }
  }, [locale]);
  const { format } = numbers;
  const count = (kind: Parameters<ExcelMessages["quantity"]>[0], n: number) =>
    m.quantity(kind, n, format(n));
  const dimensions = !report
    ? ""
    : pivot
      ? [
          count("row", report.records),
          count(
            "column",
            (report.layout.columns - 1) / report.measures.length - 1,
          ),
          count("measure", report.measures.length),
        ].join(" · ")
      : [
          report.records ? count("record", report.records) : m.empty,
          report.layout.totalRows
            ? count("total", report.layout.totalRows)
            : count("column", report.layout.columns),
        ].join(" · ");

  const progress = phase === "preparing" ? state.progress : undefined;
  const preview = phase === "review" ? state.preview : undefined;
  const metadata = "metadata" in state ? state.metadata : undefined;
  const status =
    phase === "checking"
      ? m.checking
      : progress
        ? m[progress.phase]
        : phase === "delivering"
          ? m.delivering
          : metadata
            ? [m.ready, metadata.sheet, format(metadata.size) + " B"].join(
                " · ",
              )
            : "";
  const notices = preview?.notices ?? metadata?.notices;
  const warnings: string[] = [];
  if (report?.allInput) warnings.push(m.allInput);
  if (dirty && report) warnings.push(m.draft);
  if (notices) {
    for (const key of Object.keys(notices) as (keyof ExcelNotices)[]) {
      if (notices[key])
        warnings.push(m.conversion(key, notices[key], format(notices[key])));
    }
  }
  function prepare() {
    if (input.current && !invalid) controller.prepare(input.current.value);
  }

  return (
    <Modal
      name={m.title}
      dismiss={controller.close}
      excel
      restoreFocus={restore}
    >
      <div className="pt-excel-header">
        <WorkbookIcon />
        <div>
          <h2>{m.title}</h2>
          {savedLabel && <span data-pretable-batch-saved="">{savedLabel}</span>}
          {report && scope}
        </div>
        {phase === "review" && (
          <button
            type="button"
            className="pt-excel-close"
            aria-label={m.close}
            onClick={controller.close}
          >
            <svg
              viewBox="0 0 20 20"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m5 5 10 10M5 15 15 5" />
            </svg>
          </button>
        )}
      </div>
      <div className="pt-excel-body">
        {phase === "error" && (
          <div ref={explanation} tabIndex={-1}>
            {m.failure(state.reason)}
          </div>
        )}
        {phase === "review" ? (
          <>
            <div className="pt-excel-field">
              <label htmlFor={id}>{m.filename}</label>
              <div>
                <input
                  id={id}
                  ref={input}
                  dir="auto"
                  defaultValue={state.stem}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? id + "-error" : id + "-suffix"}
                  onChange={(event) =>
                    setInvalid(!valid(event.currentTarget.value))
                  }
                  onBlur={(event) => {
                    if (valid(event.currentTarget.value))
                      event.currentTarget.value = fileStem(
                        event.currentTarget.value,
                      );
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      if (!event.repeat) prepare();
                    }
                  }}
                />
                <span id={id + "-suffix"}>
                  <bdi dir="ltr">.xlsx</bdi>
                </span>
              </div>
              {invalid && (
                <span role="alert" id={id + "-error"}>
                  {m.failure("filename")}
                </span>
              )}
            </div>
            <Preview
              state={state}
              messages={m}
              locale={numbers.resolvedOptions().locale}
              dimensions={dimensions}
              omitted={[
                state.preview.omittedRows &&
                  count("row", state.preview.omittedRows),
                state.preview.omittedColumns &&
                  count("column", state.preview.omittedColumns),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          </>
        ) : (
          report && (
            <div className="pt-excel-line">
              <strong dir="ltr">{report.stem}.xlsx</strong>
              <span dir="auto">{dimensions}</span>
            </div>
          )
        )}
        <div role="status" aria-atomic="true" className="pt-excel-status">
          {status && (
            <strong data-ready={phase === "ready" || undefined}>
              {status}
            </strong>
          )}
          {warnings.map((text, i) => (
            <Note key={i} warning text={text} />
          ))}
        </div>
        {progress && (
          <div className="pt-excel-progress">
            <progress
              aria-label={m[progress.phase]}
              max={progress.totalRows}
              value={progress.completedRows}
            />
            <span>
              {format(progress.completedRows)} / {format(progress.totalRows)}
            </span>
          </div>
        )}
        {preview && !warnings.length && (
          <Note text={pivot ? m.pivotNote : m.tableNote} />
        )}
      </div>
      <div
        className="pt-excel-actions"
        onKeyDown={(event) => {
          // Focus moves from Prepare to Cancel, then to Download. Holding
          // the original activation key must not invoke either action.
          if (event.repeat && (event.key === "Enter" || event.key === " "))
            event.preventDefault();
        }}
      >
        <button type="button" ref={cancel} onClick={controller.close}>
          {action}
        </button>
        {phase === "review" && (
          <button
            type="button"
            data-primary=""
            disabled={invalid}
            onClick={prepare}
          >
            {m.prepare}
          </button>
        )}
        {phase === "ready" && (
          <button
            type="button"
            data-primary=""
            ref={download}
            onClick={(event) => void controller.download(event.nativeEvent)}
          >
            {m.download}
          </button>
        )}
        {retry && (
          <button
            type="button"
            data-primary=""
            onClick={() => {
              setInvalid(false);
              controller.review();
            }}
          >
            {m.retry}
          </button>
        )}
      </div>
    </Modal>
  );
}
