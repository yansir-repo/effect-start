import type { Task } from "../../tasks/shared/tasks.ts";

/**
 * CSV cells are a security boundary too: a title starting with `=`, `+`, `-`,
 * `@`, tab or CR can become a spreadsheet formula. Prefix it with `'` and quote
 * anything containing a delimiter, quote, CR or LF.
 */
const FORMULA_PREFIX = /^\s*[=+\-@\t\r]/;

export const csvCell = (value: string): string => {
  const neutralized = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(neutralized) ? `"${neutralized.replaceAll('"', '""')}"` : neutralized;
};

export const tasksToCsv = (tasks: ReadonlyArray<Task>): string =>
  [
    "id,title,due,priority,done,locked,createdAt",
    ...tasks.map((task) =>
      [
        task.id,
        task.title,
        task.due,
        task.priority,
        String(task.done),
        String(task.locked),
        task.createdAt,
      ]
        .map(csvCell)
        .join(","),
    ),
  ].join("\n");
