import { createMiddleware, createStart } from "@tanstack/react-start";
import { requireUser } from "./server/access.ts";

const CSRF_COOKIE = "pk_csrf";

const cookieValue = (request: Request, name: string): string | undefined => {
  const cookie = request.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookie);
  return match?.[1];
};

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
  // Double-submit CSRF cookie: readable by the client, checked against the
  // `x-csrf-token` header only for the cookie-authenticated RPC endpoint.
  if (
    request.method === "GET" &&
    !url.pathname.startsWith("/api/") &&
    cookieValue(request, CSRF_COOKIE) === undefined
  ) {
    const secure = https ? "; Secure" : "";
    headers.append(
      "set-cookie",
      `${CSRF_COOKIE}=${crypto.randomUUID()}; Path=/; SameSite=Strict${secure}`,
    );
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
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== url.origin) {
    return new Response("Forbidden", { status: 403 });
  }
  // Cookie-authenticated browser RPC must echo the double-submit token. Machine
  // clients (service token, no cookie) intentionally skip this check.
  if (url.pathname.startsWith("/api/rpc") && request.method !== "GET") {
    const cookie = cookieValue(request, CSRF_COOKIE);
    if (cookie !== undefined && request.headers.get("x-csrf-token") !== cookie) {
      return new Response("Forbidden", { status: 403 });
    }
  }
  return requireUser(request).then(
    () => next(),
    () => new Response("Unauthorized", { status: 401 }),
  );
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, logRequest, requireAccess],
}));
