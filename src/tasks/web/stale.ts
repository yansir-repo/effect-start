import type { Cause } from "effect";
import { failureTag } from "../../core/web/errors.ts";

/** Failures that mean "your page is stale": refetch it, then explain. */
export const isStale = (cause: Cause.Cause<unknown>): boolean => {
  const tag = failureTag(cause);
  return tag === "TaskConflict" || tag === "TaskNotFound";
};
