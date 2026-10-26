# Observability

## The boundary

Everything this application tells its logs is one list, in `src/shared/telemetry.ts`:

- `SPAN_FIELDS` + `SPAN_ATTRIBUTE_KEYS` — what a server span line carries. `SpanAttributes` is the list's type, so a service span with an unlisted key (`title`, `owner`, `q`) does not compile (`src/server/telemetry.test.ts` holds a `@ts-expect-error` for it). Spans opened by libraries (Effect RPC, the SQL client) are filtered by the same list at run time.
- `TelemetryEvent` — the browser beacon, a closed tagged union (`vital | error | rejection`). The browser encodes through it, the route decodes through it (unknown keys are a failure), so nothing else can be logged from the browser.
- `TELEMETRY_KEYS` — the union of the above, and the only fields `scripts/observe.mjs` prints.

Telemetry never carries a payload: no task title, owner/email, query text, error message, rejection reason, header, URL query or body. Every field is an id, an enum, a number or a script path. An uncaught browser error reports its class (`TypeError`) and its script pathname/line/column; its message can quote a task title, so it is never sent.

Every line has the shape `{ event, effectStart: { … } }`. Workers Logs indexes the object, so `effectStart.outcome`, `effectStart.traceId`, … are queryable fields.

## Sampling

`cloudflare.config.ts`: traces enabled with head sampling `0.1` in production and `1` in development; logs enabled at `1`; URL query strings redacted. The span lines and beacons are **logs**, so they are kept for every request; the trace sampling rate only governs Cloudflare's own automatic spans. Sampling decides what is observed, never what happened: an unsampled trace, retention, the daily log limit or an evicted isolate can leave a gap, and a missing line is not evidence that nothing failed.

## Reading a span line

```json
{
  "event": "tasks.toggle",
  "effectStart": {
    "taskId": "1f0c…",
    "expectedVersion": 3,
    "traceId": "4bf9…(32 hex)",
    "spanId": "00f0…(16 hex)",
    "parentSpanId": "a3c1…",
    "durationMs": 4.2,
    "outcome": "TaskConflict"
  }
}
```

- `event` is the span name. `rpc.<Tag>` (`rpc.ToggleTask`, attribute `rpc.method`) is Effect RPC's per-call span; `tasks.list | tasks.export | tasks.create | tasks.toggle | tasks.delete | tasks.setLocked` are the service operations in `src/server/tasks.ts` (also run by the SSR preload and the CSV route, without an `rpc.*` parent); the SQL client's per-statement spans appear under them with no attributes (the statement text is not on the list).
- `outcome` is `completed`, the failure's `_tag` (`TaskConflict`, `TaskLocked`, `TaskNotFound`, `SqlError`, …), `defect` or `interrupted`. An RPC that fails with a typed error is still HTTP 200: read the outcome, not the status.
- `parentSpanId` links a line to its parent in the same `traceId`; a root line has none. One RPC call is one trace.
- `durationMs` comes from Effect's `Clock`. In a Worker the clock advances on I/O, not during synchronous CPU work, so it measures waiting (D1, network), and CPU-only spans read near 0.

## Whose id is it

| Id | Minted by | Meaning |
| --- | --- | --- |
| `taskId` | the server (`crypto.randomUUID()` in `createTask`) | the row. `tmp:` ids are the client's provisional rows and never reach the server. |
| `commandId` | the client, once per create command | the idempotency key: a retry carries the same one and gets the original row. It identifies a command, not a user or a row. |
| `expectedVersion` | the client, copied from the server's last row | the CAS token sent with a write. `version` itself is authored only by the server (+1 per successful write); a `TaskConflict` means the row's version is no longer this one. |
| `traceId` / `spanId` | the Worker's Effect tracer (`src/server/telemetry.ts`) | one request's Effect span tree. A parent propagated from outside the Worker (an RPC client's span ids) is not adopted, so a caller cannot choose the ids you query by. |
| `cloudflareTraceId` (`$metadata.traceId`) | Cloudflare | the invocation's platform trace (automatic `fetch`/D1 spans). A different tree from `traceId`; it joins them only by being on the same log event. |
| beacon `id` | web-vitals | one metric of one page load. Not a user or a session. |

None of these is a substitute for another: do not search a `commandId` as a `taskId`, or an Effect `traceId` in Cloudflare's trace view.

## Two span trees

The Effect spans are logged by a `Tracer` provided in `requestLayer` (`src/server/runtime.ts` → `src/server/environment.ts`), so the RPC server, the services and SQL all end in one place. They are not Cloudflare's spans: `tracing.enterSpan` from `cloudflare:workers` is callback-scoped, while an Effect span lives with its fiber (interruption, retries, a span that outlives a callback), and the platform does not expose the active span context or accept a manual parent. So the platform's automatic spans (invocation, `fetch`, D1) are a separate tree.

Removal condition: when Cloudflare exposes the current span context (or a parent for `enterSpan`), parent the root Effect span on the platform span and export spans there instead of to logs.

## Querying

```sh
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… vp run observe -- --minutes 30
vp run observe -- --minutes 30 --trace <32-hex Effect traceId>
```

The token needs Workers Observability read on the account. The script is read-only, prints a JSON report, and projects each record to `eventId`, `timestamp`, `event`, `cloudflareTraceId` and the `effectStart` fields in `TELEMETRY_KEYS`; nothing else from the provider (raw message, URL, headers) is printed, and an API error is reported by status only. Records are deduplicated by Cloudflare's event id. At most `--limit` (default 200) events per query; `possiblyTruncated: true` means narrow the window or query by trace. `status` is `available`, `partial` (a query failed, events were discarded or truncated) or `unavailable` (exit 1). **An empty result exits 2: it is not a pass.**

## Verification

`src/server/telemetry.test.ts`, on the production wiring (the RPC web handler over the request environment, the beacon handler): a stale toggle logs `outcome: "TaskConflict"` with `taskId`/`expectedVersion` and `rpc.method` in one trace, and no title, owner, message or SQL; every logged key is in `TELEMETRY_KEYS`; an unlisted span attribute does not compile; the beacon route refuses a non-schema body (unknown kind, a `message`, a query in the path, free-text name, not JSON) with 400 and logs nothing, and judges size from `Content-Length` before reading.
