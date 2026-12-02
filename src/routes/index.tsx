import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { loadTasks } from "../app/server/preload.ts";
import { validSearch } from "../tasks/web/search.ts";
import { RoutePending } from "../core/web/RouteStates.tsx";
import { TaskBoard } from "../tasks/web/TaskBoard.tsx";
import { TaskList } from "../tasks/web/TaskList.tsx";

const RouteError = lazyRouteComponent(() => import("../core/web/RouteStates.tsx"), "RouteError");

/**
 * The list view. The URL is the filter (`validSearch`, the `TaskFilter`
 * decode in plain code); the loader reads its page through the RPC.
 */
export const Route = createFileRoute("/")({
  validateSearch: validSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadTasks(deps),
  component: () => (
    <TaskBoard page={Route.useLoaderData()} filter={Route.useSearch()} to="/" view={TaskList} />
  ),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});
