import { toCsv } from "../../core/shared/csv.ts";
import type { Task } from "./tasks.ts";

/** The CSV export's columns, in order; every cell goes through `csvCell` (`toCsv`). */
const COLUMNS = ["id", "title", "due", "priority", "done", "locked", "createdAt"] as const;

export const tasksToCsv = (tasks: ReadonlyArray<Task>): string =>
  toCsv(
    COLUMNS,
    tasks.map((task) => COLUMNS.map((column) => String(task[column]))),
  );
