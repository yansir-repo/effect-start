import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { escapeLike } from "../shared/query.ts";
import {
  Priority,
  resolveQuery,
  TaskConflict,
  TaskLocked,
  TaskNotFound,
  TaskStatus,
  type CreateTaskInput,
  type Task,
  type TaskFilter,
  type TaskPage,
} from "../shared/tasks.ts";

/** The D1 row shape (snake_case); `done`/`locked` are SQLite integers. */
const TaskRow = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Priority,
  done: Schema.Number,
  locked: Schema.Number,
  version: Schema.Number,
  created_at: Schema.String,
});
type TaskRow = typeof TaskRow.Type;

/** A page row carries the window count, so rows and total share one snapshot. */
const PageRow = Schema.Struct({ ...TaskRow.fields, total: Schema.Number });
type PageRow = typeof PageRow.Type;

const ById = Schema.Struct({ id: Schema.String, owner: Schema.String });
const ByCommand = Schema.Struct({
  owner: Schema.String,
  commandId: Schema.String,
});
const Versioned = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
  expectedVersion: Schema.Number,
});
const Owner = Schema.Struct({ owner: Schema.String });
const NewTask = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
  command_id: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Priority,
  created_at: Schema.String,
});
const TaskQuery = Schema.Struct({
  owner: Schema.String,
  status: Schema.UndefinedOr(TaskStatus),
  q: Schema.String,
  page: Schema.Number,
  pageSize: Schema.Number,
});

const toTask = (row: TaskRow): Task => ({
  id: row.id,
  title: row.title,
  due: row.due,
  priority: row.priority,
  done: row.done === 1,
  locked: row.locked === 1,
  version: row.version,
  createdAt: row.created_at,
});

/**
 * The query's predicate, built once for both the page and the fallback count.
 * It is the SQL side of `matchesQuery` in `src/shared/query.ts`.
 */
const whereFor = (sql: SqlClient.SqlClient, query: typeof TaskQuery.Type) =>
  sql.and([
    sql`owner = ${query.owner}`,
    ...(query.status === undefined ? [] : [sql`done = ${query.status === "done" ? 1 : 0}`]),
    ...(query.q === "" ? [] : [sql`title LIKE ${`%${escapeLike(query.q)}%`} ESCAPE '\\'`]),
  ]);

/** `id` breaks `created_at` ties, so OFFSET pages are a partition of one total order. */
const pageQuery = SqlSchema.findAll({
  Request: TaskQuery,
  Result: PageRow,
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, version, created_at,
                               COUNT(*) OVER() AS total
                        FROM tasks WHERE ${whereFor(sql, query)}
                        ORDER BY created_at ASC, id ASC
                        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    }),
});

const countQuery = SqlSchema.findOne({
  Request: TaskQuery,
  Result: Schema.Struct({ total: Schema.Number }),
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT COUNT(*) AS total FROM tasks WHERE ${whereFor(sql, query)}`;
    }),
});

const allQuery = SqlSchema.findAll({
  Request: Owner,
  Result: TaskRow,
  execute: ({ owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, version, created_at
                        FROM tasks WHERE owner = ${owner}
                        ORDER BY created_at ASC, id ASC`;
    }),
});

const insertQuery = SqlSchema.findOneOption({
  Request: NewTask,
  Result: TaskRow,
  execute: (row) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`INSERT INTO tasks
                          (id, owner, command_id, title, due, priority, done, locked, version, created_at)
                        VALUES
                          (${row.id}, ${row.owner}, ${row.command_id}, ${row.title}, ${row.due}, ${row.priority}, 0, 0, 1, ${row.created_at})
                        ON CONFLICT(owner, command_id) DO NOTHING
                        RETURNING id, title, due, priority, done, locked, version, created_at`;
    }),
});

const byCommandQuery = SqlSchema.findOneOption({
  Request: ByCommand,
  Result: TaskRow,
  execute: ({ owner, commandId }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, version, created_at
                        FROM tasks WHERE owner = ${owner} AND command_id = ${commandId}`;
    }),
});

const findQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: TaskRow,
  execute: ({ id, owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, version, created_at
                        FROM tasks WHERE id = ${id} AND owner = ${owner}`;
    }),
});

