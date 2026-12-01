import { Context, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";
import {
  insertIntoPage,
  removeFromPage,
  setLockedInPage,
  togglePage,
} from "../shared/optimistic.ts";
import { TasksRpcs } from "../shared/rpc.ts";
import {
  resolveQuery,
  Task,
  type CreateTaskInput,
  type TaskFilter,
  type TaskPage,
} from "../shared/tasks.ts";
import {
  CONTRACT_MISMATCH_STATUS,
  RPC_CONTRACT,
  RPC_CONTRACT_HEADER,
} from "../../core/shared/contract-version.ts";
import { reloadForAuth, reloadOnce } from "../../core/web/errors.ts";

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

/** The browser's typed RPC client. */
export class Api extends AtomRpc.Service<Api>()("Api", {
  group: TasksRpcs,
  protocol: RpcClient.layerProtocolHttp({
    url: "/api/rpc",
    transformClient: (client) => withContract(withAuthRedirect(client)),
  }).pipe(
    Layer.provide(
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchWithTimeout)),
      ),
    ),
    Layer.provide(RpcSerialization.layerJson),
  ),
}) {}

/** The board's input: the URL filter, written by the route. */
export const filterAtom = Atom.make<TaskFilter>({}).pipe(Atom.keepAlive);

/**
 * The SSR page for the registry's first filter. It is spent by the first build
 * of `pageAtom`, so hydration renders it without a request and every later
 * build (a refresh or a new filter) reads through RPC.
 */
export const seedAtom = Atom.make<TaskPage | undefined>(undefined).pipe(Atom.keepAlive);

/** A page together with the filter it answers. */
export interface Loaded {
  readonly filter: TaskFilter;
  readonly page: TaskPage;
}

/**
 * The cache: one page, the answer to `filterAtom`. Refreshing it refetches, so
 * it is the source `Atom.optimistic` expects: after a successful write the
 * optimistic layer refreshes it and shows the server's page when it lands.
 * Carrying the filter lets the board tell "refreshing the same page" apart
 * from "showing an older filter's page while the new one loads".
 */
export const pageAtom = Api.runtime
  .atom((get) => {
    const filter = get(filterAtom);
    const seed = get.once(seedAtom);
    if (seed !== undefined) {
      get.set(seedAtom, undefined);
      return Effect.succeed<Loaded>({ filter, page: seed });
    }
    return Effect.map(
      Effect.flatMap(Api, (client) => client("ListTasks", filter)),
      (page): Loaded => ({ filter, page }),
    );
  })
  .pipe(Atom.keepAlive);

const onPage =
  (f: (page: TaskPage) => TaskPage) =>
  (loaded: Loaded): Loaded => ({ ...loaded, page: f(loaded.page) });

/** What the board renders: the cache plus in-flight writes, rolled back on failure. */
export const optimisticPage = pageAtom.pipe(Atom.optimistic);

type Client = Context.Service.Shape<typeof Api>;

/** A call's own fn atom, so concurrent writes never interrupt each other. */
const call =
  <A, B, E>(f: (client: Client, input: A) => Effect.Effect<B, E>) =>
  () =>
    Api.runtime.fn((input: A) => Effect.flatMap(Api, (client) => f(client, input)));

export interface CreateTaskRequest {
  readonly input: CreateTaskInput;
  readonly commandId: string;
  /** The filter the board is showing, to place the provisional row. */
  readonly filter: TaskFilter;
}

const provisional = (request: CreateTaskRequest): Task => ({
  id: `tmp:${request.commandId}`,
  title: request.input.title,
  due: request.input.due.toISOString(),
  priority: request.input.priority,
  done: false,
  locked: false,
  version: 0,
  createdAt: "",
});

/** Adds a provisional `tmp:` row; the refreshed page replaces it with the server's. */
export const createTask = optimisticPage.pipe(
  Atom.optimisticFn({
    reducer: (current, request: CreateTaskRequest) =>
      AsyncResult.map(
        current,
        onPage((page) => insertIntoPage(page, provisional(request), resolveQuery(request.filter))),
      ),
    fn: call((client, request: CreateTaskRequest) =>
      client("CreateTask", { input: request.input, commandId: request.commandId }),
    ),
  }),
);

/**
 * Row writes are keyed by id: two rows write concurrently, one row writes in
 * order (its next CAS needs the version the previous write produced).
 */
export const toggleTask = Atom.family((id: string) =>
  optimisticPage.pipe(
    Atom.optimisticFn({
      reducer: (current, _expectedVersion: number) =>
        AsyncResult.map(
          current,
          onPage((page) => togglePage(page, id)),
        ),
      fn: call((client, expectedVersion: number) => client("ToggleTask", { id, expectedVersion })),
    }),
  ),
);

export const deleteTask = Atom.family((id: string) =>
  optimisticPage.pipe(
    Atom.optimisticFn({
      reducer: (current, _expectedVersion: number) =>
        AsyncResult.map(
          current,
          onPage((page) => removeFromPage(page, id)),
        ),
      fn: call((client, expectedVersion: number) => client("DeleteTask", { id, expectedVersion })),
    }),
  ),
);

export const setTaskLocked = Atom.family((id: string) =>
  optimisticPage.pipe(
    Atom.optimisticFn({
      reducer: (current, request: { readonly expectedVersion: number; readonly locked: boolean }) =>
        AsyncResult.map(
          current,
          onPage((page) => setLockedInPage(page, id, request.locked)),
        ),
      fn: call((client, request: { readonly expectedVersion: number; readonly locked: boolean }) =>
        client("SetTaskLocked", { id, ...request }),
      ),
    }),
  ),
);

/**
 * Every write keyed by a row, in one list. A row's gate and its server
 * snapshots are derived from it, so a new row write is in flight and
 * confirming exactly like the others once it is listed here.
 */
const rowWrites = (id: string) => [toggleTask(id), deleteTask(id), setTaskLocked(id)] as const;

export interface RowWrites {
  /** One of the row's writes has not returned: its next CAS needs that result. */
  readonly inFlight: boolean;
  /** The rows the writes returned (those whose success is a `Task`): server snapshots. */
  readonly returned: ReadonlyArray<Task>;
}

const isTask = Schema.is(Task);

export const rowWriteState = Atom.family((id: string) =>
  Atom.make((get): RowWrites => {
    const results = rowWrites(id).map((write) => get(write));
    return {
      inFlight: results.some((result) => result.waiting),
      returned: results
        .flatMap((result) => Option.toArray(AsyncResult.value(result)))
        .filter(isTask),
    };
  }),
);
