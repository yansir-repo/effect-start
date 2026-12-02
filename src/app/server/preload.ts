import { createIsomorphicFn, getGlobalStartContext } from "@tanstack/react-start";
import type { TaskFilter, TaskPage } from "../../tasks/shared/tasks.ts";

/**
 * The route loader. On the server it preloads the first page for SSR by
 * calling the `ListTasks` RPC in-process (`runRpc`: the RPC's handler, span
 * and typed failure, without HTTP; a Worker fetching its own URL would be a
 * self-subrequest). In the browser it does nothing: after hydration every read
 * is the RPC cache's (`pageAtom` refetches when the URL filter changes). One
 * read path, the RPC, on both sides; no second endpoint serves the same data.
 *
 * The server branch and its dynamic import are compiled out of the client
 * bundle; `runtime.ts` (D1, `cloudflare:workers`) stays server-only.
 */
export const preloadTasks = createIsomorphicFn()
  .server((filter: TaskFilter): Promise<TaskPage | undefined> =>
    // The global context is this request's once its middleware has run;
    // `undefined` is only the client's type (`runRpc` refuses it).
    import("./runtime.ts").then((module) =>
      module.runRpc(getGlobalStartContext()?.user, (client) => client.ListTasks(filter)),
    ),
  )
  .client((_filter: TaskFilter): Promise<TaskPage | undefined> => Promise.resolve(undefined));
