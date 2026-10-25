import { Effect } from "effect";
import { env } from "cloudflare:workers";
import { D1Live } from "./d1.ts";
import { listTasks } from "./tasks.ts";

/**
 * The SSR preload's one Effect run. It lives in its own module so the server
 * function can import it from inside the handler: the client bundle only sees
 * the handler stub, never `cloudflare:workers`.
 */
export const runGetTasks = () =>
  Effect.runPromise(listTasks.pipe(Effect.provide(D1Live(env.DB))));
