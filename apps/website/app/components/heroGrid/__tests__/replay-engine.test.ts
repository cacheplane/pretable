import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createPortfolioReplay,
  type MarketTier,
  settleRecording,
} from "../replay-engine";
import { startingPositions } from "../roster";

const tick = (t: number, last: number) =>
  JSON.stringify({ t, type: "tick", patches: [{ id: "AAA", last }] });

/** Ten prices a second for four seconds, and one note. */
const RECORDING =
  [
    ...Array.from({ length: 40 }, (_, i) => tick((i + 1) / 10, 100 + i)),
    JSON.stringify({
      t: 0.8,
      type: "commentary",
      patches: [{ id: "AAA", analyst: "Up on volume." }],
    }),
  ].join("\n") + "\n";

let pending: Map<number, (t: number) => void>;
let nextId: number;
beforeEach(() => {
  pending = new Map();
  nextId = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
    pending.set(nextId, cb);
    return nextId++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => pending.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

function frame(nowMs: number) {
  const callbacks = [...pending.values()];
  pending.clear();
  for (const callback of callbacks) callback(nowMs);
}

function run(tier: MarketTier = "active") {
  const prices: number[] = [];
  const notes: string[] = [];
  const replay = createPortfolioReplay({
    recording: RECORDING,
    tier,
    onUpdate: (patches) => {
      for (const { last, analyst } of patches) {
        if (last !== undefined) prices.push(last);
        if (analyst !== undefined) notes.push(analyst);
      }
    },
  });
  replay.setPlaying(true);
  /** Plays `seconds` at 50 frames a second. */
  let now = 0;
  frame(now);
  const play = (seconds: number) => {
    for (let i = 0; i < seconds * 50; i++) frame((now += 20));
  };
  return { prices, notes, replay, play };
}

describe("createPortfolioReplay", () => {
  it("delivers prices and notes as their time comes", () => {
    const { prices, notes, play } = run();
    play(0.51);
    expect(prices).toEqual([100, 101, 102, 103, 104]);
    expect(notes).toEqual([]);
    play(0.5);
    expect(notes).toEqual(["Up on volume."]);
  });

  it("changes more prices a second in each busier tier, and none twice", () => {
    const changes = (["calm", "active", "volatile"] as const).map((tier) => {
      const { prices, play } = run(tier);
      play(1.02);
      expect(new Set(prices).size).toBe(prices.length);
      return prices.length;
    });
    expect(changes).toEqual([3, 10, 35]);
  });

  it("keeps notes at the same pace in every tier", () => {
    const { notes, play } = run("volatile");
    play(0.7);
    expect(notes).toEqual([]);
    play(0.2);
    expect(notes).toHaveLength(1);
  });

  it("runs prices back from the end, so none jumps", () => {
    const { prices, play } = run("volatile");
    play(4);
    expect(prices.length).toBeGreaterThan(100);
    expect(Math.max(...prices)).toBe(139);
    prices.slice(1).forEach((price, index) => {
      expect(Math.abs(price - prices[index]!)).toBe(1);
    });
  });

  it("asks for no frames while stopped, and picks up where it was", () => {
    const { prices, replay, play } = run();
    play(0.5);
    replay.setPlaying(false);
    expect(pending.size).toBe(0);
    const before = prices.length;
    replay.setPlaying(true);
    frame(60_000);
    expect(prices).toHaveLength(before);
    replay.dispose();
    expect(pending.size).toBe(0);
  });
});

describe("settleRecording", () => {
  it("leaves every recorded change in place", () => {
    const opening = startingPositions();
    opening[0] = { ...opening[0]!, id: "AAA" };
    const settled = settleRecording(RECORDING, opening);
    expect(settled[0]).toMatchObject({ last: 139, analyst: "Up on volume." });
    expect(settled.slice(1)).toEqual(opening.slice(1));
  });
});
