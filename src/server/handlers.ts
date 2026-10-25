import { Effect } from "effect";
import { TasksRpcs } from "./rpc.ts";
import { createTask, deleteTask, listTasks, toggleTask } from "./tasks.ts";

/**
 * RPC handlers. Each one is the service function itself; the D1 client layer
 * is provided by the caller (`src/routes/api/rpc.ts`) so this module holds no
 * request-scoped state.
 */
export const TasksHandlers = TasksRpcs.toLayer(
  Effect.succeed({
    ListTasks: () => listTasks,
    CreateTask: (input) => createTask(input),
    ToggleTask: ({ id }) => toggleTask(id),
    DeleteTask: ({ id }) => deleteTask(id),
  }),
);
