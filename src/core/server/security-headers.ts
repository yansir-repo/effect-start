import { SIGN_IN_ORIGINS } from "../shared/sign-in.ts";

/**
 * The response headers every Worker response carries: the Start request middleware
 * (`src/start.ts`) and the agent route (`src/server.ts`) both apply them, so the
 * policy is written once.
 */

/** Forms post to this origin; sign-in's redirect continues to the provider. */
const FORM_ACTION = `form-action 'self' ${SIGN_IN_ORIGINS.join(" ")}`;

/**
 * A fresh CSP nonce per request: 128 random bits, base64. The router stamps it
 * on every script it renders (`ssr.nonce`, `src/router.tsx`), and the root's
 * own inline scripts carry it (`__root.tsx`), so `script-src` needs no
 * `'unsafe-inline'`.
 */
export const freshNonce = (): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

export const withSecurityHeaders = (
  request: Request,
  response: Response,
  nonce: string,
): Response => {
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "private, no-store");
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  // Which build answered: a deploy is settled when every response names it.
  headers.set("x-build", __BUILD__);
  const url = new URL(request.url);
  const https = url.protocol === "https:";
  headers.set(
    "content-security-policy",
    https
      ? // style-src keeps 'unsafe-inline' for style attributes in server-rendered
        // markup (Ark/zag parts carry `style="…"`); scripts are nonce-only.
        `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; ${FORM_ACTION}`
      : `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; ${FORM_ACTION}`,
  );
  if (https) {
    headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
