"use client";

import { createLocalRowModel } from "@pretable/core";
import {
  PretableSurface,
  type PretableSelectionFor,
  useDisposeOnUnmount,
} from "@pretable/react";
import { createBatcher } from "@pretable/stream-adapter";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, DemoStage, Panel } from "../ui";
import {
  batchedSink,
  createFeed,
  EVENT_MS,
  type Feed,
  type Finding,
  FINDING_COLUMNS,
  finishedRows,
  openingRows,
} from "./streamFeed";
import { useOnScreen, useReducedMotion } from "./usePlayback";

const STAGE_HEIGHT = 400;
/** How often the sentence above the grid catches up with the counters. */
const COUNTER_MS = 250;

interface Counts {
  /** Calls into the batcher. */
  events: number;
  /** Transactions that reached the row model. */
  updates: number;
}

const NO_COUNTS: Counts = { events: 0, updates: 0 };

type Selection = PretableSelectionFor<typeof FINDING_COLUMNS>;

/** One cell is selected from the start, so a still visitor sees it hold. */
const FIRST_SELECTION: Selection = {
  anchor: { rowId: "finding-2", columnId: "source" },
  ranges: [
    {
      startRowId: "finding-2",
      endRowId: "finding-2",
      startColumnId: "source",
      endColumnId: "source",
    },
  ],
};

/** One run. Its row model lives and dies with it, so a replay is a remount. */
function StreamingRun({
  still,
  onScreen,
  running,
  onCounts,
  onFinished,
}: {
  still: boolean;
  onScreen: boolean;
  running: boolean;
  onCounts: (counts: Counts) => void;
  onFinished: () => void;
}) {
  const [selection, setSelection] = useState<Selection>(FIRST_SELECTION);
  const rowModel = useMemo(
    () =>
      createLocalRowModel({
        rows: openingRows(),
        columns: FINDING_COLUMNS,
        getRowId: (row) => row.id,
      }),
    [],
  );
  useDisposeOnUnmount(rowModel);

  const feed = useRef<Feed>(undefined);
  const counts = useRef(NO_COUNTS);

  // Filled in once on screen, for the reason given in usePlayback.
  useEffect(() => {
    if (!still || !onScreen) return;
    const finished = finishedRows();
    const known = new Set(openingRows().map(({ id }) => id));
    rowModel.applyTransaction({
      update: finished
        .filter(({ id }) => known.has(id))
        .map(({ id, ...changes }) => ({ id, changes })),
      add: finished.filter(({ id }) => !known.has(id)),
    });
    return () => {
      rowModel.setRows(openingRows());
    };
  }, [still, onScreen, rowModel]);

  useEffect(() => {
    if (!running) return;
    const current = (feed.current ??= createFeed());
    const tally = (events: number, updates: number) => {
      counts.current = {
        events: counts.current.events + events,
        updates: counts.current.updates + updates,
      };
    };
    const batcher = createBatcher<Finding, string>({
      applyTransaction(transaction) {
        tally(0, 1);
        return rowModel.applyTransaction(transaction);
      },
    });
    const sink = batchedSink(batcher);
    const source = setInterval(() => {
      const more = current.next({
        add: sink.add,
        update: (patches) => {
          tally(patches.length, 0);
          sink.update(patches);
        },
      });
      if (more) return;
      batcher.flush();
      onFinished();
    }, EVENT_MS);
    const counter = setInterval(() => onCounts(counts.current), COUNTER_MS);
    return () => {
      clearInterval(source);
      clearInterval(counter);
      batcher.flush();
      batcher.dispose();
      onCounts(counts.current);
    };
  }, [running, rowModel, onCounts, onFinished]);

  return (
    <PretableSurface
      ariaLabel="Findings from three agents"
      model={rowModel}
      onSelectionChange={setSelection}
      state={{ selection }}
      toolPanel={false}
      viewportHeight={STAGE_HEIGHT - 2}
    />
  );
}

/** Three agents writing into one grid through `createBatcher`. */
export function StreamingDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const onScreen = useOnScreen(ref);
  const [run, setRun] = useState(0);
  // Null until the visitor chooses. Until then, motion preference decides.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [finished, setFinished] = useState(false);
  const [{ events, updates }, setCounts] = useState(NO_COUNTS);
  const onFinished = useCallback(() => setFinished(true), []);

  const still = choice === null && reduced;
  const done = finished || still;
  const playing = !done && (choice ?? true);

  const toggle = () => {
    if (done) {
      setRun((current) => current + 1);
      setCounts(NO_COUNTS);
      setFinished(false);
    }
    setChoice(done || !playing);
  };

  return (
    <div ref={ref}>
      <Panel
        toolbar={
          <>
            <p
              className="w-full px-2 pt-2 pb-1 text-caption text-secondary md:px-1 md:py-0 tabular-nums md:mr-auto md:w-auto"
              data-testid="stream-counts"
            >
              {events > 0
                ? `${events.toLocaleString("en-US")} events so far, applied in ${updates.toLocaleString("en-US")} grid updates.`
                : "Three agents writing into one grid. Sample data."}
            </p>
            <Button onClick={toggle} size="lg" variant="outline">
              {done ? "Stream again" : playing ? "Pause" : "Play"}
            </Button>
          </>
        }
      >
        <DemoStage height={{ base: STAGE_HEIGHT }}>
          <StreamingRun
            key={`${run}-${still}`}
            onCounts={setCounts}
            onFinished={onFinished}
            onScreen={onScreen}
            running={playing && onScreen}
            still={still}
          />
        </DemoStage>
      </Panel>
    </div>
  );
}
