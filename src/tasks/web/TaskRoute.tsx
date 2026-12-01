import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { useEffect, useState } from "react";
import type { TaskFilter, TaskPage } from "../shared/tasks.ts";
import { filterAtom, seededPage } from "./api.ts";
import type { TaskView } from "./TaskActions.tsx";
import { TaskBoard } from "./TaskBoard.tsx";

/**
 * The route → cache edge. A registry lives as long as the route instance; it
 * starts from the URL filter and the SSR page (if any), and afterwards the URL
 * is the only input: a new search writes `filterAtom`, and the cache refetches.
 */
export function TaskRoute({
  seed,
  filter,
  to,
  view,
}: {
  readonly seed: TaskPage | undefined;
  readonly filter: TaskFilter;
  readonly to: "/" | "/table";
  readonly view: TaskView;
}) {
  const [registry] = useState(() =>
    AtomRegistry.make({
      initialValues: [
        [filterAtom, filter],
        ...(seed === undefined ? [] : [seededPage(filter, seed)]),
      ],
    }),
  );
  useEffect(() => {
    registry.set(filterAtom, filter);
  }, [registry, filter]);
  return (
    <RegistryContext.Provider value={registry}>
      <TaskBoard filter={filter} to={to} view={view} />
    </RegistryContext.Provider>
  );
}
