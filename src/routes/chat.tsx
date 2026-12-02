import { lazy, Suspense } from "react";
import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { css } from "styled-system/css";
import { loadTasks } from "../app/server/preload.ts";
import { useHydrated } from "../core/web/hydrated.ts";
import { RoutePending } from "../core/web/RouteStates.tsx";
import { validSearch } from "../tasks/web/search.ts";
import { TaskBoard } from "../tasks/web/TaskBoard.tsx";
import { TaskList } from "../tasks/web/TaskList.tsx";

const RouteError = lazyRouteComponent(() => import("../core/web/RouteStates.tsx"), "RouteError");

/**
 * The assistant is a socket, so it loads after hydration, in its own chunk: the
 * Think client and the AI SDK are not in this route's first load, nor in `/`'s
 * (docs/adr/0013-think-chat-agent.md).
 */
const ChatPane = lazy(() =>
  import("../tasks/web/ChatPane.tsx").then((module) => ({ default: module.ChatPane })),
);

const column = css({ mx: "auto", maxWidth: "3xl", px: "5", pt: "6" });
const waiting = css({ borderWidth: "thin", borderRadius: "xl", p: "4", minHeight: "chatLog" });

function Assistant() {
  const hydrated = useHydrated();
  const placeholder = <div className={waiting} aria-busy="true" />;
  return (
    <div className={column}>
      {hydrated ? <Suspense fallback={placeholder}>{<ChatPane />}</Suspense> : placeholder}
    </div>
  );
}

/** The assistant above the list: the board is the same route data as `/`. */
export const Route = createFileRoute("/chat")({
  validateSearch: validSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadTasks(deps),
  component: () => (
    <>
      <Assistant />
      <TaskBoard
        page={Route.useLoaderData()}
        filter={Route.useSearch()}
        to="/chat"
        view={TaskList}
      />
    </>
  ),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
});
