import { describe, expect, it } from "vitest";

import { startingPositions } from "../roster";

const book = startingPositions();
const nav = book.reduce((sum, row) => sum + row.mktValue, 0);
const share = (...ids: string[]) =>
  Math.round(
    (book
      .filter(({ id }) => ids.includes(id))
      .reduce((sum, row) => sum + row.mktValue, 0) /
      nav) *
      100,
  );

describe("startingPositions", () => {
  it("measures day P&L from the previous close", () => {
    for (const { last, qty, dayPnl, dayPnlPct } of book) {
      const close = last - dayPnl / qty;
      expect(((last - close) / close) * 100).toBeCloseTo(dayPnlPct, 1);
    }
  });

  // The notes quote these. Change the roster and the notes go wrong.
  it("holds the weights the analyst notes quote", () => {
    expect(share("NVDA")).toBe(16);
    expect(share("NVDA", "MSFT")).toBe(26);
    expect(share("AVGO")).toBe(9);
    expect(share("AMZN")).toBe(5);
    expect(share("PFE")).toBeLessThanOrEqual(2);
    expect(
      share(
        ...book
          .filter(({ sector }) => sector === "Technology")
          .map(({ id }) => id),
      ),
    ).toBe(54);
    const [largestFaller] = [...book].sort((a, b) => a.dayPnlPct - b.dayPnlPct);
    expect(largestFaller!.id).toBe("PFE");
  });
});