/** CAS: the row changes only if it is still the version the client saw and unlocked. */
const toggleQuery = SqlSchema.findOneOption({
  Request: Versioned,
  Result: TaskRow,
  execute: ({ id, owner, expectedVersion }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks
                        SET done = 1 - done, version = version + 1
                        WHERE id = ${id} AND owner = ${owner}
                          AND version = ${expectedVersion} AND locked = 0
                        RETURNING id, title, due, priority, done, locked, version, created_at`;
    }),
});

/** Lock state is the target, not a flip, so a retried lock is still "locked". */
const lockQuery = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...Versioned.fields, locked: Schema.Number }),
  Result: TaskRow,
  execute: ({ id, owner, expectedVersion, locked }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks
                        SET locked = ${locked}, version = version + 1
                        WHERE id = ${id} AND owner = ${owner} AND version = ${expectedVersion}
                        RETURNING id, title, due, priority, done, locked, version, created_at`;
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

/** A failed SQL statement is a defect: there is no meaningful recovery in the board. */
export const listTasks = (filter: TaskFilter, owner: string) =>
  Effect.gen(function* () {
    const query = { owner, ...resolveQuery(filter) };
    const rows = yield* pageQuery(query).pipe(Effect.orDie);
    // Non-empty pages carry a window count computed in the same statement.
    // An empty page still needs one count so the pager can clamp correctly.
    const total =
      rows[0]?.total ?? (yield* countQuery(query).pipe(Effect.orDie)).total;
    return {
      tasks: rows.map(toTask),
      total,
      page: query.page,
      pageSize: query.pageSize,
    } satisfies TaskPage;
  });

export const listAllTasks = (owner: string) =>
  allQuery({ owner }).pipe(
    Effect.orDie,
    Effect.map((rows) => rows.map(toTask)),
  );

export const createTask = (
  input: CreateTaskInput,
  commandId: string,
  owner: string,
) =>
  Effect.gen(function* () {
    const task: typeof NewTask.Type = {
      id: crypto.randomUUID(),
      owner,
      command_id: commandId,
      title: input.title,
      due: input.due.toISOString(),
      priority: input.priority,
      created_at: DateTime.formatIso(
        DateTime.makeUnsafe(yield* Clock.currentTimeMillis),
      ),
    };
    const inserted = yield* insertQuery(task).pipe(Effect.orDie);
    if (Option.isSome(inserted)) return toTask(inserted.value);
    // The command id already exists: a retry must return the original row.
    const existing = yield* byCommandQuery({ owner, commandId }).pipe(Effect.orDie);
    if (Option.isSome(existing)) return toTask(existing.value);
    return yield* Effect.die("CreateTask: command conflict without a row");
  });

/**
 * A CAS write that matched no row is explained by the row's current state,
 * checked in the order of the write's own predicates: the row exists, then
 * (for guarded writes) it is unlocked, then it is at the expected version.
 */
const currentRow = (id: string, owner: string) =>
  Effect.flatMap(findQuery({ id, owner }).pipe(Effect.orDie), (row) =>
    Option.isSome(row)
      ? Effect.succeed(row.value)
      : Effect.fail(new TaskNotFound({ id, message: "Task not found" })),
  );

const conflict = (id: string) =>
  new TaskConflict({
    id,
    message: "This task changed in another tab. Reload and try again.",
  });

/** For writes guarded by `version` only. */
const explainVersionMiss = (id: string, owner: string) =>
  Effect.flatMap(currentRow(id, owner), () => Effect.fail(conflict(id)));

/** For writes guarded by `version` and `locked = 0`. */
const explainGuardedMiss = (id: string, owner: string) =>
  Effect.flatMap(currentRow(id, owner), (row) =>
    Effect.fail(
      row.locked === 1 ? new TaskLocked({ id, message: "This task is locked" }) : conflict(id),
    ),
  );

const casWrite = <A, R, E, R2>(
  write: Effect.Effect<Option.Option<A>, never, R>,
  explain: Effect.Effect<never, E, R2>,
) =>
  Effect.flatMap(write, (row) =>
    Option.isSome(row) ? Effect.succeed(row.value) : explain,
  );

export const toggleTask = (id: string, expectedVersion: number, owner: string) =>
  casWrite(
    toggleQuery({ id, owner, expectedVersion }).pipe(Effect.orDie),
    explainGuardedMiss(id, owner),
  ).pipe(Effect.map(toTask));

export const deleteTask = (id: string, expectedVersion: number, owner: string) =>
  casWrite(
    deleteQuery({ id, owner, expectedVersion }).pipe(Effect.orDie),
    explainGuardedMiss(id, owner),
  ).pipe(Effect.map((row) => ({ id: row.id })));

export const setTaskLocked = (
  id: string,
  expectedVersion: number,
  locked: boolean,
  owner: string,
) =>
  casWrite(
    lockQuery({ id, owner, expectedVersion, locked: locked ? 1 : 0 }).pipe(Effect.orDie),
    explainVersionMiss(id, owner),
  ).pipe(Effect.map(toTask));
