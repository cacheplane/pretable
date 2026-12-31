"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cx } from "../../ui/cx";
import { CheckIcon, CopyIcon } from "../../ui/icons";
import { ScrollRegion } from "./ScrollRegion";
import { WEBKIT_TABBABLE } from "./tabbable";

/**
 * Languages whose tag would say nothing a reader can't already see. A `text`
 * fence names no language, so printing it would recreate the empty-bar problem
 * with extra ink. Everything else — ts, tsx, css, html,
 * bash, diff — names something real.
 */
const UNINFORMATIVE_LANGUAGES = new Set(["text", "plaintext", "plain", "txt"]);

export interface CodeSurfaceProps {
  /**
   * Identity shown on the left of the header. A fence gets it from `title="…"`
   * fence meta; an example passes its file path only when there is no file-tab
   * strip to name it (see `ExampleShell`), since the tabs already do.
   */
  filename?: string;
  /**
   * Fallback identity for a fence carrying no `title=`: the fence's own
   * language, drawn quieter than a name. Ignored
   * whenever `filename` is set — a real name always beats a language.
   */
  language?: string;
  /** Full source text. Used for the Copy action. */
  raw: string;
  /**
   * A fence's `children` is a bare `<code>`, so this surface supplies the
   * `<pre>` and its padding. An example's `children` is already a fully
   * Shiki-rendered `<pre>`, styled by `.pretable-example-code pre` in
   * docs-content.css, so this surface must not double up on top of that.
   */
  variant: "fence" | "example";
  /**
   * Render the Copy action in this header. A fence owns its copy here — that
   * is the whole point of moving it off the floating button. An example's
   * per-file copy stays in `ExampleShell`'s outer action row, which already
   * puts it in a bar rather than floating it, so it isn't duplicated here.
   */
  showCopy?: boolean;
  /**
   * Fixed collapsed height, in px, for the code region below the header.
   * Omitted renders the surface unconstrained. That is the fence path: fences have never had a height problem, only examples do
   * (48-252 line sources against a ~480px pane).
   */
  height?: number;
  /**
   * Controlled: whether the surface is currently expanded past `height`. The
   * control that flips it lives in the caller's own toolbar, not in this
   * header — see `ExampleShell`.
   */
  expanded?: boolean;
  /**
   * Fires whenever overflow status or the content's natural (unclamped)
   * height changes. The natural height is `header height + content
   * scrollHeight` — what the caller needs to grow an ancestor pane to when
   * the reader expands. `overflowing` is what tells the caller whether to
   * offer an expand control at all.
   */
  onOverflowChange?: (overflowing: boolean, naturalHeight: number) => void;
  children: ReactNode;
}

/**
 * The one code surface shared by a fenced block (`CodeBlock`) and an
 * `<Example>`'s Code pane (`ExampleShell`): identity on the left of a header
 * bar, Copy on the right, then the code. See
 * docs/superpowers/specs/2026-08-14-docs-code-surface-design.md.
 *
 * The header is conditional, not decorative furniture — it appears only when
 * it has something to say (an identity, or a Copy button). Everything an
 * example wraps around this surface (its own tabs, its own toolbar, its own
 * expand control) stays in `ExampleShell`, so this component never has to
 * know how many files it is one of.
 */
