import { Effect, Exit, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { TasksRpcs } from "../src/shared/rpc.ts";
import { accessHeaders } from "./access-env.mjs";

const url = process.env.BASE_URL ?? "http://localhost:5173";
const access = accessHeaders(url);
const protocol = RpcClient.layerProtocolHttp({
  url: `${url}/api/rpc`,
  transformClient: (client) =>
    Object.keys(access).length === 0
      ? client
      : HttpClient.mapRequest(client, HttpClientRequest.setHeaders(access)),
}).pipe(Layer.provide(FetchHttpClient.layer), Layer.provide(RpcSerialization.layerJson));

const run = (f) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(TasksRpcs);
      return yield* f(client);
    }).pipe(Effect.scoped, Effect.provide(protocol)),
  );

const initial = await run((client) => client.ListTasks({}));
console.log(
  "initial:",
  initial.total,
  initial.tasks.map((t) => t.id),
);

const commandId = crypto.randomUUID();
const createInput = {
  title: "RPC task",
  due: new Date("2026-11-01T00:00:00.000Z"),
  priority: "low",
};
const created = await run((client) => client.CreateTask({ input: createInput, commandId }));
console.log(
  "created:",
  created.id,
  created.title,
  "due:",
  created.due,
  "version:",
  created.version,
);

// Same command id: idempotent retry returns the original row.
const retried = await run((client) => client.CreateTask({ input: createInput, commandId }));
console.log("idempotent create:", retried.id === created.id, retried.version);
if (retried.id !== created.id) process.exit(1);

const toggled = await run((client) =>
  client.ToggleTask({ id: created.id, expectedVersion: created.version }),
);
console.log("toggled done:", toggled.done, "version:", toggled.version);

// Stale CAS token must be a typed conflict.
const stale = await run((client) =>
  client.ToggleTask({ id: created.id, expectedVersion: created.version }).pipe(Effect.exit),
);
console.log("stale exit:", Exit.isFailure(stale));
if (Exit.isFailure(stale)) console.log(JSON.stringify(stale.cause).slice(0, 300));

const page = await run((client) => client.ListTasks({}));
const lockedTask = page.tasks.find((task) => task.id === "seed-locked");
if (lockedTask) {
  const locked = await run((client) =>
    client.ToggleTask({ id: lockedTask.id, expectedVersion: lockedTask.version }).pipe(Effect.exit),
  );
  console.log("locked exit:", Exit.isFailure(locked));
  if (Exit.isFailure(locked)) console.log(JSON.stringify(locked.cause).slice(0, 300));
}

// Lock is a CAS write; a locked row refuses toggle; unlock restores it.
const locked = await run((client) =>
  client.SetTaskLocked({ id: created.id, expectedVersion: toggled.version, locked: true }),
);
const refused = await run((client) =>
  client.ToggleTask({ id: created.id, expectedVersion: locked.version }).pipe(Effect.exit),
);
const unlocked = await run((client) =>
  client.SetTaskLocked({ id: created.id, expectedVersion: locked.version, locked: false }),
);
console.log(
  "lock:",
  locked.locked,
  "refused while locked:",
  Exit.isFailure(refused),
  "unlock:",
  !unlocked.locked,
);
if (!locked.locked || !Exit.isFailure(refused) || unlocked.locked) process.exit(1);

await run((client) => client.DeleteTask({ id: created.id, expectedVersion: unlocked.version }));
const after = await run((client) => client.ListTasks({}));
console.log("after delete:", after.total);
