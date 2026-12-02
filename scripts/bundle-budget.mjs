#!/usr/bin/env node
/**
 * First-load JavaScript per route, against a budget (docs/adr/0007-first-load-budget.md).
 *
 * The route's first load is what Start preloads for it: the union of
 * `preloads` and entry `scripts` of the route and every ancestor, read from
 * the build's own route manifest (`tsrStartManifest`), not re-derived from the
 * module graph. Sizes are gzip -9 of the built files.
 *
 * Every page route must have a budget and every budget must name a route, so
 * a new route cannot ship unmeasured and a removed one cannot leave a stale
 * line. Runs in `vp run ci` between `vp build` and the smoke (a plain node
 * script: it must not load `vite.config.ts`, which clears the output).
 *
 * A budget is a ceiling with a little headroom, not a snapshot: it is meant to
 * catch a regression the size of a misplaced dependency (the table view was
 * 22 KB, the theme menu 15 KB), not a patch bump. Raising one is a decision:
 * say why in the commit.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import { assetFile, builtConfig, startRoutes } from "./built-worker.mjs";

/** KB (gzip) of first-load JS, per page route. */
const BUDGET_KB = {
  // Lowered from 258 / 265 when Effect left the browser (ADR 0011): every
  // page dropped ~86 KB (the Effect runtime, Schema, Atom, RPC client, React
  // Hook Form). A budget near 260 again means Effect, or its weight, came back.
  "/": 170,
  "/table": 177,
  // The list plus a placeholder: the assistant (Think's client and the AI SDK,
  // ~83 KB gzip) loads after hydration, outside the first load (ADR 0013).
  "/chat": 171,
};

builtConfig("bundle-budget");
const { pages, firstLoad } = await startRoutes();
const gzipKB = (file) =>
  zlib.gzipSync(fs.readFileSync(assetFile(file)), { level: 9 }).length / 1024;

const report = pages.map((id) => {
  const loaded = firstLoad(id);
  const kb = loaded.reduce((sum, file) => sum + gzipKB(file), 0);
  return { route: id, files: loaded.length, kb: Number(kb.toFixed(1)), budget: BUDGET_KB[id] };
});

const failures = [
  ...report
    .filter((row) => row.budget === undefined)
    .map((row) => `${row.route}: no budget (add it to BUDGET_KB)`),
  ...report
    .filter((row) => row.budget !== undefined && row.kb > row.budget)
    .map((row) => `${row.route}: ${row.kb} KB > budget ${row.budget} KB`),
  ...Object.keys(BUDGET_KB)
    .filter((id) => !pages.includes(id))
    .map((id) => `${id}: budget for a route the build does not have`),
];

for (const row of report) {
  console.log(
    `bundle-budget: ${row.route.padEnd(8)} ${String(row.kb).padStart(6)} KB / ${row.budget ?? "-"} KB (${row.files} files)`,
  );
}
if (failures.length > 0) {
  console.error(`bundle-budget: over budget\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
