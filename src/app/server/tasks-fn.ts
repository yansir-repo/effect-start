import { createIsomorphicFn, createServerFn } from "@tanstack/react-start";
import { Schema } from "effect";
import { TaskFilter, type TaskPage } from "../../tasks/shared/tasks.ts";

/**
 * SSR preload. The loader calls this server function instead of the RPC route:
 * a Worker fetching its own URL is a self-subrequest, while this runs the same
 * Effect service in-process. After hydration the browser reads through RPC.
 */
export const getTasks = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(TaskFilter))
  .handler(({ data, context }) =>
    import("./runtime.ts").then((module): Promise<TaskPage> =>
      module.runGetTasks(context.user, data),
    ),
  );

/**
 * The route loader. On the server it preloads the first page for SSR; in the
 * browser it does nothing, because after hydration every read is the RPC
 * cache's (`pageAtom` refetches when the URL filter changes). One read path
 * per side, no double fetch on navigation.
 */
export const preloadTasks = createIsomorphicFn()
  .server((filter: TaskFilter): Promise<TaskPage | undefined> => getTasks({ data: filter }))
  .client((_filter: TaskFilter): Promise<TaskPage | undefined> => Promise.resolve(undefined));
