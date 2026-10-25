import { createServerFn } from "@tanstack/react-start";

/**
 * SSR preload. The loader calls this server function instead of the RPC route:
 * a Worker fetching its own URL is a self-subrequest, while this runs the same
 * Effect service in-process. The browser still uses the Effect RPC contract.
 */
export const getTasks = createServerFn({ method: "GET" }).handler(() =>
  import("./tasks-run.ts").then((module) => module.runGetTasks()),
);
