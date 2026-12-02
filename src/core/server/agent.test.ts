import { describe, expect, it } from "vitest";
import { conversationName, routeAgent, type AgentRoute } from "./agent.ts";

/**
 * A user reaches only their own conversation (docs/adr/0013-think-chat-agent.md):
 * `me` and the user's own name are rewritten to the name the object is named
 * after; any other name, kind or origin is refused before the agent router.
 */

const ORIGIN = "https://app.example";
const alice = { id: "alice@example.com" };

const route = (claimed = true) => {
  const forwarded: Array<string> = [];
  const routes: AgentRoute = {
    kind: "chat-agent",
    claim: () => Promise.resolve(claimed),
    forward: (request) => {
      forwarded.push(new URL(request.url).pathname);
      return Promise.resolve(new Response("ok"));
    },
  };
  return { routes, forwarded };
};

const socket = (path: string, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { headers: { upgrade: "websocket", origin } });

describe("routeAgent", () => {
  it("rewrites me to the user's own conversation, rest of the path kept", async () => {
    const { routes, forwarded } = route();
    const own = await conversationName(alice.id);
    expect((await routeAgent(socket("/agents/chat-agent/me"), alice, routes)).status).toBe(200);
    expect(
      (await routeAgent(new Request(`${ORIGIN}/agents/chat-agent/me/get-messages`), alice, routes))
        .status,
    ).toBe(200);
    expect(forwarded).toEqual([
      `/agents/chat-agent/${own}`,
      `/agents/chat-agent/${own}/get-messages`,
    ]);
  });

  it("names an owner by a hash: no email in a path, one name per owner", async () => {
    const name = await conversationName(alice.id);
    expect(name).toMatch(/^[0-9a-f]{64}$/);
    expect(name).not.toBe(await conversationName("bob@example.com"));
  });

  it("refuses another user's conversation, another kind and a failed claim", async () => {
    const bob = await conversationName("bob@example.com");
    const { routes, forwarded } = route();
    expect((await routeAgent(socket(`/agents/chat-agent/${bob}`), alice, routes)).status).toBe(404);
    expect((await routeAgent(socket("/agents/other-agent/me"), alice, routes)).status).toBe(404);
    expect(
      (await routeAgent(socket("/agents/chat-agent/me"), alice, route(false).routes)).status,
    ).toBe(404);
    expect(forwarded).toEqual([]);
  });

  it("refuses a socket or an unsafe method from another origin", async () => {
    const { routes, forwarded } = route();
    expect(
      (await routeAgent(socket("/agents/chat-agent/me", "https://evil.example"), alice, routes))
        .status,
    ).toBe(403);
    expect(
      (
        await routeAgent(
          new Request(`${ORIGIN}/agents/chat-agent/me`, { method: "POST" }),
          alice,
          routes,
        )
      ).status,
    ).toBe(403);
    expect(forwarded).toEqual([]);
  });
});
