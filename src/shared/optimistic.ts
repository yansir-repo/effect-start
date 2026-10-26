import { matchesQuery } from "./query.ts";
import type { Task, TaskPage, TaskQuery } from "./tasks.ts";

/**
 * Optimistic reducers over a whole page, so rows and `total` move together and
 * roll back together. They are pure and unit-tested; the cache applies them
 * through `Atom.optimisticFn`.
 *
 * They never touch `version`: the server is the only author of versions. A
 * row whose shown value differs from the server's is unconfirmed, and the UI
 * does not write from it (`useTaskActions`).
 */

export const togglePage = (page: TaskPage, id: string): TaskPage => ({
  ...page,
  tasks: page.tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task)),
});

export const setLockedInPage = (page: TaskPage, id: string, locked: boolean): TaskPage => ({
  ...page,
  tasks: page.tasks.map((task) => (task.id === id ? { ...task, locked } : task)),
});

export const removeFromPage = (page: TaskPage, id: string): TaskPage =>
  page.tasks.some((task) => task.id === id)
    ? { ...page, tasks: page.tasks.filter((task) => task.id !== id), total: page.total - 1 }
    : page;

/**
 * A new row sorts last (`created_at, id`), so in the filtered sequence it takes
 * index `total`. It counts toward `total` iff it matches the query, and it is
 * on this page iff that index falls inside the page's window.
 */
export const insertIntoPage = (
  page: TaskPage,
  task: Task,
  query: Pick<TaskQuery, "status" | "q">,
): TaskPage => {
  if (!matchesQuery(task, query)) return page;
  const start = (page.page - 1) * page.pageSize;
  const onPage = page.total >= start && page.total < start + page.pageSize;
  return {
    ...page,
    tasks: onPage ? [...page.tasks, task] : page.tasks,
    total: page.total + 1,
  };
};
