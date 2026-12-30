import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { COMMENTARY } from "../commentary";
import { previousClose, ROSTER, startingPositions } from "../roster";
import type { PositionRow } from "../types";

/** Deterministic seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = 0xc0ffee;
const DURATION_S = 24; // virtual seconds of market activity per loop
const TICK_HZ = 8; // price updates per second across the book

interface RecordedEvent {
  t: number;
  type: "tick" | "commentary" | "flag";
  patches: Array<Partial<PositionRow> & { id: string }>;
}

export function generatePortfolioRecording(): string {
  const rand = mulberry32(SEED);
  const rows = startingPositions();

  const events: RecordedEvent[] = [];
  const close = ROSTER.map(previousClose); // day P&L is measured from here
  const price = rows.map((r) => r.last);

  // Ticks: every 1/TICK_HZ seconds, jiggle one or two names via a small random walk.
  const dt = 1 / TICK_HZ;
  for (let s = dt; s <= DURATION_S; s += dt) {
    const picks = 1 + Math.floor(rand() * 2);
    const patches: RecordedEvent["patches"] = [];
    for (let p = 0; p < picks; p++) {
      const i = Math.floor(rand() * rows.length);
      const vol = ROSTER[i].vol;
      const drift = (rand() - 0.5) * 0.004 * vol; // ±0.2% * vol per tick
      price[i] = Math.max(0.5, price[i] * (1 + drift));
      const last = Number(price[i].toFixed(2));
      const mktValue = Math.round(last * rows[i].qty);
      const dayPnl = Math.round((last - close[i]) * rows[i].qty);
      const dayPnlPct = Number(
        (((last - close[i]) / close[i]) * 100).toFixed(2),
      );
      patches.push({ id: rows[i].id, last, mktValue, dayPnl, dayPnlPct });
    }
    events.push({ t: Number(s.toFixed(3)), type: "tick", patches });
  }

  // The notes the book does not open with, staggered, a sentence every 1.2s.
  COMMENTARY.filter(({ opening }) => !opening).forEach((script, idx) => {
    const start = 2 + idx * 1.5; // staggered entrance
    let acc = "";
    script.chunks.forEach((chunk, ci) => {
      acc += chunk;
      events.push({
        t: Number((start + ci * 1.2).toFixed(3)),
        type: "commentary",
        patches: [{ id: script.symbol, analyst: acc }],
      });
    });
    // Flag resolves once the note is complete.
    events.push({
      t: Number((start + script.chunks.length * 1.2).toFixed(3)),
      type: "flag",
      patches: [{ id: script.symbol, flag: script.flag }],
    });
  });

  events.sort((a, b) => a.t - b.t);
  return events.map((event) => JSON.stringify(event)).join("\n") + "\n";
}

// CLI entrypoint — writes portfolio.jsonl + portfolio.ts
if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("generate-portfolio.ts")
) {
  const here = dirname(fileURLToPath(import.meta.url));
  const text = generatePortfolioRecording();
  const out = join(here, "..", "recordings", "portfolio.jsonl");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  const tsOut = join(here, "..", "recordings", "portfolio.ts");
  const tsBody =
    "// Auto-generated from portfolio.jsonl. Do not edit by hand.\n" +
    "// Regenerate by running scripts/generate-portfolio.ts.\n\n" +
    `export const PORTFOLIO_RECORDING = ${JSON.stringify(text)};\n`;
  writeFileSync(tsOut, tsBody);
  console.log(
    `wrote ${out}: ${text.length} bytes, ${text.split("\n").length - 1} lines`,
  );
}
