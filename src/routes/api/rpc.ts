import { createFileRoute } from "@tanstack/react-router";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { env } from "cloudflare:workers";
import { requireUser } from "../../server/access.ts";
import { D1Live } from "../../server/d1.ts";
import { TasksHandlers } from "../../server/handlers.ts";
import { TasksRpcs } from "../../server/rpc.ts";
import { CurrentUser, type User } from "../../server/user.ts";

/**
 * The Effect RPC endpoint. Access is verified at the edge and again here; the
 * user and D1 client are request-scoped layers.
 */
const build = (user: User) =>
  HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: TasksRpcs,
      path: "/api/rpc",
      protocol: "http",
    }).pipe(
      Layer.provide(TasksHandlers),
      Layer.provide(Layer.succeed(CurrentUser, user)),
      Layer.provide(D1Live(env.DB)),
      Layer.provide(RpcSerialization.layerJson),
    ),
    { disableLogger: true },
  );

const handle = (request: Request): Promise<Response> =>
  requireUser(request).then(
    (user) => {
      const rpc = build(user);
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
    },
    () => new Response("Unauthorized", { status: 401 }),
  );

export const Route = createFileRoute("/api/rpc")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
    },
  },
});
