import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { escapeLike } from "../shared/query.ts";
import { resolveQuery } from "../shared/rules.ts";
import {
  Task,
  TaskConflict,
  TaskLocked,
  TaskNotFound,
  TaskQuery,
  type CreateTaskInput,
  type TaskFilter,
  type TaskPage,
} from "../shared/tasks.ts";
import { traced } from "./telemetry.ts";
import { CurrentUser } from "../../core/server/user.ts";

/**
 * The D1 row is `Task` on the wire, with SQLite's encodings: booleans are 0/1
 * and `createdAt` is `created_at`. One codec in both directions, derived from
 * the wire schema, so a new `Task` field is a compile error here, not a
 * silently dropped column.
 */
const rowFields = {
  ...Task.fields,
  done: Schema.BooleanFromBit,
  locked: Schema.BooleanFromBit,
};
const rowKeys = { createdAt: "created_at" } as const;
const TaskFromRow = Schema.Struct(rowFields).pipe(Schema.encodeKeys(rowKeys));

/** A page row carries the window count, so rows and total share one snapshot. */
const PageRow = Schema.Struct({ ...rowFields, total: Schema.Number }).pipe(
  Schema.encodeKeys(rowKeys),
);

const COLUMNS = "id, title, due, priority, done, locked, version, created_at";

const ById = Schema.Struct({ id: Schema.String, owner: Schema.String });
const ByCommand = Schema.Struct({ owner: Schema.String, commandId: Schema.String });
const Versioned = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
  expectedVersion: Schema.Number,
});
const Owner = Schema.Struct({ owner: Schema.String });
const NewTask = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
  commandId: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Task.fields.priority,
  createdAt: Schema.String,
});
const PageQuery = Schema.Struct({ owner: Schema.String, ...TaskQuery.fields });

/**
 * The query's predicate, built once for both the page and the fallback count.
 * It is the SQL side of `matchesQuery` in `src/tasks/shared/query.ts`; the two are
 * proven equal by `tasks.test.ts` against SQLite.
 */
const whereFor = (sql: SqlClient.SqlClient, query: typeof PageQuery.Type) =>
  sql.and([
    sql`owner = ${query.owner}`,
    ...(query.status === undefined ? [] : [sql`done = ${query.status === "done" ? 1 : 0}`]),
    ...(query.q === "" ? [] : [sql`title LIKE ${`%${escapeLike(query.q)}%`} ESCAPE '\\'`]),
  ]);

/** `id` breaks `created_at` ties, so OFFSET pages are a partition of one total order. */
const pageQuery = SqlSchema.findAll({
  Request: PageQuery,
  Result: PageRow,
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT ${sql.literal(COLUMNS)}, COUNT(*) OVER() AS total
                        FROM tasks WHERE ${whereFor(sql, query)}
                        ORDER BY created_at ASC, id ASC
                        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    }),
});

const countQuery = SqlSchema.findOne({
  Request: PageQuery,
  Result: Schema.Struct({ total: Schema.Number }),
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT COUNT(*) AS total FROM tasks WHERE ${whereFor(sql, query)}`;
    }),
});

const allQuery = SqlSchema.findAll({
  Request: Owner,
  Result: TaskFromRow,
  execute: ({ owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT ${sql.literal(COLUMNS)} FROM tasks WHERE owner = ${owner}
                        ORDER BY created_at ASC, id ASC`;
    }),
});

const insertQuery = SqlSchema.findOneOption({
  Request: NewTask,
  Result: TaskFromRow,
  execute: (row) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`INSERT INTO tasks
                          (id, owner, command_id, title, due, priority, done, locked, version, created_at)
                        VALUES
                          (${row.id}, ${row.owner}, ${row.commandId}, ${row.title}, ${row.due}, ${row.priority}, 0, 0, 1, ${row.createdAt})
                        ON CONFLICT(owner, command_id) DO NOTHING
                        RETURNING ${sql.literal(COLUMNS)}`;
    }),
});

const byCommandQuery = SqlSchema.findOneOption({
  Request: ByCommand,
  Result: TaskFromRow,
  execute: ({ owner, commandId }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT ${sql.literal(COLUMNS)} FROM tasks
                        WHERE owner = ${owner} AND command_id = ${commandId}`;
    }),
});

const findQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: TaskFromRow,
  execute: ({ id, owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT ${sql.literal(COLUMNS)} FROM tasks WHERE id = ${id} AND owner = ${owner}`;
    }),
});

/** CAS: the row changes only if it is still the version the client saw and unlocked. */
const toggleQuery = SqlSchema.findOneOption({
  Request: Versioned,
  Result: TaskFromRow,
  execute: ({ id, owner, expectedVersion }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks
                        SET done = 1 - done, version = version + 1
                        WHERE id = ${id} AND owner = ${owner}
                          AND version = ${expectedVersion} AND locked = 0
                        RETURNING ${sql.literal(COLUMNS)}`;
    }),
});

/** Lock state is the target, not a flip, so a retried lock is still "locked". */
const lockQuery = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...Versioned.fields, locked: Schema.Number }),
  Result: TaskFromRow,
  execute: ({ id, owner, expectedVersion, locked }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks
                        SET locked = ${locked}, version = version + 1
                        WHERE id = ${id} AND owner = ${owner} AND version = ${expectedVersion}
                        RETURNING ${sql.literal(COLUMNS)}`;
    }),
});

