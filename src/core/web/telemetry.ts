import { Option, Schema } from "effect";
import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from "web-vitals";
import {
  BEACON_LIMIT_BYTES,
  CLOSED,
  ErrorName,
  TelemetryBeacon,
  type TelemetryEvent,
} from "../shared/telemetry.ts";

/**
 * Browser telemetry: Web Vitals and uncaught errors/rejections, encoded
 * through `TelemetryEvent` (`src/core/shared/telemetry.ts`), the schema the route
 * decodes with. An error reports its class and its script position, never
 * its message or the rejection's text: either can quote a task title.
 */

const encode = Schema.encodeUnknownOption(TelemetryBeacon);
const isErrorName = Schema.is(ErrorName);

const send = (event: TelemetryEvent): void => {
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return;
  const body = encode(event, CLOSED);
  if (Option.isNone(body)) return;
  const blob = new Blob([body.value], { type: "application/json" });
  if (blob.size > BEACON_LIMIT_BYTES) return;
  navigator.sendBeacon("/api/telemetry", blob);
};

const path = () => location.pathname;

/** A class name, or the value's `typeof` for a thrown non-Error. */
const nameOf = (value: unknown): string => {
  const name = value instanceof Error ? value.name : typeof value;
  return isErrorName(name) ? name : "Error";
};

/**
 * The script's pathname only: a query can carry tokens, an origin is not ours
 * to report. An opaque URL (`blob:`, `data:`) has no path: "".
 */
const scriptPath = (filename: string): string => {
  const pathname = URL.parse(filename)?.pathname ?? "";
  return pathname.startsWith("/") ? pathname : "";
};

const vital = (metric: Metric): void =>
  send({
    _tag: "vital",
    name: metric.name,
    id: metric.id,
    value: metric.value,
    rating: metric.rating,
    path: path(),
  });

/** Browser-only: Web Vitals plus uncaught errors/rejections to the log route. */
export const initTelemetry = (): void => {
  if (typeof window === "undefined") return;
  for (const observe of [onCLS, onFCP, onINP, onLCP, onTTFB]) {
    observe(vital);
  }
  window.addEventListener("error", (event) => {
    send({
      _tag: "error",
      name: nameOf(event.error),
      source: scriptPath(event.filename),
      line: event.lineno,
      column: event.colno,
      path: path(),
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    send({ _tag: "rejection", name: nameOf(event.reason), path: path() });
  });
};
