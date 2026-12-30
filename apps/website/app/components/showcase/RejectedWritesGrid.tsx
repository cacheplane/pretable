"use client";

import { PretableSurface, type PretableRejectedWrites } from "@pretable/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import { DemoStage } from "../ui/Panel";
import {
  cleanPage,
  corruptPage,
  makePositionColumns,
  type Position,
} from "./rejectedWritesData";
import { GridPlaceholder } from "./GridPlaceholder";
import { PlaybackButton } from "./PlaybackButton";
import {
  MOUNT_AHEAD,
  SHOWCASE_GRID_HEIGHT,
  SHOWCASE_STAGE_HEIGHT,
  STAGE_FOOTER,
} from "./stage";
import { useInView } from "./useInView";
import { prefersReducedMotion } from "./useStepLoop";

/** The fault itself. The rest of the message is advice for a console. */
const firstSentence = (message: string) =>
  message.replace(/^\[pretable\] /, "").replace(/\. .*$/s, ".");

/** Holds two wrapped lines on a phone, so the live controls fit in its place. */
const CONTROLS = cx(STAGE_FOOTER, "max-md:min-h-23");
/** Under the controls, and never over the rows. Room for the longest message. */
const MESSAGE =
  "mt-1 min-h-16 text-caption text-pretty text-muted max-[374px]:min-h-21 md:min-h-11";

export function RejectedWritesGrid(props: {
  tickMs?: number;
  healMs?: number;
}) {
  const [mountRef, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  return (
    <div className="min-w-0" ref={mountRef}>
      {inView ? (
        <RejectedWritesGridLive
          tickMs={props.tickMs ?? 1500}
          healMs={props.healMs ?? 6000}
        />
      ) : (
        <>
          <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
            <GridPlaceholder />
          </DemoStage>
          <div aria-hidden className={CONTROLS} />
          <div aria-hidden className={MESSAGE} />
        </>
      )}
    </div>
  );
}

/**
 * One atomic stream snapshot. `sentTick` is the last page the server sent;
 * `landedTick` is the tick of the last page the grid ACCEPTED — they differ
 * only across the diverged window, when `sentTick` names a page the model
 * refused. Holding both beside `rows` in one state object keeps every
 * transition (tick, corrupt, refetch) a single atomic commit; the
 * rejected-writes record, not this bookkeeping, decides which branch renders.
 */
interface StreamState {
  readonly sentTick: number;
  readonly landedTick: number;
  readonly rows: readonly Position[];
}

function RejectedWritesGridLive({
  tickMs,
  healMs,
}: {
  tickMs: number;
  healMs: number;
}) {
  const columns = useMemo(() => makePositionColumns(), []);
  const [stream, setStream] = useState<StreamState>(() => ({
    sentTick: 1,
    landedTick: 1,
    rows: cleanPage(1),
  }));
  const [rejected, setRejected] = useState<PretableRejectedWrites | null>(null);
  // Reduced motion opens paused. Every control still works from there.
  const [paused, setPaused] = useState(prefersReducedMotion);
  const corruptArmed = useRef(false);
  const corruptVariant = useRef(0);

  const diverged = rejected?.rows != null;

  /* One page. The arm flag is consumed OUTSIDE the state updater so the updater
   * stays pure (StrictMode may invoke it twice). */
  const sendPage = useCallback(() => {
    const sendCorrupt = corruptArmed.current;
    corruptArmed.current = false;
    const variant = corruptVariant.current;
    if (sendCorrupt) corruptVariant.current += 1;
    setStream((current) => {
      const next = current.sentTick + 1;
      return sendCorrupt
        ? {
            sentTick: next,
            landedTick: current.landedTick,
            rows: corruptPage(next, variant),
          }
        : { sentTick: next, landedTick: next, rows: cleanPage(next) };
    });
  }, []);

  /* The stream: one page per tick, stopped while diverged or paused. */
  useEffect(() => {
    if (diverged || paused) return;
    const interval = setInterval(sendPage, tickMs);
    return () => clearInterval(interval);
  }, [diverged, paused, sendPage, tickMs]);

  const refetch = useCallback(() => {
    setStream((current) => {
      const next = current.sentTick + 1;
      return { sentTick: next, landedTick: next, rows: cleanPage(next) };
    });
  }, []);

  /* Auto-heal: a diverged section resets itself for the next visitor. */
  useEffect(() => {
    if (!diverged) return;
    const timer = setTimeout(refetch, healMs);
    return () => clearTimeout(timer);
  }, [diverged, healMs, refetch]);

  const corrupt = () => {
    corruptArmed.current = true;
    if (paused) sendPage(); // No tick is coming to carry it.
  };

  const gridTick = diverged ? stream.landedTick : stream.sentTick;

  return (
    <>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        <PretableSurface
          ariaLabel="Streaming portfolio positions"
          columns={columns}
          getRowId={(row) => row.id}
          rows={stream.rows}
          toolPanel={false}
          viewportHeight={SHOWCASE_GRID_HEIGHT}
          onRejectedWriteChange={setRejected}
        />
      </DemoStage>
      <div className={CONTROLS}>
        <div className="flex min-w-0 items-center">
          {/* Pulled out by its own padding, so the glyph meets the stage edge. */}
          <PlaybackButton
            className="-ml-3.5"
            onToggle={() => setPaused((was) => !was)}
            paused={paused}
            subject="positions"
          />
          <p
            className="text-caption text-muted tabular-nums"
            data-testid="rw-status"
          >
            Server sent tick{" "}
            <strong
              className="font-semibold text-ink"
              data-testid="rw-sent-tick"
            >
              {stream.sentTick}
            </strong>
            , grid shows tick{" "}
            <strong
              className={cx(
                "font-semibold",
                diverged ? "text-warn" : "text-ink",
              )}
              data-testid="rw-grid-tick"
            >
              {gridTick}
            </strong>
          </p>
        </div>
        {/* One button, two jobs, so a rejection moves nothing. */}
        <Button
          data-testid={diverged ? "rw-refetch" : "rw-corrupt"}
          onClick={diverged ? refetch : corrupt}
          variant={diverged ? "primary" : "outline"}
        >
          {diverged ? "Refetch positions" : "Corrupt the next page"}
        </Button>
      </div>
      <div className={MESSAGE} role="status">
        {rejected?.rows ? (
          <p className="text-secondary" data-testid="rw-banner">
            <strong className="font-semibold text-danger">Page refused:</strong>{" "}
            <code className="font-mono">{rejected.rows.code}</code>.{" "}
            {firstSentence(rejected.rows.message)} The grid kept tick {gridTick}
            .
          </p>
        ) : (
          <p>Corrupting a page gives two of its rows the same id.</p>
        )}
      </div>
    </>
  );
}
