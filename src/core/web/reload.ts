/** A full document reload lets the server send a signed-out tab to sign-in. */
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
