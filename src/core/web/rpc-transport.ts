import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import {
  CONTRACT_MISMATCH_STATUS,
  RPC_CONTRACT,
  RPC_CONTRACT_HEADER,
} from "../shared/contract-version.ts";
import { reloadForAuth, reloadOnce } from "./errors.ts";

/**
 * The browser's RPC transport, whatever the group: JSON over HTTP POST with a
 * 15s timeout, a reload on 401 (Access) and on another build's contract (409).
 * A domain's `AtomRpc.Service` uses `rpcHttpProtocol(url)` as its `protocol`.
 */

/** Abort a hung RPC after 15s; offline/slow networks surface as a normal error. */
const fetchWithTimeout: typeof globalThis.fetch = (input, init) => {
  const timeout = AbortSignal.timeout(15_000);
  const signal =
    init?.signal === null || init?.signal === undefined
      ? timeout
      : AbortSignal.any([init.signal, timeout]);
  return globalThis.fetch(input, { ...init, signal });
};

/**
 * A 401 means the Access session ended. The transport hands the document to
 * Access (a reload, so the edge can redirect) and the call never settles: no
 * caller sees a rollback or an error message for a page that is going away.
 */
const withAuthRedirect = <E, R>(client: HttpClient.HttpClient.With<E, R>) =>
  HttpClient.tap(client, (response) =>
    response.status === 401
      ? Effect.andThen(Effect.sync(reloadForAuth), Effect.never)
      : Effect.void,
  );

/**
 * Every request names this build's contract. A refusal means the server runs
 * another build: reload once to get it, and the call never settles. If this
 * tab already reloaded for that server contract (a deploy still propagating),
 * the refusal surfaces as a failed call instead of a reload loop.
 */
const withContract = <E, R>(client: HttpClient.HttpClient.With<E, R>) =>
  HttpClient.tap(
    HttpClient.mapRequest(client, HttpClientRequest.setHeader(RPC_CONTRACT_HEADER, RPC_CONTRACT)),
    (response) => {
      const server = response.headers[RPC_CONTRACT_HEADER];
      return response.status === CONTRACT_MISMATCH_STATUS &&
        server !== undefined &&
        reloadOnce("rpc-contract", server)
        ? Effect.never
        : Effect.void;
    },
  );

/** The HTTP protocol layer every browser RPC client in the app uses. */
export const rpcHttpProtocol = (url: string) =>
  RpcClient.layerProtocolHttp({
    url,
    transformClient: (client) => withContract(withAuthRedirect(client)),
  }).pipe(
    Layer.provide(
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchWithTimeout)),
      ),
    ),
    Layer.provide(RpcSerialization.layerJson),
  );
