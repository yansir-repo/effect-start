#!/usr/bin/env node
/**
 * `panda codegen`, refusing every warning. Panda reports a recipe condition it
 * does not know (`_hasDisabled` before it was declared) as a warning and
 * drops the style: the rule silently never applies. In `check:types` that is
 * a failure, so a misspelled or missing condition cannot ship.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const panda = path.resolve(import.meta.dirname, "../node_modules/.bin/panda");
const result = spawnSync(panda, ["codegen"], { encoding: "utf8" });
const output = `${result.stdout}${result.stderr}`;
process.stdout.write(output);
const warnings = output.split("\n").filter((line) => /\bwarn(ing)?\b/i.test(line));
if (result.status !== 0) process.exit(result.status ?? 1);
if (warnings.length > 0) {
  console.error(`panda-codegen: ${warnings.length} warning(s) refused (see above)`);
  process.exit(1);
}
