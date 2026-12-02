import fs from "node:fs";
import { TARGETS } from "../../cloudflare.config.ts";
import { localSql } from "../d1-local.mjs";
import { d1Query } from "../d1-remote.mjs";
import { devVar, isLocal } from "../dev-vars.mjs";
import { newSession, sessionCookie } from "../session.mjs";
import { base, PREFIX, removeRows, rpc, SESSION_STATE, sessionHeader } from "./env.ts";

/**
 * Sign the E2E identity in (a session written the way Google sign-in writes
 * it, `scripts/session.mjs`), then check the server is up and authorized, the
 * demo rows exist, and no earlier run left rows behind.
 *
 * Locally the session goes to the local D1 and is signed with `.dev.vars`'
 * `BETTER_AUTH_SECRET`; on staging through `cf d1 query`, signed with
 * `STAGING_BETTER_AUTH_SECRET`. Production is never given a session or tested.
 */
const signIn = async () => {
  const { token, sql } = newSession();
  let secret: string;
  if (isLocal(base)) {
    localSql(sql);
    secret = devVar("BETTER_AUTH_SECRET");
  } else if (new URL(base).origin === new URL(TARGETS.staging.url).origin) {
    d1Query("staging", sql);
    secret = devVar("STAGING_BETTER_AUTH_SECRET");
  } else {
    throw new Error(`E2E runs locally or on staging only, not against ${base}`);
  }
  const cookie = await sessionCookie(token, secret, base);
  const state = {
    cookies: [
      {
        name: cookie.name,
        value: cookie.value,
        domain: new URL(base).hostname,
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: cookie.secure,
        sameSite: "Lax" as const,
      },
    ],
    origins: [],
  };
  fs.writeFileSync(SESSION_STATE, JSON.stringify(state), { mode: 0o600 });
};

/** Open the E2E user's conversation; resolves with the transcript length it is sent on connect. */
const connectConversation = (onOpen: (socket: WebSocket) => void = () => {}) =>
  new Promise<number>((resolve, reject) => {
    const url = new URL("/agents/chat-agent/me", base);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    // Node's WebSocket (undici) takes request headers: the session cookie, and
    // the Origin the Worker requires of a socket (docs/adr/0013-think-chat-agent.md).
    const socket = new WebSocket(url, {
      headers: { ...sessionHeader(), origin: new URL(base).origin },
    } as unknown as string[]);
    const timer = setTimeout(() => reject(new Error(`no conversation at ${url}`)), 15_000);
    socket.addEventListener("open", () => onOpen(socket));
    socket.addEventListener("error", () => reject(new Error(`conversation socket failed: ${url}`)));
    socket.addEventListener("message", (event) => {
      const frame = JSON.parse(String(event.data)) as { type: string; messages?: unknown[] };
      if (frame.type !== "cf_agent_chat_messages") return;
      clearTimeout(timer);
      socket.close();
      resolve(frame.messages?.length ?? 0);
    });
  });

/**
 * Every run starts from an empty conversation: the E2E user has one, shared by
 * every test (`chat.spec.ts`), and it would otherwise grow with every run,
 * here and on staging. Cleared, then read back empty on a new connection.
 */
const clearConversation = async () => {
  await connectConversation((socket) =>
    socket.send(JSON.stringify({ type: "cf_agent_chat_clear" })),
  );
  // The clear is applied by the object, not by the close: read until it shows.
  for (let attempt = 0; attempt < 20; attempt++) {
    if ((await connectConversation()) === 0) return;
  }
  throw new Error("the E2E conversation was not cleared");
};

export default async function globalSetup() {
  await signIn();
  const health = await fetch(base, { headers: sessionHeader(), redirect: "manual" }).catch(
    () => null,
  );
  if (health === null || health.status !== 200) {
    throw new Error(
      `No signed-in server at ${base} (status ${health?.status ?? "none"}); run \`vp run dev\` with .dev.vars`,
    );
  }
  const { tasks } = await rpc((client) => client.ListTasks({}));
  if (!tasks.some((task) => task.id === "seed-locked")) {
    throw new Error("seed-locked is required (SSR and table checks); run `vp run db:seed`");
  }
  await removeRows(PREFIX.trim());
  await clearConversation();
}
