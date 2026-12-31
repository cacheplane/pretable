import { defineConfig, devices } from "@playwright/test";

import { getVercelProtectionBypassHeaders } from "./playwright-headers";

const baseURL = process.env.BASE_URL ?? "https://pretable.vercel.app";
const extraHTTPHeaders = getVercelProtectionBypassHeaders(process.env);

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    ...(extraHTTPHeaders ? { extraHTTPHeaders } : {}),
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
    {
      // Only what Firefox does differently from the other two: where it sends
      // clipboard events, how it edits a field, and what Tab visits. Put
      // `@firefox` in a test's title to add it. The whole suite can still be run in Firefox with
      // `PRETABLE_FIREFOX_ALL=1`.
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      ...(process.env.PRETABLE_FIREFOX_ALL ? {} : { grep: /@firefox\b/ }),
    },
  ],
});
