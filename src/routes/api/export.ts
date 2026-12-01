import { createFileRoute } from "@tanstack/react-router";
import { runExport } from "../../app/server/runtime.ts";
import { tasksToCsv } from "../../tasks/shared/csv.ts";

/** A non-RPC server route: a user's rows as a CSV download. */
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: ({ context }) =>
        runExport(context.user).then(
          (tasks) =>
            new Response(tasksToCsv(tasks), {
              headers: {
                "content-type": "text/csv; charset=utf-8",
                "content-disposition": 'attachment; filename="tasks.csv"',
                "cache-control": "private, no-store",
              },
            }),
        ),
    },
  },
});
