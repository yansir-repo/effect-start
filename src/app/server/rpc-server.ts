import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import type { SqlClient } from "effect/sql";
import { TasksRpcs } from "../../tasks/shared/rpc.ts";
import { TasksHandlers } from "../../tasks/server/handlers.ts";
import type { CurrentUser } from "../../core/server/user.ts";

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
      spanPrefix: "rpc",
    }).pipe(
      Layer.provide(TasksHandlers),
      Layer.provide(environment),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableLogger: true },
  );
