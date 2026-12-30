"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { cx } from "../../ui/cx";
import { useInView } from "../../showcase/useInView";
import { CodeSurface } from "./CodeSurface";
import { WEBKIT_TABBABLE } from "./tabbable";

export interface ShellFile {
  path: string;
  lang: string;
  source: string;
  html: string;
}

export interface ExampleShellProps {
  /** The example slug, exposed as `data-example-id` so specs can scope to one example. */
  id?: string;
  title: string;
  description: string;
  height: number;
  /** `height` below 768px. See `ExampleMeta.compactHeight`. */
  compactHeight?: number;
  files: readonly ShellFile[];
  agentMarkdown: string;
  mdHref: string;
  initial: "preview" | "code";
  children?: ReactNode;
}

const NAV_KEYS = ["ArrowRight", "ArrowLeft", "Home", "End"] as const;
type NavKey = (typeof NAV_KEYS)[number];

function isNavKey(key: string): key is NavKey {
  return (NAV_KEYS as readonly string[]).includes(key);
}

/**
 * Shared APG roving-tabindex arithmetic for both tablists below (view, and
 * file). Left/Right wrap around; Home/End jump to the ends — all four are
 * part of the APG tab pattern, not just Left/Right.
 */
function nextTabIndex(current: number, count: number, key: NavKey): number {
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
  }
}

const tabClass = (selected: boolean) =>
  cx(
    "min-h-11 shrink-0 cursor-pointer rounded-pill px-2.5 whitespace-nowrap md:px-4 transition-colors duration-150 focus-visible:-outline-offset-2 lg:min-h-9",
    selected
      ? "bg-accent-tint text-ink"
      : "text-muted hover:bg-surface-hover hover:text-ink",
  );

const ACTION_CLASS =
  "inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-pill px-2 whitespace-nowrap text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink focus-visible:-outline-offset-2 md:px-3 lg:min-h-9";

