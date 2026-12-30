import type { PositionRow } from "./types";

/** How busy the market is. Notes keep the same pace in all three. */
export type MarketTier = "calm" | "active" | "volatile";

/**
 * How fast each tier reads through the recorded price ticks, against the 8 a
 * second they were recorded at.
 */
export const TICK_SPEED: Record<MarketTier, number> = {
  calm: 0.3,
  active: 1,
  volatile: 3.5,
};

/** A tab that was hidden for a minute picks up where it left off. */
const MAX_FRAME_S = 1;
/** How long the last note stands before the notes start over. */
const NOTES_HOLD_S = 8;

type Patch = Partial<PositionRow> & { id: string };

interface RecordedEvent {
  /** Seconds from the start of the recording. */
  t: number;
  patches: Patch[];
}

interface Recording {
  /** Price updates, in time order. */
  ticks: RecordedEvent[];
  /** Analyst text and flags, in time order. */
  notes: RecordedEvent[];
}

function parseRecording(recording: string): Recording {
  const ticks: RecordedEvent[] = [];
  const notes: RecordedEvent[] = [];
  for (const line of recording.split("\n")) {
    if (line.trim() === "") continue;
    const { type, t, patches } = JSON.parse(line) as RecordedEvent & {
      type: "tick" | "commentary" | "flag";
    };
    (type === "tick" ? ticks : notes).push({ t, patches });
  }
  return { ticks, notes };
}

/** The book as the recording leaves it: every price, note and flag in place. */
export function settleRecording(
  recording: string,
  opening: readonly PositionRow[],
): PositionRow[] {
  const byId = new Map(opening.map((row) => [row.id, row]));
  const { ticks, notes } = parseRecording(recording);
  for (const { patches } of [...ticks, ...notes]) {
    for (const patch of patches) {
      const row = byId.get(patch.id);
      if (row) byId.set(patch.id, { ...row, ...patch });
    }
  }
  return [...byId.values()];
}

export interface PortfolioReplayOptions {
  recording: string;
  tier: MarketTier;
  /** At most one call per animation frame. */
  onUpdate: (patches: Patch[]) => void;
}

export interface PortfolioReplay {
  setTier(tier: MarketTier): void;
  /** Runs the frame loop, or stops it entirely. Starts stopped. */
  setPlaying(playing: boolean): void;
  dispose(): void;
}

/** Replays recorded prices and notes on two clocks, for as long as it plays. */
export function createPortfolioReplay({
  recording,
  tier: initialTier,
  onUpdate,
}: PortfolioReplayOptions): PortfolioReplay {
  const { ticks, notes } = parseRecording(recording);
  const notesLoop = (notes.at(-1)?.t ?? 0) + NOTES_HOLD_S;
  let tier = initialTier;
  let frame: number | null = null;
  let lastWall: number | null = null;

  let tickT = 0;
  let tickIndex = 0;
  // Prices run to the end of the recording and then back to the start, so a
  // loop never makes the whole book jump.
  let direction = 1;
  let notesT = 0;
  let noteIndex = 0;

  const dueTicks = (seconds: number): Patch[] => {
    const due: Patch[] = [];
    if (ticks.length < 2) return due;
    tickT += seconds * TICK_SPEED[tier] * direction;
    for (;;) {
      const next = ticks[tickIndex];
      if (!next) {
        direction = -direction;
        tickIndex += direction * 2;
        tickT = ticks[tickIndex - direction]!.t;
        break;
      }
      if (direction > 0 ? next.t > tickT : next.t < tickT) break;
      due.push(...next.patches);
      tickIndex += direction;
    }
    return due;
  };

  const dueNotes = (seconds: number): Patch[] => {
    const due: Patch[] = [];
    notesT += seconds;
    while (noteIndex < notes.length && notes[noteIndex]!.t <= notesT) {
      due.push(...notes[noteIndex++]!.patches);
    }
    if (notesT >= notesLoop) {
      notesT = 0;
      noteIndex = 0;
    }
    return due;
  };

  const onFrame = (now: number) => {
    frame = requestAnimationFrame(onFrame);
    // The first frame after a start only sets the clock.
    const seconds =
      lastWall === null ? 0 : Math.min(MAX_FRAME_S, (now - lastWall) / 1000);
    lastWall = now;
    const patches = [...dueTicks(seconds), ...dueNotes(seconds)];
    if (patches.length > 0) onUpdate(patches);
  };

  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastWall = null;
  };

  return {
    setTier(next) {
      tier = next;
    },
    setPlaying(playing) {
      if (!playing) stop();
      else if (frame === null) frame = requestAnimationFrame(onFrame);
    },
    dispose: stop,
  };
}
