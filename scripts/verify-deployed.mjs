#!/usr/bin/env node
/**
 * Read-only check of a deployed target after `deploy.mjs`:
 * `node scripts/verify-deployed.mjs <staging|production>`.
 *
 * Settled means this build, everywhere this machine can reach: in several
 * consecutive rounds, every one of many requests to the Worker is answered by
 * this build (its `x-build` names the commit being deployed, `src/start.ts`),
 * and every file a page of this build loads first (Start's route manifest in
 * the snapshot, `scripts/built-worker.mjs`) answers 200, several times each.
 * A deploy propagates over seconds to minutes; meanwhile a request can still
 * reach the previous version (docs/adr/0009-two-builds-coexist.md), which
 * names another build and 404s the new files. The public sign-in page and
 * static files need no credentials, so no target is given a session for this. It waits, bounded: a check that
 * still fails after the propagation window fails the job. Nothing is written:
 * production is never mutated by a check.
 */
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { TARGETS } from "../cloudflare.config.ts";
import { builtConfig, startRoutes } from "./built-worker.mjs";

const target = process.argv[2];
if (!Object.hasOwn(TARGETS, target ?? "")) {
  console.error(
    `verify-deployed: usage: node scripts/verify-deployed.mjs <${Object.keys(TARGETS).join("|")}>`,
  );
  process.exit(1);
}
const base = TARGETS[target].url;
const ATTEMPTS = 150; // × 2 s: the propagation window this waits out (5 min)
const SAMPLES = 5; // requests per file per round: edges and versions are picked per request
const WORKER_SAMPLES = 20; // requests to the Worker per round
const STABLE = 3; // consecutive settled rounds

builtConfig("verify-deployed");
const { pages, firstLoad } = await startRoutes();
/** Every file a page of this build loads first (`/assets/…`). */
const files = [...new Set(pages.flatMap(firstLoad))];
/** The commit the snapshot was built from: the build `x-build` must name. */
const build = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

const answeredBy = () =>
  fetch(`${base}/login`, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).then(
    (response) =>
      response.body?.cancel().then(() => [response.status, response.headers.get("x-build")]) ?? [
        response.status,
        response.headers.get("x-build"),
      ],
    () => [0, null],
  );

const status = (url) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).then(
    (response) => response.body?.cancel().then(() => response.status) ?? response.status,
    () => 0,
  );

const attempt = async () => {
  // Every sample at once: one round trip per round, not one per request.
  const worker = await Promise.all(Array.from({ length: WORKER_SAMPLES }, answeredBy));
  const other = worker.find(([code, answered]) => code !== 200 || answered !== build);
  if (other !== undefined) return `/login answered ${other[0]} from build ${other[1]}`;
  const codes = await Promise.all(
    files.flatMap((file) =>
      Array.from({ length: SAMPLES }, () => status(`${base}${file}`).then((code) => [file, code])),
    ),
  );
  const missing = codes.find(([, code]) => code !== 200);
  return missing === undefined ? { files: files.length } : `${missing[0]} answered ${missing[1]}`;
};

let settled = 0;
for (let tries = 1; tries <= ATTEMPTS; tries += 1) {
  const result = await attempt().catch((error) => `request failed: ${error.message}`);
  settled = typeof result === "object" ? settled + 1 : 0;
  if (settled === STABLE) {
    console.log(
      `verify-deployed: ${target} answers as ${build.slice(0, 7)} (${WORKER_SAMPLES} requests) with its ${result.files} first-load files (${SAMPLES}× each), ${STABLE} rounds in a row`,
    );
    process.exit(0);
  }
  if (typeof result !== "object") {
    console.log(`verify-deployed: ${target} not settled (${result}); retry ${tries}/${ATTEMPTS}`);
  }
  await sleep(2_000);
}
console.error(`verify-deployed: ${target} did not settle within the propagation window`);
process.exit(1);
