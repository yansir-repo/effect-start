import type { User } from "./user.ts";

/**
 * A user's own agent conversation, owned by construction
 * (docs/adr/0013-think-chat-agent.md).
 *
 * The browser connects to `/agents/<kind>/me`; the Worker turns `me` into the
 * signed-in user's conversation name before the request reaches the agent
 * router, so no client ever names an object. The name is a hash of the owner:
 * it carries no email into a URL or a log, and an object can check that the
 * owner it is handed is the one it is named after (`claim`).
 */

/** The path prefix the agent router answers under (`routeAgentRequest`'s `prefix`). */
export const AGENT_PREFIX = "agents";

/** The name a browser connects with: always "my conversation". */
export const SELF = "me";

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The conversation name of an owner: SHA-256 of the owner's id, hex. */
export const conversationName = (owner: string): Promise<string> =>
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(`conversation:${owner}`)).then(hex);

/** `/agents/<kind>/<name>[/<rest>]`, or undefined for any other path. */
const agentPath = (url: URL) => {
  const match = /^\/agents\/([^/]+)\/([^/]+)(\/.*)?$/.exec(url.pathname);
  return match === null ? undefined : { kind: match[1]!, name: match[2]!, rest: match[3] ?? "" };
};

export const isAgentRequest = (request: Request): boolean =>
  new URL(request.url).pathname.startsWith(`/${AGENT_PREFIX}/`);

export interface AgentRoute {
  /** The one agent kind this Worker serves (its binding, kebab-cased by the router). */
  readonly kind: string;
  /** Hands the object its owner; false when the object is named after someone else. */
  readonly claim: (name: string, owner: User) => Promise<boolean>;
  /** The agent router, given the request with the owner's name in its path. */
  readonly forward: (request: Request) => Promise<Response | null>;
}

const refuse = (status: 403 | 404): Response =>
  new Response(null, { status, headers: { "cache-control": "private, no-store" } });

/**
 * A verified user's request under `/agents/`. Refused (404) unless it names this
 * Worker's agent kind and either `me` or the user's own conversation; refused
 * (403) when a WebSocket upgrade or an unsafe method comes from another origin
 * (the socket carries the session cookie, docs/adr/0003-provenance-csrf.md).
 */
export const routeAgent = (request: Request, user: User, route: AgentRoute): Promise<Response> => {
  const url = new URL(request.url);
  const path = agentPath(url);
  const crossOrigin =
    (request.headers.get("upgrade")?.toLowerCase() === "websocket" ||
      !["GET", "HEAD", "OPTIONS"].includes(request.method)) &&
    request.headers.get("origin") !== url.origin;
  if (crossOrigin) return Promise.resolve(refuse(403));
  if (path === undefined || path.kind !== route.kind) return Promise.resolve(refuse(404));
  return conversationName(user.id).then((own) =>
    path.name !== SELF && path.name !== own
      ? refuse(404)
      : route.claim(own, user).then((claimed) => {
          if (!claimed) return refuse(404);
          const target = new URL(url);
          target.pathname = `/${AGENT_PREFIX}/${path.kind}/${own}${path.rest}`;
          return route
            .forward(new Request(target, request))
            .then((response) => response ?? refuse(404));
        }),
  );
};
