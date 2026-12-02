import { spawnSync } from "node:child_process";
import path from "node:path";
import { TARGETS } from "../cloudflare.config.ts";

const root = path.resolve(import.meta.dirname, "..");

/**
 * Run SQL on a deployed target's D1 (`cf d1 query`), staging only: a script
 * never writes production data. Exits the process on failure.
 */
export const d1Query = (target, sql) => {
  if (target !== "staging") {
    console.error(`d1-remote: refusing to write the ${target} database`);
    process.exit(1);
  }
  const result = spawnSync(
    path.join(root, "node_modules/.bin/cf"),
    ["d1", "query", TARGETS[target].d1.id, "--sql", sql],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
};
