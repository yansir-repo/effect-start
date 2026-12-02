import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/**
 * Two builds coexist (docs/adr/0009-two-builds-coexist.md): during a deploy's
 * propagation, and in any tab that outlived its build. Each case reloads the
 * tab once to get the current build, and never loops when the reload lands on
 * the old build again.
 */
const countReloads = (page: Page) => {
  let reloads = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) reloads += 1;
  });
  return () => reloads;
};

test("another build's RPC contract: the tab reloads once, then reports instead of looping", async ({
  page,
  ready,
}) => {
  await ready("/");
  const reloads = countReloads(page);
  await page.route(/\/api\/rpc\/?$/, (route) =>
    route.fulfill({
      status: 409,
      headers: { "x-rpc-contract": "another-build" },
      body: "RPC contract mismatch",
    }),
  );

  await page.getByTestId("refresh").click();
  await expect.poll(reloads, "the refused call reloads the tab").toBe(1);
  await expect(page.getByTestId("create-submit")).toBeEnabled();

  // The server still speaks the other contract: no second reload, a failure instead.
  await page.getByTestId("refresh").click();
  await expect(page.getByTestId("route-error")).toContainText(/out of date/i);
  expect(reloads(), "the same server contract never reloads twice").toBe(1);
});

test.describe("a document asset of another build", () => {
  // WebKit reports a module script that fails to load as an uncaught error.
  test.use({ allowPageErrors: [/Importing a module script failed/] });

  test("the tab reloads once, then stops", async ({ page, context, ready }) => {
    await ready("/");
    const entry = await page
      .locator('script[type="module"][src]')
      .first()
      .evaluate((script: HTMLScriptElement) => script.src);
    // The entry belongs to another build: this one has no such file.
    await context.route(entry, (route) => route.fulfill({ status: 404, body: "" }));
    // A new page fetches the entry: WebKit's reload reuses the module it cached.
    const fresh = await context.newPage();
    const reloads = countReloads(fresh);

    await fresh.goto("/");
    // The load, then the guard's reload; the guard's own failure does not reload again.
    await expect.poll(reloads, "the missing entry reloads the tab once").toBe(2);
    await fresh.waitForLoadState("load");
    expect(reloads()).toBe(2);
    expect(await fresh.evaluate(() => sessionStorage.getItem("reload:asset"))).toBe(entry);
  });
});

test("leaving a page mid-load does not reload it (an abort is not a missing file)", async ({
  page,
  context,
  ready,
}) => {
  await ready("/");
  const entry = await page
    .locator('script[type="module"][src]')
    .first()
    .evaluate((script: HTMLScriptElement) => script.src);
  // The entry's GET never answers, so it is in flight when the page is left
  // (WebKit reports that abort as a load failure); the server still has the
  // file, so the guard's HEAD is answered 200. It bites on a production build
  // (staging), whose document also has modulepreload links that WebKit reports
  // the same way when the page is left; the dev server's document has none.
  const heads: Array<string> = [];
  await context.route(entry, (route) => {
    if (route.request().method() !== "HEAD") return undefined;
    heads.push(route.request().url());
    return route.fulfill({ status: 200 });
  });
  const fresh = await context.newPage();
  const reloads = countReloads(fresh);
  await fresh.goto("/", { waitUntil: "commit" });
  await fresh.goto("/table", { waitUntil: "domcontentloaded" });
  await expect(fresh).toHaveURL(/\/table$/);
  expect(reloads(), "two navigations, no reload").toBe(2);
  expect(await fresh.evaluate(() => sessionStorage.getItem("reload:asset"))).toBeNull();
  for (const url of heads) expect(url, "a HEAD, if any, asked about the entry").toBe(entry);
});
