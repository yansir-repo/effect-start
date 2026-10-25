import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import {
  CreateTaskInput,
  DeleteTaskInput,
  Task,
  TaskError,
  ToggleTaskInput,
} from "../shared/tasks.ts";

/** The one contract: the browser client and the Worker handlers share these schemas. */
export const ListTasks = Rpc.make("ListTasks", {
  success: Schema.Array(Task),
});

export const CreateTask = Rpc.make("CreateTask", {
  payload: CreateTaskInput,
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

export const TasksRpcs = RpcGroup.make(ListTasks, CreateTask, ToggleTask, DeleteTask);
