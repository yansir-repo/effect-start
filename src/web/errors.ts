import { Cause, Option } from "effect";

/** The server's tagged failure (`TaskLocked`, `TaskConflict`, …), in words. */
export const errorText = (
  cause: Cause.Cause<unknown>,
  fallback = "The request failed. Please retry.",
): string => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message);
  }
  return fallback;
};
