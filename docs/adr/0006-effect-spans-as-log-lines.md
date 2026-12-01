# ADR 0006 — Effect spans end as structured log lines, not platform spans

Status: accepted (since `9d47661`)
Trigger: Effect RPC opened a span per call and nothing exported it; the only server telemetry was a log route that printed raw, unvalidated beacon bodies.
Rule: [AGENTS.md › Style › Telemetry](../../AGENTS.md) · code: `src/core/shared/telemetry.ts`, `src/core/server/telemetry.ts`, `src/core/server/environment.ts` · reading guide: [`docs/observability.md`](../observability.md)

## Context

Spans are produced by Effect (the RPC server, `traced(...)` service operations, the SQL client) and live with their fibers: interruption, retries, a span that outlives any one callback. Cloudflare's runtime has its own automatic spans (invocation, `fetch`, D1) and offers `tracing.enterSpan` from `cloudflare:workers`, which is callback-scoped and does not expose the active span context or accept a manual parent.

## Decision

- A `Tracer` provided in `requestLayer` ends every Effect span as one log line `{ event, effectStart: { traceId, spanId, parentSpanId, durationMs, outcome, …allowlisted } }`. Every request environment (RPC, SSR preload, CSV route) gets it by construction; no call site wires telemetry.
- What may be emitted, decoded and read back is one list, composed in `src/app/telemetry.ts` (`SPAN_ATTRIBUTE_KEYS`, `TELEMETRY_KEYS`) over the core's `TelemetryEvent` (`src/core/shared/telemetry.ts`). An unlisted span attribute does not compile; library spans are filtered by the same list at run time; `scripts/observe.mjs` projects to it. Telemetry never carries a payload.
- `outcome` is `completed`, the failure's `_tag`, `defect` or `interrupted`, never a message.

## Alternatives rejected

- **Bridge Effect spans to `tracing.enterSpan`.** A callback scope cannot represent a span whose end is decided by its fiber; and without a settable parent the two trees still would not join.
- **`@effect/opentelemetry` with an OTLP exporter.** Adds a network exporter and a vendor before there is a consumer; Workers Logs already indexes structured lines.
- **A free-form `console.log` per handler.** The emitted fields would not be a list, so privacy and readability would depend on review.

## Costs accepted

Two span trees: the platform's automatic spans and the Effect spans are joined only by appearing on the same log event (`$metadata.traceId`). `durationMs` comes from Effect's `Clock`, which in a Worker advances on I/O, so CPU-only spans read near 0.

## Removal condition

Cloudflare exposes the current span context (or a parent for `enterSpan`). Then the root Effect span is parented on the platform span and spans are exported there; a new ADR replaces this one. Independently: when a real APM is chosen, the exporter goes at this tracer and at the beacon handler, not in services.
