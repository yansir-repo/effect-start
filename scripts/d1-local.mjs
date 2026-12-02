import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
/** Where `vp dev` (Miniflare) persists the local D1. */
export const STATE = path.join(root, ".cloudflare/state");
const D1_DIR = path.join(STATE, "v3/d1/miniflare-D1DatabaseObject");

/** The local D1's SQLite file; throws when there is not exactly one. */
export const localDatabase = () => {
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
  return path.join(D1_DIR, dbs[0]);
};

/**
 * Run SQL on the local D1, writing the SQLite file directly (`sqlite3` is a
 * host dependency): local D1 has no query endpoint. Returns stdout.
 */
export const localSql = (sql) => {
  const result = spawnSync("sqlite3", [localDatabase()], { input: sql, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || "sqlite3 failed");
  return result.stdout;
};
