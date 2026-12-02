/**
 * The browser's platform primitives that the Effect style forbids elsewhere
 * in `src/`: the browser runs no Effect (docs/adr/0011-effect-stays-on-the-server.md),
 * so a timer, the wall clock and a thrown router error are used here, once,
 * and nowhere else (an `allowedAdapters` entry in `.effect-skill.json`).
 */

/**
 * A scheduler that keeps only the latest call: `schedule(run)` replaces the
 * pending run, `schedule(undefined)` cancels it. Used to debounce a commit.
 */
export const latestOnly = (delayMs: number) => {
  let pending: ReturnType<typeof setTimeout> | undefined;
  return (run: (() => void) | undefined): void => {
    clearTimeout(pending);
    pending = run === undefined ? undefined : setTimeout(run, delayMs);
  };
};

/**
 * The UTC calendar date `days` from now, as an `<input type="date">` value:
 * UTC on the server and in the browser alike, so a server-rendered default
 * hydrates unchanged.
 */
export const utcDateFromNow = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The router signals a failure by throwing: an invalid URL search, a loader
 * that could not load. Its error component shows `message`.
 */
export const routeFailure = (message: string): never => {
  throw new Error(message);
};
