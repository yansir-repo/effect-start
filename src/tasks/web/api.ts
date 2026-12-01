import { Context, Effect, Option, Schema } from "effect";
import { AsyncResult, Atom, AtomRpc } from "effect/reactivity";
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
import { rpcHttpProtocol } from "../../core/web/rpc-transport.ts";

/** The browser's typed RPC client. */
export class Api extends AtomRpc.Service<Api>()("Api", {
  group: TasksRpcs,
  protocol: rpcHttpProtocol("/api/rpc"),
}) {}

/** The board's input: the URL filter, written by the route. */
export const filterAtom = Atom.make<TaskFilter>({}).pipe(Atom.keepAlive);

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
 *
 * The SSR page seeds it (`seededPage`), so hydration renders without a
 * request; a new filter or a refresh reads through RPC.
 */
export const pageAtom = Api.runtime
  .atom((get) => {
    const filter = get(filterAtom);
    return Effect.map(
      Effect.flatMap(Api, (client) => client("ListTasks", filter)),
      (page): Loaded => ({ filter, page }),
    );
  })
  .pipe(Atom.keepAlive);

/**
 * The registry entry that starts `pageAtom` from the SSR page: with
 * `skipInitialRun` its effect does not run on mount, only once `filterAtom`
 * changes or the atom is refreshed (Effect ≥ 4.1).
 */
export const seededPage = (filter: TaskFilter, page: TaskPage) =>
  Atom.initialValue(pageAtom, AsyncResult.success<Loaded>({ filter, page }), {
    skipInitialRun: true,
  });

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
