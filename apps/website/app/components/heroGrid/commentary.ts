import type { PositionFlag } from "./types";

export interface CommentaryScript {
  symbol: string;
  flag: PositionFlag;
  /** Sentences, streamed in order. */
  chunks: string[];
  /** Written before the demo opens, so the column is never blank. */
  opening?: true;
}

/**
 * Scripted analyst notes. Synthetic and illustrative: each one is about the
 * invented position and never about the company. The weights they quote are the
 * roster's own, which a unit test recomputes. Streaming whole sentences changes
 * a row's height once or twice, not once per word.
 */
export const COMMENTARY: CommentaryScript[] = [
  {
    symbol: "NVDA",
    flag: "trim",
    opening: true,
    chunks: ["Now 16% of the book, above the 7% single-name guardrail."],
  },
  {
    symbol: "MSFT",
    flag: "watch",
    opening: true,
    chunks: ["Moves with NVDA. Together they are 26% of the book."],
  },
  {
    symbol: "META",
    flag: "risk",
    opening: true,
    chunks: [
      "Down on the day and through its stop level. A person should review it before the close.",
    ],
  },
  {
    symbol: "V",
    flag: "hold",
    opening: true,
    chunks: ["Low volatility. It steadies the technology names."],
  },
  {
    symbol: "AVGO",
    flag: "hold",
    chunks: [
      "Up with the other chip names.",
      " Already 9% of the book, so there is no case for adding.",
    ],
  },
  {
    symbol: "AAPL",
    flag: "hold",
    chunks: [
      "Little changed today.",
      " Technology is 54% of the book, so no adds here.",
    ],
  },
  {
    symbol: "AMZN",
    flag: "hold",
    chunks: [
      "Up on the day.",
      " At 5% of the book it still has room under the limit.",
    ],
  },
  {
    symbol: "JPM",
    flag: "hold",
    chunks: ["Quiet session.", " Close to its target weight. No action."],
  },
  {
    symbol: "UNH",
    flag: "risk",
    chunks: [
      "Down more than most of the book today.",
      " Flagged for a person to review.",
    ],
  },
  {
    symbol: "XOM",
    flag: "hold",
    chunks: ["Up on the day.", " One of two energy names. No action."],
  },
  {
    symbol: "TSLA",
    flag: "watch",
    chunks: [
      "Down on the day.",
      " One of the two most volatile positions, so size stays small.",
    ],
  },
  {
    symbol: "PFE",
    flag: "watch",
    chunks: [
      "The largest faller in the book today.",
      " Under 2% of assets, so the effect is small.",
    ],
  },
];
