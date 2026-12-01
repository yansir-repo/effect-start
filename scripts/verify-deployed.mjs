#!/usr/bin/env node
/**
 * Read-only check of a deployed target after `deploy.mjs`:
 * `node scripts/verify-deployed.mjs <staging|production>`.
 *
 * The document answers 200 through Access (the E2E service token), and every
 * file it references answers 200, several times each, because a deploy
 * propagates over minutes and an edge still on the previous build 404s the new
 * files (docs/adr/0009-two-builds-coexist.md). It waits for that, bounded:
 * a check that still fails after the propagation window fails the job.
 * Nothing is written: production is never mutated by a check.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { TARGETS } from "../cloudflare.config.ts";
import { accessHeaders } from "./access-env.mjs";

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
const SAMPLES = 5; // requests per file per attempt: edges are picked per request

const status = (url) =>
  fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) }).then(
    (response) => response.body?.cancel().then(() => response.status) ?? response.status,
    () => 0,
  );

const attempt = async () => {
  const document = await fetch(base, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (document.status !== 200) return `GET / answered ${document.status}`;
  const html = await document.text();
  const files = [
    ...new Set([...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1])),
  ];
  if (files.length === 0) return "the document references no /assets/ files";
  // Every sample at once: one round trip per attempt, not one per request.
  const codes = await Promise.all(
    files.flatMap((file) =>
      Array.from({ length: SAMPLES }, () => status(`${base}${file}`).then((code) => [file, code])),
    ),
  );
  const missing = codes.find(([, code]) => code !== 200);
  return missing === undefined ? { files: files.length } : `${missing[0]} answered ${missing[1]}`;
};

for (let tries = 1; tries <= ATTEMPTS; tries += 1) {
  const result = await attempt().catch((error) => `request failed: ${error.message}`);
  if (typeof result === "object") {
    console.log(
      `verify-deployed: ${target} serves its document and ${result.files} files (${SAMPLES}× each)`,
    );
    process.exit(0);
  }
  console.log(`verify-deployed: ${target} not settled (${result}); retry ${tries}/${ATTEMPTS}`);
  await sleep(2_000);
}
console.error(`verify-deployed: ${target} did not settle within the propagation window`);
process.exit(1);
