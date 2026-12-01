import { tracedWith } from "../../core/server/telemetry.ts";

/**
 * The span attributes the tasks service sets (ids and counters, never a
 * payload: no title, owner or query text). The app adds them to the request's
 * allowlist (`src/app/telemetry.ts`).
 */
export const TASK_SPAN_ATTRIBUTE_KEYS = [
  "taskId",
  "commandId",
  "expectedVersion",
  "locked",
  "page",
  "pageSize",
] as const;
export type TaskSpanAttributeKey = (typeof TASK_SPAN_ATTRIBUTE_KEYS)[number];

/** Name a tasks operation; an attribute outside `TASK_SPAN_ATTRIBUTE_KEYS` does not compile. */
export const traced = tracedWith<TaskSpanAttributeKey>();
