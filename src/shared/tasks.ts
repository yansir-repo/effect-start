import { Schema } from "effect";

/** The three priorities, a closed set shared by the form, the RPC and D1. */
export const Priority = Schema.Literals(["low", "medium", "high"]);
export type Priority = typeof Priority.Type;

/**
 * A task as it crosses the wire. Dates are ISO strings here on purpose: the
 * form's `due` is the transformed field (`DateFromString`), and every other
 * value stays JSON-safe so SSR/seroval and the Atom cache need no special codec.
 */
export const Task = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  due: Schema.String,
  priority: Priority,
  done: Schema.Boolean,
  locked: Schema.Boolean,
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

export const ToggleTaskInput = Schema.Struct({ id: Schema.String });
export const DeleteTaskInput = Schema.Struct({ id: Schema.String });

export const TaskError = Schema.Struct({ message: Schema.String });
export type TaskError = typeof TaskError.Type;
