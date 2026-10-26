import { Effect } from "effect";
import { TasksRpcs } from "../shared/rpc.ts";
import { createTask, deleteTask, listTasks, setTaskLocked, toggleTask } from "./tasks.ts";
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
      CreateTask: ({ input, commandId }) => createTask(input, commandId, user.id),
      ToggleTask: ({ id, expectedVersion }) => toggleTask(id, expectedVersion, user.id),
      DeleteTask: ({ id, expectedVersion }) => deleteTask(id, expectedVersion, user.id),
      SetTaskLocked: ({ id, expectedVersion, locked }) =>
        setTaskLocked(id, expectedVersion, locked, user.id),
    };
  }),
);
