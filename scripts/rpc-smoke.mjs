import { Effect, Exit, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { TasksRpcs } from "../src/server/rpc.ts";
import { accessHeaders } from "./access-env.mjs";

const url = process.env.BASE_URL ?? "http://localhost:5173";
const access = accessHeaders(url);
const protocol = RpcClient.layerProtocolHttp({
  url: `${url}/api/rpc`,
  transformClient: (client) =>
    Object.keys(access).length === 0
      ? client
      : HttpClient.mapRequest(client, HttpClientRequest.setHeaders(access)),
}).pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provide(RpcSerialization.layerJson),
);

const run = (f) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(TasksRpcs);
      return yield* f(client);
    }).pipe(Effect.scoped, Effect.provide(protocol)),
  );

const initial = await run((client) => client.ListTasks({}));
console.log("initial:", initial.total, initial.tasks.map((t) => t.id));

const created = await run((client) =>
  client.CreateTask({
    title: "RPC task",
    due: new Date("2026-11-01T00:00:00.000Z"),
    priority: "low",
  }),
);
console.log("created:", created.id, created.title, "due:", created.due);

const toggled = await run((client) => client.ToggleTask({ id: created.id }));
console.log("toggled done:", toggled.done);

const locked = await run((client) =>
  client.ToggleTask({ id: "seed-locked" }).pipe(Effect.exit),
);
console.log("locked exit:", Exit.isFailure(locked));
if (Exit.isFailure(locked)) console.log(JSON.stringify(locked.cause).slice(0, 240));

await run((client) => client.DeleteTask({ id: created.id }));
const after = await run((client) => client.ListTasks({}));
console.log("after delete:", after.total);
