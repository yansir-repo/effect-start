import { createMiddleware, createStart } from "@tanstack/react-start";
import { requireUser } from "./server/access.ts";

const withSecurityHeaders = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "private, no-store");
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set(
    "content-security-policy",
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  );
  if (new URL(request.url).protocol === "https:") {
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
 * login; this gate is the defense-in-depth for direct requests.
 */
const securityHeaders = createMiddleware({ type: "request" }).server(
  ({ next, request }) =>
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

const requireAccess = createMiddleware({ type: "request" }).server(({ next, request }) => {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }
  return requireUser(request).then(
    () => next(),
    () => new Response("Unauthorized", { status: 401 }),
  );
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, logRequest, requireAccess],
}));
