import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc";
import { DEV_URL } from "../../cloudflare.config.ts";
import { TasksRpcs } from "../../src/tasks/shared/rpc.ts";

/** The server under test: `vp run dev` locally, or the deployed staging URL. */
export const base = process.env.BASE_URL ?? DEV_URL;

/**
 * The E2E identity's session for `base`, as Playwright storage state:
 * `global-setup.ts` writes it, every page and the setup client carry it.
 */
export const SESSION_STATE = path.join(
  os.tmpdir(),
  `effect-start-e2e-${new URL(base).host.replace(/[^\w.-]/g, "_")}.json`,
);

/** The session cookie as a request header (read when a call is made: global setup writes it first). */
export const sessionHeader = (): Record<string, string> => {
  const { cookies } = JSON.parse(fs.readFileSync(SESSION_STATE, "utf8")) as {
    readonly cookies: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  };
  return { cookie: cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") };
};

const protocol = RpcClient.layerProtocolHttp({
  url: `${base}/api/rpc`,
  transformClient: (client) =>
    HttpClient.mapRequest(client, (request) =>
      HttpClientRequest.setHeaders(request, sessionHeader()),
    ),
}).pipe(Layer.provide(FetchHttpClient.layer), Layer.provide(RpcSerialization.layerJson));

type Client = RpcClient.FromGroup<typeof TasksRpcs, RpcClientError.RpcClientError>;

/**
 * The setup client: the same `TasksRpcs` contract the browser uses, as a
 * machine client (no Origin, no Fetch Metadata) with the E2E session.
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
