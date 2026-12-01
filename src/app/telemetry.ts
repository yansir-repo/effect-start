import { CORE_SPAN_ATTRIBUTE_KEYS, telemetryKeys } from "../core/shared/telemetry.ts";
import { TASK_SPAN_ATTRIBUTE_KEYS } from "../tasks/server/telemetry.ts";

/**
 * The one telemetry list (AGENTS.md › Telemetry), composed here because only
 * the app knows every domain: the span attributes a request's span logger
 * keeps (`requestLayer`), and every key a log line may carry, which
 * `scripts/observe.mjs` projects.
 */
export const SPAN_ATTRIBUTE_KEYS = [
  ...CORE_SPAN_ATTRIBUTE_KEYS,
  ...TASK_SPAN_ATTRIBUTE_KEYS,
] as const;

export const TELEMETRY_KEYS = telemetryKeys(SPAN_ATTRIBUTE_KEYS);
