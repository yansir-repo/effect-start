#!/usr/bin/env node
/**
 * The built Worker, booted locally: the exact `.cloudflare/output` that
 * `scripts/deploy.mjs` uploads, under a real workerd (Miniflare), with a
 * real D1 that has every migration applied. Every other test runs modules;
 * this asks whether the artifact the deploy ships can start and answer.
 *
 * It runs inside `vp run ci`, right after `vp build` (so CI, `verify`, the
 * pre-push hook and the deploy workflow all run it before anything
 * is deployed). It is a plain script, not a Vitest file: `test` must pass on a
 * checkout with no build output.
 *
 * Deterministic by construction:
 *  - no port: requests go to the Worker through `dispatchFetch`;
 *  - a fresh D1 every run, in a temporary directory removed at the end;
 *  - no account, token or remote binding: nothing here can reach Cloudflare.
 *
 * Sign-in is the artifact's own Better Auth with test secrets
 * (`bootBuiltWorker`): a request without a session is sent to /login or
 * refused, a session of an address off the allowlist is refused, and the
 * smoke's own requests carry a live session of the E2E identity, written the
 * way a Google sign-in writes it. Google itself is not called.
 *
 * Prints one witness line, `{"ok":true,...}`, after its last assertion.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { TasksRpcs } from "../src/tasks/shared/rpc.ts";
import { bootBuiltWorker, LOCAL_ORIGIN, output } from "./built-worker.mjs";
import { E2E_EMAIL } from "./session.mjs";

const BASE = LOCAL_ORIGIN;

// The artifact under workerd, every migration applied to a fresh D1.
const { mf, db, dispose: stop, signIn } = await bootBuiltWorker({ caller: "worker-smoke" });

const smoke = async () => {
  // The demo row the E2E user owns.
  await db
    .prepare(
      `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
       VALUES ('smoke-seed', ?, 'Smoke seed', '2026-12-31T00:00:00.000Z', 'low', 0, 0, 1, '2026-01-01T00:00:00.000Z')`,
    )
    .bind(E2E_EMAIL)
    .run();

  const anonymous = (input, init) =>
    mf.dispatchFetch(new URL(String(input), BASE).toString(), { redirect: "manual", ...init });

  // 0. Sign-in. Without a session a page goes to /login and the RPC is refused.
  const document = { headers: { accept: "text/html", "sec-fetch-dest": "document" } };
  const signedOut = await anonymous("/", document);
  assert.equal(signedOut.status, 302, "a page without a session redirects");
  assert.equal(signedOut.headers.get("location"), "/login");
  const login = await anonymous("/login");
  const loginHtml = await login.text();
  assert.equal(login.status, 200, "the sign-in page is public");
  assert.ok(loginHtml.includes('action="/login/google"'), "the sign-in page offers Google");
  assert.ok(!/<script/i.test(loginHtml), "the sign-in page runs no script");
  assert.equal(
    (await anonymous("/api/rpc", { method: "POST", body: "[]" })).status,
    401,
    "the RPC without a session is refused",
  );
  const google = await anonymous("/login/google", {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
  });
  assert.equal(google.status, 302, "starting Google sign-in redirects");
  assert.match(google.headers.get("location") ?? "", /^https:\/\/accounts\.google\.com\//);
  assert.ok(google.headers.getSetCookie().length > 0, "with Better Auth's state cookie");
  // Every Better Auth cookie, the session's included, is SameSite=Lax: a
  // cross-site POST never carries the credential (docs/adr/0003-provenance-csrf.md).
  for (const cookie of google.headers.getSetCookie()) {
    assert.match(cookie, /;\s*SameSite=Lax/i, "Better Auth's cookies are SameSite=Lax");
  }
  // A live session of an address off the allowlist is refused.
  const stranger = await signIn("stranger@example.com");
  const refused = await anonymous("/", { headers: { ...document.headers, cookie: stranger } });
  assert.equal(refused.status, 403, "a session off the allowlist is not allowed");
  // Signing out ends the session.
  const leaving = await signIn();
  const out = await anonymous("/logout", {
    method: "POST",
    headers: { cookie: leaving, "sec-fetch-site": "same-origin" },
  });
  assert.equal(out.status, 302);
  assert.equal(out.headers.get("location"), "/login");
  assert.equal(
    (await anonymous("/", { headers: { ...document.headers, cookie: leaving } })).status,
    302,
    "a signed-out session no longer opens the page",
  );

  // Everything below is the signed-in E2E user.
  const cookie = await signIn();
  const fetchWorker = (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("cookie", cookie);
    return mf.dispatchFetch(new URL(String(input), BASE).toString(), { ...init, headers });
  };

  // 1. SSR: the document renders the user's row, with the security headers.
  const home = await fetchWorker("/");
  const html = await home.text();
  assert.equal(home.status, 200, "GET / answers 200");
  assert.ok(html.includes("Smoke seed"), "SSR renders the seeded row");
  assert.ok(html.includes('data-testid="create-form"'), "SSR renders the form");
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.equal(home.headers.get("cache-control"), "private, no-store");

  // 1a. Over HTTPS the CSP admits scripts by nonce only: a fresh nonce per
  // request, carried by every inline script of that document.
  const secure = async () => {
    const response = await mf.dispatchFetch("https://localhost/", { headers: { cookie } });
    const policy = response.headers.get("content-security-policy") ?? "";
    const scriptSrc = /script-src[^;]*/.exec(policy)?.[0] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(scriptSrc)?.[1];
    return { scriptSrc, nonce, page: await response.text() };
  };
  const first = await secure();
  const second = await secure();
  assert.ok(first.nonce, "script-src carries a nonce");
  assert.ok(!first.scriptSrc.includes("'unsafe-inline'"), "script-src has no 'unsafe-inline'");
  assert.notEqual(first.nonce, second.nonce, "every request gets a fresh nonce");
  const inline = [...first.page.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)].map((m) => m[1]);
  assert.ok(inline.length > 0, "the document has inline scripts");
  for (const attributes of inline) {
    assert.ok(
      attributes.includes(`nonce="${first.nonce}"`),
      "every inline script carries the nonce",
    );
  }

  // 1b. The stale-asset guard, as the built Worker renders it (minified), runs
  // alone: a same-origin script the server answers 404 for reloads the tab
  // once, never twice; one the server still has does not reload.
  const guard = [
    ...html.matchAll(/<script[^>]*>([^<]*addEventListener\("error"[^<]*)<\/script>/g),
  ].map((m) => m[1]);
  assert.equal(guard.length, 1, "the document carries the stale-asset guard");
  const store = new Map();
  const listeners = new Map();
  let reloads = 0;
  const location = { href: `${BASE}/`, origin: new URL(BASE).origin, reload: () => (reloads += 1) };
  runInNewContext(guard[0].replaceAll("&quot;", '"').replaceAll("&amp;", "&"), {
    window: {
      location,
      sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    },
    location,
    URL,
    addEventListener: (type, handler) => listeners.set(type, handler),
    requestAnimationFrame: (frame) => frame(),
    fetch: (url) => Promise.resolve({ status: url.endsWith("/gone.js") ? 404 : 200 }),
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const listener = (event) => listeners.get("error")(event);
  listener({ target: { tagName: "SCRIPT", src: `${BASE}/assets/here.js` } });
  await settle();
  assert.equal(reloads, 0, "a file the server has does not reload");
  listener({ target: { tagName: "SCRIPT", src: `${BASE}/assets/gone.js` } });
  await settle();
  listener({ target: { tagName: "SCRIPT", src: `${BASE}/assets/gone.js` } });
  await settle();
  assert.equal(reloads, 1, "a missing asset reloads once, not in a loop");

  // 2. Every asset the document references was built.
  const referenced = [...html.matchAll(/(?:href|src)="\/assets\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(referenced.length > 0, "the document references built assets");
  for (const asset of referenced) {
    assert.ok(
      fs.existsSync(path.join(output, "assets", "assets", asset)),
      `referenced asset exists in the build: ${asset}`,
    );
  }

  // 3. The RPC contract over the real JSON wire.
  const rpc = (program) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(TasksRpcs);
        return yield* program(client);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          RpcClient.layerProtocolHttp({ url: `${BASE}/api/rpc` }).pipe(
            Layer.provide(
              FetchHttpClient.layer.pipe(
                Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchWorker)),
              ),
            ),
            Layer.provide(RpcSerialization.layerJson),
          ),
        ),
      ),
    );
  const created = await rpc((client) =>
    client.CreateTask({
      input: { title: "Smoke task", due: new Date("2026-12-31T00:00:00.000Z"), priority: "high" },
      commandId: "smoke-create",
    }),
  );
  const listed = await rpc((client) => client.ListTasks({}));
  assert.deepEqual(
    listed.tasks.map((task) => task.title),
    ["Smoke seed", "Smoke task"],
    "ListTasks returns the seeded and the created row, in order",
  );
  const toggled = await rpc((client) =>
    client.ToggleTask({ id: created.id, expectedVersion: created.version }),
  );
  assert.equal(toggled.done, true, "ToggleTask persists");
  await rpc((client) => client.DeleteTask({ id: created.id, expectedVersion: toggled.version }));
  assert.equal((await rpc((client) => client.ListTasks({}))).total, 1, "DeleteTask persists");

  // 4. A cross-site write is refused before it reaches the RPC.
  const crossSite = await fetchWorker("/api/rpc", {
    method: "POST",
    headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" },
    body: "[]",
  });
  assert.equal(crossSite.status, 403, "cross-site write is refused");

  // 4b. A client of another build is refused with this build's contract.
  const otherBuild = await fetchWorker("/api/rpc", {
    method: "POST",
    headers: { "x-rpc-contract": "another-build", "content-type": "application/json" },
    body: "[]",
  });
  assert.equal(otherBuild.status, 409, "another contract is refused");
  assert.match(otherBuild.headers.get("x-rpc-contract") ?? "", /^[0-9a-f]{16}$/);

  // 5. The CSV server route, and the table route server-rendered with its rows.
  const csv = await (await fetchWorker("/api/export")).text();
  assert.match(csv, /^id,title,due,priority,done,locked,createdAt\nsmoke-seed,Smoke seed,/);
  const table = await fetchWorker("/table");
  assert.equal(table.status, 200, "GET /table answers 200");
  assert.ok(
    (await table.text()).includes('data-testid="table-task-smoke-seed"'),
    "SSR renders the table row",
  );

  // 6. The chat agent (docs/adr/0013-think-chat-agent.md): only the signed-in
  // user's own conversation, same-origin; its turns write through the RPC.
  const upgrade = { upgrade: "websocket", origin: BASE };
  const agentStatus = async (path, headers) =>
    (await mf.dispatchFetch(new URL(path, BASE).toString(), { headers })).status;
  assert.equal(await agentStatus("/agents/chat-agent/me", upgrade), 401, "no session, no socket");
  assert.equal(
    await agentStatus("/agents/chat-agent/me", {
      ...upgrade,
      cookie,
      origin: "https://elsewhere.example",
    }),
    403,
    "a socket from another origin is refused",
  );
  assert.equal(
    await agentStatus("/agents/chat-agent/another-conversation", { ...upgrade, cookie }),
    404,
    "no one else's conversation",
  );
  const opened = await mf.dispatchFetch(new URL("/agents/chat-agent/me", BASE).toString(), {
    headers: { ...upgrade, cookie },
  });
  assert.equal(opened.status, 101, "the user's own conversation opens");
  const socket = opened.webSocket;
  socket.accept();
  /** One user message, answered by the scripted model; resolves when the turn ends. */
  const turn = (id, text) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`chat turn ${id} did not end`)), 30_000);
      const onMessage = (event) => {
        const frame = JSON.parse(event.data);
        if (frame.type !== "cf_agent_use_chat_response" || frame.id !== id || !frame.done) return;
        clearTimeout(timer);
        socket.removeEventListener("message", onMessage);
        resolve(frame);
      };
      socket.addEventListener("message", onMessage);
      socket.send(
        JSON.stringify({
          id,
          type: "cf_agent_use_chat_request",
          init: {
            method: "POST",
            body: JSON.stringify({
              trigger: "submit-message",
              messages: [{ id: `${id}-user`, role: "user", parts: [{ type: "text", text }] }],
            }),
          },
        }),
      );
    });
  await turn("smoke-create", 'Create a task titled "Smoke agent".');
  await turn("smoke-done", 'Mark the task "Smoke agent" as done.');
  socket.close();
  const agentRow = await db
    .prepare("SELECT owner, done, version FROM tasks WHERE title = 'Smoke agent'")
    .first();
  assert.deepEqual(
    agentRow,
    { owner: E2E_EMAIL, done: 1, version: 2 },
    "the agent created the task for its owner, then toggled it with the version it read",
  );

  console.log(
    JSON.stringify({
      ok: true,
      assets: referenced.length,
      rows: listed.total,
      crossSite: crossSite.status,
      agent: agentRow.version,
    }),
  );
};

await smoke().then(stop, (error) =>
  stop().then(() => {
    console.error(error);
    process.exit(1);
  }),
);
