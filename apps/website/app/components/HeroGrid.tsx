"use client";

import {
  PretableSurface,
  useDisposeOnUnmount,
  type PastePayload,
  type PretableSurfaceGrid,
} from "@pretable/react";
import { createLocalRowModel } from "@pretable/core";
import { createBatcher } from "@pretable/stream-adapter";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PretableSelectionState } from "@pretable/core";

import { useControlState } from "./heroGrid/controlState";
import { LoadControls } from "./heroGrid/LoadControls";
import { makePositionColumns } from "./heroGrid/positionColumns";
import { withDerivedWeights } from "./heroGrid/positions-math";
import {
  summarizeSelection,
  type SelectionSummary,
} from "./heroGrid/selection";
import { isDeskRejected } from "./heroGrid/qty-edit";
import { planQtyPaste, type PasteSummary } from "./heroGrid/qty-paste";
import { PORTFOLIO_RECORDING } from "./heroGrid/recordings/portfolio";
import {
  createPortfolioReplay,
  settleRecording,
} from "./heroGrid/replay-engine";
import { PortfolioSummary } from "./heroGrid/PortfolioSummary";
import { startingPositions } from "./heroGrid/roster";
import type { PositionRow } from "./heroGrid/types";
import { prefersReducedMotion } from "./showcase/useStepLoop";
import { DemoStage, Panel } from "./ui/Panel";

type HeroSurfaceGrid = PretableSurfaceGrid<
  PositionRow,
  string,
  ReturnType<typeof makePositionColumns>
>;

/**
 * Fixed per breakpoint, so the stream never moves the page. The grid is told
 * its height in px, so it is measured off the stage after mount; until then it
 * renders at the md size and the stage clips it.
 */
const STAGE_HEIGHT = { base: 460, md: 520, lg: 560 };
const INITIAL_VIEWPORT_HEIGHT = 520;
/** How long the paste summary stays up before clearing itself. */
const PASTE_SUMMARY_MS = 5000;

