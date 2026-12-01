import { TasksRpcs } from "../shared/rpc.ts";
import { createTask, deleteTask, listTasks, setTaskLocked, toggleTask } from "./tasks.ts";

/**
 * RPC handlers: the service functions, unchanged. Their `CurrentUser` and
 * `SqlClient` come from `requestLayer` (`src/app/server/rpc-server.ts`), so this
 * module holds no request-scoped state and cannot pick an owner.
 */
export const TasksHandlers = TasksRpcs.toLayer({
  ListTasks: (filter) => listTasks(filter),
  CreateTask: ({ input, commandId }) => createTask(input, commandId),
  ToggleTask: ({ id, expectedVersion }) => toggleTask(id, expectedVersion),
  DeleteTask: ({ id, expectedVersion }) => deleteTask(id, expectedVersion),
  SetTaskLocked: ({ id, expectedVersion, locked }) => setTaskLocked(id, expectedVersion, locked),
});
