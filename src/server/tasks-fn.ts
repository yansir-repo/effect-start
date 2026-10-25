import { createServerFn } from "@tanstack/react-start";
import { Schema } from "effect";
import { TaskFilter, type TaskPage } from "../shared/tasks.ts";

/**
 * SSR preload. The loader calls this server function instead of the RPC route:
 * a Worker fetching its own URL is a self-subrequest, while this runs the same
 * Effect service in-process. The browser still uses the Effect RPC contract.
 */
export const getTasks = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(TaskFilter))
  .handler(({ data }) =>
    import("./tasks-run.ts").then(
      (module): Promise<TaskPage> => module.getTasksHandler(data),
    ),
  );
