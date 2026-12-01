import { Cause, Option } from "effect";

/** A full document reload lets Cloudflare Access issue its login redirect. */
export const reloadForAuth = (): void => {
  if (typeof window !== "undefined") window.location.reload();
};

/**
 * Reload the document to get the current build, unless this tab already
 * reloaded for the same `token` (scope `scope`): during a deploy's
 * propagation a reload can land on the old build again, and repeating it
 * would loop. Returns whether it reloaded.
 */
export const reloadOnce = (scope: string, token: string): boolean => {
  if (typeof window === "undefined") return false;
  const key = `reload:${scope}`;
  if (window.sessionStorage.getItem(key) === token) return false;
  window.sessionStorage.setItem(key, token);
  window.location.reload();
  return true;
};

const failure = (cause: Cause.Cause<unknown>): unknown =>
  Option.getOrUndefined(Cause.findErrorOption(cause));

/** The server's tagged failure (`TaskLocked`, `TaskConflict`, …). */
export const failureTag = (cause: Cause.Cause<unknown>): string | undefined => {
  const error = failure(cause);
  return typeof error === "object" && error !== null && "_tag" in error
    ? String(error._tag)
    : undefined;
};

/**
 * What to tell the user about a failed call. An interrupted call has nothing
 * to say: a newer call or a navigation superseded it.
 */
export const failureMessage = (
  cause: Cause.Cause<unknown>,
  fallback = "The request failed. Please retry.",
): string | undefined => {
  if (Cause.hasInterruptsOnly(cause)) return undefined;
  const error = failure(cause);
  return typeof error === "object" && error !== null && "message" in error
    ? String(error.message)
    : fallback;
};

/** Failures that mean "your page is stale": refetch it, then explain. */
export const isStale = (cause: Cause.Cause<unknown>): boolean => {
  const tag = failureTag(cause);
  return tag === "TaskConflict" || tag === "TaskNotFound";
};
