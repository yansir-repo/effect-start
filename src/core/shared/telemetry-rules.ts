/**
 * Telemetry's rules as plain data, for the browser (which runs no Effect,
 * docs/adr/0011-effect-stays-on-the-server.md); `telemetry.ts` builds its
 * schemas from them. The beacon route decodes every event with those schemas
 * before anything is logged, so the browser needs no validator: what it gets
 * wrong is refused there.
 */

/** A beacon body's upper bound, checked by the sender and (before reading) by the route. */
export const BEACON_LIMIT_BYTES = 4_096;

/**
 * An error class name (`TypeError`, `ChunkLoadError`). It is code, not data;
 * the pattern keeps it that way for a custom class or a non-Error rejection.
 */
export const ERROR_NAME = /^[A-Za-z_$][\w$]{0,63}$/;
