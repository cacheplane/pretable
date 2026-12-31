import {
  createElement,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FillDownIcon, RangeEditIcon } from "../icons";
import { usePretableComponents } from "../components/context";
import { FillDownReview } from "./fill-down-review";
import type { RangeDialog, useRangeEdit } from "./use-range-edit";

type State<Row extends object> = ReturnType<typeof useRangeEdit<Row>>;
export function RangeEditAction<Row extends object>({
  state,
}: {
  state: State<Row>;
}) {
  const { Button } = usePretableComponents();
  const id = useId();
  const {
    label,
    enabled,
    dialog,
    button,
    open,
    fillButton,
    fillLabel,
    fillReason,
  } = state;
  const applying = !!dialog && !dialog.fillDown;
  const apply = (
    <Button
      data-pretable-range-action=""
      site="range-action"
      ref={button}
      aria-haspopup="dialog"
      aria-expanded={applying}
      aria-controls={applying ? id : undefined}
      aria-disabled={!enabled}
      aria-describedby={enabled ? undefined : id + "-reason"}
      onClick={open}
    >
      <RangeEditIcon />
      {label({ part: "action" })}
    </Button>
  );
  return (
    <>
      {state.fillDown ? (
        <div data-pretable-range-pair="">
          {apply}
          <Button
            data-pretable-fill-down=""
            site="range-action"
            ref={fillButton}
            aria-haspopup="dialog"
            aria-expanded={!!dialog?.fillDown}
            aria-controls={dialog?.fillDown ? id : undefined}
            aria-disabled={fillReason !== undefined}
            aria-describedby={
              fillReason === undefined ? undefined : id + "-fill-reason"
            }
            onClick={state.openFill}
          >
            <FillDownIcon />
            {fillLabel({ part: "action" })}
          </Button>
          {fillReason !== undefined && (
            <span role="tooltip" id={id + "-fill-reason"}>
              {fillReason}
            </span>
          )}
        </div>
      ) : (
        apply
      )}
      {!enabled && (
        <span className="pt-sr-only" id={id + "-reason"}>
          {label({ part: "unavailable" })}
        </span>
      )}
      {dialog && <Review state={state} dialog={dialog} id={id} />}
    </>
  );
}

function position(node: HTMLDialogElement, button: HTMLButtonElement) {
  const viewport = window.visualViewport;
  const w = viewport?.width ?? window.innerWidth,
    h = viewport?.height ?? window.innerHeight;
  const x = viewport?.offsetLeft ?? 0,
    y = viewport?.offsetTop ?? 0;
  node.style.maxHeight = Math.max(0, h - 24) + "px";
  node.style.maxWidth = Math.max(0, w - 24) + "px";
  const { width, height } = node.getBoundingClientRect();
  const anchor = button.getBoundingClientRect();
  const rtl = getComputedStyle(button).direction === "rtl";
  // A host's CSS transform may infer :dir() from language alone.
  if (node.hasAttribute("data-pretable-fill-dialog"))
    node.toggleAttribute("data-pretable-fill-rtl", rtl);
  const left =
    w < 520 ? x + (w - width) / 2 : rtl ? anchor.left : anchor.right - width;
  const below = anchor.bottom + 8;
  const top =
    w < 520
      ? y + (h - height) / 2
      : below + height <= y + h - 12
        ? below
        : anchor.top - height - 8;
  node.style.left = Math.max(x + 12, Math.min(left, x + w - width - 12)) + "px";
  node.style.top = Math.max(y + 12, Math.min(top, y + h - height - 12)) + "px";
}

