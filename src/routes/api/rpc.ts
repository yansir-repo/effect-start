import { createFileRoute } from "@tanstack/react-router";
import { rpcWebHandler } from "../../server/rpc-server.ts";
import { requestLayer } from "../../server/runtime.ts";
import type { User } from "../../server/user.ts";

/**
 * The Effect RPC endpoint. The user comes from the Start request middleware
 * (`src/start.ts`), which already verified the Access JWT.
 *
 * The runtime is built per request on purpose: the RPC server is a forked
 * fiber, and a Worker must not resolve one request's I/O from another
 * request's context. Responses are small JSON documents, so the body is read
 * before the runtime is disposed (its stream is owned by that runtime).
 * Removal condition: a streaming RPC (`RpcSchema.Stream`) on this route needs
 * the body to outlive this function, i.e. a dispose tied to stream completion.
 */
const handle = (request: Request, user: User): Promise<Response> => {
  const rpc = rpcWebHandler(requestLayer(user));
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
      POST: ({ request, context }) => handle(request, context.user),
    },
  },
});
