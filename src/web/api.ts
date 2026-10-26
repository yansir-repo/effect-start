import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { TasksRpcs } from "../server/rpc.ts";
import { removeTaskFromList, toggleTaskInList } from "../shared/optimistic.ts";
import {
  type CreateTaskCommand,
  Task,
  type TaskFilter,
  type TaskPage,
} from "../shared/tasks.ts";

/** Abort a hung RPC after 15s; offline/slow networks surface as a normal error. */
const fetchWithTimeout: typeof globalThis.fetch = (input, init) => {
  const timeout = AbortSignal.timeout(15_000);
  const signal =
    init?.signal === null || init?.signal === undefined
      ? timeout
      : AbortSignal.any([init.signal, timeout]);
  return globalThis.fetch(input, { ...init, signal });
};

const csrfToken = (): string | undefined => {
  if (typeof document === "undefined") return undefined;
  const match = /(?:^|;\s*)pk_csrf=([^;]+)/.exec(document.cookie);
  return match?.[1];
};

/** The browser's typed RPC client. */
export class Api extends AtomRpc.Service<Api>()("Api", {
  group: TasksRpcs,
  protocol: RpcClient.layerProtocolHttp({
    url: "/api/rpc",
    transformClient: (client) => {
      const token = csrfToken();
      return token === undefined
        ? client
        : HttpClient.mapRequest(client, HttpClientRequest.setHeader("x-csrf-token", token));
    },
  }).pipe(
    Layer.provide(
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchWithTimeout)),
      ),
    ),
    Layer.provide(RpcSerialization.layerJson),
  ),
}) {}

/**
 * The cache is an ordinary writable Atom, seeded from SSR and updated by an
 * explicit `loadTasks`. It has no mount effect, so hydration cannot trigger a
 * request; invalidation is the caller's `loadTasks()` after a mutation.
 *
 * The serialization key/schema are ready for `Hydration.dehydrate` when you
 * outgrow `useAtomInitialValues`; this boilerplate seeds the registry directly.
 */
export const tasksState = Atom.serializable(
  Atom.make<AsyncResult.AsyncResult<ReadonlyArray<Task>, unknown>>(
    AsyncResult.initial(),
  ),
  {
    key: "tasks",
    schema: AsyncResult.Schema({
      success: Schema.Array(Task),
      error: Schema.Unknown,
    }),
  },
);

/** The current page's total, kept beside the cache (the header/pager reads it). */
export const totalState = Atom.make(0);

/** Only the newest load is allowed to write the cache (stale responses lose). */
let loadGeneration = 0;

/** Fetch one filtered page through Effect RPC and write it into the cache. */
export const loadTasks = Api.runtime.fn((filter: TaskFilter, get) =>
  Effect.gen(function* () {
    const generation = ++loadGeneration;
    const client = yield* Api;
    const page = yield* client("ListTasks", filter);
    if (generation === loadGeneration) {
      get.set(tasksState, AsyncResult.success(page.tasks));
      get.set(totalState, page.total);
    }
    return page;
  }),
);

export const createTaskMutation = Api.mutation("CreateTask");
export const toggleTaskMutation = Api.mutation("ToggleTask");
export const deleteTaskMutation = Api.mutation("DeleteTask");

/** The cache plus a writable optimistic layer; failures roll back to the source. */
export const optimisticTasks = tasksState.pipe(Atom.optimistic);

/** Adds a provisional row; the server's id replaces it after `loadTasks()`. */
export const createTaskOptimistic = optimisticTasks.pipe(
  Atom.optimisticFn({
    reducer: (current, input: { readonly payload: CreateTaskCommand }) =>
      AsyncResult.map(current, (tasks) =>
        [
          ...tasks,
          {
            id: `tmp:${crypto.randomUUID()}`,
            title: input.payload.input.title.trim(),
            due: input.payload.input.due.toISOString(),
            priority: input.payload.input.priority,
            done: false,
            locked: false,
            version: 0,
            createdAt: "1970-01-01T00:00:00.000Z",
          } satisfies Task,
        ],
      ),
    fn: createTaskMutation,
  }),
);

/** Removes the row immediately; a server failure rolls it back. */
export const deleteTaskOptimistic = optimisticTasks.pipe(
  Atom.optimisticFn({
    reducer: (
      current,
      input: { readonly payload: { readonly id: string; readonly expectedVersion: number } },
    ) =>
      AsyncResult.map(current, (tasks) =>
        removeTaskFromList(tasks, input.payload.id),
      ),
    fn: deleteTaskMutation,
  }),
);

export const toggleTask = optimisticTasks.pipe(
  Atom.optimisticFn({
    reducer: (
      current,
      input: { readonly payload: { readonly id: string; readonly expectedVersion: number } },
    ) =>
      AsyncResult.map(current, (tasks) =>
        toggleTaskInList(tasks, input.payload.id),
      ),
    fn: toggleTaskMutation,
  }),
);
