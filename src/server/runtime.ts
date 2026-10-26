import { Effect, Layer, type Exit } from "effect";
import type { SqlClient } from "effect/sql";
import { env } from "cloudflare:workers";
import type { TaskFilter, TaskPage } from "../shared/tasks.ts";
import { requireUser, type AccessDenied } from "./access.ts";
import { D1Live } from "./d1.ts";
import { listAllTasks, listTasks } from "./tasks.ts";
import { CurrentUser, type User } from "./user.ts";

/**
 * What every request's Effect program runs in: this request's D1 binding and
 * its verified user. The RPC route, the SSR preload and the CSV route all use
 * it, so "a request's environment" is defined once.
 */
export const requestLayer = (user: User): Layer.Layer<SqlClient.SqlClient | CurrentUser> =>
  Layer.mergeAll(D1Live(env.DB), Layer.succeed(CurrentUser, user));

/**
 * The executable edge: the one place in the Worker where an Effect program
 * becomes a Promise for a framework callback (Start middleware, server
 * function, server route). Declared in `.effect-skill.json`; everything below
 * is built on it.
 */
export const runRequest = <A, E>(program: Effect.Effect<A, E>): Promise<A> =>
  Effect.runPromise(program);

export const runForUser = <A, E>(
  user: User,
  program: Effect.Effect<A, E, SqlClient.SqlClient | CurrentUser>,
): Promise<A> => runRequest(Effect.provide(program, requestLayer(user)));

/** The Access check as an Exit, so the middleware chooses `next()` or a 401. */
export const authenticate = (request: Request): Promise<Exit.Exit<User, AccessDenied>> =>
  runRequest(Effect.exit(requireUser(request)));

/** The SSR preload (imported by the server function's handler only). */
export const runGetTasks = (user: User, filter: TaskFilter): Promise<TaskPage> =>
  runForUser(user, listTasks(filter));

/** The CSV route's rows. */
export const runExport = (user: User) => runForUser(user, listAllTasks);
