import { Deferred, Effect, type Scope } from "effect";
import { type Rpc, RpcClient, type RpcGroup, RpcServer } from "effect/rpc";

/**
 * A group's RPC server and a client of it in one process: no HTTP, no
 * serializer. A call goes through the same server machinery as an HTTP one
 * (the group's handlers and middleware, its span named `${spanPrefix}.<Tag>`,
 * its typed failure), so a server-side caller such as the SSR preload reads
 * through the RPC, not around it.
 *
 * `RpcTest.makeClient` is the same wiring without a span prefix. The client
 * side is untraced: over HTTP the client span is the browser's and never
 * reaches the Worker's tracer, so in-process it must not either.
 */
export const rpcInProcess = <Rpcs extends Rpc.Any>(
  group: RpcGroup.RpcGroup<Rpcs>,
  options: { readonly spanPrefix: string },
): Effect.Effect<
  {
    readonly client: RpcClient.RpcClient<Rpcs>;
    /**
     * End the client as a transport does: the server finishes every request
     * it is running (its span included) and then ends the client. Closing the
     * scope before that would interrupt a request that already answered, and
     * its span would say `interrupted`.
     */
    readonly end: Effect.Effect<void>;
  },
  never,
  Scope.Scope | Rpc.ToHandler<Rpcs> | Rpc.Middleware<Rpcs> | Rpc.MiddlewareClient<Rpcs>
> =>
  Effect.gen(function* () {
    const ended = yield* Deferred.make<void>();
    // oxlint-disable-next-line prefer-const -- the server's reply path closes over the client made after it
    let client!: Effect.Success<ReturnType<typeof RpcClient.makeNoSerialization<Rpcs, never>>>;
    const server = yield* RpcServer.makeNoSerialization(group, {
      spanPrefix: options.spanPrefix,
      onFromServer: (response) =>
        response._tag === "ClientEnd"
          ? Deferred.succeed(ended, undefined).pipe(Effect.asVoid)
          : client.write(response),
    });
    client = yield* RpcClient.makeNoSerialization(group, {
      supportsAck: true,
      disableTracing: true,
      onFromClient: ({ message }) => server.write(0, message),
    });
    return {
      client: client.client,
      end: Effect.andThen(server.write(0, { _tag: "Eof" }), Deferred.await(ended)),
    };
  });
