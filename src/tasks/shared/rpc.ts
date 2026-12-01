import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import {
  CreateTaskCommand,
  DeleteTaskInput,
  SetTaskLockedInput,
  Task,
  TaskError,
  TaskFilter,
  TaskPage,
  TaskVersionError,
  ToggleTaskInput,
} from "./tasks.ts";

/** The one contract: the browser client and the Worker handlers share these schemas. */
export const ListTasks = Rpc.make("ListTasks", {
  payload: TaskFilter,
  success: TaskPage,
});

export const CreateTask = Rpc.make("CreateTask", {
  payload: CreateTaskCommand,
  success: Task,
});

export const ToggleTask = Rpc.make("ToggleTask", {
  payload: ToggleTaskInput,
  success: Task,
  error: TaskError,
});

export const DeleteTask = Rpc.make("DeleteTask", {
  payload: DeleteTaskInput,
  success: Schema.Struct({ id: Schema.String }),
  error: TaskError,
});

export const SetTaskLocked = Rpc.make("SetTaskLocked", {
  payload: SetTaskLockedInput,
  success: Task,
  error: TaskVersionError,
});

export const TasksRpcs = RpcGroup.make(
  ListTasks,
  CreateTask,
  ToggleTask,
  DeleteTask,
  SetTaskLocked,
);
