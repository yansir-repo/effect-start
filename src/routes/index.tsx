import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Schema } from "effect";
import { preloadTasks } from "../app/server/tasks-fn.ts";
import { TaskFilter } from "../tasks/shared/tasks.ts";
import { RoutePending } from "../core/web/RouteStates.tsx";
import { TaskRoute } from "../tasks/web/TaskRoute.tsx";
import { TaskList } from "../tasks/web/TaskList.tsx";

const RouteError = lazyRouteComponent(() => import("../core/web/RouteStates.tsx"), "RouteError");

/**
 * The list view. The loader validates the URL with the same Effect Schema the
 * RPC uses; on the server it preloads one page, which seeds the cache.
 */
export const Route = createFileRoute("/")({
  validateSearch: Schema.toStandardSchemaV1(TaskFilter),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => preloadTasks(deps),
  component: () => (
    <TaskRoute seed={Route.useLoaderData()} filter={Route.useSearch()} to="/" view={TaskList} />
  ),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});
