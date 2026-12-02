import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { gate } from "./app/server/runtime.ts";
import { SIGN_IN_ORIGINS } from "./core/shared/sign-in.ts";

/** Forms post to this origin; sign-in's redirect continues to the provider. */
const FORM_ACTION = `form-action 'self' ${SIGN_IN_ORIGINS.join(" ")}`;

/**
 * A fresh CSP nonce per request: 128 random bits, base64. The router stamps it
 * on every script it renders (`ssr.nonce`, `src/router.tsx`), and the root's
 * own inline scripts carry it (`__root.tsx`), so `script-src` needs no
 * `'unsafe-inline'`.
 */
const freshNonce = (): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

const withSecurityHeaders = (request: Request, response: Response, nonce: string): Response => {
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

/**
 * Request middleware: security headers wrap every response, then a log line,
 * the CSRF check and the session check, which answers the sign-in paths
 * itself and hands the verified user to everything downstream.
 */
const securityHeaders = createMiddleware({ type: "request" }).server(({ next, request }) => {
  const nonce = freshNonce();
  return Promise.resolve(next({ context: { nonce } })).then((result) =>
    result instanceof Response
      ? withSecurityHeaders(request, result, nonce)
      : { ...result, response: withSecurityHeaders(request, result.response, nonce) },
  );
});

const logRequest = createMiddleware({ type: "request" }).server(({ next, request }) => {
  console.log(`${request.method} ${new URL(request.url).pathname}`);
  return next();
});

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF is the request's provenance, not a token: every server-function call
 * and every unsafe-method request must be same-origin (`Sec-Fetch-Site`, else
 * `Origin`/`Referer`) before auth runs; a request with none of them is a
 * machine client and goes on to the Access check. Failure model, residual gap
 * and removal condition: docs/adr/0003-provenance-csrf.md.
 */
const csrf = createCsrfMiddleware({
  filter: ({ handlerType, request }) =>
    handlerType === "serverFn" || !SAFE_METHODS.has(request.method),
  allowRequestsWithoutOriginCheck: true,
});

const requireSession = createMiddleware({ type: "request" }).server(({ next, request }) =>
  // The one place a request becomes a `User`: sign-in paths and refusals are
  // answered here, and routes and the SSR loader read `context.user`.
  gate(request).then((verdict) =>
    verdict instanceof Response ? verdict : next({ context: { user: verdict } }),
  ),
);

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, logRequest, csrf, requireSession],
}));
