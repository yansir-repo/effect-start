import { expect, test } from "./fixtures.ts";

/**
 * Signed out (no session cookie): a page goes to the sign-in page, which runs
 * no script and offers Google; the RPC is refused. Signing in with Google and
 * signing out are proven on the built Worker (`scripts/worker-smoke.mjs`):
 * signing this run's shared session out would sign every parallel test out.
 */
test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a page goes to sign-in; the RPC answers 401", async ({ page, request }) => {
    await page.goto("/table?q=anything");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("sign-in-google")).toBeVisible();
    expect(await page.locator("script").count(), "the sign-in page runs no script").toBe(0);
    expect((await request.post("/api/rpc", { data: [] })).status()).toBe(401);
  });
});
