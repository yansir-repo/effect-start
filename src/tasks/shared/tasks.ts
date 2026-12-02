import { Schema, SchemaTransformation } from "effect";
import {
  MAX_PAGE_SIZE,
  NON_BLANK,
  PRIORITIES,
  TASK_STATUSES,
  TEXT_MAX_LENGTH,
  TITLE_REQUIRED,
} from "./rules.ts";

/** The three priorities, a closed set shared by the form, the RPC and D1. */
export const Priority = Schema.Literals(PRIORITIES);
export type Priority = typeof Priority.Type;

/**
 * A task as it crosses the wire. Dates are ISO strings here on purpose: the
 * form's `due` is the transformed field (`DateFromString`), and every other
 * value stays JSON-safe: the browser reads the wire shape as it is, with no
decoding (docs/adr/0011-effect-stays-on-the-server.md).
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

/**
 * Text that is trimmed by decoding. The constraints live on the wire (encoded)
 * side, so the contract snapshot shows them; "contains a non-space character"
 * is exactly "non-empty after trim", so the decoded side needs no second check
 * and no caller trims again.
 */
const TrimmedText = (encoded: Schema.String) =>
  encoded.pipe(Schema.decodeTo(Schema.Trimmed, SchemaTransformation.trim()));

export const Title = TrimmedText(
  Schema.String.check(
    Schema.isMaxLength(TEXT_MAX_LENGTH),
    Schema.isPattern(NON_BLANK, { message: TITLE_REQUIRED }),
  ),
);

/** The form/RPC input: `due` arrives as a string and is decoded into a Date. */
export const CreateTaskInput = Schema.Struct({
  title: Title,
  due: Schema.DateFromString,
  priority: Priority,
});
export type CreateTaskInput = typeof CreateTaskInput.Type;

/** A client-generated idempotency key: a retry returns the original row. */
export const CommandId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));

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

export const TaskStatus = Schema.Literals(TASK_STATUSES);
export type TaskStatus = typeof TaskStatus.Type;

/** Lock or unlock: a CAS write like the others, with the target state explicit. */
export const SetTaskLockedInput = Schema.Struct({
  id: Schema.String,
  expectedVersion: ExpectedVersion,
  locked: Schema.Boolean,
});
export type SetTaskLockedInput = typeof SetTaskLockedInput.Type;

/** The search text as the filter carries it: decoding trims it. */
export const SearchText = TrimmedText(Schema.String.check(Schema.isMaxLength(TEXT_MAX_LENGTH)));

/** URL/filter state; every field is optional so `validateSearch` can hand it through. */
export const TaskFilter = Schema.Struct({
  status: Schema.optional(TaskStatus),
  q: Schema.optional(SearchText),
  page: Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1))),
  pageSize: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: MAX_PAGE_SIZE })),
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

/**
 * A decoded filter with its defaults applied (`resolveQuery` in `rules.ts`).
 * The schema already enforced the bounds and trimmed `q`.
 */
export const TaskQuery = Schema.Struct({
  status: Schema.UndefinedOr(TaskStatus),
  q: Schema.String,
  page: Schema.Number,
  pageSize: Schema.Number,
});
export type TaskQuery = typeof TaskQuery.Type;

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

/** Failures of a write guarded by "unlocked" (toggle, delete). */
export const TaskError = Schema.Union([TaskNotFound, TaskLocked, TaskConflict]);
export type TaskError = typeof TaskError.Type;

/** Failures of a write guarded only by version (lock/unlock): it cannot be "locked". */
export const TaskVersionError = Schema.Union([TaskNotFound, TaskConflict]);
export type TaskVersionError = typeof TaskVersionError.Type;
