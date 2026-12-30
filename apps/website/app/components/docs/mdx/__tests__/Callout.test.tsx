import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AA_TEXT, contrastRatio } from "../../../../../lib/brand/contrast";
import { readColorTokens } from "../../../../../lib/brand/tokens";
import { Callout } from "../Callout";

describe("Callout", () => {
  it("renders children inside a note", () => {
    render(<Callout type="note">hello</Callout>);
    expect(screen.getByRole("note")).toHaveTextContent("hello");
  });

  // Colour is not the only cue: the type is written out.
  it.each([
    ["note", "Note"],
    ["tip", "Tip"],
    ["warning", "Warning"],
    ["info", "Info"],
    ["check", "Check"],
  ] as const)("names the %s type in text", (type, title) => {
    render(<Callout type={type}>x</Callout>);
    expect(screen.getByRole("note")).toHaveTextContent(title);
    expect(screen.getByRole("note")).toHaveAttribute("data-callout", type);
  });

  // The 6% tints in docs-content.css are mixed there, so lib/brand/contrast.ts
  // does not list them.
  it.each(["ok", "warn"] as const)(
    "keeps text above AA on the %s tint",
    (state) => {
      const colors = readColorTokens();
      const channels = (hex: string) =>
        [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
      const page = channels(colors.page);
      const tint = `#${channels(colors[state])
        .map((value, i) =>
          Math.round(value * 0.06 + page[i] * 0.94)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
      for (const text of [
        state,
        "ink",
        "text-secondary",
        "accent-strong",
      ] as const) {
        expect(contrastRatio(colors[text], tint)).toBeGreaterThanOrEqual(
          AA_TEXT,
        );
      }
    },
  );
});
