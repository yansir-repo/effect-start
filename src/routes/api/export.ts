import { createFileRoute } from "@tanstack/react-router";
import { requireUser } from "../../server/access.ts";
import { runExport } from "../../server/export-run.ts";
import type { Task } from "../../shared/tasks.ts";

const cell = (value: string): string =>
  /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

const toCsv = (tasks: ReadonlyArray<Task>): string =>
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
        .map(cell)
        .join(","),
    ),
  ].join("\n");

/** A non-RPC server route: a user's rows as a CSV download. */
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: ({ request }) =>
        requireUser(request).then(
          (user) =>
            runExport(user.id).then(
              (tasks) =>
                new Response(toCsv(tasks), {
                  headers: {
                    "content-type": "text/csv; charset=utf-8",
                    "content-disposition": 'attachment; filename="tasks.csv"',
                    "cache-control": "private, no-store",
                  },
                }),
            ),
          () => new Response("Unauthorized", { status: 401 }),
        ),
    },
  },
});
