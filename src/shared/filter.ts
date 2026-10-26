import type { Task, TaskFilter } from "./tasks.ts";

/**
 * The client-side approximation of the server's filter, used only to decide
 * whether a provisional (`tmp:`) row belongs on the current page. SQL `LIKE`
 * is case-insensitive for ASCII; toLowerCase is the closest cheap match here.
 */
export const matchesTaskFilter = (
  task: Pick<Task, "title" | "done">,
  filter: TaskFilter,
): boolean => {
  if (filter.status === "open" && task.done) return false;
  if (filter.status === "done" && !task.done) return false;
  const q = filter.q?.trim().toLowerCase();
  if (q !== undefined && q !== "" && !task.title.toLowerCase().includes(q)) {
    return false;
  }
  return true;
};