function Review<Row extends object>({
  state,
  dialog,
  id,
}: {
  state: State<Row>;
  dialog: RangeDialog<Row>;
  id: string;
}) {
  const { modal, cancel } = state;
  const button = dialog.fillDown ? state.fillButton : state.button;
  const { review, error, checking } = dialog;
  const fatal = error === "invalid" ? undefined : error;
  // FillDownReview renders its source and destinations only for a usable preview.
  const preview = !error && review?.fillDown && !review.fillDown.sourceError;
  const backdrop = useRef(false);
  useLayoutEffect(() => {
    const node = modal.current!;
    node
      .querySelector("[data-pretable-fill-heading]")
      ?.setAttribute("autofocus", "");
    if (node.showModal) node.showModal();
    else node.setAttribute("open", "");
    const adjust = () => {
      if (button.current) position(node, button.current);
    };
    adjust();
    window.addEventListener("resize", adjust);
    window.visualViewport?.addEventListener("resize", adjust);
    window.visualViewport?.addEventListener("scroll", adjust);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(adjust)
        : undefined;
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", adjust);
      window.visualViewport?.removeEventListener("resize", adjust);
      window.visualViewport?.removeEventListener("scroll", adjust);
      node.close?.();
    };
  }, [button, modal]);
  useLayoutEffect(() => {
    const node = modal.current!;
    if (dialog.fillDown) {
      const close = error || checking || review?.fillDown?.sourceError;
      node
        .querySelector<HTMLElement>(close ? "button" : '[role="heading"]')
        ?.focus();
      return;
    }
    node
      .querySelector<HTMLElement>(
        fatal || checking || !review ? "button" : "input,select",
      )
      ?.focus({ preventScroll: true });
  }, [review, fatal, checking, modal, dialog.fillDown, error]);
  return (
    <dialog
      data-pretable-range-dialog=""
      data-pretable-fill-dialog={dialog.fillDown ? "" : undefined}
      aria-busy={dialog.fillDown && checking ? true : undefined}
      ref={modal}
      id={id}
      aria-labelledby={id + "-title"}
      aria-describedby={
        dialog.fillDown
          ? [
              id + "-targets",
              ...(preview ? [id + "-source", id + "-count"] : []),
              id + "-feedback",
            ].join(" ")
          : id + "-targets"
      }
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement)
          event.preventDefault();
        if (event.key === "Tab") {
          const nodes = event.currentTarget.querySelectorAll<HTMLElement>(
            'input:enabled,select:enabled,button:enabled,[tabindex="0"]:not(button)',
          );
          if (
            (dialog.fillDown &&
              event.target ===
                event.currentTarget.querySelector('[role="heading"]')) ||
            event.target === nodes[event.shiftKey ? 0 : nodes.length - 1]
          ) {
            event.preventDefault();
            nodes[event.shiftKey ? nodes.length - 1 : 0]?.focus();
          }
        }
      }}
      onPointerDown={(event) => {
        backdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (backdrop.current && event.target === event.currentTarget) cancel();
        backdrop.current = false;
      }}
    >
      {dialog.fillDown ? (
        <FillDownReview state={state} dialog={dialog} id={id} />
      ) : (
        <ApplyReview state={state} dialog={dialog} id={id} />
      )}
    </dialog>
  );
}

function ApplyReview<Row extends object>({
  state,
  dialog,
  id,
}: {
  state: State<Row>;
  dialog: RangeDialog<Row>;
  id: string;
}) {
  const { Button } = usePretableComponents();
  const { cancel, label, submit } = state;
  const { column, count, review, firstId, lastId, error, checking, rowId } =
    dialog;
  const [input, setInput] = useState<string>();
  const initial = String(review?.value ?? "");
  const draft = input ?? initial;
  const fatal = error === "invalid" || error === "conflict" ? undefined : error;
  const allow =
    !!review &&
    !checking &&
    !!input?.trim() &&
    draft !== initial &&
    !(column.type === "number" && Number(draft) === review?.value);
  const name = column.header ?? column.id;
  const options =
    column.type === "boolean"
      ? ["true", "false"].map((value) => ({
          value,
          label: label({ part: value === "true" ? "true" : "false" }),
        }))
      : column.type === "enum"
        ? column.options
        : undefined;
  const placeholder = review?.mixed ? label({ part: "mixed" }) : "";
  const [corrected, setCorrected] = useState(false);
  const feedback = fatal
    ? label({ part: fatal, rowId })
    : checking || !review
      ? label({ part: "checking" })
      : error === "invalid" && !corrected
        ? label({ part: error })
        : "";
  const value = column.type === "boolean" ? draft === "true" : draft;
  const hint =
    allow && !feedback
      ? label({ part: "hint", draft: value, count, column: name })
      : "";
  const field = {
    id: id + "-field",
    value: draft,
    disabled: checking,
    "aria-invalid": (error === "invalid" && !corrected) || undefined,
    "aria-describedby": id + (hint ? "-hint" : "-feedback"),
    onChange: (event: { currentTarget: { value: string } }) => {
      setInput(event.currentTarget.value);
      setCorrected(true);
    },
  };
  return (
    <div>
      <div role="heading" aria-level={2} id={id + "-title"}>
        {label({ part: "action" })}
      </div>
      <span id={id + "-targets"}>
        {label({ part: "targets", count, column: name, firstId, lastId })}
      </span>
      {!fatal && review && (
        <>
          <label htmlFor={field.id}>{name}</label>
          {options ? (
            <select {...field}>
              <option value="" disabled>
                {placeholder}
              </option>
              {options.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label ?? value}
                </option>
              ))}
            </select>
          ) : (
            <input
              {...field}
              type={
                column.type === "number" || column.type === "date"
                  ? column.type
                  : "text"
              }
              placeholder={placeholder}
              autoComplete="off"
            />
          )}
        </>
      )}
      {hint && <span id={id + "-hint"}>{hint}</span>}
      <span
        className={hint ? "pt-sr-only" : undefined}
        id={id + "-feedback"}
        role="status"
        aria-atomic="true"
        data-pretable-range-error={error ? "" : undefined}
      >
        {feedback}
      </span>
      <footer>
        <Button site="range-cancel" onClick={cancel}>
          {label({ part: fatal ? "close" : "cancel" })}
        </Button>
        {!fatal && (
          <Button
            site="range-apply"
            disabled={!allow}
            onClick={() => {
              if (!allow) return;
              setCorrected(false);
              void submit(value);
            }}
          >
            {label({ part: "apply" })}
          </Button>
        )}
      </footer>
    </div>
  );
}
