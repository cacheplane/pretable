import { bundledThemes } from "shiki";
import { describe, expect, it } from "vitest";

import { AA_TEXT, contrastRatio } from "../../brand/contrast";
import { readColorTokens } from "../../brand/tokens";
import { CODE_THEME } from "../code-theme";

describe("CODE_THEME", () => {
  it("meets AA for every token colour on the code panel", async () => {
    const background = readColorTokens()["code-bg"];
    const { default: theme } = await bundledThemes[CODE_THEME]();
    const foregrounds = (theme.tokenColors ?? [])
      // A rule with its own background (diff headers, invalid code) is not
      // drawn on the panel colour.
      .filter(({ settings }) => settings.background === undefined)
      .flatMap(({ settings }) => settings.foreground ?? []);

    expect(foregrounds.length).toBeGreaterThan(5);
    const failing = foregrounds.filter(
      (color) => contrastRatio(color.slice(0, 7), background) < AA_TEXT,
    );
    expect(failing).toEqual([]);
  });
});
