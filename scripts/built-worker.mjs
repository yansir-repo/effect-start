/**
 * The built Worker under a local workerd (Miniflare): the exact
 * `.cloudflare/output` that `scripts/deploy.mjs` uploads, with a fresh D1
 * (every migration applied) in a temporary directory that `dispose` removes.
 * Shared by `worker-smoke.mjs` (Worker only, `dispatchFetch`) and
 * `perf-lab.mjs` (with the static assets served as the platform serves them,
 * `_headers` included).
 *
 * Sign-in is the artifact's own Better Auth: its secrets are test values here
 * (`BETTER_AUTH_URL` is the local origin), the allowlist is the E2E identity,
 * and `signIn()` writes a live session the way a Google sign-in would and
 * returns its signed cookie (`scripts/session.mjs`). Google is not called.
 * The chat agent's Durable Objects run on the same temporary storage, with the
 * scripted model (no provider is called either).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { convertV4MiniflareOptions, Miniflare, NoOpLog } from "miniflare";
import { E2E_EMAIL, newSession, sessionCookie } from "./session.mjs";

export const root = path.resolve(import.meta.dirname, "..");
/**
 * The Build Output the Cloudflare Vite plugin writes (`v1` since plugin
 * 2.0.0-rc.0): the root `cf deploy --prebuilt` reads, and the one Worker in it.
 * The one place this layout is named. `EFFECT_START_OUTPUT` points at a
 * snapshot of it instead: the deploy job copies the build aside, so checks
 * that load vite.config.ts (which clears `.cloudflare/output`) can run while
 * the snapshot is deployed.
 */
export const outputRoot = process.env.EFFECT_START_OUTPUT ?? path.join(root, ".cloudflare/output");
export const WORKER_IN_OUTPUT = "v1/workers/default";
export const output = path.join(outputRoot, WORKER_IN_OUTPUT);

