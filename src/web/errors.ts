import { Cause, Option } from "effect";

const hasStatus = (
  value: unknown,
  seen: Set<unknown>,
  depth: number,
): boolean => {
  if (depth > 6 || value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  const record = value as Record<string, unknown>;
  if (record.status === 401) return true;
  for (const key of ["error", "reason", "response", "cause", "failures", "reasons", "defect"]) {
    const next = record[key];
    if (Array.isArray(next)) {
      if (next.some((item) => hasStatus(item, seen, depth + 1))) return true;
    } else if (hasStatus(next, seen, depth + 1)) {
      return true;
    }
  }
  return false;
};

/** The RPC transport wraps an HTTP 401 in `RpcClientError.reason.response`. */
export const isUnauthorized = (cause: Cause.Cause<unknown>): boolean =>
  hasStatus(cause, new Set(), 0);

/** A full document reload lets Cloudflare Access issue its login redirect. */
export const reloadForAuth = (): void => {
  if (typeof window !== "undefined") window.location.reload();
};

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

export const errorTag = (cause: Cause.Cause<unknown>): string | undefined => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (typeof error === "object" && error !== null && "_tag" in error) {
    return String(error._tag);
  }
  return undefined;
};
