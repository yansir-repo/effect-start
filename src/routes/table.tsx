import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Schema } from "effect";
import { preloadTasks } from "../server/tasks-fn.ts";
import { TaskFilter } from "../shared/tasks.ts";
import { RoutePending } from "../web/RouteStates.tsx";
import { TaskRoute } from "../web/TaskRoute.tsx";
import { TaskTable } from "../web/TaskTable.tsx";

const RouteError = lazyRouteComponent(() => import("../web/RouteStates.tsx"), "RouteError");

/**
 * A selective-SSR page: the loader runs on the server (so the first data page
 * is in the stream), but the component is client-only — TanStack Table and the
 * virtualizer need a real viewport (docs/adr/0002-table-data-only-ssr.md).
 */
export const Route = createFileRoute("/table")({
  ssr: "data-only",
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
