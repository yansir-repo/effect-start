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
  await expect(page.getByTestId("load-error")).toBeVisible();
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
    await context.route(entry, (route) => route.abort());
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
