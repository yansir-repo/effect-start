import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { type RpcClient, RpcSerialization, RpcServer } from "effect/rpc";
import type { SqlClient } from "effect/sql";
import { TasksRpcs } from "../../tasks/shared/rpc.ts";
import { TasksHandlers } from "../../tasks/server/handlers.ts";
import { rpcInProcess } from "../../core/server/rpc-in-process.ts";
import type { CurrentUser } from "../../core/server/user.ts";

/** Every server span of an RPC call is `rpc.<Tag>`, over HTTP or in-process. */
const SPAN_PREFIX = "rpc";

/**
 * The Effect RPC server as a web handler over one request's environment
 * (`requestLayer` in the Worker, the SQLite one in tests). Its per-call span
 * (`rpc.ToggleTask`, attribute `rpc.method`) ends in that environment's span
 * logger (`src/core/server/telemetry.ts`), with the service spans as its children.
 */
export const rpcWebHandler = (environment: Layer.Layer<SqlClient.SqlClient | CurrentUser>) =>
  HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: TasksRpcs,
      path: "/api/rpc",
      protocol: "http",
      spanPrefix: SPAN_PREFIX,
    }).pipe(
      Layer.provide(TasksHandlers),
      Layer.provide(environment),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableLogger: true },
  );

/**
 * One RPC call from the server itself (the SSR preload): the same group,
 * handlers and spans as `rpcWebHandler`, without HTTP. It needs the request's
 * environment, which the caller provides (`runForUser`).
 */
export const rpcCall = <A, E>(
  call: (client: RpcClient.FromGroup<typeof TasksRpcs>) => Effect.Effect<A, E>,
): Effect.Effect<A, E, SqlClient.SqlClient | CurrentUser> =>
  rpcInProcess(TasksRpcs, { spanPrefix: SPAN_PREFIX }).pipe(
    Effect.flatMap(({ client, end }) => Effect.onExit(call(client), () => end)),
    Effect.scoped,
    Effect.provide(TasksHandlers),
  );
