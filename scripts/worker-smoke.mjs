#!/usr/bin/env node
/**
 * The built Worker, booted locally: the exact `.cloudflare/output` that
 * `scripts/deploy-prod.mjs` uploads, under a real workerd (Miniflare), with a
 * real D1 that has every migration applied. Every other test runs modules;
 * this asks whether the artifact the deploy ships can start and answer.
 *
 * It runs inside `vp run ci`, right after `vp build` (so CI, `verify`, the
 * pre-push hook and the Workers Builds build step all run it before anything
 * is deployed). It is a plain script, not a Vitest file: `test` must pass on a
 * checkout with no build output.
 *
 * Deterministic by construction:
 *  - no port: requests go to the Worker through `dispatchFetch`;
 *  - a fresh D1 every run, in a temporary directory removed at the end;
 *  - no account, token or remote binding: nothing here can reach Cloudflare.
 *
 * Not covered: Cloudflare Access. The artifact's `DEV_AUTH` binding is "0";
 * the smoke overrides it to "1" so a localhost request is the development
 * user (`requireUser` still checks the hostname). The JWT path needs a real
 * Access team and is exercised against the deployed Worker only.
 *
 * Prints one witness line, `{"ok":true,...}`, after its last assertion.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { TasksRpcs } from "../src/shared/rpc.ts";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, ".cloudflare/output/v0/workers/default");
if (!fs.existsSync(path.join(output, "worker.config.json"))) {
  console.error("worker-smoke: no build output; run `vp build` first.");
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(path.join(output, "worker.config.json"), "utf8"));

const persist = fs.mkdtempSync(path.join(os.tmpdir(), "effect-start-smoke-"));
const BASE = "http://localhost";

const textBindings = Object.fromEntries(
  Object.entries(config.env)
    .filter(([, binding]) => binding.type === "text")
    .map(([name, binding]) => [name, binding.value]),
);

/**
 * Every module of the bundle, main module first: workerd resolves imports only
 * among the modules it is given, and the build splits the Worker into chunks.
 */
const bundle = path.join(output, "bundle");
const main = path.join(bundle, config.manifest.mainModule);
const modules = [
  main,
  ...fs
    .readdirSync(bundle, { recursive: true, encoding: "utf8" })
    .map((file) => path.join(bundle, file))
    .filter((file) => file.endsWith(".js") && file !== main),
].map((file) => ({ type: "ESModule", path: file }));

// Miniflare 5 takes the new options shape; the v4 shape converts losslessly
// (the Cloudflare Vite plugin does the same).
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules,
    modulesRoot: bundle,
    compatibilityDate: config.compatibilityDate,
    compatibilityFlags: config.compatibilityFlags,
    bindings: { ...textBindings, DEV_AUTH: "1" },
    d1Databases: { DB: config.env.DB.id },
    d1Persist: persist,
  }),
);

const stop = () => mf.dispose().finally(() => fs.rmSync(persist, { recursive: true, force: true }));

const smoke = async () => {
  // Every migration, in order, then the demo row the development user owns.
  const db = await mf.getD1Database("DB");
  const migrations = path.join(root, "migrations");
  for (const file of fs
    .readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const statements = fs
      .readFileSync(path.join(migrations, file), "utf8")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter((statement) => statement !== "");
    for (const statement of statements) await db.prepare(statement).run();
  }
  await db
    .prepare(
      `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
       VALUES ('smoke-seed', 'dev@local', 'Smoke seed', '2026-12-31T00:00:00.000Z', 'low', 0, 0, 1, '2026-01-01T00:00:00.000Z')`,
    )
    .run();

  const fetchWorker = (input, init) =>
    mf.dispatchFetch(new URL(String(input), BASE).toString(), init);

  // 1. SSR: the document renders the user's row, with the security headers.
  const home = await fetchWorker("/");
  const html = await home.text();
  assert.equal(home.status, 200, "GET / answers 200");
  assert.ok(html.includes("Smoke seed"), "SSR renders the seeded row");
  assert.ok(html.includes('data-testid="create-form"'), "SSR renders the form");
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.equal(home.headers.get("cache-control"), "private, no-store");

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

  // 5. The CSV server route and the selective-SSR table route.
  const csv = await (await fetchWorker("/api/export")).text();
  assert.match(csv, /^id,title,due,priority,done,locked,createdAt\nsmoke-seed,Smoke seed,/);
  assert.equal((await fetchWorker("/table")).status, 200, "GET /table answers 200");

  console.log(
    JSON.stringify({
      ok: true,
      assets: referenced.length,
      rows: listed.total,
      crossSite: crossSite.status,
    }),
  );
};

await smoke().then(stop, (error) =>
  stop().then(() => {
    console.error(error);
    process.exit(1);
  }),
);
