#!/usr/bin/env node
/**
 * Read-only operator query of Workers Observability for this Worker's own
 * telemetry lines: `{ event, effectStart: {…} }` (server spans,
 * `src/core/server/telemetry.ts`; browser beacons, `src/core/server/beacon.ts`).
 *
 *   vp run observe -- --minutes 30 [--trace <effect traceId>] [--limit 200]
 *
 * Credentials: CLOUDFLARE_API_TOKEN (Workers Observability read) and
 * CLOUDFLARE_ACCOUNT_ID in the environment, or, without them, the session the
 * project's `cf` CLI is logged in with (`cf auth login`): the same query goes
 * through `cf o11y telemetry query`. `--target staging` reads the staging
 * Worker (default: production, from TARGETS in cloudflare.config.ts). Prints a
 * JSON report.
 *
 * The projection is `TELEMETRY_KEYS` (`src/app/telemetry.ts`), the same
 * list the emitters are typed and filtered by: nothing outside it is printed,
 * whatever the platform returns (no raw message, URL, header or body). Records
 * are deduplicated by Cloudflare's event id. `possiblyTruncated` is true when a
 * selector returned `--limit` events: narrow the window or query by trace.
 *
 * An empty result is not a pass: sampling, retention and log limits can omit
 * events, so the script exits 2 when nothing was found (and 1 when no query
 * succeeded).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { TARGETS } from "../cloudflare.config.ts";
import { TELEMETRY_KEYS } from "../src/app/telemetry.ts";
import { TELEMETRY_NAMESPACE } from "../src/core/shared/telemetry.ts";

const target = process.argv.includes("--target")
  ? process.argv[process.argv.indexOf("--target") + 1]
  : "production";
if (!Object.hasOwn(TARGETS, target ?? "")) {
  console.error(`observe: --target must be one of ${Object.keys(TARGETS).join(", ")}`);
  process.exit(1);
}
const SERVICE = TARGETS[target].worker;

const flag = (name) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
};

const fail = (message, code = 1) => {
  console.error(`observe: ${message}`);
  process.exit(code);
};

const minutes = Number(flag("minutes") ?? 30);
const limit = Number(flag("limit") ?? 200);
const trace = flag("trace");
if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 7 * 24 * 60) {
  fail("--minutes must be in (0, 10080]");
}
if (!Number.isInteger(limit) || limit < 1 || limit > 1000) fail("--limit must be in [1, 1000]");
if (trace !== undefined && !/^[0-9a-f]{32}$/.test(trace))
  fail("--trace is a 32-hex Effect traceId");

const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
/** Without a token, the logged-in `cf` session answers the same query. */
const viaCli = !token || !account;
const CF = path.resolve(import.meta.dirname, "../node_modules/.bin/cf");

const to = Date.now();
const from = to - minutes * 60_000;

const object = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
const primitive = (value) =>
  typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);

const filter = (key, operation, value) => ({ key, operation, type: "string", value });
const ns = (key) => `${TELEMETRY_NAMESPACE}.${key}`;

/** Each selector is one query; their results are merged by event id. */
const selectors =
  trace === undefined
    ? [filter(ns("outcome"), "exists", ""), filter("event", "starts_with", "browser.")]
    : [filter(ns("traceId"), "eq", trace)];

/** The only shape that leaves this script. */
const project = (raw) => {
  const event = object(raw);
  const metadata = object(event.$metadata);
  const source = object(event.source);
  const id = metadata.id;
  const fields = object(source[TELEMETRY_NAMESPACE]);
  if (typeof id !== "string" || !Number.isFinite(event.timestamp)) return undefined;
  if (typeof source.event !== "string") return undefined;
  const projected = {};
  for (const key of TELEMETRY_KEYS) if (primitive(fields[key])) projected[key] = fields[key];
  return {
    eventId: id,
    timestamp: new Date(event.timestamp).toISOString(),
    event: source.event,
    // The platform's trace (the invocation), not the Effect traceId above.
    cloudflareTraceId: typeof metadata.traceId === "string" ? metadata.traceId : undefined,
    [TELEMETRY_NAMESPACE]: projected,
  };
};

const body = (selector) => ({
  queryId: crypto.randomUUID(),
  view: "events",
  limit,
  timeframe: { from, to },
  parameters: {
    filters: [filter("$metadata.service", "eq", SERVICE), selector],
    filterCombination: "and",
  },
});

/** The events of one query, or an error that never echoes the provider's body (it can hold raw log messages). */
const viaApi = async (selector) => {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body(selector)),
    },
  );
  if (!response.ok) return { error: `HTTP ${response.status}` };
  const reply = object(await response.json());
  const events = object(object(reply.result).events).events;
  return reply.success === true && Array.isArray(events)
    ? { events }
    : { error: "rejected or unrecognised response" };
};

const viaCf = async (selector) => {
  const result = spawnSync(
    CF,
    ["o11y", "telemetry", "query", "--body", JSON.stringify(body(selector))],
    {
      encoding: "utf8",
      timeout: 30_000,
    },
  );
  if (result.status !== 0) return { error: `cf exited ${result.status ?? "on a signal"}` };
  const parsed = (() => {
    try {
      return object(JSON.parse(result.stdout));
    } catch {
      return {};
    }
  })();
  const events = object(parsed.events).events;
  return Array.isArray(events) ? { events } : { error: "unrecognised cf output" };
};

const query = viaCli ? viaCf : viaApi;

const found = new Map();
const failures = [];
let succeeded = 0;
let discarded = 0;
let possiblyTruncated = false;
for (const selector of selectors) {
  const result = await query(selector).catch(() => ({ error: "network failure or timeout" }));
  if (result.error !== undefined) {
    failures.push(`${selector.key}: ${result.error}`);
    continue;
  }
  succeeded += 1;
  possiblyTruncated ||= result.events.length >= limit;
  for (const raw of result.events) {
    const record = project(raw);
    if (record === undefined) discarded += 1;
    else found.set(record.eventId, record);
  }
}

const records = [...found.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
const status =
  succeeded === 0
    ? "unavailable"
    : failures.length > 0 || discarded > 0 || possiblyTruncated
      ? "partial"
      : "available";
console.log(
  JSON.stringify(
    {
      service: SERVICE,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      trace,
      status,
      possiblyTruncated,
      count: records.length,
      discarded,
      failures,
      coverage:
        "Sampling, retention and log limits can omit events; an empty result does not prove that nothing failed.",
      records,
    },
    null,
    2,
  ),
);
if (status === "unavailable") process.exit(1);
if (records.length === 0) fail("no records in the window (not evidence of absence)", 2);
