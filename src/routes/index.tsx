import { createFileRoute } from "@tanstack/react-router";
import { AtomRegistry } from "effect/reactivity";
import { useState } from "react";
import { RegistryContext } from "@effect/atom-react";
import { getTasks } from "../server/tasks-fn.ts";
import { TaskBoard } from "../web/TaskBoard.tsx";

/**
 * SSR data flow: the server fn reads D1, the loader hands the rows to the page,
 * and `useAtomInitialValues` seeds the Atom cache in a registry created per
 * render. The client receives the same loader data, seeds the same cache, and
 * renders it without a request.
 */
export const Route = createFileRoute("/")({
  loader: () => getTasks().then((tasks) => ({ tasks })),
  component: Home,
});

function Home() {
  const { tasks } = Route.useLoaderData();
  const [registry] = useState(() => AtomRegistry.make());
  return (
    <RegistryContext.Provider value={registry}>
      <TaskBoard initialTasks={tasks} />
    </RegistryContext.Provider>
  );
}
