import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * `false` in the server render and the hydration pass, `true` after. A form
 * that only works with JavaScript uses it to stay disabled until it does:
 * submitted earlier, the browser's native GET would put the field values in
 * the URL (and the server logs) and drop the submission.
 * Removal condition: the form gets a server action that works without JS.
 */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
