/**
 * Server-authored versions (AGENTS.md › Writes carry CAS/idempotency): every
 * successful write increments a row's `version` on the server, and the client
 * never invents one. So among any snapshots of one row the client has seen, a
 * page read or a write's response, the highest version is the latest state,
 * whichever response carried it and in whatever order they arrived.
 */
export interface Versioned {
  readonly version: number;
}

/** The newest snapshot of one row; `undefined` entries (absent snapshots) are ignored. */
export const newest = <A extends Versioned>(
  snapshots: ReadonlyArray<A | undefined>,
): A | undefined =>
  snapshots.reduce<A | undefined>(
    (current, next) =>
      next === undefined || (current !== undefined && current.version >= next.version)
        ? current
        : next,
    undefined,
  );
