import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Priority, type CreateTaskInput, type Task } from "../shared/tasks.ts";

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

const Empty = Schema.Struct({});
const ById = Schema.Struct({ id: Schema.String });
const Done = Schema.Struct({ id: Schema.String, done: Schema.Number });
const NewTask = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Priority,
  created_at: Schema.String,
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

const listQuery = SqlSchema.findAll({
  Request: Empty,
  Result: TaskRow,
  execute: () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, created_at
                        FROM tasks ORDER BY created_at ASC`;
    }),
});

const insertQuery = SqlSchema.findOne({
  Request: NewTask,
  Result: TaskRow,
  execute: (row) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`INSERT INTO tasks (id, title, due, priority, done, locked, created_at)
                        VALUES (${row.id}, ${row.title}, ${row.due}, ${row.priority}, 0, 0, ${row.created_at})
                        RETURNING id, title, due, priority, done, locked, created_at`;
    }),
});

const findQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: TaskRow,
  execute: ({ id }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`SELECT id, title, due, priority, done, locked, created_at
                        FROM tasks WHERE id = ${id}`;
    }),
});

const setDoneQuery = SqlSchema.findOne({
  Request: Done,
  Result: TaskRow,
  execute: ({ id, done }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`UPDATE tasks SET done = ${done} WHERE id = ${id}
                        RETURNING id, title, due, priority, done, locked, created_at`;
    }),
});

const deleteQuery = SqlSchema.findOneOption({
  Request: ById,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* sql`DELETE FROM tasks WHERE id = ${id} RETURNING id`;
    }),
});

/** A failed SQL statement is a defect: there is no meaningful recovery in the board. */
export const listTasks = listQuery({}).pipe(
  Effect.orDie,
  Effect.map((rows) => rows.map(toTask)),
);

export const createTask = (input: CreateTaskInput) =>
  Effect.gen(function* () {
    const task: typeof NewTask.Type = {
      id: crypto.randomUUID(),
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

export const toggleTask = (id: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id }).pipe(Effect.orDie);
    if (Option.isNone(current)) return yield* Effect.fail({ message: "Task not found" });
    const task = toTask(current.value);
    if (task.locked) return yield* Effect.fail({ message: "This task is locked" });
    const row = yield* setDoneQuery({ id, done: task.done ? 0 : 1 }).pipe(Effect.orDie);
    return toTask(row);
  });

export const deleteTask = (id: string) =>
  Effect.gen(function* () {
    const current = yield* findQuery({ id }).pipe(Effect.orDie);
    if (Option.isNone(current)) return yield* Effect.fail({ message: "Task not found" });
    if (toTask(current.value).locked) {
      return yield* Effect.fail({ message: "This task is locked" });
    }
    const row = yield* deleteQuery({ id }).pipe(Effect.orDie);
    if (Option.isNone(row)) return yield* Effect.fail({ message: "Task not found" });
    return { id: row.value.id };
  });