export function HeroGrid() {
  const { ratePerSec, isPlaying, setIsOnScreen, setIsPaused } =
    useControlState();
  const [rows, setRows] = useState<PositionRow[]>([]);
  const replayRef = useRef<ReturnType<typeof createPortfolioReplay> | null>(
    null,
  );
  const gridRef = useRef<HeroSurfaceGrid | null>(null);
  /** Guards the reduced-motion seed against StrictMode's second effect run. */
  const seededRef = useRef(false);

  // Live rows ref — lets columns factory read current rows without being in its deps
  const rowsRef = useRef<PositionRow[]>([]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // Stable columns — created once so the grid instance is never recreated under streaming.
  // The getRows closure captures the ref *object* (not .current) so it always reads the
  // latest rows without being in the deps array. Block-disable (not -next-line) so the
  // directive survives Prettier reflowing the useMemo across lines.
  /* eslint-disable react-hooks/refs -- intentional: closure reads ref.current lazily (not during render) */
  const columns = useMemo(
    () => makePositionColumns({ getRows: () => rowsRef.current }),
    [],
  ); // empty deps — created once on purpose
  /* eslint-enable react-hooks/refs */
  const [rowModel] = useState(() =>
    createLocalRowModel({
      rows: [] as PositionRow[],
      columns,
      getRowId: (row: PositionRow) => row.id,
      // Largest positions first, and the ENGINE owns it.
      //
      // The hero used to rank a local copy of the rows and hand that array to
      // the grid. When it moved to the `model` prop the ranking stopped being
      // rendered — the book drew in arrival order and never re-ranked, so the
      // weights ran 16.4, 9.7, 8.2, 5, 4.3, 7 down the page — while the local
      // sort kept running, feeding nothing but a selection summary it then made
      // wrong. One order, owned by one thing, is the point.
      //
      // Every tick recomputes every weight (NAV moves), so the book re-ranks
      // live and a position that overtakes its neighbour visibly swaps with it.
      // That motion is intended: it is a portfolio blotter. A header click
      // replaces this sort, exactly as it replaces any other.
      query: {
        filters: [],
        sort: [{ columnId: "weight", direction: "desc" }],
        rowGroups: [],
      },
    }),
  );

  // Selection / copy state (filtering is uncontrolled — the built-in header
  // funnel menus own it)
  const [selection, setSelection] = useState<SelectionSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [pasteSummary, setPasteSummary] = useState<PasteSummary | null>(null);
  const pasteSummaryTimerRef = useRef<number | null>(null);
  const editedQtyByIdRef = useRef<Map<string, number>>(new Map());

  const panelRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [viewportHeight, setViewportHeight] = useState(INITIAL_VIEWPORT_HEIGHT);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Stop ticking once the reader has scrolled well past.
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsOnScreen(entry.isIntersecting),
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [setIsOnScreen]);

  useEffect(() => {
    const reduce = prefersReducedMotion();
    if (reduce) {
      // Reduced motion opens paused on the finished book, notes and all. The
      // replay below still starts, so the pause button can resume it: the rows
      // it adds are already here. One-time seed: it can't be a lazy
      // useState initializer because the media query is client-only and would
      // hydration-mismatch the server's empty render.
      const settled = withDerivedWeights(
        settleRecording(PORTFOLIO_RECORDING, startingPositions()),
      );
      rowsRef.current = settled;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot snapshot, runs once then returns
      setRows(settled);
      // Seed once. StrictMode runs this effect twice against a model that now
      // survives the rehearsal, and a second `add` of the same book throws
      // "Row ID NVDA already exists". `setRows` would be the idempotent call
      // but it settles through the model's rebuild rather than committing here,
      // which leaves the snapshot empty for this frame — and a settled snapshot
      // that paints nothing is the whole failure this branch exists to avoid.
      // (The streaming path below is safe only by accident: its `added` diff
      // comes out empty on the second run.)
      if (!seededRef.current) {
        seededRef.current = true;
        rowModel.applyTransaction({ add: settled });
      }
      setIsPaused(true);
    }

    const batcher = createBatcher(rowModel);

    const replay = createPortfolioReplay({
      recording: PORTFOLIO_RECORDING,
      ratePerSec,
      isPlaying: isPlaying && !reduce,
      onTransaction: (tx) => {
        const previous = rowsRef.current;
        let next = previous;
        // The settled snapshot holds these already, and a repeated id throws.
        const known = new Set(previous.map((row) => row.id));
        const added = tx.add?.filter((row) => !known.has(row.id)) ?? [];
        if (added.length > 0) {
          next = withDerivedWeights([...next, ...added]);
        }
        if (tx.update) {
          const byId = new Map<string, Partial<PositionRow>>();
          for (const p of tx.update) {
            const id = (p as { id?: string }).id;
            if (typeof id !== "string") continue;
            byId.set(id, { ...byId.get(id), ...p });
          }
          next = next.map((row) => {
            const patch = byId.get(row.id);
            if (!patch) return row;
            const merged: PositionRow = { ...row, ...patch };
            // Compute flash direction + bump tickSeq when price changes.
            if (typeof patch.last === "number" && patch.last !== row.last) {
              merged.lastDir = patch.last > row.last ? "up" : "down";
              merged.tickSeq = (row.tickSeq ?? 0) + 1;
            }
            // Apply edited qty override so user changes survive streaming ticks
            const editedQty = editedQtyByIdRef.current.get(row.id);
            if (editedQty !== undefined) {
              merged.qty = editedQty;
              merged.mktValue = Math.round(editedQty * merged.last);
            }
            return merged;
          });
          next = withDerivedWeights(next);
        }
        if (next === previous) return;
        rowsRef.current = next;
        setRows(next);
        const updated = next
          .filter((row) => known.has(row.id))
          .map((row) => ({ id: row.id, changes: row }));
        if (added.length > 0) {
          // Element-stream rows may all parse before the next animation frame.
          // Keep each addition and the resulting portfolio-weight updates in
          // one valid row-model transaction instead of allowing a later add to
          // turn a still-buffered row into both an add and an update.
          batcher.flush();
          rowModel.applyTransaction({
            // From `next`, so the new rows carry their derived weights.
            add: next.filter((row) => !known.has(row.id)),
            update: updated,
          });
        } else {
          batcher.update(updated);
        }
      },
    });
    replayRef.current = replay;
    return () => {
      replay.dispose();
      batcher.dispose();
      replayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once; rate/playing go through separate effects
  }, []);

  useEffect(() => {
    replayRef.current?.setRate(ratePerSec);
  }, [ratePerSec]);
  useEffect(() => {
    replayRef.current?.setPlaying(isPlaying);
  }, [isPlaying]);

  // Dispose on a REAL unmount, not on StrictMode's rehearsal. `useState` hands
  // the same model back to the remount, so a plain `() => rowModel.dispose()`
  // cleanup destroys one the component is about to keep using — which is how
  // the hero rendered nothing in `next dev` from #321 to #383.
  useDisposeOnUnmount(rowModel);

  const handleBeforeRowChange = useCallback(
    async (
      changes: readonly {
        readonly rowId: string;
        readonly columnId: string;
        readonly changes: Partial<PositionRow>;
      }[],
    ) => {
      const acceptedQty: Array<readonly [rowId: string, qty: number]> = [];
      for (const change of changes) {
        if (change.columnId !== "qty") continue;
        const qty = change.changes.qty;
        if (qty === undefined) continue;
        await new Promise<void>((r) => setTimeout(r, 700)); // simulated order submission (status = saving)
        if (isDeskRejected(change.rowId, qty)) {
          throw new Error("Rejected by trading desk");
        }
        acceptedQty.push([change.rowId, qty]);
      }
      // The surface applies the accepted batch as one row-model transaction.
      // Keep the streaming override map just as atomic: a later rejection must
      // not leave earlier rows from the same paste partially accepted.
      for (const [rowId, qty] of acceptedQty) {
        editedQtyByIdRef.current.set(rowId, qty);
      }
      const next = withDerivedWeights(
        rowsRef.current.map((row) => {
          const change = changes.find((entry) => entry.rowId === row.id);
          return change === undefined ? row : { ...row, ...change.changes };
        }),
      );
      rowsRef.current = next;
      setRows(next);
    },
    [],
  );

  // onPaste reports one completed clipboard batch. `beforeRowChange` owns the
  // accepted row patches; this callback uses the complete payload (including
  // rejected cells) only for the transient sidebar summary.
  const handlePaste = useCallback((payload: PastePayload<PositionRow>) => {
    const { summary } = planQtyPaste(payload);
    // Transient, like the "Copied ✓" flash — but held longer, since the line
    // carries counts worth reading. A second paste restarts the clock.
    setPasteSummary(summary);
    if (pasteSummaryTimerRef.current !== null) {
      window.clearTimeout(pasteSummaryTimerRef.current);
    }
    pasteSummaryTimerRef.current = window.setTimeout(() => {
      pasteSummaryTimerRef.current = null;
      setPasteSummary(null);
    }, PASTE_SUMMARY_MS);
  }, []);

  useEffect(
    () => () => {
      if (pasteSummaryTimerRef.current !== null) {
        window.clearTimeout(pasteSummaryTimerRef.current);
      }
    },
    [],
  );

  // onSelectionChange → summarize into row/col counts.
  //
  // Both orders come off the engine, never off this component's `columns` or
  // its rows: a range is a pair of boundary ids with everything between them
  // implied, so it resolves only against the model the grid is DRAWING, and the
  // two diverge the moment the grid draws something the props do not carry or
  // stops drawing something they do. The synthetic row-select column is drawn
  // and is in no prop; grouping adds the derived group column and removes the
  // grouped one; a header funnel filters rows out of the drawn set entirely.
  //
  // `columnLayout` is that drawn column list, and `range(0, visibleRowCount)`
  // the drawn row list — group headers included, because they are inside the
  // rectangle ⌘C copies and the label speaks for that rectangle.
  const handleSelectionChange = useCallback((next: PretableSelectionState) => {
    const grid = gridRef.current;
    if (grid === null) return;
    const { snapshot } = grid.rowModel.getState();
    setSelection(
      summarizeSelection(
        next,
        grid.getState().columnLayout.map((column) => column.id),
        snapshot
          .range(0, snapshot.visibleRowCount)
          .map((row) => (row.kind === "data" ? row.rowId : row.groupId)),
      ),
    );
  }, []);

  // Copy feedback — transient "Copied ✓" toast when ⌘/Ctrl+C fires with a selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ignore ⌘C while typing in an input (e.g. the filter menu's value
      // fields) — that copies text, not grid cells, so it shouldn't flash the
      // grid copy toast.
      const inInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement;
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key === "c" || e.key === "C") &&
        selection &&
        !inInput
      ) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selection]);

  return (
    <div data-testid="hero-bezel" ref={panelRef}>
      <Panel toolbar={<LoadControls />}>
        <DemoStage height={STAGE_HEIGHT}>
          <div className="h-full" ref={stageRef}>
            <PretableSurface
              ariaLabel="Live portfolio positions"
              beforeRowChange={handleBeforeRowChange}
              columns={columns}
              copyWithHeaders
              // Enabled but empty on arrival. First paint stays the flat
              // streaming book, and the panel's own "Drag a column here to
              // group by it" invites the gesture. The strip consumes from
              // `viewportHeight` rather than adding to it.
              groupPanel={{ enabled: true }}
              groupColumn={{ header: "Group" }}
              model={rowModel}
              onGridReady={(grid) => {
                gridRef.current = grid;
              }}
              onPaste={handlePaste}
              onSelectionChange={handleSelectionChange}
              rowSelectionColumn={{ enabled: true, headerCheckbox: true }}
              toolPanel={false}
              viewportHeight={viewportHeight}
            />
          </div>
        </DemoStage>
        <PortfolioSummary
          copied={copied}
          paste={pasteSummary}
          rows={rows}
          selection={selection}
        />
        <p
          className="mx-4 border-t border-rule pt-3 pb-2 text-caption text-pretty text-muted"
          data-testid="hero-legend"
        >
          {/* Mouse and keyboard moves, which a phone has no use for. */}
          <span className="max-md:hidden">
            Double-click a quantity to edit it. Drag to select, then ⌘C to copy
            or ⌘V to paste into Qty. Use a funnel to filter, or drag a header up
            to group.
          </span>{" "}
          The market data is synthetic and illustrative, not investment advice.
        </p>
      </Panel>
    </div>
  );
}
