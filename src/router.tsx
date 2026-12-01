import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import { routeTree } from "./routeTree.gen";

/**
 * On the server, the router is created per request after the global request
 * middleware, so it reads that request's CSP nonce (`src/start.ts`) and stamps
 * it on the scripts it renders. It must be given at creation: a nonce set
 * later does not reach the hydration scripts (TanStack/router issue 8789). In the
 * browser there is no nonce to give.
 */
export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    ssr: { nonce: getGlobalStartContext()?.nonce },
  });
}
