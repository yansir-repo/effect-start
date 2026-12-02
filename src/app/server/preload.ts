import { createIsomorphicFn, getGlobalStartContext } from "@tanstack/react-start";
import type { TaskFilter, TaskPage } from "../../tasks/shared/tasks.ts";
import { tasksRpc } from "../../tasks/web/api.ts";
import { resultMessage } from "../../core/web/rpc-client.ts";
import { routeFailure } from "../../core/web/platform.ts";

/**
 * The route loader: one page through the `ListTasks` RPC, on both sides.
 *
 * On the server it calls the RPC in-process (`runRpc`: the RPC's handler,
 * span and typed failure, without HTTP; a Worker fetching its own URL would
 * be a self-subrequest), and the page is dehydrated into the document. In the
 * browser it calls the RPC over HTTP (`tasksRpc`): a new filter or page, and
 * `router.invalidate()` after a write, reload through it. The router's match
 * is the browser's only copy of the page.
 *
 * The server branch and its dynamic import are compiled out of the client
 * bundle; `runtime.ts` (D1, `cloudflare:workers`, Effect) stays server-only.
 */
export const loadTasks = createIsomorphicFn()
  .server((filter: TaskFilter): Promise<TaskPage> =>
    // The global context is this request's once its middleware has run;
    // `undefined` is only the client's type (`runRpc` refuses it).
    import("./runtime.ts").then((module) =>
      module.runRpc(getGlobalStartContext()?.user, (client) => client.ListTasks(filter)),
    ),
  )
  .client((filter: TaskFilter): Promise<TaskPage> =>
    tasksRpc("ListTasks", filter).then((result) =>
      result._tag === "Success"
        ? result.value
        : routeFailure(resultMessage(result) ?? "Could not load tasks."),
    ),
  );
