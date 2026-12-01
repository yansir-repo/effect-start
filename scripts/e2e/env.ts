import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc";
import { TasksRpcs } from "../../src/tasks/shared/rpc.ts";
import { accessHeaders } from "../access-env.mjs";

/** The server under test: `vp run dev` locally, or a deployed URL behind Access. */
export const base = process.env.BASE_URL ?? "http://localhost:5173";
export const access = accessHeaders(base) as Record<string, string>;

const protocol = RpcClient.layerProtocolHttp({
  url: `${base}/api/rpc`,
  transformClient: (client) =>
    Object.keys(access).length === 0
      ? client
      : HttpClient.mapRequest(client, HttpClientRequest.setHeaders(access)),
}).pipe(Layer.provide(FetchHttpClient.layer), Layer.provide(RpcSerialization.layerJson));

type Client = RpcClient.FromGroup<typeof TasksRpcs, RpcClientError.RpcClientError>;

/**
 * The setup client: the same `TasksRpcs` contract the browser uses, as a
 * machine client (no Origin, no Fetch Metadata) with the Access headers.
 */
export const rpc = <A, E>(f: (client: Client) => Effect.Effect<A, E>): Promise<A> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(TasksRpcs);
      return yield* f(client);
    }).pipe(Effect.scoped, Effect.provide(protocol)),
  );

/** Every row the E2E creates has this prefix, so a leftover is recognisable. */
export const PREFIX = "E2E ";

/** Remove rows whose title starts with `PREFIX` and contains `q` (unlocking first). */
export const removeRows = async (q: string) => {
  const { tasks } = await rpc((client) => client.ListTasks({ q, pageSize: 100 }));
  for (const task of tasks.filter((row) => row.title.startsWith(PREFIX))) {
    const version = task.locked
      ? (
          await rpc((client) =>
            client.SetTaskLocked({ id: task.id, expectedVersion: task.version, locked: false }),
          )
        ).version
      : task.version;
    await rpc((client) => client.DeleteTask({ id: task.id, expectedVersion: version }));
  }
};
