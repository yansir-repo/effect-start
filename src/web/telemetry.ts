import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from "web-vitals";

const LIMIT = 4_096;

const send = (payload: Record<string, unknown>): void => {
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") {
    return;
  }
  const body = JSON.stringify({
    ...payload,
    path: typeof location === "undefined" ? undefined : location.pathname,
  });
  if (body.length > LIMIT) return;
  navigator.sendBeacon(
    "/api/telemetry",
    new Blob([body], { type: "application/json" }),
  );
};

const vital = (metric: Metric): void => {
  send({
    kind: "vital",
    id: metric.id,
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
  });
};

/** Browser-only: Web Vitals plus uncaught errors/rejections to the log route. */
export const initTelemetry = (): void => {
  if (typeof window === "undefined") return;
  for (const observe of [onCLS, onFCP, onINP, onLCP, onTTFB]) {
    observe(vital);
  }
  window.addEventListener("error", (event) => {
    send({
      kind: "error",
      message: String(event.message).slice(0, 500),
      source: String(event.filename).slice(0, 300),
      line: event.lineno,
      column: event.colno,
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    send({
      kind: "rejection",
      message: String(event.reason).slice(0, 500),
    });
  });
};
