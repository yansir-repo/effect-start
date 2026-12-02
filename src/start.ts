import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { gate } from "./app/server/runtime.ts";
import { freshNonce, withSecurityHeaders } from "./core/server/security-headers.ts";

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
