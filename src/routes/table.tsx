import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { Schema } from "effect";
import { useState } from "react";
import { getTasks } from "../server/tasks-fn.ts";
import { TaskFilter } from "../shared/tasks.ts";
import { TaskBoard } from "../web/TaskBoard.tsx";
import { RoutePending } from "../web/RouteStates.tsx";

const RouteError = lazyRouteComponent(
  () => import("../web/RouteStates.tsx"),
  "RouteError",
);

/**
 * A selective-SSR page: the loader runs on the server (so the first data page
 * is in the stream), but the component is client-only — TanStack Table and the
 * virtualizer need a real viewport.
 */
export const Route = createFileRoute("/table")({
  ssr: "data-only",
  validateSearch: Schema.toStandardSchemaV1(TaskFilter),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getTasks({ data: deps }),
  component: TablePage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function TablePage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  if (page === undefined) return <RoutePending />;
  const [registry] = useState(() => AtomRegistry.make());
  return (
    <RegistryContext.Provider value={registry}>
      <TaskBoard initialPage={page} filter={search} to="/table" view="table" />
    </RegistryContext.Provider>
  );
}
