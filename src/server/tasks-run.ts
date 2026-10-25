import { Effect } from "effect";
import { env } from "cloudflare:workers";
import { getRequest } from "@tanstack/react-start/server";
import { D1Live } from "./d1.ts";
import { requireUser } from "./access.ts";
import { listTasks } from "./tasks.ts";
import type { TaskFilter, TaskPage } from "../shared/tasks.ts";

/**
 * Effect edges for the TanStack server function and server route. They live in
 * their own module so `cloudflare:workers` never reaches the client bundle.
 */
export const runGetTasks = (filter: TaskFilter, owner: string): Promise<TaskPage> =>
  Effect.runPromise(listTasks(filter, owner).pipe(Effect.provide(D1Live(env.DB))));

export const getTasksHandler = (filter: TaskFilter): Promise<TaskPage> =>
  requireUser(getRequest()).then((user) => runGetTasks(filter, user.id));
