#!/usr/bin/env node
/**
 * Read-only check of a deployed target after `deploy.mjs`:
 * `node scripts/verify-deployed.mjs <staging|production>`.
 *
 * Settled means this build, everywhere this machine can reach: in several
 * consecutive rounds, every one of several documents answers 200 and
 * references only files of the build being deployed (the snapshot,
 * `scripts/built-worker.mjs`), and every such file answers 200, several times
 * each. A deploy propagates over seconds to minutes; meanwhile the previous
 * build still answers some requests, with its own document, and 404s the new
 * files (docs/adr/0009-two-builds-coexist.md). A document of the previous
 * build is not "settled", even when its own files still answer 200. It waits,
 * bounded: a check that still fails after the propagation window fails the
 * job. Nothing is written: production is never mutated by a check.
 */
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { TARGETS } from "../cloudflare.config.ts";
import { accessHeaders } from "./access-env.mjs";
import { builtConfig, output } from "./built-worker.mjs";

const target = process.argv[2];
if (!Object.hasOwn(TARGETS, target ?? "")) {
  console.error(
    `verify-deployed: usage: node scripts/verify-deployed.mjs <${Object.keys(TARGETS).join("|")}>`,
  );
  process.exit(1);
}
const base = TARGETS[target].url;
const headers = accessHeaders(base);
const ATTEMPTS = 150; // × 2 s: the propagation window this waits out (5 min)
const SAMPLES = 5; // documents, and requests per file, per round: edges are picked per request
const STABLE = 3; // consecutive settled rounds

builtConfig("verify-deployed");
/** Every file of the build being deployed, as its URL path (`/assets/…`). */
const built = new Set(
  fs
    .readdirSync(path.join(output, "assets"), { recursive: true, encoding: "utf8" })
    .map((file) => `/${file.split(path.sep).join("/")}`),
);

const status = (url) =>
  fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) }).then(
    (response) => response.body?.cancel().then(() => response.status) ?? response.status,
    () => 0,
  );

const page = () =>
  fetch(base, { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) }).then(
    (response) => response.text().then((html) => ({ status: response.status, html })),
  );

const attempt = async () => {
  const documents = await Promise.all(Array.from({ length: SAMPLES }, page));
  const refused = documents.find((document) => document.status !== 200);
  if (refused !== undefined) return `GET / answered ${refused.status}`;
  const files = [
    ...new Set(
      documents.flatMap(({ html }) =>
        [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1]),
      ),
    ),
  ];
  if (files.length === 0) return "the document references no /assets/ files";
  const foreign = files.find((file) => !built.has(file));
  if (foreign !== undefined) return `a document of another build is served (${foreign})`;
  // Every sample at once: one round trip per round, not one per request.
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
      `verify-deployed: ${target} serves this build: ${SAMPLES} documents and ${result.files} files (${SAMPLES}× each), ${STABLE} rounds in a row`,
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
