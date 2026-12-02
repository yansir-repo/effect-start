import fs from "node:fs";
import { expect, test } from "./fixtures.ts";
import { rpc } from "./env.ts";

const lockedTitle = () =>
  rpc((client) => client.ListTasks({ q: "Locked" })).then(
    ({ tasks }) => tasks.find((task) => task.id === "seed-locked")!.title,
  );

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("SSR: D1 rows are in the delivered HTML", async ({ page }) => {
    const title = await lockedTitle();
    const response = await page.goto("/");
    expect(await response!.text()).toContain(title);
  });

  test("SSR: /table delivers the table with its rows", async ({ page }) => {
    const title = await lockedTitle();
    await page.goto("/table");
    await expect(page.getByTestId("task-table")).toBeVisible();
    await expect(page.getByTestId("table-task-seed-locked")).toContainText(title);
  });
});

test("hydration reads the SSR page: mounting makes 0 RPC requests", async ({ page, titled }) => {
  const rpcRequests: Array<string> = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/rpc")) rpcRequests.push(request.postData() ?? "");
  });
  // "networkidle": an absence is asserted, so the page must have had its chance to fetch.
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(titled(await lockedTitle())).toHaveCount(1);
  await expect(page.getByTestId("create-submit")).toBeEnabled();
  expect(rpcRequests, "hydration must not refetch ListTasks").toEqual([]);

  // The browser validates the form (the schema's HTML constraints); it never reaches the RPC.
  await page.getByTestId("title").fill("");
  await page.getByTestId("create-submit").click();
  await expect(page.getByTestId("title-error")).toHaveText("Enter a title");
  expect(rpcRequests, "a validation failure must not call the RPC").toEqual([]);

  // Live: the message follows every keystroke once shown.
  await page.getByTestId("title").fill("   ");
  await expect(page.getByTestId("title-error"), "spaces alone are blank").toBeVisible();
  await page.getByTestId("title").fill("  ok ");
  await expect(page.getByTestId("title-error")).toHaveCount(0);
  await page.getByTestId("title").fill("");
  await page.getByTestId("title").blur();
  await expect(page.getByTestId("title-error")).toBeVisible();
  expect(rpcRequests).toEqual([]);
});

/**
 * A platform-stable DOM/ARIA snapshot of the form (pixel screenshots are
 * intentionally not used: fonts and subpixel rendering differ across OSes).
 * The due date defaults to "a week from today", so its value is masked: the
 * snapshot is the form's structure, not today's date.
 */
test("ARIA snapshot: the hydrated create form's structure", async ({ page, ready }) => {
  await ready("/");
  const snapshot = (await page.getByTestId("create-form").ariaSnapshot()).replace(
    /(textbox "Due"): \d{4}-\d{2}-\d{2}/,
    "$1: <date>",
  );
  const file = new URL("../../docs/form.aria.yml", import.meta.url);
  if (process.env.UPDATE_ARIA === "1") fs.writeFileSync(file, snapshot);
  expect(
    snapshot.trim(),
    "the form ARIA snapshot changed; review it, then run UPDATE_ARIA=1 vp run e2e",
  ).toBe(fs.readFileSync(file, "utf8").trim());
});
