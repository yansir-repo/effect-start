import { Effect } from "effect";
import { env } from "cloudflare:workers";
import { D1Live } from "./d1.ts";
import { listAllTasks } from "./tasks.ts";

/** The CSV server route's one Effect run; kept apart from the SSR preload edge. */
export const runExport = (owner: string) =>
  Effect.runPromise(listAllTasks(owner).pipe(Effect.provide(D1Live(env.DB))));
