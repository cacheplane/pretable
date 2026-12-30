import { expect, it } from "vitest";

import {
  FOOTER_LINE,
  LEDE,
  SITE_DESCRIPTION,
  SITE_TITLE,
  TAGLINE,
} from "../positioning";

it("keeps the description inside the length search results show", () => {
  expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(155);
});

it("says the same thing in the headline, title and footer", () => {
  expect(FOOTER_LINE).toBe(`${TAGLINE}.`);
  expect(SITE_TITLE.toLowerCase()).toContain(TAGLINE.toLowerCase());
});

it("uses no em-dashes and no speed superlatives", () => {
  for (const copy of [TAGLINE, LEDE, SITE_TITLE, SITE_DESCRIPTION]) {
    expect(copy).not.toMatch(/\u2014|fastest/i);
  }
});
