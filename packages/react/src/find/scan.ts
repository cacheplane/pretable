import type { FindMatcher } from "./match";

export interface FindCoordinate {
  readonly rank: number;
  readonly column: number;
}

export interface FindHit extends FindCoordinate {
  /** One-based position in reading order. */
  readonly ordinal: number;
}

interface FindInput {
  readonly rows: number;
  readonly width: number;
  readonly read: (rank: number, column: number) => string | null;
  readonly matcher: FindMatcher;
  readonly preferred?: FindCoordinate | null;
}

const unavailable = { kind: "unavailable" } as const;
const cancelled = { kind: "cancelled" } as const;
type Stopped = typeof unavailable | typeof cancelled;
type Ready = { kind: "ready"; total: number; current: FindHit | null };
export type FindResult = Stopped | Ready | { kind: "first"; hit: FindHit };

export interface FindJob {
  /** Read at most limit cells. Resume after null or the early first hit. */
  step(limit: number): FindResult | null;
  cancel(): void;
}

export interface FindScan extends FindJob {
  /** Start an independent lookup against the completed scan. */
  locate(ordinal: number): FindJob;
}

// First block whose inclusive cumulative count reaches the requested ordinal.
function blockOf(counts: number[], ordinal: number) {
  let low = 0;
  let high = counts.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (counts[mid] < ordinal) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function createFindScan({
  rows,
  width,
  read,
  matcher,
  preferred,
}: FindInput): FindScan {
  const size =
    Number.isSafeInteger(rows) &&
    rows >= 0 &&
    Number.isSafeInteger(width) &&
    width >= 0
      ? rows * width
      : NaN;
  const blockSize = Math.max(1, Math.ceil(size / 4096));
  const counts: number[] = [];
  let stopped: Stopped | undefined = Number.isSafeInteger(size)
    ? undefined
    : unavailable;

  function fail() {
    stopped = unavailable;
    return stopped;
  }

  let total = 0;
  let complete = false;

  // Scan and lookup share the same reader and cancellation checks. A lookup
  // resumes counting at the preceding block's total and never extends the index.
  function job(
    start: number,
    end: number,
    count: number,
    target?: number,
  ): FindJob {
    let index = start;
    let current: FindHit | null = null;
    let ready: Ready | undefined;
    let aborted = false;

    return {
      cancel() {
        if (target === undefined) stopped = cancelled;
        else aborted = true;
      },
      step(limit) {
        if (stopped || aborted) return stopped ?? cancelled;
        if (ready) return ready;
        try {
          while (index < end && limit-- > 0) {
            const column = index % width;
            const rank = (index - column) / width;
            const text = read(rank, column);
            if (stopped || aborted) return stopped ?? cancelled;
            if (text !== null && typeof text !== "string") return fail();
            const hit = text !== null && matcher.matches(text);
            index++;
            if (hit) count++;

            if (target !== undefined) {
              if (count === target) {
                current = { rank, column, ordinal: count };
                ready = { kind: "ready", total, current };
                return ready;
              }
              continue;
            }

            if (index % blockSize === 0 || index === end) counts.push(count);
            if (
              hit &&
              (count === 1 ||
                (preferred?.rank === rank && preferred.column === column))
            ) {
              current = { rank, column, ordinal: count };
              if (count === 1) return { kind: "first", hit: current };
            }
          }
        } catch {
          return fail();
        }
        if (index < end) return null;
        // Missing a previously counted hit means this snapshot cannot be trusted.
        if (target !== undefined) return fail();
        total = count;
        complete = true;
        ready = { kind: "ready", total, current };
        return ready;
      },
    };
  }

  return {
    ...job(0, size, 0),
    locate(ordinal) {
      if (
        !complete ||
        !Number.isSafeInteger(ordinal) ||
        ordinal < 1 ||
        ordinal > total
      ) {
        return { step: () => stopped ?? unavailable, cancel() {} };
      }
      const block = blockOf(counts, ordinal);
      const start = block * blockSize;
      return job(
        start,
        Math.min(start + blockSize, size),
        counts[block - 1] ?? 0,
        ordinal,
      );
    },
  };
}
