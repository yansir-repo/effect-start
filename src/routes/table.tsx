import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { loadTasks } from "../app/server/preload.ts";
import { validSearch } from "../tasks/web/search.ts";
import { RoutePending } from "../core/web/RouteStates.tsx";
import { TaskBoard } from "../tasks/web/TaskBoard.tsx";
import { TaskTable } from "../tasks/web/TaskTable.tsx";

const RouteError = lazyRouteComponent(() => import("../core/web/RouteStates.tsx"), "RouteError");

/**
 * The table view: server-rendered like `/`, with the same loader and preload
 * (docs/adr/0008-table-full-ssr.md).
 */
export const Route = createFileRoute("/table")({
  validateSearch: validSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadTasks(deps),
  component: () => (
    <TaskBoard
      page={Route.useLoaderData()}
      filter={Route.useSearch()}
      to="/table"
      view={TaskTable}
    />
  ),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});
