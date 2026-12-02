#!/usr/bin/env node
/**
 * Lab measurement of the built app, per page route: the numbers ADR 0007 and
 * ADR 0008 were decided on, reproducible on any build.
 *
 *   vp build && node scripts/perf-lab.mjs [--runs 5] [--json]
 *
 * Not a `vp run` task: loading `vite.config.ts` clears the build output.
 * Not part of the gate either: timings vary by machine; `bundle-budget.mjs`
 * is the deterministic check. Compare two builds by running this on each.
 *
 * What it runs: the build under workerd with its static assets (`_headers`
 * applied) and a fresh D1 (migrations + `migrations/seed/`), behind a gzip
 * proxy that streams (Cloudflare compresses at the edge; workerd does not).
 * Chrome with applied throttling, Lighthouse's mobile constants (150 ms RTT,
 * 1.6 Mbps down, 750 Kbps up, 4× CPU), cache disabled, a new context per load.
 *
 * Per load: FCP and LCP (PerformanceObserver), blocking time before hydration
 * (long tasks beyond 50 ms) and `hydrated`: when `<html data-hydrated>`
 * appears, the document's own "interactive" (`useHydrated` in `__root.tsx`).
 * Prints the median per route.
 *
 * Caveats: localhost has no edge latency, sign-in redirect or remote D1, so
 * absolute TTFB is optimistic; gzip stands in for brotli. Differences between
 * two builds measured the same way are what this is for.
 */
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { chromium } from "@playwright/test";
import { bootBuiltWorker, root, runSql, startRoutes } from "./built-worker.mjs";

const flag = (name) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
};
const runs = Number(flag("runs") ?? 5);
if (!Number.isInteger(runs) || runs < 1 || runs > 50) {
  console.error("perf-lab: --runs must be in [1, 50]");
  process.exit(1);
}
const asJson = process.argv.includes("--json");

const { mf, db, dispose, signIn } = await bootBuiltWorker({
  caller: "perf-lab",
  assets: true,
  quiet: true,
});
await runSql(db, [path.join(root, "migrations", "seed", "seed.sql")]);
// Every request is the E2E identity's (the seed's owner): the proxy adds its session.
const cookie = await signIn();
const { pages } = await startRoutes();

const compressible = /text|javascript|json|css|svg/;
const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const { "accept-encoding": acceptEncoding = "", cookie: _cookie, ...headers } = request.headers;
  const answer = await mf.dispatchFetch(`http://localhost${request.url}`, {
    method: request.method,
    headers: { ...headers, cookie },
    body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    redirect: "manual",
  });
  const out = Object.fromEntries(answer.headers);
  delete out["content-length"];
  delete out["content-encoding"];
  const gzip =
    answer.body !== null &&
    /\bgzip\b/.test(acceptEncoding) &&
    compressible.test(answer.headers.get("content-type") ?? "");
  if (gzip) out["content-encoding"] = "gzip";
  response.writeHead(answer.status, out);
  if (answer.body === null) return response.end();
  const body = Readable.fromWeb(answer.body);
  (gzip ? body.pipe(zlib.createGzip({ flush: zlib.constants.Z_SYNC_FLUSH })) : body).pipe(response);
});
await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
const origin = `http://localhost:${server.address().port}`;

/** Installed before any page script: the metrics a load reports. */
const observe = () => {
  const perf = { fcp: 0, lcp: 0, blocking: 0, hydrated: 0 };
  window.__perf = perf;
  // Stamped in the page when the attribute appears, not when the test runner
  // next looks (a round trip under 4× CPU is tens of milliseconds).
  new MutationObserver((_, observer) => {
    if (!document.documentElement.hasAttribute("data-hydrated")) return;
    perf.hydrated = performance.now();
    observer.disconnect();
  }).observe(document, { subtree: true, attributeFilter: ["data-hydrated"] });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.name === "first-contentful-paint") perf.fcp = entry.startTime;
  }).observe({ type: "paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.lcp = entry.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    if (document.documentElement.hasAttribute("data-hydrated")) return;
    for (const entry of list.getEntries()) perf.blocking += Math.max(0, entry.duration - 50);
  }).observe({ type: "longtask", buffered: true });
};

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
const load = async (route) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 } });
  const page = await context.newPage();
  await page.addInitScript(observe);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 1.6e6 / 8,
    uploadThroughput: 750e3 / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto(`${origin}${route}`, { waitUntil: "commit" });
  await page.waitForSelector("html[data-hydrated]", { state: "attached", timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  const metrics = await page.evaluate(() => window.__perf);
  await context.close();
  return metrics;
};

const samples = Object.fromEntries(pages.map((route) => [route, []]));
const measure = async () => {
  // Interleaved, so drift on the machine spreads over every route.
  for (let run = 0; run < runs; run += 1) {
    for (const route of pages) samples[route].push(await load(route));
  }
};
const stop = () =>
  browser
    .close()
    .finally(() => new Promise((closed) => server.close(closed)))
    .finally(dispose);

await measure().then(stop, (error) =>
  stop().then(() => {
    console.error(error);
    process.exit(1);
  }),
);

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const keys = ["fcp", "lcp", "blocking", "hydrated"];
const report = Object.fromEntries(
  Object.entries(samples).map(([route, loads]) => [
    route,
    Object.fromEntries(
      keys.map((key) => [key, Math.round(median(loads.map((load) => load[key])))]),
    ),
  ]),
);
if (asJson) {
  console.log(JSON.stringify({ runs, ms: report }));
} else {
  console.log(`perf-lab: median of ${runs} loads, ms (slow 4G, 4× CPU)`);
  console.log(`${"route".padEnd(10)}${keys.map((key) => key.padStart(10)).join("")}`);
  for (const [route, row] of Object.entries(report)) {
    console.log(`${route.padEnd(10)}${keys.map((key) => String(row[key]).padStart(10)).join("")}`);
  }
}
