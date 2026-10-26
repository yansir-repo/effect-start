#!/usr/bin/env node
/**
 * Local D1, because `cf dev` keeps its state in ./.cloudflare/state.
 *
 *   node scripts/db-local.mjs migrate   apply ./migrations/*.sql through `cf d1 migrations apply --local`
 *   node scripts/db-local.mjs seed      load migrations/seed/seed.sql into the local SQLite file
 *
 * `cf … --local` prints its result but does not exit in this beta, so `migrate`
 * stops it once the JSON result is complete. Local D1 has no query endpoint;
 * `seed` writes the SQLite file directly (sqlite3 is a host dependency).
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { D1_DATABASE_ID as DB_ID } from "../cloudflare.config.ts";
const STATE = ".cloudflare/state";
const D1_DIR = path.join(STATE, "v3/d1/miniflare-D1DatabaseObject");

function migrate() {
  const child = spawn(
    "cf",
    ["d1", "migrations", "apply", DB_ID, "--local", "--persist-to", STATE],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let out = "";
  const done = (code) => {
    child.kill();
    process.stdout.write(out);
    process.exit(code);
  };
  const timer = setTimeout(() => done(1), 120_000);
  const onData = (chunk) => {
    out += chunk;
    if (/\]\s*$/.test(out) || /Error/.test(out)) {
      clearTimeout(timer);
      setTimeout(() => done(/Error|❌/.test(out) ? 1 : 0), 500);
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("exit", (code) => {
    clearTimeout(timer);
    process.stdout.write(out);
    process.exit(code ?? 1);
  });
}

function seed() {
  const sql = fs.readFileSync("migrations/seed/seed.sql");
  const dbs = fs.existsSync(D1_DIR)
    ? fs
        .readdirSync(D1_DIR)
        .filter((file) => file.endsWith(".sqlite") && file !== "metadata.sqlite")
    : [];
  if (dbs.length !== 1) {
    throw new Error(
      `expected one local D1 database in ${D1_DIR}, found ${dbs.length}; run db:migrate first`,
    );
  }
  const db = path.join(D1_DIR, dbs[0]);
  const result = spawnSync("sqlite3", [db], { input: sql, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || "sqlite3 failed");
  const count = spawnSync("sqlite3", [db, "SELECT COUNT(*) FROM tasks"], {
    encoding: "utf8",
  }).stdout.trim();
  console.log(`seeded ${db} (${count} tasks)`);
}

const command = process.argv[2];
if (command === "migrate") migrate();
else if (command === "seed") seed();
else {
  console.error("usage: node scripts/db-local.mjs migrate|seed");
  process.exit(2);
}
