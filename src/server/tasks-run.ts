import { Effect } from "effect";
import { env } from "cloudflare:workers";
import { D1Live } from "./d1.ts";
import { listTasks } from "./tasks.ts";
import type { TaskFilter, TaskPage } from "../shared/tasks.ts";

/**
 * The SSR preload's Effect edge. It lives in its own module so
 * `cloudflare:workers` never reaches the client bundle; the owner comes from
 * the request middleware's verified user.
 */
export const runGetTasks = (filter: TaskFilter, owner: string): Promise<TaskPage> =>
  Effect.runPromise(listTasks(filter, owner).pipe(Effect.provide(D1Live(env.DB))));