export function ExampleShell({
  id,
  title,
  description,
  height,
  compactHeight,
  files,
  agentMarkdown,
  mdHref,
  initial,
  children,
}: ExampleShellProps) {
  const hasDemo = children != null;
  const [view, setView] = useState<"preview" | "code">(
    hasDemo ? initial : "code",
  );
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  // Opt-in growth past the fixed `height`, per the truncation-you-can-see
  // design: reset whenever the reader switches files, so one file's expanded
  // state never carries over onto a different file's pane. `naturalHeight`
  // is the code surface's own measurement (header + full content, unclamped)
  // — reported via `onOverflowChange` — and is what the pane grows to.
  const [expanded, setExpanded] = useState(false);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const [overflowing, setOverflowing] = useState(false);
  // Stable identity: CodeSurface re-subscribes its ResizeObserver whenever
  // this callback's identity changes, so an inline arrow here would tear
  // down and recreate the observer on every ExampleShell render.
  const handleOverflowChange = useCallback(
    (isOverflowing: boolean, natural: number) => {
      setOverflowing(isOverflowing);
      setNaturalHeight(natural);
    },
    [],
  );
  const fileTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const viewTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ids are unique per mounted instance (React 19's useId is SSR-stable), so
  // two <Example>s on the same page never collide. Before this, literal ids
  // meant every aria-labelledby/aria-controls past the first example on a
  // page resolved — via getElementById — to the FIRST example's elements.
  const uid = useId();
  const previewTabId = `${uid}-tab-preview`;
  const codeTabId = `${uid}-tab-code`;
  const previewPaneId = `${uid}-preview-pane`;
  const codePaneId = `${uid}-code-pane`;
  const fileTabId = (i: number) => `${uid}-file-tab-${i}`;

  const viewOrder = hasDemo
    ? (["preview", "code"] as const)
    : (["code"] as const);

  const file = files[active];
  // The file-tab strip names every file and marks the active one. When it
  // renders, the code surface below must NOT also print the active file's
  // path: that put two bars one row apart both reading
  // `CellPresentationsGrid.tsx`. A single-file example has no strip, so there
  // the surface header is the pane's only identity and keeps the name.
  const hasFileTabs = files.length > 1;
  const lineCount = file.source.split("\n").length;
  // Once expanded, the code's own box grows to fit its content, so
  // `overflowing` flips back to false (nothing left to scroll to) — which
  // alone would yank "Show less" out from under an expanded reader. The
  // `expanded` term keeps the control in place for as long as the reader is
  // looking at the expanded pane.
  const truncatable = overflowing || expanded;
  const grown = view === "code" && expanded && naturalHeight > 0;

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current != null) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const copy = async (label: string, text: string) => {
    if (copyTimeoutRef.current != null) clearTimeout(copyTimeoutRef.current);
    try {
      if (!navigator.clipboard) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      // A non-secure context (e.g. checking the docs over http:// on a
      // phone, on the LAN) leaves `navigator.clipboard` undefined; Safari
      // and Firefox can also reject writeText outright. Either way "Copy for
      // agent" is a headline feature — a silent no-op is the worst outcome,
      // so a failed copy gets its own visible label rather than looking
      // identical to success or to doing nothing.
      setCopied(`${label}-failed`);
    }
    // Owned by this single ref so a second copy click doesn't race the
    // first: without clearing the previous timeout above, clicking Copy
    // file then Copy for agent within 2s lets the first timer fire late and
    // wipe the second button's "Copied" out from under it.
    copyTimeoutRef.current = setTimeout(() => setCopied(null), 2000);
  };

  const copyLabel = (base: string, action: string) => {
    if (copied === action) return "Copied";
    if (copied === `${action}-failed`) return "Copy failed";
    return base;
  };

  const selectView = (next: "preview" | "code", index: number) => {
    setView(next);
    // Marking the pane being left `inert` will forcibly blur any focus
    // still inside it (e.g. a reader who tabbed into the demo grid). Move
    // focus to the tab explicitly rather than relying on the browser's
    // default click-to-focus behavior, which Safari doesn't apply to
    // buttons — matches the APG tab pattern anyway (activating a tab moves
    // focus to it).
    viewTabRefs.current[index]?.focus();
  };

  const onViewTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!isNavKey(e.key)) return;
    e.preventDefault();
    const next = nextTabIndex(index, viewOrder.length, e.key);
    selectView(viewOrder[next], next);
  };

  const selectFile = (index: number) => {
    setActive(index);
    setExpanded(false);
    fileTabRefs.current[index]?.focus();
  };

  const onFileTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!isNavKey(e.key)) return;
    e.preventDefault();
    selectFile(nextTabIndex(index, files.length, e.key));
  };

  // One-shot latch: the demo mounts the first time its pane is both scrolled
  // into view AND selected — not at ExampleShell mount time. Before this, a
  // demo whose children ran a timer or animation on mount (e.g. the
  // homepage's streaming chat grid) finished inside the *hidden* pane before
  // a reader ever selected Preview, since both panes have always stayed
  // mounted (see the layout comment below). Requiring "selected" too means a
  // page that opens straight to Code (CodeExample passes initial="code")
  // doesn't burn the demo's one performance before anyone can see it.
  const [previewPaneRef, inView] = useInView<HTMLDivElement>();
  const [demoMounted, setDemoMounted] = useState(false);
  // Adjusted during render, not in an effect: this is "store information
  // from previous renders" (react.dev/reference/react/useState#storing-
  // information-from-previous-renders), not a synchronization effect. The
  // `!demoMounted` guard makes it fire at most once — React re-renders
  // immediately with the new value instead of committing the stale one, so
  // there's no extra flash of the un-mounted demo.
  if (!demoMounted && inView && view === "preview") {
    setDemoMounted(true);
  }

  return (
    <figure
      className="my-6 min-w-0 overflow-hidden rounded-docs-card border border-rule bg-surface"
      data-example-id={id}
    >
      <figcaption className="px-4 pt-4 md:px-6 md:pt-5">
        <div className="text-body font-semibold text-ink">{title}</div>
        <p className="mt-1 text-caption text-muted">{description}</p>
      </figcaption>

      <div className="flex flex-nowrap items-center overflow-x-auto border-b border-rule py-2 pr-2 pl-1.5 text-caption font-medium md:pr-3 md:pl-2">
        <div
          role="tablist"
          aria-label="Example view"
          className="flex shrink-0 md:gap-1"
        >
          {hasDemo && (
            <button
              type="button"
              role="tab"
              aria-selected={view === "preview"}
              aria-controls={previewPaneId}
              id={previewTabId}
              tabIndex={view === "preview" ? 0 : -1}
              ref={(el) => {
                viewTabRefs.current[0] = el;
              }}
              onKeyDown={(e) => onViewTabKey(e, 0)}
              onClick={() => selectView("preview", 0)}
              className={tabClass(view === "preview")}
            >
              Preview
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={view === "code"}
            aria-controls={codePaneId}
            id={codeTabId}
            tabIndex={view === "code" ? 0 : -1}
            ref={(el) => {
              viewTabRefs.current[hasDemo ? 1 : 0] = el;
            }}
            onKeyDown={(e) => onViewTabKey(e, hasDemo ? 1 : 0)}
            onClick={() => selectView("code", hasDemo ? 1 : 0)}
            className={tabClass(view === "code")}
          >
            Code
          </button>
        </div>

        {/*
          The shape of the code, and the control that changes it, sit beside
          the tabs rather than in the surface's own header one row down. That
          header existed only to carry these two things for a multi-file
          example — the file name beside them was a duplicate of the tab
          already showing it — so hosting them here retires a whole bar.
        */}
        {view === "code" && truncatable && (
          <div className="ml-2 flex shrink-0 flex-nowrap items-center font-normal text-muted">
            <span className="whitespace-nowrap">{lineCount} lines</span>
            <button
              type="button"
              tabIndex={WEBKIT_TABBABLE}
              onClick={() => setExpanded((e) => !e)}
              className={ACTION_CLASS}
            >
              {expanded ? "Show less" : "Expand"}
            </button>
          </div>
        )}

        <div className="ml-auto flex shrink-0 flex-nowrap items-center">
          {view === "code" && (
            <button
              type="button"
              tabIndex={WEBKIT_TABBABLE}
              onClick={() => copy("file", file.source)}
              className={ACTION_CLASS}
            >
              {copyLabel("Copy file", "file")}
            </button>
          )}
          <button
            type="button"
            tabIndex={WEBKIT_TABBABLE}
            onClick={() => copy("agent", agentMarkdown)}
            className={ACTION_CLASS}
          >
            {copyLabel("Copy for agent", "agent")}
          </button>
          <a href={mdHref} tabIndex={WEBKIT_TABBABLE} className={ACTION_CLASS}>
            .md
          </a>
          <span aria-live="polite" className="sr-only">
            {copied === null
              ? null
              : copied.endsWith("-failed")
                ? "Copy failed"
                : "Copied"}
          </span>
        </div>
      </div>

      {view === "code" && hasFileTabs && (
        <div
          role="tablist"
          aria-label="Example files"
          className="flex flex-nowrap gap-1 overflow-x-auto px-1.5 py-2 font-mono text-[13px] md:px-2"
        >
          {files.map((f, i) => (
            <button
              key={f.path}
              type="button"
              role="tab"
              id={fileTabId(i)}
              aria-controls={codePaneId}
              ref={(el) => {
                fileTabRefs.current[i] = el;
              }}
              aria-selected={i === active}
              tabIndex={i === active ? 0 : -1}
              onKeyDown={(e) => onFileTabKey(e, i)}
              onClick={() => selectFile(i)}
              className={tabClass(i === active)}
            >
              {f.path}
            </button>
          ))}
        </div>
      )}

      {/*
        Both panes stay mounted and laid out at all times. The inactive one is
        faded out (opacity-0 + pointer-events-none) and made inert, rather than
        unmounted or `display: none`-d, for two reasons that are both real:
        unmounting would reset a demo grid the reader has already grouped,
        scrolled, or selected in; and `display: none` gives a virtualized grid
        a zero-height container to measure against, which is a live layout
        hazard in this codebase. Do not "simplify" this to a single
        conditionally-rendered pane.

        React 19.2's <Activity mode="hidden"> is not a substitute: it hides
        via `display: none` (the exact hazard above) and unmounts effects
        while hidden — the opposite of what keeps a grid's state alive here.

        The demo itself still only mounts once (see `demoMounted` above), so
        staying mounted doesn't mean running unseen from page load — it means
        never resetting once a reader has actually looked at it.
      */}
      <div
        data-example-pane
        ref={previewPaneRef}
        // docs-content.css reads the property on phones. It goes while the pane
        // is expanded, which sets its own height.
        data-compact-height={
          compactHeight != null && !grown ? compactHeight : undefined
        }
        className="relative overflow-hidden"
        // Fixed at `height` by default — toggling Preview/Code must never
        // shift the page. The one exception is a deliberate reader action:
        // expanding the Code pane past its fold grows this same container,
        // via `naturalHeight` (measured by CodeSurface below), only while
        // that pane is both active and expanded. Leaving Code, or switching
        // files, drops back to `height` (see `selectFile`/`selectView`).
        style={
          {
            height: grown ? naturalHeight : height,
            "--example-compact-height":
              compactHeight == null ? undefined : `${compactHeight}px`,
          } as CSSProperties
        }
      >
        {hasDemo && (
          <div
            id={previewPaneId}
            role="tabpanel"
            aria-labelledby={previewTabId}
            className={`docs-stage absolute inset-0 overflow-auto bg-page p-3 transition-opacity ${
              view === "preview"
                ? "opacity-100"
                : "pointer-events-none opacity-0"
            }`}
            aria-hidden={view !== "preview"}
            inert={view !== "preview" ? true : undefined}
          >
            {demoMounted && children}
          </div>
        )}
        <div
          id={codePaneId}
          role="tabpanel"
          aria-labelledby={codeTabId}
          className={`pretable-example-code absolute inset-0 overflow-auto bg-code-bg text-code-fg transition-opacity ${
            view === "code" ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          aria-hidden={view !== "code"}
          inert={view !== "code" ? true : undefined}
        >
          {/*
            Keyed by path: switching files is a fresh surface (its own copy
            state, its own overflow measurement), not a continuation of the
            previous file's.
          */}
          <CodeSurface
            key={file.path}
            filename={hasFileTabs ? undefined : file.path}
            raw={file.source}
            variant="example"
            height={height}
            expanded={expanded}
            onOverflowChange={handleOverflowChange}
          >
            <div dangerouslySetInnerHTML={{ __html: file.html }} />
          </CodeSurface>
        </div>
      </div>
    </figure>
  );
}
