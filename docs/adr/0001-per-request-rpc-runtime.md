# ADR 0001 — The RPC runtime is built per request

Status: accepted (since `566d6da`)
Trigger: one request's RPC I/O must never run in another request's Worker context.
Rule: [AGENTS.md › Boundaries › One executable edge](../../AGENTS.md) · code: `src/routes/api/rpc.ts`, `src/app/server/rpc-server.ts`, `src/app/server/runtime.ts`

## Context

`RpcServer.layerHttp` serves each call on a forked fiber inside the runtime that built it. The layer also carries `requestLayer(user)`: the D1 binding and the `CurrentUser` of _this_ request. A Worker isolate serves many requests concurrently, and the Workers runtime refuses (or worse, misattributes) I/O started under one request's context and resolved under another's.

## Decision

`src/routes/api/rpc.ts` builds `rpcWebHandler(requestLayer(user))` (`src/app/server/rpc-server.ts`: `HttpRouter.toWebHandler(RpcServer.layerHttp(…))`) on every POST and disposes it when the response is done. The response body is read into memory **before** dispose, because the body stream belongs to the runtime being disposed. RPC responses are small JSON documents, so buffering costs nothing measurable.

## Alternatives rejected

- **One module-level runtime, user passed per call.** The RPC server's fibers and the D1 client would outlive the request that created them; the owner would become a parameter instead of a layer, which is the exact hole `CurrentUser` closes.
- **A runtime cached per isolate with a per-request `FiberRef` for the user.** Still shares the server fiber across requests; correctness would depend on every handler reading the ref, not on construction.
- **Streaming the body through after dispose.** Reads from a disposed scope; works until it doesn't.

## Removal condition

A streaming RPC (`RpcSchema.Stream`) on this route. Its body must outlive the handler call, so dispose has to be tied to stream completion (e.g. a `TransformStream` whose `flush` disposes) instead of happening after `arrayBuffer()`. At that point this ADR is superseded, not patched.
