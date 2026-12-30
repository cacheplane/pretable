"use client";

import { PretableSurface, type PretableRejectedWrites } from "@pretable/react";
import { useMemo, useRef, useState } from "react";

import { Button, DemoStage, Panel } from "../ui";
import {
  FIRST_STEP,
  INVOICE_COLUMNS,
  type Invoice,
  invoicesAt,
  LAST_STEP,
  withDuplicateId,
} from "./agentRun";
import { useLaidOut, usePlayback } from "./usePlayback";
import { useStageHeight } from "./useStageHeight";

/** Tall enough for the five finished rows, so nothing is left to scroll to. */
const STAGE_HEIGHT = { base: 520, lg: 350 };

const rowId = (row: Invoice) => row.id;

/**
 * An agent working through invoices: it streams a note into each row, corrects
 * a cell, and on request sends a batch the grid has to refuse.
 */
export function AgentWritesDemo({
  intervalMs = 90,
}: {
  /** Milliseconds between words. */
  intervalMs?: number;
}) {
  const [bad, setBad] = useState(false);
  const [rejected, setRejected] = useState<PretableRejectedWrites | null>(null);
  const { ref, step, playing, finished, toggle } = usePlayback({
    first: FIRST_STEP,
    last: LAST_STEP,
    intervalMs,
    hold: bad,
  });

  const stageRef = useRef<HTMLDivElement>(null);
  const viewportHeight = useStageHeight(stageRef, STAGE_HEIGHT.base - 2);

  const laidOut = useLaidOut();

  const rows = useMemo(() => {
    const clean = invoicesAt(laidOut ? step : 0);
    return bad ? withDuplicateId(clean) : clean;
  }, [bad, laidOut, step]);

  const fault = rejected?.rows;

  return (
    <div ref={ref}>
      <Panel
        toolbar={
          <>
            <p
              className="w-full px-2 pt-2 pb-1 text-caption text-secondary md:px-1 md:py-0 md:w-auto md:min-w-0 md:flex-1"
              data-testid="agent-writes-status"
              role="status"
            >
              {fault ? (
                <>
                  <strong className="font-semibold text-danger">
                    Batch rejected:
                  </strong>{" "}
                  <code className="font-mono">{fault.code}</code>. The grid kept
                  the last good rows.
                </>
              ) : (
                "An agent matching invoices to purchase orders. Sample data."
              )}
            </p>
            <Button
              className="max-md:px-3.5"
              disabled={bad}
              onClick={toggle}
              size="lg"
              variant="outline"
            >
              {finished ? "Run again" : playing ? "Pause" : "Play"}
            </Button>
            <Button
              className="max-md:px-3.5"
              onClick={() => setBad((current) => !current)}
              size="lg"
              variant={bad ? "primary" : "outline"}
            >
              {bad ? "Fix the batch" : "Send a bad batch"}
            </Button>
          </>
        }
      >
        <DemoStage height={STAGE_HEIGHT}>
          <div className="h-full" ref={stageRef}>
            <PretableSurface
              ariaLabel="Invoices an agent is working on"
              columns={INVOICE_COLUMNS}
              getRowId={rowId}
              onRejectedWriteChange={setRejected}
              rows={rows}
              toolPanel={false}
              viewportHeight={viewportHeight}
            />
          </div>
        </DemoStage>
      </Panel>
    </div>
  );
}
