import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  normalizeFilter,
  Priority,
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
  created_at: Schema.String,
});
type TaskRow = typeof TaskRow.Type;

const ById = Schema.Struct({ id: Schema.String, owner: Schema.String });
const Done = Schema.Struct({ id: Schema.String, owner: Schema.String, done: Schema.Number });
const Owner = Schema.Struct({ owner: Schema.String });
const NewTask = Schema.Struct({
  id: Schema.String,
  owner: Schema.String,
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
  createdAt: row.created_at,
});

const pageQuery = SqlSchema.findAll({
  Request: TaskQuery,
  Result: TaskRow,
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
      return yield* sql`SELECT id, title, due, priority, done, locked, created_at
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
      return yield* sql`SELECT id, title, due, priority, done, locked, created_at
                        FROM tasks WHERE owner = ${owner}
                        ORDER BY created_at ASC`;
    }),
});

const insertQuery = SqlSchema.findOne({
  Request: NewTask,
  Result: TaskRow,
  execute: (row) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`INSERT INTO tasks (id, owner, title, due, priority, done, locked, created_at)
                        VALUES (${row.id}, ${row.owner}, ${row.title}, ${row.due}, ${row.priority}, 0, 0, ${row.created_at})
                        RETURNING id, title, due, priority, done, locked, created_at`;
    }),
});

const findQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: TaskRow,
  execute: ({ id, owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, created_at
                        FROM tasks WHERE id = ${id} AND owner = ${owner}`;
    }),
});

const setDoneQuery = SqlSchema.findOne({
  Request: Done,
  Result: TaskRow,
  execute: ({ id, owner, done }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks SET done = ${done}
                        WHERE id = ${id} AND owner = ${owner}
                        RETURNING id, title, due, priority, done, locked, created_at`;
    }),
});

const deleteQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, owner }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`DELETE FROM tasks WHERE id = ${id} AND owner = ${owner}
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
    const counted = yield* countQuery(query).pipe(Effect.orDie);
    return {
      tasks: rows.map(toTask),
      total: counted.total,
      page: f.page,
      pageSize: f.pageSize,
    } satisfies TaskPage;
  });

export const listAllTasks = (owner: string) =>
  allQuery({ owner }).pipe(
    Effect.orDie,
    Effect.map((rows) => rows.map(toTask)),
  );

export const createTask = (input: CreateTaskInput, owner: string) =>
  Effect.gen(function* () {
    const task: typeof NewTask.Type = {
      id: crypto.randomUUID(),
      owner,
      title: input.title.trim(),
      due: input.due.toISOString(),
      priority: input.priority,
      created_at: DateTime.formatIso(
        DateTime.makeUnsafe(yield* Clock.currentTimeMillis),
      ),
    };
    const row = yield* insertQuery(task).pipe(Effect.orDie);
    return toTask(row);
  });

export const toggleTask = (id: string, owner: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id, owner }).pipe(Effect.orDie);
    if (Option.isNone(current)) return yield* Effect.fail({ message: "Task not found" });
    const task = toTask(current.value);
    if (task.locked) return yield* Effect.fail({ message: "This task is locked" });
    const row = yield* setDoneQuery({
      id,
      owner,
      done: task.done ? 0 : 1,
    }).pipe(Effect.orDie);
    return toTask(row);
  });

export const deleteTask = (id: string, owner: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id, owner }).pipe(Effect.orDie);
    if (Option.isNone(current)) return yield* Effect.fail({ message: "Task not found" });
    if (toTask(current.value).locked) {
      return yield* Effect.fail({ message: "This task is locked" });
    }
    const row = yield* deleteQuery({ id, owner }).pipe(Effect.orDie);
    if (Option.isNone(row)) return yield* Effect.fail({ message: "Task not found" });
    return { id: row.value.id };
  });
