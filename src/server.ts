import start from "@tanstack/react-start/server-entry";
import { getAgentByName, routeAgentRequest } from "agents";
import { gate } from "./app/server/runtime.ts";
import { AGENT_PREFIX, isAgentRequest, routeAgent } from "./core/server/agent.ts";
import { freshNonce, withSecurityHeaders } from "./core/server/security-headers.ts";

import type { ChatAgent } from "./app/server/chat-agent.ts";

export { ChatAgent } from "./app/server/chat-agent.ts";

/**
 * The Worker entry (`cloudflare.config.ts` `entrypoint`). `/agents/*` is the chat
 * agent's (docs/adr/0013-think-chat-agent.md): the same session verdict as every
 * route (`gate`), then only the signed-in user's own conversation; everything
 * else is TanStack Start. A WebSocket upgrade's 101 is returned as it is; every
 * other agent response gets the Worker's security headers.
 */
const chatRequest = (request: Request, env: Cloudflare.Env): Promise<Response> =>
  gate(request).then((verdict) =>
    verdict instanceof Response
      ? verdict
      : routeAgent(request, verdict, {
          kind: "chat-agent",
          claim: (name, owner) =>
            // The generated Env names the binding, not its class.
            getAgentByName(env.ChatAgent as DurableObjectNamespace<ChatAgent>, name).then((agent) =>
              agent.claim(owner.id),
            ),
          forward: (routed) => routeAgentRequest(routed, env, { prefix: AGENT_PREFIX }),
        }).then((response) =>
          response.status === 101 ? response : withSecurityHeaders(request, response, freshNonce()),
        ),
  );

export default {
  fetch: (request: Request, env: Cloudflare.Env) =>
    isAgentRequest(request) ? chatRequest(request, env) : start.fetch(request),
};
