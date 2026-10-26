import type { Task } from "./tasks.ts";

/** The optimistic reducer, pure so it can be tested without a registry. */
export const toggleTaskInList = (
  tasks: ReadonlyArray<Task>,
  id: string,
): ReadonlyArray<Task> =>
  tasks.map((task) =>
    task.id === id
      ? { ...task, done: !task.done, version: task.version + 1 }
      : task,
  );

export const removeTaskFromList = (
  tasks: ReadonlyArray<Task>,
  id: string,
): ReadonlyArray<Task> => tasks.filter((task) => task.id !== id);

export const replaceTaskInList = (
  tasks: ReadonlyArray<Task>,
  next: Task,
): ReadonlyArray<Task> => tasks.map((task) => (task.id === next.id ? next : task));
