import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  normalizeFilter,
  Priority,
  TaskConflict,
  TaskLocked,
  TaskNotFound,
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
const Done = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
  expectedVersion: Schema.Number,
  done: Schema.Number,
});
const Delete = Schema.Struct({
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
  status: Schema.optional(Schema.Literals(["open", "done"])),
  q: Schema.optional(Schema.String),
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

const pageQuery = SqlSchema.findAll({
  Request: TaskQuery,
  Result: PageRow,
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const parts = [sql`owner = ${query.owner}`];
      if (query.status === "open") parts.push(sql`done = 0`);
      if (query.status === "done") parts.push(sql`done = 1`);
      if (query.q !== undefined && query.q !== "") {
        parts.push(sql`title LIKE ${`%${query.q}%`}`);
      }
      const where = sql.and(parts);
      return yield* sql`SELECT id, title, due, priority, done, locked, version, created_at,
                               COUNT(*) OVER() AS total
                        FROM tasks WHERE ${where}
                        ORDER BY created_at ASC
                        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    }),
});

const countQuery = SqlSchema.findOne({
  Request: TaskQuery,
  Result: Schema.Struct({ total: Schema.Number }),
  execute: (query) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const parts = [sql`owner = ${query.owner}`];
      if (query.status === "open") parts.push(sql`done = 0`);
      if (query.status === "done") parts.push(sql`done = 1`);
      if (query.q !== undefined && query.q !== "") {
        parts.push(sql`title LIKE ${`%${query.q}%`}`);
      }
      const where = sql.and(parts);
      return yield* sql`SELECT COUNT(*) AS total FROM tasks WHERE ${where}`;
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
                        ORDER BY created_at ASC`;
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

const setDoneQuery = SqlSchema.findOneOption({
  Request: Done,
  Result: TaskRow,
  execute: ({ id, owner, expectedVersion, done }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks
                        SET done = ${done}, version = version + 1
                        WHERE id = ${id} AND owner = ${owner} AND version = ${expectedVersion}
                        RETURNING id, title, due, priority, done, locked, version, created_at`;
    }),
});

const deleteQuery = SqlSchema.findOneOption({
  Request: Delete,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, owner, expectedVersion }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`DELETE FROM tasks
                        WHERE id = ${id} AND owner = ${owner} AND version = ${expectedVersion}
                        RETURNING id`;
    }),
});

/** A failed SQL statement is a defect: there is no meaningful recovery in the board. */
export const listTasks = (filter: TaskFilter, owner: string) =>
  Effect.gen(function* () {
    const f = normalizeFilter(filter);
    const query = {
      owner,
      status: f.status,
      q: f.q === "" ? undefined : f.q,
      page: f.page,
      pageSize: f.pageSize,
    };
    const rows = yield* pageQuery(query).pipe(Effect.orDie);
    // Non-empty pages carry a window count computed in the same statement.
    // An empty page still needs one count so the pager can clamp correctly.
    const total =
      rows[0]?.total ?? (yield* countQuery(query).pipe(Effect.orDie)).total;
    return {
      tasks: rows.map(toTask),
      total,
      page: f.page,
      pageSize: f.pageSize,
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
      title: input.title.trim(),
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

export const toggleTask = (id: string, expectedVersion: number, owner: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id, owner }).pipe(Effect.orDie);
    if (Option.isNone(current)) {
      return yield* new TaskNotFound({ id, message: "Task not found" });
    }
    const task = toTask(current.value);
    if (task.locked) {
      return yield* new TaskLocked({ id, message: "This task is locked" });
    }
    if (task.version !== expectedVersion) {
      return yield* new TaskConflict({
        id,
        message: "This task changed in another tab. Reload and try again.",
      });
    }
    const row = yield* setDoneQuery({
      id,
      owner,
      expectedVersion,
      done: task.done ? 0 : 1,
    }).pipe(Effect.orDie);
    if (Option.isNone(row)) {
      return yield* new TaskConflict({
        id,
        message: "This task changed in another tab. Reload and try again.",
      });
    }
    return toTask(row.value);
  });

export const deleteTask = (id: string, expectedVersion: number, owner: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id, owner }).pipe(Effect.orDie);
    if (Option.isNone(current)) {
      return yield* new TaskNotFound({ id, message: "Task not found" });
    }
    const task = toTask(current.value);
    if (task.locked) {
      return yield* new TaskLocked({ id, message: "This task is locked" });
    }
    if (task.version !== expectedVersion) {
      return yield* new TaskConflict({
        id,
        message: "This task changed in another tab. Reload and try again.",
      });
    }
    const row = yield* deleteQuery({ id, owner, expectedVersion }).pipe(Effect.orDie);
    if (Option.isNone(row)) {
      return yield* new TaskConflict({
        id,
        message: "This task changed in another tab. Reload and try again.",
      });
    }
    return { id: row.value.id };
  });
