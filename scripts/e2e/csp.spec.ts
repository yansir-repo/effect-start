import { expect, test } from "./fixtures.ts";

/**
 * The document runs under its CSP without a violation: every inline script the
 * router or the root renders carries the request's nonce (`src/start.ts`). The
 * policy is sent over HTTPS only, so this proves it against a deployed target
 * (staging) and is trivially true against the local http dev server.
 */
test("CSP: loading and hydrating the pages violates nothing", async ({ page, ready }) => {
  await page.addInitScript(() => {
    const seen: Array<string> = [];
    (window as unknown as { cspViolations: Array<string> }).cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (event) => {
      seen.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  for (const path of ["/", "/table"]) {
    await ready(path);
    expect(
      await page.evaluate(
        () => (window as unknown as { cspViolations: Array<string> }).cspViolations,
      ),
      `CSP violations on ${path}`,
    ).toEqual([]);
  }
});
