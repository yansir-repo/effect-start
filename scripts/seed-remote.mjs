#!/usr/bin/env node
/**
 * Seed a deployed **staging** D1 with the demo rows:
 * `node scripts/seed-remote.mjs staging`.
 *
 * The rows are `migrations/seed/seed.sql` (the one list of demo rows), owned
 * by the E2E identity (`E2E_EMAIL`, `scripts/session.mjs`); `INSERT OR
 * REPLACE`, so it is safe on every deploy. The E2E needs `seed-locked`
 * (global-setup refuses to run without it).
 *
 * Production is never seeded by a pipeline: it is refused here.
 */
import fs from "node:fs";
import path from "node:path";
import { d1Query } from "./d1-remote.mjs";
import { E2E_EMAIL } from "./session.mjs";

const target = process.argv[2];
if (target !== "staging") {
  console.error(
    "seed-remote: only `staging` is seeded (production data is never written by a script)",
  );
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const seed = fs.readFileSync(path.join(root, "migrations/seed/seed.sql"), "utf8");
if (!seed.includes(`'${E2E_EMAIL}'`)) {
  console.error(`seed-remote: seed.sql no longer names '${E2E_EMAIL}'; update this script`);
  process.exit(1);
}
d1Query(
  target,
  seed
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n"),
);
console.log("seed-remote: staging seeded for the E2E identity");
