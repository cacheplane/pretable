import { createColumnHelper } from "@pretable/core";
import type { TransactionBatcher } from "@pretable/stream-adapter";

/** One agent's finding. The text and both numbers change as it writes. */
export interface Finding {
  id: string;
  source: string;
  finding: string;
  tokens: number;
  seconds: number;
}

const column = createColumnHelper<Finding>();

export const FINDING_COLUMNS = [
  column.accessor("source", { type: "text", header: "Source", widthPx: 128 }),
  column.accessor("finding", {
    type: "text",
    header: "Finding",
    flex: 1,
    minWidthPx: 212,
    wrap: true,
  }),
  column.accessor("tokens", { type: "number", header: "Tokens", widthPx: 92 }),
  column.accessor("seconds", {
    type: "number",
    header: "Seconds",
    widthPx: 100,
    numberFormat: { minimumFractionDigits: 1, maximumFractionDigits: 1 },
  }),
] as const;

const SCRIPT = [
  [
    "Deploy log",
    "Release 482 went out at 09:14. Error rates on the checkout service rose two minutes later and have stayed high since.",
  ],
  [
    "Checkout traces",
    "Slow requests all wait on the same call to the pricing service. Requests that hit the cache finish in the usual time.",
  ],
  [
    "Support inbox",
    "Eleven customers report that the discount field spins and then clears. All eleven are on the new checkout.",
  ],
  [
    "Pricing metrics",
    "Connections to the pricing database are at their limit. Release 482 raised the number of workers from 8 to 20 and left the limit alone.",
  ],
  [
    "Runbook",
    "Page 12 covers this. Lower the worker count first, then raise the connection limit during a quiet hour.",
  ],
  [
    "Summary",
    "Roll the worker count back to 8. That should clear the queue, and the limit can wait for tonight.",
  ],
] as const;

/** How many agents write at once. */
const LANES = 3;
/** Milliseconds between events from one agent. */
export const EVENT_MS = 10;
/** One event in this many carries text. The others only move the clock. */
const TEXT_EVERY = 8;

const rowId = (index: number) => `finding-${index + 1}`;

function newRow(index: number): Finding {
  return {
    id: rowId(index),
    source: SCRIPT[index]![0],
    finding: "",
    tokens: 0,
    seconds: 0,
  };
}

export const openingRows = (): Finding[] =>
  SCRIPT.slice(0, LANES).map((_, index) => newRow(index));

/** The rows once every agent has finished. */
export const finishedRows = (): Finding[] =>
  SCRIPT.map(([, text], index) => ({
    ...newRow(index),
    finding: text,
    tokens: tokensIn(text).length,
    seconds: secondsAfter(tokensIn(text).length * TEXT_EVERY),
  }));

/** Pieces of about four characters, the size a model tends to send. */
function tokensIn(text: string): readonly string[] {
  return text.match(/.{1,4}/gs) ?? [];
}

const secondsAfter = (events: number) =>
  Math.round((events * EVENT_MS) / 100) / 10;

export interface FeedSink {
  add: (rows: readonly Finding[]) => void;
  update: (
    patches: readonly { id: string; changes: Partial<Finding> }[],
  ) => void;
}

/**
 * Sends the feed through a batcher. Each new row is flushed at once, because
 * one transaction cannot both add a row and patch it: the row model throws, and
 * the batcher stops for good.
 */
export function batchedSink(
  batcher: Pick<
    TransactionBatcher<Finding, string>,
    "add" | "update" | "flush"
  >,
): FeedSink {
  return {
    add(rows) {
      batcher.add([...rows]);
      batcher.flush();
    },
    update: (patches) => batcher.update([...patches]),
  };
}

export interface Feed {
  /** Sends one round of events. False once all the text is out. */
  next: (sink: FeedSink) => boolean;
}

/**
 * Three agents writing at once. In each round every agent patches its own row,
 * and an agent that finishes starts the next one.
 */
export function createFeed(): Feed {
  let started = LANES;
  const lanes = Array.from({ length: LANES }, (_, row) => ({ row, events: 0 }));

  return {
    next(sink) {
      let active = false;
      for (const lane of lanes) {
        const script = SCRIPT[lane.row];
        if (!script) continue;
        active = true;
        const tokens = tokensIn(script[1]);
        lane.events += 1;
        const count = Math.floor(lane.events / TEXT_EVERY);
        const changes =
          lane.events % TEXT_EVERY === 0
            ? { finding: tokens.slice(0, count).join(""), tokens: count }
            : { seconds: secondsAfter(lane.events) };
        sink.update([{ id: rowId(lane.row), changes }]);

        if (count < tokens.length) continue;
        lane.row = started;
        lane.events = 0;
        started += 1;
        if (lane.row < SCRIPT.length) sink.add([newRow(lane.row)]);
      }
      return active;
    },
  };
}
