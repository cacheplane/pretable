"use client";

import { PretableSurface, type PretableRejectedWrites } from "@pretable/react";
import { useMemo, useState } from "react";

import { Button, DemoStage, Panel } from "../ui";
import {
  INVOICE_COLUMNS,
  type Invoice,
  invoicesAt,
  LAST_STEP,
  withDuplicateId,
} from "./agentRun";
import { usePlayback } from "./usePlayback";

const STAGE_HEIGHT = 384;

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
    last: LAST_STEP,
    intervalMs,
    hold: bad,
  });

  const rows = useMemo(() => {
    const clean = invoicesAt(step);
    return bad ? withDuplicateId(clean) : clean;
  }, [bad, step]);

  const fault = rejected?.rows;

  return (
    <div ref={ref}>
      <Panel
        toolbar={
          <>
            <p
              className="w-full px-1 text-caption text-secondary md:mr-auto md:w-auto"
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
            <Button disabled={bad} onClick={toggle} size="lg" variant="outline">
              {finished ? "Run again" : playing ? "Pause" : "Play"}
            </Button>
            <Button
              onClick={() => setBad((current) => !current)}
              size="lg"
              variant={bad ? "primary" : "outline"}
            >
              {bad ? "Send corrected batch" : "Send a bad batch"}
            </Button>
          </>
        }
      >
        <DemoStage height={{ base: STAGE_HEIGHT }}>
          <PretableSurface
            ariaLabel="Invoices an agent is working on"
            columns={INVOICE_COLUMNS}
            getRowId={rowId}
            onRejectedWriteChange={setRejected}
            rows={rows}
            toolPanel={false}
            viewportHeight={STAGE_HEIGHT - 2}
          />
        </DemoStage>
      </Panel>
    </div>
  );
}
