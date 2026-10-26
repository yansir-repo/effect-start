import type { Task, TaskQuery } from "./tasks.ts";

/**
 * The one definition of "a task belongs to a query". The server's SQL is the
 * same relation: `done` for status, and `title LIKE '%q%' ESCAPE '\'` with the
 * wildcards escaped, which is a substring match folding only ASCII A–Z (SQLite
 * `LIKE` does not fold non-ASCII letters). `foldAscii` is that fold, so the two
 * sides agree on every input instead of approximately.
 */
const foldAscii = (value: string): string =>
  value.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));

export const matchesQuery = (
  task: Pick<Task, "title" | "done">,
  query: Pick<TaskQuery, "status" | "q">,
): boolean =>
  (query.status === undefined || (query.status === "done") === task.done) &&
  foldAscii(task.title).includes(foldAscii(query.q));

/** `%`, `_` and the escape character itself are literal in a user's search. */
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, "\\$&");
