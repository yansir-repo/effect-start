import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { AtomRegistry } from "effect/reactivity";
import { Schema } from "effect";
import { useState } from "react";
import { RegistryContext } from "@effect/atom-react";
import { getTasks } from "../server/tasks-fn.ts";
import { TaskFilter } from "../shared/tasks.ts";
import { TaskBoard } from "../web/TaskBoard.tsx";
import { RoutePending } from "../web/RouteStates.tsx";

const RouteError = lazyRouteComponent(
  () => import("../web/RouteStates.tsx"),
  "RouteError",
);

/**
 * SSR data flow: the loader validates the URL search with the same Effect
 * Schema the form and RPC use, the server function reads one page, and
 * `useAtomInitialValues` seeds the cache in a registry created per render.
 */
export const Route = createFileRoute("/")({
  validateSearch: Schema.toStandardSchemaV1(TaskFilter),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getTasks({ data: deps }),
  component: Home,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});

function Home() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  if (page === undefined) return <RoutePending />;
  const [registry] = useState(() => AtomRegistry.make());
  return (
    <RegistryContext.Provider value={registry}>
      <TaskBoard initialPage={page} filter={search} to="/" view="list" />
    </RegistryContext.Provider>
  );
}
