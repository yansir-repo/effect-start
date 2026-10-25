import { Effect } from "effect";
import { TasksRpcs } from "./rpc.ts";
import { createTask, deleteTask, listTasks, toggleTask } from "./tasks.ts";
import { CurrentUser } from "./user.ts";

/**
 * RPC handlers. The user and D1 layers are provided by the caller
 * (`src/routes/api/rpc.ts`) so this module holds no request-scoped state.
 */
export const TasksHandlers = TasksRpcs.toLayer(
  Effect.gen(function* () {
    const user = yield* CurrentUser;
    return {
      ListTasks: (filter) => listTasks(filter, user.id),
      CreateTask: (input) => createTask(input, user.id),
      ToggleTask: ({ id }) => toggleTask(id, user.id),
      DeleteTask: ({ id }) => deleteTask(id, user.id),
    };
  }),
);
