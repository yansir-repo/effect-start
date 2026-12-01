import { Schema, SchemaTransformation, Struct } from "effect";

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
    Schema.isMaxLength(120),
    Schema.isPattern(/\S/, { message: "Enter a title" }),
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

export const TaskStatus = Schema.Literals(["open", "done"]);
export type TaskStatus = typeof TaskStatus.Type;

/** Lock or unlock: a CAS write like the others, with the target state explicit. */
export const SetTaskLockedInput = Schema.Struct({
  id: Schema.String,
  expectedVersion: ExpectedVersion,
  locked: Schema.Boolean,
});
export type SetTaskLockedInput = typeof SetTaskLockedInput.Type;

/** The search text as the filter carries it: decoding trims it. */
export const SearchText = TrimmedText(Schema.String.check(Schema.isMaxLength(120)));

/** URL/filter state; every field is optional so `validateSearch` can hand it through. */
export const TaskFilter = Schema.Struct({
  status: Schema.optional(TaskStatus),
  q: Schema.optional(SearchText),
  page: Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1))),
  pageSize: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 100 })),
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

/**
 * A decoded filter with its defaults applied. The schema already enforced the
 * bounds and trimmed `q`; `resolveQuery` only fills the absent fields, once.
 */
export const TaskQuery = Schema.Struct({
  status: Schema.UndefinedOr(TaskStatus),
  q: Schema.String,
  page: Schema.Number,
  pageSize: Schema.Number,
});
export type TaskQuery = typeof TaskQuery.Type;

export const resolveQuery = (filter: TaskFilter): TaskQuery => ({
  status: filter.status,
  q: filter.q ?? "",
  page: filter.page ?? 1,
  pageSize: filter.pageSize ?? DEFAULT_PAGE_SIZE,
});

const queryEquivalence = Schema.toEquivalence(TaskQuery);

/** Two filters ask for the same page iff their resolved queries are equal (every field). */
export const sameQuery = (a: TaskFilter, b: TaskFilter): boolean =>
  queryEquivalence(resolveQuery(a), resolveQuery(b));

/**
 * Equality of what a row shows: every field but `version`. Optimistic reducers
 * never touch `version` (the server authors it), so a shown row and a server
 * row agree on state exactly when they agree on these fields.
 */
export const sameShown = Schema.toEquivalence(Task.mapFields(Struct.omit(["version"])));

/**
 * The newest of several server snapshots of one row. Every write increments
 * the row's `version` on the server, so the highest version is the latest
 * state this client has seen, whichever response carried it.
 */
export const newestTask = (snapshots: ReadonlyArray<Task | undefined>): Task | undefined =>
  snapshots.reduce<Task | undefined>(
    (newest, next) =>
      next === undefined || (newest !== undefined && newest.version >= next.version)
        ? newest
        : next,
    undefined,
  );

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
