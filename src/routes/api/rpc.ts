import { createFileRoute } from "@tanstack/react-router";
import {
  CONTRACT_MISMATCH_STATUS,
  RPC_CONTRACT,
  RPC_CONTRACT_HEADER,
  speaksOtherContract,
} from "../../core/shared/contract-version.ts";
import { rpcWebHandler } from "../../app/server/rpc-server.ts";
import { requestLayer } from "../../app/server/runtime.ts";
import type { User } from "../../core/server/user.ts";

/**
 * The Effect RPC endpoint. The user comes from the Start request middleware
 * (`src/start.ts`), which already verified the Access JWT.
 *
 * The runtime is built and disposed per request, and the body is read before
 * dispose (its stream is owned by that runtime). Why, and the removal
 * condition: docs/adr/0001-per-request-rpc-runtime.md.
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
      // A client of another build is refused before its payload is decoded;
      // it reloads to get this build (docs/adr/0009-two-builds-coexist.md).
      POST: ({ request, context }) =>
        speaksOtherContract(request.headers.get(RPC_CONTRACT_HEADER))
          ? new Response("RPC contract mismatch: reload to get this server's build", {
              status: CONTRACT_MISMATCH_STATUS,
              headers: { [RPC_CONTRACT_HEADER]: RPC_CONTRACT, "content-type": "text/plain" },
            })
          : handle(request, context.user),
    },
  },
});