export function CodeSurface({
  filename,
  language,
  raw,
  variant,
  showCopy = false,
  height,
  expanded = false,
  onOverflowChange,
  children,
}: CodeSurfaceProps) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current != null) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const onCopy = async () => {
    if (copyTimeoutRef.current != null) clearTimeout(copyTimeoutRef.current);
    try {
      await navigator.clipboard.writeText(raw);
      setCopy("copied");
    } catch {
      // Refused, or no clipboard at all outside a secure context. Say so: a
      // silent no-op looks the same as success.
      setCopy("failed");
    }
    copyTimeoutRef.current = setTimeout(() => setCopy("idle"), 2000);
  };

  // Overflow is measured against the real box, not derived from the type
  // scale: actual rendered line height is what determines whether content
  // overflows. Guarded for jsdom, which doesn't implement ResizeObserver.
  useLayoutEffect(() => {
    if (height == null) return;
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const isOverflowing = el.scrollHeight > el.clientHeight + 1;
      onOverflowChange?.(
        isOverflowing,
        (headerRef.current?.offsetHeight ?? 0) + el.scrollHeight,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height, raw, onOverflowChange]);

  const languageTag =
    language && !UNINFORMATIVE_LANGUAGES.has(language.toLowerCase())
      ? language
      : undefined;
  // A name always wins; the language is only the fallback, so it is drawn
  // quieter: a filename is the thing's identity, the language a classification.
  const identity = filename ? (
    <span className="truncate text-code-fg" data-code-identity="filename">
      {filename}
    </span>
  ) : languageTag ? (
    <span className="truncate text-code-fg/65" data-code-identity="language">
      {languageTag}
    </span>
  ) : null;

  // No identity and no actions means an empty bar, and an empty bar is pure
  // cost above every multi-file example's code. Render nothing instead. A fence always has at
  // least Copy, so a fence always keeps its bar.
  const hasHeader = identity != null || showCopy;

  const header = hasHeader ? (
    <div
      ref={headerRef}
      data-code-header=""
      className={cx(
        "flex shrink-0 items-center gap-2 pl-4 font-mono text-[13px] leading-5 md:pl-6",
        showCopy ? "min-h-12 pr-1" : "min-h-11 pr-4 md:pr-6",
      )}
    >
      {identity}
      {showCopy && (
        <>
          <button
            type="button"
            aria-label="Copy code"
            tabIndex={WEBKIT_TABBABLE}
            onClick={onCopy}
            className="ml-auto inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-menu text-code-fg/75 transition-colors duration-150 hover:bg-code-fg/10 hover:text-code-fg focus-visible:-outline-offset-2 focus-visible:outline-code-fg"
          >
            {copy === "copied" ? (
              <CheckIcon size={18} />
            ) : (
              <CopyIcon size={18} />
            )}
          </button>
          {/* aria-live without role="status": the e2e suite, like a reader,
              expects an example's own status to be the only one in it. */}
          <span
            aria-live="polite"
            className={copy === "failed" ? "order-1 pr-3" : "sr-only"}
          >
            {copy === "copied" ? "Copied" : null}
            {copy === "failed" ? "Copy failed" : null}
          </span>
        </>
      )}
    </div>
  ) : null;

  // The `<pre>` is load-bearing, not decorative. `MdxRenderer`'s `Pre` mapping
  // hands this surface rehype-pretty-code's `<code>` and drops the `<pre>` that
  // wrapped it, so nothing downstream supplies `white-space: pre` — every
  // fence rendered with its leading indentation collapsed, because the `<code>`
  // is `display: grid` (one row per line), so lines still broke correctly and
  // only the indent silently vanished. An example's `children` is already a
  // full `<pre>`, which is why examples were never affected.
  const code =
    variant === "fence" ? (
      <ScrollRegion
        className="docs-code-scroll"
        label={`Code: ${filename ?? languageTag ?? "example"}`}
      >
        <pre
          className={cx(
            "m-0 w-max min-w-full px-4 pb-5 font-mono text-code md:px-6",
            hasHeader ? "pt-1" : "pt-5",
          )}
        >
          {children}
        </pre>
      </ScrollRegion>
    ) : (
      children
    );

  if (height == null) {
    return (
      <div className="flex flex-col">
        {header}
        {code}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {header}
      <div className="min-h-0 flex-1">
        {/* Firefox puts any box that scrolls in the tab order. The code inside
            is a labelled stop already, so this one would be a second. */}
        <div
          ref={scrollRef}
          tabIndex={-1}
          className={expanded ? "overflow-visible" : "h-full overflow-auto"}
        >
          {code}
        </div>
      </div>
    </div>
  );
}
