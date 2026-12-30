#!/usr/bin/env node
/* global document -- used inside page.evaluate */

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

import { TAGLINE } from "../apps/website/lib/positioning.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE = path.join(ROOT, "apps/website");
const OUTPUT_DIRECTORY = path.join(WEBSITE, "public/og");
const OUTPUT_PATH = path.join(OUTPUT_DIRECTORY, "pretable.png");
const TEMPORARY_OUTPUT_PATH = path.join(
  OUTPUT_DIRECTORY,
  `.pretable-${process.pid}-${randomUUID()}.png`,
);
const FONT_PATH = path.join(
  WEBSITE,
  "node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2",
);
const WORDMARK_PATH = path.join(WEBSITE, "public/brand/pretable-wordmark.svg");
const WIDTH = 1200;
const HEIGHT = 630;
const DETAIL = "Open source, for React";

const [font, wordmark] = await Promise.all([
  readFile(FONT_PATH, "base64"),
  readFile(WORDMARK_PATH, "utf8"),
]);

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @font-face {
        font-family: "Hanken Grotesk Variable";
        font-weight: 100 900;
        src: url("data:font/woff2;base64,${font}") format("woff2-variations");
      }

      * { box-sizing: border-box; margin: 0; }

      body {
        display: flex;
        flex-direction: column;
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        padding: 72px 80px;
        background: #ffffff;
        color: #0d0d0d;
        font-family: "Hanken Grotesk Variable";
        -webkit-font-smoothing: antialiased;
      }

      svg { display: block; align-self: flex-start; height: 52px; }

      h1 {
        margin-top: auto;
        font-size: 64px;
        font-weight: 600;
        letter-spacing: -0.035em;
        line-height: 1.05;
      }

      p { margin-top: 20px; color: #5d5d5d; font-size: 28px; }
    </style>
  </head>
  <body>
    ${wordmark}
    <h1>${TAGLINE}</h1>
    <p>${DETAIL}</p>
  </body>
</html>`;

await mkdir(OUTPUT_DIRECTORY, { recursive: true });

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({
    deviceScaleFactor: 1,
    viewport: { width: WIDTH, height: HEIGHT },
  });
  await page.setContent(html, { waitUntil: "load" });
  const fontLoaded = await page.evaluate(async (text) => {
    await document.fonts.ready;
    return document.fonts.check('600 64px "Hanken Grotesk Variable"', text);
  }, TAGLINE);

  if (!fontLoaded) {
    throw new Error("The social image's embedded font did not load.");
  }

  const image = await page.screenshot({ animations: "disabled" });
  await writeFile(TEMPORARY_OUTPUT_PATH, image);
  await rename(TEMPORARY_OUTPUT_PATH, OUTPUT_PATH);
} finally {
  try {
    await browser?.close();
  } finally {
    await rm(TEMPORARY_OUTPUT_PATH, { force: true });
  }
}
