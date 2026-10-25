import { Clock, DateTime, Effect } from "effect";
import { Db, type Row } from "./db.ts";
import type { CreateTaskInput, Task } from "../shared/tasks.ts";

const str = (row: Row, key: string): string => String(row[key] ?? "");
const bool = (row: Row, key: string): boolean => Boolean(row[key]);

const toTask = (row: Row): Task => ({
  id: str(row, "id"),
  title: str(row, "title"),
  due: str(row, "due"),
  priority: str(row, "priority") as Task["priority"],
  done: bool(row, "done"),
  locked: bool(row, "locked"),
  createdAt: str(row, "created_at"),
});

const COLUMNS = "id, title, due, priority, done, locked, created_at";

export const listTasks = Effect.gen(function* () {
  const db = yield* Db;
  const rows = yield* db.all(`SELECT ${COLUMNS} FROM tasks ORDER BY created_at ASC`);
  return rows.map(toTask);
});

export const createTask = (input: CreateTaskInput) =>
  Effect.gen(function* () {
    const db = yield* Db;
    const now = DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis));
    const task: Task = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      due: input.due.toISOString(),
      priority: input.priority,
      done: false,
      locked: false,
      createdAt: now,
    };
    yield* db.run(
      `INSERT INTO tasks (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.title,
        task.due,
        task.priority,
        Number(task.done),
        Number(task.locked),
        task.createdAt,
      ],
    );
    return task;
  });

export const toggleTask = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Db;
    const row = yield* db.first(`SELECT ${COLUMNS} FROM tasks WHERE id = ?`, [id]);
    if (row === undefined) return yield* Effect.fail({ message: "Task not found" });
    const task = toTask(row);
    if (task.locked) return yield* Effect.fail({ message: "This task is locked" });
    const next = { ...task, done: !task.done };
    yield* db.run("UPDATE tasks SET done = ? WHERE id = ?", [Number(next.done), id]);
    return next;
  });

export const deleteTask = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Db;
    const row = yield* db.first("SELECT id FROM tasks WHERE id = ?", [id]);
    if (row === undefined) return yield* Effect.fail({ message: "Task not found" });
    yield* db.run("DELETE FROM tasks WHERE id = ?", [id]);
    return { id };
  });
