import { describe, expect, it } from "vitest";
import { COMMENTARY } from "../../commentary";
import { PORTFOLIO_RECORDING } from "../../recordings/portfolio";
import { generatePortfolioRecording } from "../generate-portfolio";

describe("generatePortfolioRecording", () => {
  it("is deterministic for a fixed seed", () => {
    expect(generatePortfolioRecording()).toBe(generatePortfolioRecording());
  });

  it("matches the committed recording", () => {
    expect(PORTFOLIO_RECORDING).toBe(generatePortfolioRecording());
  });

  it("leaves the notes the book opens with alone", () => {
    const opening = COMMENTARY.filter((note) => note.opening).map(
      (note) => note.symbol,
    );
    expect(opening.length).toBeGreaterThanOrEqual(3);
    const streamed = new Set(
      generatePortfolioRecording()
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .filter((event) => event.type === "commentary")
        .map((event) => event.patches[0].id),
    );
    for (const symbol of opening) expect(streamed).not.toContain(symbol);
  });

  it("emits tick and commentary events with id-keyed patches", () => {
    const lines = generatePortfolioRecording()
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const ticks = lines.filter((e) => e.type === "tick");
    const commentary = lines.filter((e) => e.type === "commentary");
    expect(ticks.length).toBeGreaterThan(100);
    expect(commentary.length).toBeGreaterThan(8);
    for (const ev of [...ticks, ...commentary]) {
      expect(typeof ev.t).toBe("number");
      expect(Array.isArray(ev.patches)).toBe(true);
      expect(typeof ev.patches[0].id).toBe("string");
    }
  });

  it("tick patches carry numeric last/mktValue/dayPnl", () => {
    const tick = generatePortfolioRecording()
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .find((e) => e.type === "tick");
    expect(typeof tick.patches[0].last).toBe("number");
    expect(typeof tick.patches[0].mktValue).toBe("number");
    expect(typeof tick.patches[0].dayPnl).toBe("number");
  });
});
