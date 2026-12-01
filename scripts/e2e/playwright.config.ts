import { defineConfig, devices } from "@playwright/test";
import { access, base } from "./env.ts";

/**
 * Browser-level proof of the app's claims, against a running server
 * (`vp run dev`, or BASE_URL with the Access service token in .dev.vars).
 *
 * Tests run in parallel against one database and one user: each test owns its
 * rows (`rows` fixture: a unique title tag, removed afterwards) and reads its
 * pages through `?q=<tag>`, so no test depends on another's data or order.
 *
 * Every attempt is traced and a failed attempt keeps its trace
 * (`retain-on-failure`), so the first failure is evidence on its own: a
 * one-off network stall against the deployed Worker left no trace when only
 * the retry was traced. A failure is retried once; a test that passes only on
 * retry still fails the run (`failOnFlakyTests`), so the retry tells a flake
 * from a failure and hides neither.
 */
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/e2e",
  globalSetup: "./global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 1,
  failOnFlakyTests: true,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "../../playwright-report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "../../playwright-report" }]],
  expect: { timeout: 10_000 },
  use: {
    baseURL: base,
    extraHTTPHeaders: access,
    trace: "retain-on-failure",
  },
  // Every engine a user may bring: Chrome (the system browser), Firefox and
  // WebKit (Safari's engine; Playwright's builds: `playwright install firefox
  // webkit`). The same suite runs in each.
  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        // System Chrome; CHROME_PATH points at any other Chrome/Chromium binary.
        ...(process.env.CHROME_PATH
          ? { launchOptions: { executablePath: process.env.CHROME_PATH } }
          : { channel: "chrome" }),
      },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
