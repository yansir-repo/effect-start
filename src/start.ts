import { createMiddleware, createStart } from "@tanstack/react-start";
import { requireUser } from "./server/access.ts";

/**
 * Request middleware: a log line and the Worker-side Access check. The edge
 * redirects browsers to the Access login; this gate is the defense-in-depth
 * for direct requests (and turns a missing/invalid JWT into a plain 401).
 */
const logRequest = createMiddleware({ type: "request" }).server(({ next, request }) => {
  console.log(`${request.method} ${new URL(request.url).pathname}`);
  return next();
});

const requireAccess = createMiddleware({ type: "request" }).server(({ next, request }) =>
  requireUser(request).then(
    () => next(),
    () => new Response("Unauthorized", { status: 401 }),
  ),
);

export const startInstance = createStart(() => ({
  requestMiddleware: [logRequest, requireAccess],
}));
