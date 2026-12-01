#!/usr/bin/env node
/**
 * Seed a deployed **staging** D1 with the demo rows, owned by the E2E service
 * token's identity: `node scripts/seed-remote.mjs staging`.
 *
 * The rows are `migrations/seed/seed.sql` (the one list of demo rows; locally
 * they belong to `dev@local`) with the owner replaced by
 * `service:<CF_ACCESS_CLIENT_ID>`, the `User.id` `src/core/server/access.ts` gives
 * a service token. `INSERT OR IGNORE`, so it is safe on every deploy. The E2E
 * needs `seed-locked` (global-setup refuses to run without it).
 *
 * Production is never seeded by a pipeline: it is refused here.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TARGETS } from "../cloudflare.config.ts";
import { serviceToken } from "./access-env.mjs";

const target = process.argv[2];
if (target !== "staging") {
  console.error(
    "seed-remote: only `staging` is seeded (production data is never written by a script)",
  );
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const owner = `service:${serviceToken().id}`;
if (!/^service:[0-9a-z.]+$/.test(owner)) {
  console.error("seed-remote: unexpected service token id shape");
  process.exit(1);
}
const seed = fs.readFileSync(path.join(root, "migrations/seed/seed.sql"), "utf8");
if (!seed.includes("'dev@local'")) {
  console.error("seed-remote: seed.sql no longer names 'dev@local'; update this script");
  process.exit(1);
}
const sql = seed
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n")
  .replaceAll("'dev@local'", `'${owner}'`);

const result = spawnSync(
  path.join(root, "node_modules/.bin/cf"),
  ["d1", "query", TARGETS.staging.d1.id, "--sql", sql],
  { stdio: ["ignore", "ignore", "inherit"] },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`seed-remote: staging seeded for the E2E service identity`);