/** The build's Worker config; exits when there is no build. */
export const builtConfig = (caller) => {
  const file = path.join(output, "worker.config.json");
  if (!fs.existsSync(file)) {
    console.error(`${caller}: no build output; run \`vp build\` first.`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
};

/** The statements of one SQL text: comment lines dropped, split on `;`. */
const statementsOf = (text) =>
  text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");

/** Run every statement of one SQL text, in order. */
const runSqlText = async (db, text) => {
  for (const statement of statementsOf(text)) await db.prepare(statement).run();
};

/** Run every statement of the given SQL files, in order. */
export const runSql = async (db, files) => {
  for (const file of files)
    for (const statement of statementsOf(fs.readFileSync(file, "utf8")))
      await db.prepare(statement).run();
};

/**
 * Every migration, in order (`migrations/*.sql`; never the seed).
 * `EFFECT_START_MIGRATIONS_DIR` points at another checkout's migrations:
 * `check-skew.mjs` boots the previous release's build on the schema the
 * current migrations produce.
 */
export const migrationFiles = () => {
  const dir = process.env.EFFECT_START_MIGRATIONS_DIR ?? path.join(root, "migrations");
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => path.join(dir, name));
};

/** The built Worker's origin under Miniflare, and its test sign-in secrets. */
export const LOCAL_ORIGIN = "http://localhost";
const TEST_SECRETS = {
  BETTER_AUTH_SECRET: "built-worker-test-secret-0123456789abcdef",
  GOOGLE_CLIENT_ID: "built-worker-test-client",
  GOOGLE_CLIENT_SECRET: "built-worker-test-client-secret",
};

export const bootBuiltWorker = async ({
  caller,
  assets = false,
  quiet = false,
  allowed = E2E_EMAIL,
}) => {
  const config = builtConfig(caller);
  const bundle = path.join(output, "bundle");
  const main = path.join(bundle, config.manifest.mainModule);
  // Every module of the bundle, main module first: workerd resolves imports
  // only among the modules it is given, and the build splits the Worker.
  const modules = [
    main,
    ...fs
      .readdirSync(bundle, { recursive: true, encoding: "utf8" })
      .map((file) => path.join(bundle, file))
      .filter((file) => file.endsWith(".js") && file !== main),
  ].map((file) => ({ type: "ESModule", path: file }));
  const textBindings = Object.fromEntries(
    Object.entries(config.env)
      .filter(([, binding]) => binding.type === "text")
      .map(([name, binding]) => [name, binding.value]),
  );
  // Every Durable Object the build binds, on SQLite storage as deployed.
  const durableObjects = Object.fromEntries(
    Object.entries(config.env)
      .filter(([, binding]) => binding.type === "durable-object")
      .map(([name, binding]) => [name, { className: binding.exportName, useSQLite: true }]),
  );
  const persist = fs.mkdtempSync(path.join(os.tmpdir(), `effect-start-${caller}-`));
  // Miniflare 5 takes the new options shape; the v4 shape converts losslessly
  // (the Cloudflare Vite plugin does the same).
  const mf = new Miniflare({
    ...convertV4MiniflareOptions({
      modules,
      modulesRoot: bundle,
      compatibilityDate: config.compatibilityDate,
      compatibilityFlags: config.compatibilityFlags,
      bindings: {
        ...textBindings,
        ...TEST_SECRETS,
        BETTER_AUTH_URL: LOCAL_ORIGIN,
        ALLOWED_EMAILS: allowed,
        // A built Worker under workerd never calls a model provider: the chat
        // agent runs the scripted model (src/app/server/scripted-model.ts).
        CHAT_MODEL: "scripted",
      },
      durableObjects,
      durableObjectsPersist: persist,
      d1Databases: { DB: config.env.DB.id },
      d1Persist: persist,
      ...(assets
        ? {
            assets: {
              directory: path.join(output, "assets"),
              routerConfig: { has_user_worker: true },
            },
          }
        : {}),
    }),
    // A measurement must not pay for printing the Worker's log lines.
    ...(quiet ? { log: new NoOpLog(), handleStructuredLogs: () => {} } : {}),
  });
  const dispose = () =>
    mf.dispose().finally(() => fs.rmSync(persist, { recursive: true, force: true }));
  // A failed boot still releases workerd and the temporary D1.
  const db = await mf
    .getD1Database("DB")
    .then((db) => runSql(db, migrationFiles()).then(() => db))
    .catch((error) => dispose().then(() => Promise.reject(error)));
  /** A live session of `email` (the E2E user), as a `cookie` request header value. */
  const signIn = async (email = E2E_EMAIL) => {
    const { token, sql } = newSession({ email });
    await runSqlText(db, sql);
    const cookie = await sessionCookie(token, TEST_SECRETS.BETTER_AUTH_SECRET, LOCAL_ORIGIN);
    return `${cookie.name}=${cookie.value}`;
  };
  return { mf, db, dispose, signIn };
};

/**
 * The build's route manifest (`tsrStartManifest`, what Start preloads per
 * route) and its page routes: every route whose own entry loads files (API
 * routes load none). A route's first load is the union over its lineage.
 */
export const startRoutes = async () => {
  const dir = path.join(output, "bundle", "assets");
  const file = fs.readdirSync(dir).find((name) => /^_tanstack-start-manifest_v-.*\.js$/.test(name));
  if (file === undefined) throw new Error("no Start route manifest in the Worker bundle");
  const { tsrStartManifest } = await import(pathToFileURL(path.join(dir, file)).href);
  const routes = tsrStartManifest().routes;
  const parentOf = new Map(
    Object.entries(routes).flatMap(([id, route]) =>
      (route.children ?? []).map((child) => [child, id]),
    ),
  );
  const lineage = (id) => (id === undefined ? [] : [id, ...lineage(parentOf.get(id))]);
  const files = (id) => [
    ...(routes[id].preloads ?? []),
    ...(routes[id].scripts ?? []).map((script) => script.attrs?.src).filter(Boolean),
  ];
  const pages = Object.keys(routes).filter((id) => id !== "__root__" && files(id).length > 0);
  /** The asset paths (`/assets/…`) the route's first load fetches. */
  const firstLoad = (id) => [...new Set(lineage(id).flatMap(files))];
  return { pages, firstLoad };
};

/** A built asset's path on disk, from its URL path (`/assets/x.js`). */
export const assetFile = (urlPath) => path.join(output, "assets", urlPath);
