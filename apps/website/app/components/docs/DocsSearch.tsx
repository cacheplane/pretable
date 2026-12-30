"use client";

import fuzzysort from "fuzzysort";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import {
  OPEN_DOCS_SEARCH_EVENT,
  openDocsSearch,
} from "../../../lib/docs/search-event";
import { cx } from "../ui/cx";
import { CloseIcon, SearchIcon } from "../ui/icons";
import { useModalDialog } from "../useModalDialog";

interface SearchEntry {
  slug: string;
  title: string;
  description: string;
  nav: string;
  headings: string[];
  body: string;
}

function rankResults(query: string, idx: SearchEntry[]): SearchEntry[] {
  if (!query) return idx.slice(0, 8);
  const q = query.toLowerCase();
  const fuzzy = fuzzysort.go(query, idx, {
    keys: ["title", "headings", "description", "body"],
    scoreFn: (a) =>
      Math.max(
        (a[0]?.score ?? -1000) * 4,
        (a[1]?.score ?? -1000) * 2,
        a[2]?.score ?? -1000,
        (a[3]?.score ?? -1000) * 0.5,
      ),
  });
  const out = fuzzy.map((r) => r.obj);
  // Stable boost: pages whose title starts with the literal query string
  // jump to the front, in their existing relative order.
  out.sort((a, b) => {
    const aPrefix = a.title.toLowerCase().startsWith(q) ? 0 : 1;
    const bPrefix = b.title.toLowerCase().startsWith(q) ? 0 : 1;
    return aPrefix - bPrefix;
  });
  return out.slice(0, 8);
}

const never = () => () => {};
const readShortcut = () =>
  /mac|iphone|ipad|ipod/i.test(navigator.platform) ? "⌘K" : "Ctrl K";
const unknownShortcut = () => null;

/**
 * The key hint for the reader's platform. The server cannot know it, so the
 * space is held and the hint appears on hydration.
 */
function ShortcutHint() {
  const shortcut = useSyncExternalStore(never, readShortcut, unknownShortcut);
  return (
    <kbd
      aria-hidden="true"
      className="ml-auto min-w-10 text-right font-sans text-caption"
    >
      {shortcut}
    </kbd>
  );
}

/** Opens the search dialog. The full form looks like the field it leads to. */
export function DocsSearchTrigger({ compact = false }: { compact?: boolean }) {
  return (
    <button
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      aria-label="Search docs"
      className={cx(
        "cursor-pointer text-caption text-muted transition-colors duration-150 hover:text-ink",
        compact
          ? "-mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-pill hover:bg-surface"
          : "flex h-11 w-full items-center gap-2 rounded-input border border-rule-strong bg-page px-3",
      )}
      onClick={(event) => {
        // Safari does not focus a clicked button. The dialog returns focus to
        // whatever had it.
        event.currentTarget.focus();
        openDocsSearch();
      }}
      type="button"
    >
      <SearchIcon size={compact ? 20 : 18} />
      {compact ? null : (
        <>
          Search docs
          <ShortcutHint />
        </>
      )}
    </button>
  );
}

/**
 * The search dialog. It opens on Cmd+K or Ctrl+K, and from any trigger through
 * lib/docs/search-event.ts. Focus stays in the field: arrow keys move the
 * selection and Enter opens it.
 */
export function DocsSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(0);
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const listId = `${id}-results`;
  const optionId = (i: number) => `${id}-option-${i}`;
  const close = useCallback(() => setOpen(false), []);
  useModalDialog({ open, onClose: close, dialogRef });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Through the event, so an open drawer hears it too.
        openDocsSearch();
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_DOCS_SEARCH_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_DOCS_SEARCH_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open || index) return;
    let current = true;
    fetch("/docs/search-index.json")
      .then((r) => r.json())
      .then(
        (entries: SearchEntry[]) => {
          if (!current) return;
          setIndex(entries);
          setFailed(false);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    return () => {
      current = false;
    };
  }, [open, index]);

  const query = q.trim();
  const results = useMemo(
    () => (open && index ? rankResults(query, index) : []),
    [open, index, query],
  );

  useEffect(() => {
    if (!open) return;
    dialogRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, selected, results]);

  if (!open) return null;

  const onInputKey = (event: ReactKeyboardEvent) => {
    if (event.nativeEvent.isComposing || results.length === 0) return;
    if (event.key === "ArrowDown") {
      setSelected((selected + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      setSelected((selected - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      // The link itself, so Next handles the navigation.
      document.getElementById(optionId(selected))?.click();
    } else {
      return;
    }
    event.preventDefault();
  };

  const status = failed
    ? "Search did not load. Close it and try again."
    : !index
      ? "Loading"
      : results.length === 0
        ? `No pages match "${query}".`
        : null;

  return createPortal(
    <div
      aria-label="Search docs"
      aria-modal="true"
      className="fixed inset-0 z-60 px-site-gutter pt-4 md:pt-[12vh]"
      ref={dialogRef}
      role="dialog"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-ink/40"
        onClick={close}
      />
      <div
        className="relative mx-auto flex max-h-[calc(100dvh-32px)] max-w-[640px] flex-col overflow-hidden rounded-docs-card border border-rule bg-page md:max-h-[70vh]"
        data-docs-search-panel=""
      >
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-rule pr-1.5 pl-5">
          <SearchIcon className="shrink-0 text-muted" />
          <input
            aria-activedescendant={
              results.length > 0 ? optionId(selected) : undefined
            }
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={results.length > 0}
            aria-label="Search docs"
            autoComplete="off"
            className="h-11 min-w-0 flex-1 rounded-input bg-transparent px-2 text-body text-ink placeholder:text-muted focus-visible:-outline-offset-2"
            data-autofocus=""
            enterKeyHint="go"
            onChange={(event) => {
              setQ(event.target.value);
              setSelected(0);
            }}
            onKeyDown={onInputKey}
            placeholder="Search docs"
            role="combobox"
            spellCheck={false}
            type="text"
            value={q}
          />
          <button
            aria-label="Close search"
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted hover:bg-surface hover:text-ink"
            onClick={close}
            type="button"
          >
            <CloseIcon />
          </button>
        </div>
        <p
          className={status ? "px-5 py-6 text-caption text-muted" : "sr-only"}
          role="status"
        >
          {status ?? `${results.length} pages`}
        </p>
        <div
          aria-label="Docs pages"
          className={
            status ? "hidden" : "min-h-0 overflow-y-auto overscroll-contain p-2"
          }
          id={listId}
          role="listbox"
        >
          {results.map((r, i) => (
            <Link
              aria-selected={i === selected}
              className={cx(
                "block rounded-menu px-3 py-2.5 text-ink no-underline",
                i === selected &&
                  "bg-accent-tint ring-1 ring-accent-tint-border ring-inset",
              )}
              href={r.slug}
              id={optionId(i)}
              key={r.slug}
              onClick={close}
              onMouseMove={() => setSelected(i)}
              role="option"
              tabIndex={-1}
            >
              <span className="flex items-baseline justify-between gap-4">
                <span className="text-ui font-semibold">{r.title}</span>
                <span className="shrink-0 text-caption text-muted">
                  {r.nav}
                </span>
              </span>
              <span className="block truncate text-caption text-muted">
                {r.description}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
