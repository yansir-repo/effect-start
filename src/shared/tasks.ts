import { Schema } from "effect";

/** The three priorities, a closed set shared by the form, the RPC and D1. */
export const Priority = Schema.Literals(["low", "medium", "high"]);
export type Priority = typeof Priority.Type;

/**
 * A task as it crosses the wire. Dates are ISO strings here on purpose: the
 * form's `due` is the transformed field (`DateFromString`), and every other
 * value stays JSON-safe so SSR/seroval and the Atom cache need no special codec.
 *
 * `version` is the CAS token: every successful write increments it.
 */
export const Task = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Priority,
  done: Schema.Boolean,
  locked: Schema.Boolean,
  version: Schema.Number,
  createdAt: Schema.String,
});
export type Task = typeof Task.Type;

export const TaskList = Schema.Array(Task);

/** The form/RPC input: `due` arrives as a string and is decoded into a Date. */
export const CreateTaskInput = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  due: Schema.DateFromString,
  priority: Priority,
});
export type CreateTaskInput = typeof CreateTaskInput.Type;

/** A client-generated idempotency key: a retry returns the original row. */
export const CommandId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);

export const CreateTaskCommand = Schema.Struct({
  input: CreateTaskInput,
  commandId: CommandId,
});
export type CreateTaskCommand = typeof CreateTaskCommand.Type;

/**
 * `expectedVersion` is a compare-and-swap token. A stale tab gets a
 * `TaskConflict` instead of silently overwriting the other tab.
 */
export const ExpectedVersion = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
);

export const ToggleTaskInput = Schema.Struct({
  id: Schema.String,
  expectedVersion: ExpectedVersion,
});
export type ToggleTaskInput = typeof ToggleTaskInput.Type;

export const DeleteTaskInput = Schema.Struct({
  id: Schema.String,
  expectedVersion: ExpectedVersion,
});
export type DeleteTaskInput = typeof DeleteTaskInput.Type;

/** URL/filter state; every field is optional so `validateSearch` can hand it through. */
export const TaskFilter = Schema.Struct({
  status: Schema.optional(Schema.Literals(["open", "done"])),
  q: Schema.optional(Schema.String.check(Schema.isMaxLength(120))),
  page: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
  ),
  pageSize: Schema.optional(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 100 }),
    ),
  ),
});
export type TaskFilter = typeof TaskFilter.Type;

export const TaskPage = Schema.Struct({
  tasks: Schema.Array(Task),
  total: Schema.Number,
  page: Schema.Number,
  pageSize: Schema.Number,
});
export type TaskPage = typeof TaskPage.Type;

export const DEFAULT_PAGE_SIZE = 20;

/** Normalize the optional URL fields once, at the server boundary. */
export const normalizeFilter = (filter: TaskFilter) => ({
  status: filter.status,
  q: filter.q?.trim() ?? "",
  page: Math.max(1, Math.trunc(filter.page ?? 1)),
  pageSize: Math.min(100, Math.max(1, Math.trunc(filter.pageSize ?? DEFAULT_PAGE_SIZE))),
});

/**
 * Domain failures are a closed tagged union. The client branches on `_tag`;
 * it never has to match on human-readable message text.
 */
export class TaskNotFound extends Schema.TaggedError<TaskNotFound>()("TaskNotFound", {
  id: Schema.String,
  message: Schema.String,
}) {}

export class TaskLocked extends Schema.TaggedError<TaskLocked>()("TaskLocked", {
  id: Schema.String,
  message: Schema.String,
}) {}

export class TaskConflict extends Schema.TaggedError<TaskConflict>()("TaskConflict", {
  id: Schema.String,
  message: Schema.String,
}) {}

export const TaskError = Schema.Union([TaskNotFound, TaskLocked, TaskConflict]);
export type TaskError = typeof TaskError.Type;
