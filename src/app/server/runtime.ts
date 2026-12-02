import { Effect, type Layer } from "effect";
import type { SqlClient } from "effect/sql";
import { env } from "cloudflare:workers";
import type { RpcClient } from "effect/rpc";
import type { TasksRpcs } from "../../tasks/shared/rpc.ts";
import { AccessDenied, requireUser } from "../../core/server/auth.ts";
import { authRoute, refusal } from "../../core/server/auth-routes.ts";
import { requestEnvironment } from "../../core/server/environment.ts";
import { SPAN_ATTRIBUTE_KEYS } from "../telemetry.ts";
import { listAllTasks } from "../../tasks/server/tasks.ts";
import { rpcCall } from "./rpc-server.ts";
import type { CurrentUser, User } from "../../core/server/user.ts";

/**
 * What every request's Effect program runs in: this request's D1 binding, its
 * verified user and the span logger (`requestEnvironment`). The RPC route, the
 * SSR preload and the CSV route all use it, so "a request's environment" is
 * defined once, and every span in it reaches the same tracer.
 */
export const requestLayer = (user: User): Layer.Layer<SqlClient.SqlClient | CurrentUser> =>
  requestEnvironment(env.DB, user, SPAN_ATTRIBUTE_KEYS);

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

/**
 * The request middleware's verdict: a sign-in path's response, the refusal
 * of a request without an allowed session, or the verified user.
 */
export const gate = (request: Request): Promise<Response | User> =>
  authRoute(request) ??
  runRequest(
    Effect.match(requireUser(request), {
      onFailure: (denied) => refusal(request, denied),
      onSuccess: (user) => user,
    }),
  );

/**
 * An RPC call made by the server for this request's user (the SSR preload,
 * imported only by its server branch): the RPC's own handler, span and typed
 * failure. `user` is `context.user` from the request middleware; a request
 * without one is refused as `AccessDenied`, as the middleware would.
 */
export const runRpc = <A, E>(
  user: User | undefined,
  call: (client: RpcClient.FromGroup<typeof TasksRpcs>) => Effect.Effect<A, E>,
): Promise<A> =>
  runRequest(
    Effect.fromNullishOr(user).pipe(
      Effect.mapError(
        () =>
          new AccessDenied({ reason: "signed-out", message: "no verified user for this request" }),
      ),
      Effect.flatMap((verified) => Effect.provide(rpcCall(call), requestLayer(verified))),
    ),
  );

/** The CSV route's rows. */
export const runExport = (user: User) => runForUser(user, listAllTasks);
