import { createFileRoute } from "@tanstack/react-router";
import { requireUser } from "../../server/access.ts";
import { runExport } from "../../server/export-run.ts";
import { tasksToCsv } from "../../shared/csv.ts";

/** A non-RPC server route: a user's rows as a CSV download. */
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: ({ request }) =>
        requireUser(request).then(
          (user) =>
            runExport(user.id).then(
              (tasks) =>
                new Response(tasksToCsv(tasks), {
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
