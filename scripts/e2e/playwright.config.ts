import { availableParallelism } from "node:os";
import { defineConfig, devices } from "@playwright/test";
import { base, SESSION_STATE } from "./env.ts";

/**
 * Browser-level proof of the app's claims, against a running server
 * (`vp run dev`, or BASE_URL=<staging URL>), signed in as the E2E identity
 * (`global-setup.ts`).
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
  // Every test owns its rows, so they run side by side; on CI one per core
  // (the deploy job's E2E is on its critical path). More than the cores starved
  // hydration on a 4-core runner: `ready` waited past its 10 s.
  workers: process.env.CI ? availableParallelism() : undefined,
  forbidOnly: Boolean(process.env.CI),
  retries: 1,
  failOnFlakyTests: true,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "../../playwright-report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "../../playwright-report" }]],
  expect: { timeout: 10_000 },
  use: {
    baseURL: base,
    storageState: SESSION_STATE,
    trace: "retain-on-failure",
  },
  // The engines our users bring: Chrome (the system browser; Chromium-based
  // browsers) and WebKit (Safari, and every browser on iOS; Playwright's build:
  // `playwright install webkit`). No user runs Firefox, so it is not gated.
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
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
