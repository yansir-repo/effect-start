#!/usr/bin/env node
/**
 * Deploy the last build to a target: `node scripts/deploy.mjs <staging|production> [--dry-run]`.
 *
 * One build, every target. The output `vp build` wrote is deployed as is,
 * with only the target's Worker `name` and `env` swapped in (from `TARGETS`
 * and `workerEnv` in cloudflare.config.ts), in a temporary copy, so the code
 * staging tested is the code production runs. For production the swap must be
 * a no-op: a build whose own config is not production's is refused.
 *
 * Order: the target's remote D1 migrations first, then the Worker. Migrations
 * are expand/contract (docs/adr/0009-two-builds-coexist.md), so the previous
 * code keeps working while the new one propagates. `--dry-run` lists pending
 * migrations and validates the upload without applying either.
 *
 * A plain node script, never a `vp run` task: loading `vite.config.ts`
 * instantiates the Cloudflare plugin, which clears `.cloudflare/output`, so a
 * deploy started through `vp run` would delete the build it ships. Removal
 * condition: the plugin stops clearing its output when the config is loaded.
 *
 * The deploy workflow (.github/workflows/deploy.yml) runs it for staging, then
 * the E2E against staging, then for production.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TARGETS, workerEnv } from "../cloudflare.config.ts";
import { outputRoot, WORKER_IN_OUTPUT } from "./built-worker.mjs";

const [target, ...flags] = process.argv.slice(2);
const dryRun = flags.includes("--dry-run");
if (!Object.hasOwn(TARGETS, target ?? "")) {
  console.error(
    `deploy: usage: node scripts/deploy.mjs <${Object.keys(TARGETS).join("|")}> [--dry-run]`,
  );
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const output = outputRoot;
const workerConfig = path.join(output, WORKER_IN_OUTPUT, "worker.config.json");
if (!fs.existsSync(workerConfig)) {
  console.error("deploy: no build output; run `vp run ci` (or `vp build`) first.");
  process.exit(1);
}

/**
 * The project's own `cf` (pinned in the lockfile), never one from PATH: a plain
 * `node` process has no `node_modules/.bin` on PATH.
 */
const CF = path.join(root, "node_modules/.bin/cf");
const run = (args, cwd = root) => {
  console.log(`$ cf ${args.join(" ")}${cwd === root ? "" : `   (in ${cwd})`}`);
  const result = spawnSync(CF, args, { stdio: "inherit", cwd });
  if (result.error !== undefined) {
    console.error(`deploy: could not start ${CF}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const built = JSON.parse(fs.readFileSync(workerConfig, "utf8"));
const retarget = { name: TARGETS[target].worker, env: workerEnv(target, true) };
if (target === "production") {
  const same =
    built.name === retarget.name && JSON.stringify(built.env) === JSON.stringify(retarget.env);
  if (!same) {
    console.error(
      "deploy: the build's own Worker config is not production's (cloudflare.config.ts drifted?)",
    );
    process.exit(1);
  }
}

const tree = fs.mkdtempSync(path.join(os.tmpdir(), `effect-start-deploy-${target}-`));
fs.cpSync(output, path.join(tree, ".cloudflare/output"), { recursive: true });
fs.writeFileSync(
  path.join(tree, ".cloudflare/output", WORKER_IN_OUTPUT, "worker.config.json"),
  JSON.stringify({ ...built, ...retarget }),
);

const d1 = TARGETS[target].d1.id;
console.log(`deploy: ${target} (${retarget.name}, D1 ${TARGETS[target].d1.name})`);
const deploy = () => {
  if (dryRun) {
    run(["d1", "migrations", "list", d1]);
    run(["deploy", "--prebuilt", "--dry-run"], tree);
  } else {
    run(["d1", "migrations", "apply", d1]);
    run(["deploy", "--prebuilt"], tree);
  }
};
const cleanup = () => fs.rmSync(tree, { recursive: true, force: true });
process.on("exit", cleanup);
deploy();
