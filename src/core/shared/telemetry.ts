import { Schema } from "effect";

/**
 * What this application may tell its logs, in one place. Three emitters share
 * it: the browser beacon (`src/core/web/telemetry.ts`), the beacon route that
 * validates it (`src/routes/api/telemetry.ts`) and the server span logger
 * (`src/core/server/telemetry.ts`). The operator's reader (`scripts/observe.mjs`)
 * projects exactly `TELEMETRY_KEYS`, so a field can be neither emitted unread
 * nor read unemitted.
 *
 * Telemetry never carries a payload: no task title, owner/email, query text,
 * error message, header or URL query. Every field below is an identifier, an
 * enum, a number or a script path.
 */

/** A beacon body's upper bound, checked by the sender and (before reading) by the route. */
export const BEACON_LIMIT_BYTES = 4_096;

/** A route path, no query or fragment (the client sends `location.pathname`). */
const Pathname = Schema.String.check(Schema.isMaxLength(300), Schema.isPattern(/^\/[^?#]*$/));

/**
 * An error class name (`TypeError`, `ChunkLoadError`). It is code, not data;
 * the pattern keeps it that way for a custom class or a non-Error rejection.
 */
export const ErrorName = Schema.String.check(Schema.isPattern(/^[A-Za-z_$][\w$]{0,63}$/));

const Line = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const VitalEvent = Schema.TaggedStruct("vital", {
  name: Schema.Literals(["CLS", "FCP", "INP", "LCP", "TTFB"]),
  /** web-vitals' per-page-load metric id (`v5-…`): one page view, not a user. */
  id: Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[\w.-]+$/)),
  value: Schema.Finite,
  rating: Schema.Literals(["good", "needs-improvement", "poor"]),
  path: Pathname,
});

/** An uncaught error: its class and where it was thrown, never its message. */
export const ErrorEvent = Schema.TaggedStruct("error", {
  name: ErrorName,
  /** The script's pathname (`/assets/x.js`); empty for a cross-origin or inline script. */
  source: Schema.Union([Schema.Literal(""), Pathname]),
  line: Line,
  column: Line,
  path: Pathname,
});

/** An unhandled rejection: the reason's class (`typeof` for a non-Error), never its text. */
export const RejectionEvent = Schema.TaggedStruct("rejection", {
  name: ErrorName,
  path: Pathname,
});

export const TelemetryEvent = Schema.Union([VitalEvent, ErrorEvent, RejectionEvent]);
export type TelemetryEvent = typeof TelemetryEvent.Type;

/**
 * The beacon's wire form: JSON text of exactly one event. Closed: an unknown
 * key is a decoding failure, not a field that is silently dropped.
 */
export const TelemetryBeacon = Schema.fromJsonString(TelemetryEvent);
export const CLOSED = { onExcessProperty: "error" } as const;

/** The log line's `event` for a beacon. */
export const beaconEvent = (event: TelemetryEvent) => `browser.${event._tag}` as const;

/** What every server span log line carries, whatever the span. */
export const SPAN_FIELDS = ["traceId", "spanId", "parentSpanId", "durationMs", "outcome"] as const;

/**
 * The span attributes the core itself sets. `rpc.method` is Effect RPC's own
 * attribute (the RPC tag). A domain declares its own keys next to its service
 * (`src/tasks/server/telemetry.ts`) and the app composes the list a request's
 * span logger keeps (`src/app/telemetry.ts`): an attribute outside that list
 * does not compile where it is set (`tracedWith`) and is dropped from spans the
 * libraries open (RPC, SQL).
 */
export const CORE_SPAN_ATTRIBUTE_KEYS = ["rpc.method"] as const;

/** Span attributes over a key list: an unlisted key is a type error. */
export type SpanAttributes<K extends string> = Readonly<
  Partial<Record<K, string | number | boolean>>
>;

/** A beacon's fields, read off the schema (the `_tag` is the line's `event`). */
const BEACON_KEYS = [
  ...new Set(
    TelemetryEvent.members.flatMap((member) =>
      Object.keys(member.fields).filter((key) => key !== "_tag"),
    ),
  ),
];

/** The nested object every log line carries its fields in: `{ event, effectStart: {…} }`. */
export const TELEMETRY_NAMESPACE = "effectStart";

/**
 * Every key a log line's `effectStart` object may hold, given the span
 * attribute keys the app allows: what the operator's reader projects.
 */
export const telemetryKeys = (spanAttributeKeys: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set([...SPAN_FIELDS, ...spanAttributeKeys, ...BEACON_KEYS]),
];
