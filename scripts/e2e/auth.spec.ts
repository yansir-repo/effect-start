import { base } from "./env.ts";
import { expect, test } from "./fixtures.ts";

/**
 * Signed out (no session cookie): a page goes to the sign-in page, which runs
 * no script and offers Google; the RPC is refused; the sign-in form reaches
 * Google. Sign-out and the allowlist are proven on the built Worker
 * (`scripts/worker-smoke.mjs`): signing this run's shared session out would
 * sign every parallel test out.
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

  test("Continue with Google reaches Google: the form's redirect passes the CSP", async ({
    page,
  }) => {
    // A browser checks a form submission's redirect against CSP `form-action`
    // before it requests the target, so a request to Google is the proof
    // (Chrome blocked it while `form-action` was only 'self'). Google's page
    // itself is not under test: it is stubbed where the engine lets a
    // redirected navigation be routed.
    await page.route("https://accounts.google.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" }),
    );
    await page.goto("/login");
    const google = page.waitForRequest((request) =>
      request.url().startsWith("https://accounts.google.com/"),
    );
    await page.getByTestId("sign-in-google").click();
    // The only way to Google from this page is the form's redirect.
    const request = await google;
    expect(new URL(request.url()).searchParams.get("redirect_uri"), "Google calls back here").toBe(
      `${new URL(base).origin}/api/auth/callback/google`,
    );
  });
});
