#!/usr/bin/env node
/**
 * Production deploy, after a build wrote `.cloudflare/output`: remote D1
 * migrations first (they land before the code that needs them), then the
 * prebuilt Worker. `--dry-run` validates without applying or uploading.
 *
 * This is a plain node script, never a `vp run` task, on purpose. Failure
 * model: instantiating the Cloudflare Vite plugin clears `.cloudflare/output`,
 * and every `vp run`/`vp lint` loads `vite.config.ts` (and so the plugin). A
 * deploy started through `vp run` therefore deleted the build it was meant to
 * ship ("no root config found at .cloudflare/output/v0/config.json"). Nothing
 * here loads the Vite config. Removal condition: the plugin stops clearing its
 * output when the config is merely loaded.
 *
 * Workers Builds' deploy step runs `node scripts/deploy-prod.mjs`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { D1_DATABASE_ID } from "../cloudflare.config.ts";

const dryRun = process.argv.includes("--dry-run");

const run = (args) => {
  console.log(`$ cf ${args.join(" ")}`);
  const result = spawnSync("cf", args, { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

if (!fs.existsSync(".cloudflare/output/v0/config.json")) {
  console.error("deploy: no build output; run `vp run ci` (or `vp build`) first.");
  process.exit(1);
}

if (dryRun) {
  run(["d1", "migrations", "list", D1_DATABASE_ID]);
  run(["deploy", "--prebuilt", "--dry-run"]);
} else {
  run(["d1", "migrations", "apply", D1_DATABASE_ID]);
  run(["deploy", "--prebuilt"]);
}
