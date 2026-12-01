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

test("a document asset of another build: the tab reloads once, then stops", async ({
  page,
  ready,
}) => {
  await ready("/");
  const entry = await page
    .locator('script[type="module"][src]')
    .first()
    .evaluate((script: HTMLScriptElement) => script.src);
  await page.route(entry, (route) => route.abort());
  const reloads = countReloads(page);

  await page.reload();
  // Our reload, then the guard's; the guard's own failure does not reload again.
  await expect.poll(reloads, "the missing entry reloads the tab once").toBe(2);
  await page.waitForLoadState("load");
  expect(reloads()).toBe(2);
  expect(await page.evaluate(() => sessionStorage.getItem("reload:asset"))).toBe(entry);
});
