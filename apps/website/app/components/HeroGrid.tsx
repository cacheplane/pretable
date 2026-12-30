"use client";

import {
  PretableSurface,
  useDisposeOnUnmount,
  type PastePayload,
  type PretableSurfaceGrid,
} from "@pretable/react";
import { createLocalRowModel } from "@pretable/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PretableSelectionState } from "@pretable/core";

import { useControlState } from "./heroGrid/controlState";
import { LoadControls } from "./heroGrid/LoadControls";
import {
  makePhoneColumns,
  makePositionColumns,
  makeTabletColumns,
} from "./heroGrid/positionColumns";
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
import { useLaidOut } from "./landing/usePlayback";
import { useStageHeight } from "./landing/useStageHeight";
import { GridPlaceholder } from "./showcase/GridPlaceholder";
import { useMediaQuery, usePhone } from "./showcase/usePhone";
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

/** How long "Copied" stays up. */
const COPIED_MS = 1500;

/** The columns the page has room for. Only `wide` has them all. */
type HeroLayout = "phone" | "tablet" | "laptop" | "wide";

const COMPACT_COLUMNS = {
  phone: makePhoneColumns,
  tablet: () => makeTabletColumns({ roomy: false }),
  laptop: () => makeTabletColumns({ roomy: true }),
};

/** `null` while hydrating. The whole book fits from 1200px, scrollbar and all. */
function useHeroLayout(): HeroLayout | null {
  const phone = usePhone();
  const tablet = useMediaQuery("(max-width: 1023px)");
  const laptop = useMediaQuery("(max-width: 1199px)");
  if (phone === null) return null;
  return phone ? "phone" : tablet ? "tablet" : laptop ? "laptop" : "wide";
}

/**
 * The live portfolio. Narrower pages get fewer columns, so the agent's note is
 * always in view. The server cannot know the width, so it sends the wide grid,
 * and below 1200px CSS shows an outline in its place until the right one mounts.
 */
export function HeroGrid() {
  const layout = useHeroLayout();
  return <HeroBook key={layout ?? "wide"} layout={layout} />;
}

function HeroBook({ layout }: { layout: HeroLayout | null }) {
  const compact = layout !== null && layout !== "wide" ? layout : null;
  const { tier, isPlaying, setIsOnScreen, setIsPaused } = useControlState();
  const [rows, setRows] = useState<PositionRow[]>(() => {
    const book = startingPositions();
    // The wide grid's model ranks live. The others have no weight column to
    // rank by, so they keep the opening order, largest first.
    return compact ? book.sort((a, b) => b.weight - a.weight) : book;
  });
  const replayRef = useRef<ReturnType<typeof createPortfolioReplay> | null>(
    null,
  );
  const gridRef = useRef<HeroSurfaceGrid | null>(null);

  // Live rows ref — lets columns factory read current rows without being in its deps
  const rowsRef = useRef<PositionRow[]>(rows);

  // Created once, so the grid instance is never recreated under streaming.
  // getRows reads the ref when a cell is validated, never during render.
  // eslint-disable-next-line react-hooks/refs -- see above
  const [columns] = useState(() =>
    makePositionColumns({ getRows: () => rowsRef.current }),
  );
  const [compactColumns] = useState(() =>
    compact ? COMPACT_COLUMNS[compact]() : null,
  );
  const [rowModel] = useState(() =>
    createLocalRowModel({
      rows,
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
  const copiedTimerRef = useRef<number | undefined>(undefined);
  const [pasteSummary, setPasteSummary] = useState<PasteSummary | null>(null);
  const pasteSummaryTimerRef = useRef<number | null>(null);
  const editedQtyByIdRef = useRef<Map<string, number>>(new Map());

  const panelRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const laidOut = useLaidOut();
  const viewportHeight = useStageHeight(stageRef, INITIAL_VIEWPORT_HEIGHT);

  // Stop ticking while the hero is off screen.
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      // Entries queue in time order, so the last one is where things stand.
      (entries) => setIsOnScreen(entries.at(-1)?.isIntersecting ?? false),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [setIsOnScreen]);

  useEffect(() => {
    /** Draws a new book and hands the rows that changed to the model. */
    const commit = (next: PositionRow[]) => {
      const previous = rowsRef.current;
      const update = next
        .filter((row, index) => row !== previous[index])
        .map((row) => ({ id: row.id, changes: row }));
      if (update.length === 0) return;
      rowsRef.current = next;
      setRows(next);
      // The other grids take `rows` and have no use for the model.
      if (!compact) rowModel.applyTransaction({ update });
    };

    let settleFrame = 0;
    if (prefersReducedMotion()) {
      // Opens paused on the finished book, notes and all. The pause button can
      // still start the replay. Client only, so it cannot be initial state.
      const settle = () =>
        commit(
          withDerivedWeights(
            settleRecording(PORTFOLIO_RECORDING, rowsRef.current),
          ),
        );
      if (compact) {
        // Two frames on, once the grid knows its width. See useLaidOut.
        settleFrame = requestAnimationFrame(() => {
          settleFrame = requestAnimationFrame(settle);
        });
      } else settle();
      setIsPaused(true);
    }

    const replay = createPortfolioReplay({
      recording: PORTFOLIO_RECORDING,
      tier,
      onUpdate: (patches) => {
        const byId = new Map<string, Partial<PositionRow>>();
        for (const patch of patches) {
          byId.set(patch.id, { ...byId.get(patch.id), ...patch });
        }
        commit(
          withDerivedWeights(
            rowsRef.current.map((row) => {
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
            }),
          ),
        );
      },
    });
    replayRef.current = replay;
    return () => {
      cancelAnimationFrame(settleFrame);
      replay.dispose();
      replayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once; tier and playing go through the effects below
  }, []);

  useEffect(() => {
    replayRef.current?.setTier(tier);
  }, [tier]);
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
      window.clearTimeout(copiedTimerRef.current);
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
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = window.setTimeout(
          () => setCopied(false),
          COPIED_MS,
        );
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
            {compactColumns ? (
              <div className="relative h-full">
                {/* Rows open at an estimated height and settle within a frame
                    or two, so the outline stays up until they have. */}
                <div className={laidOut ? "" : "invisible"}>
                  <PretableSurface
                    ariaLabel="Live portfolio positions"
                    columns={compactColumns}
                    getRowId={(row) => row.id}
                    rows={rows}
                    toolPanel={false}
                    viewportHeight={viewportHeight}
                  />
                </div>
                {laidOut ? null : (
                  <div className="absolute inset-0">
                    <GridPlaceholder rows={9} />
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className={layout === null ? "max-[1200px]:hidden" : ""}>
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
                {layout === null ? (
                  <div className="h-full min-[1200px]:hidden">
                    <GridPlaceholder rows={9} />
                  </div>
                ) : null}
              </>
            )}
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
          {/* Each reader gets the moves their screen and pointer allow. */}
          <span className="max-[1200px]:hidden pointer-coarse:hidden">
            Double-click a quantity to edit it. Drag to select, then ⌘C to copy
            or ⌘V to paste into Qty. Use a funnel to filter, or drag a header up
            to group.
          </span>
          <span className="hidden min-[1200px]:pointer-coarse:inline">
            Tap a header to sort, its funnel to filter or its menu to group.
          </span>
          <span className="min-[1200px]:hidden">
            Notes arrive as the agent writes them. Press Day P&amp;L to sort.
          </span>{" "}
          The market data is synthetic and illustrative, not investment advice.
        </p>
      </Panel>
    </div>
  );
}
