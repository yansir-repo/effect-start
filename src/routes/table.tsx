import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Schema } from "effect";
import { preloadTasks } from "../app/server/tasks-fn.ts";
import { TaskFilter } from "../tasks/shared/tasks.ts";
import { RoutePending } from "../core/web/RouteStates.tsx";
import { TaskRoute } from "../tasks/web/TaskRoute.tsx";
import { TaskTable } from "../tasks/web/TaskTable.tsx";

const RouteError = lazyRouteComponent(() => import("../core/web/RouteStates.tsx"), "RouteError");

/**
 * The table view: server-rendered like `/`, with the same loader and preload
 * (docs/adr/0008-table-full-ssr.md).
 */
export const Route = createFileRoute("/table")({
  validateSearch: Schema.toStandardSchemaV1(TaskFilter),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => preloadTasks(deps),
  component: () => (
    <TaskRoute
      seed={Route.useLoaderData()}
      filter={Route.useSearch()}
      to="/table"
      view={TaskTable}
    />
  ),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});