const deleteQuery = SqlSchema.findOneOption({
  Request: Versioned,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, owner, expectedVersion }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`DELETE FROM tasks
                        WHERE id = ${id} AND owner = ${owner}
                          AND version = ${expectedVersion} AND locked = 0
                        RETURNING id`;
    }),
});

/**
 * Every operation reads its owner from `CurrentUser`, so owner scoping is in
 * the type: an operation cannot run without a verified user in its context,
 * and no caller passes an owner it could get wrong.
 */
const owner = Effect.gen(function* () {
  return (yield* CurrentUser).id;
});

/** A failed SQL statement is a defect: there is no meaningful recovery in the board. */
export const listTasks = (filter: TaskFilter) => {
  const resolved = resolveQuery(filter);
  return Effect.gen(function* () {
    const query = { owner: yield* owner, ...resolved };
    const rows = yield* pageQuery(query).pipe(Effect.orDie);
    // Non-empty pages carry a window count from the same statement; an empty
    // page has no row to carry it (docs/adr/0004-window-count-pagination.md).
    const total = rows[0]?.total ?? (yield* countQuery(query).pipe(Effect.orDie)).total;
    return {
      tasks: rows.map(({ total: _total, ...task }) => task),
      total,
      page: query.page,
      pageSize: query.pageSize,
    } satisfies TaskPage;
  }).pipe(traced("tasks.list", { page: resolved.page, pageSize: resolved.pageSize }));
};

export const listAllTasks = Effect.flatMap(owner, (owner) =>
  allQuery({ owner }).pipe(Effect.orDie),
).pipe(traced("tasks.export"));

export const createTask = (input: CreateTaskInput, commandId: string) =>
  Effect.gen(function* () {
    const user = yield* owner;
    const inserted = yield* insertQuery({
      id: crypto.randomUUID(),
      owner: user,
      commandId,
      title: input.title,
      due: input.due.toISOString(),
      priority: input.priority,
      createdAt: DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis)),
    }).pipe(Effect.orDie);
    if (Option.isSome(inserted)) return inserted.value;
    // The command id already exists: a retry must return the original row.
    const existing = yield* byCommandQuery({ owner: user, commandId }).pipe(Effect.orDie);
    if (Option.isSome(existing)) return existing.value;
    return yield* Effect.die("CreateTask: command conflict without a row");
  }).pipe(traced("tasks.create", { commandId }));

/**
 * A CAS write that matched no row is explained by the row's current state,
 * checked in the order of the write's own predicates: the row exists, then
 * (for guarded writes) it is unlocked, then it is at the expected version.
 */
const currentRow = (id: string) =>
  Effect.gen(function* () {
    const row = yield* findQuery({ id, owner: yield* owner }).pipe(Effect.orDie);
    return Option.isSome(row)
      ? row.value
      : yield* new TaskNotFound({ id, message: "Task not found" });
  });

const conflict = (id: string) =>
  new TaskConflict({
    id,
    message: "This task changed in another tab. Reload and try again.",
  });

/** For writes guarded by `version` only. */
const explainVersionMiss = (id: string) =>
  Effect.flatMap(currentRow(id), () => Effect.fail(conflict(id)));

/** For writes guarded by `version` and `locked = 0`. */
const explainGuardedMiss = (id: string) =>
  Effect.flatMap(currentRow(id), (row) =>
    Effect.fail(row.locked ? new TaskLocked({ id, message: "This task is locked" }) : conflict(id)),
  );

const casWrite = <A, R, E, R2>(
  write: Effect.Effect<Option.Option<A>, never, R>,
  explain: Effect.Effect<never, E, R2>,
) => Effect.flatMap(write, (row) => (Option.isSome(row) ? Effect.succeed(row.value) : explain));

const versioned = (id: string, expectedVersion: number) =>
  Effect.map(owner, (owner) => ({ id, owner, expectedVersion }));

export const toggleTask = (id: string, expectedVersion: number) =>
  casWrite(
    Effect.flatMap(versioned(id, expectedVersion), (key) => toggleQuery(key).pipe(Effect.orDie)),
    explainGuardedMiss(id),
  ).pipe(traced("tasks.toggle", { taskId: id, expectedVersion }));

export const deleteTask = (id: string, expectedVersion: number) =>
  casWrite(
    Effect.flatMap(versioned(id, expectedVersion), (key) => deleteQuery(key).pipe(Effect.orDie)),
    explainGuardedMiss(id),
  ).pipe(traced("tasks.delete", { taskId: id, expectedVersion }));

export const setTaskLocked = (id: string, expectedVersion: number, locked: boolean) =>
  casWrite(
    Effect.flatMap(versioned(id, expectedVersion), (key) =>
      lockQuery({ ...key, locked: locked ? 1 : 0 }).pipe(Effect.orDie),
    ),
    explainVersionMiss(id),
  ).pipe(traced("tasks.setLocked", { taskId: id, expectedVersion, locked }));
