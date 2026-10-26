import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { Exit } from "effect";
import { authenticate } from "./server/runtime.ts";

const withSecurityHeaders = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "private, no-store");
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  const url = new URL(request.url);
  const https = url.protocol === "https:";
  headers.set(
    "content-security-policy",
    https
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'"
      : "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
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
 * Request middleware: security headers wrap every response, then a log line
 * and the Worker-side Access check. The edge redirects browsers to the Access
 * login; this gate is the defense-in-depth for direct requests, and it hands
 * the verified user to everything downstream.
 */
const securityHeaders = createMiddleware({ type: "request" }).server(({ next, request }) =>
  Promise.resolve(next()).then((result) =>
    result instanceof Response
      ? withSecurityHeaders(request, result)
      : { ...result, response: withSecurityHeaders(request, result.response) },
  ),
);

const logRequest = createMiddleware({ type: "request" }).server(({ next, request }) => {
  console.log(`${request.method} ${new URL(request.url).pathname}`);
  return next();
});

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF is the request's provenance, not a token. Failure model: a page on
 * another origin makes the victim's browser send a state-changing request that
 * carries the Access cookie. The browser itself stamps that request with
 * `Sec-Fetch-Site: cross-site|same-site` (or, without Fetch Metadata, a foreign
 * `Origin`/`Referer`), and the attacker's page cannot remove or forge either,
 * so anything that is not `same-origin` gets 403 before auth runs.
 *
 * A request with none of the three headers is not browser-originated (every
 * browser with Fetch Metadata or Origin-on-POST sends them), so it is allowed
 * through to `requireUser`: it is a machine client (`curl`, the E2E/smoke RPC
 * client, an Access service token) that must hold its own credential. The
 * residual gap is a legacy browser that sends neither Fetch Metadata nor
 * `Origin` on a cross-site POST; there the only defence is the SameSite
 * attribute configured on the Access application's `CF_Authorization` cookie.
 *
 * Scope: every server-function call (Start's RPC transport, any method) and
 * every unsafe method on any route, which covers `/api/rpc` and
 * `/api/telemetry`. Safe-method page/route loads are not checked: they are
 * read-only, and cross-origin reads are already blocked by the absent CORS.
 */
const csrf = createCsrfMiddleware({
  filter: ({ handlerType, request }) =>
    handlerType === "serverFn" || !SAFE_METHODS.has(request.method),
  allowRequestsWithoutOriginCheck: true,
});

const requireAccess = createMiddleware({ type: "request" }).server(({ next, request }) => {
  // The one place a request becomes a `User`: routes and server functions read
  // `context.user` instead of verifying the JWT again.
  return authenticate(request).then((exit) =>
    Exit.isSuccess(exit)
      ? next({ context: { user: exit.value } })
      : new Response("Unauthorized", { status: 401 }),
  );
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, logRequest, csrf, requireAccess],
}));
