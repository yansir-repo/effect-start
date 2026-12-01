import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { Exit } from "effect";
import { authenticate } from "./app/server/runtime.ts";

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
