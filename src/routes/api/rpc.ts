import { createFileRoute } from "@tanstack/react-router";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { env } from "cloudflare:workers";
import { TasksHandlers } from "../../server/handlers.ts";
import { D1Live } from "../../server/d1.ts";
import { TasksRpcs } from "../../server/rpc.ts";

/**
 * The Effect RPC endpoint. Layers are built per request: the D1 binding is
 * request-scoped, and an RPC runtime is cheap (no cron, no shared mutable state).
 */
const handle = (request: Request): Promise<Response> => {
  const rpc = HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: TasksRpcs,
      path: "/api/rpc",
      protocol: "http",
    }).pipe(
      Layer.provide(TasksHandlers),
      Layer.provide(D1Live(env.DB)),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableLogger: true },
  );
  // Read the body before disposing the runtime (response streams are owned by it).
  return rpc.handler(request).then(
    (response) =>
      response.arrayBuffer().then((body) => {
        void rpc.dispose();
        return new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }),
    () => {
      void rpc.dispose();
      return new Response("RPC handler failed", { status: 500 });
    },
  );
};

export const Route = createFileRoute("/api/rpc")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
    },
  },
});
