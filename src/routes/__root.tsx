import { useEffect, type ReactNode } from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router";
import appCss from "../app.css?url";
import { LOCALE } from "../shared/locale.ts";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Effect Start · tasks" },
      {
        name: "description",
        content:
          "TanStack Start SSR + Effect Schema + Effect RPC + Effect Atom, on Cloudflare Workers.",
      },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  component: RootDocument,
  notFoundComponent: () => (
    <main className="page">
      <h1>Not found</h1>
      <a href="/">Back to tasks</a>
    </main>
  ),
});

function RootDocument(): ReactNode {
  useEffect(() => {
    void import("../web/telemetry.ts").then((module) => module.initTelemetry());
  }, []);
  return (
    <html lang={LOCALE}>
      <head>
        <HeadContent />
      </head>
      <body>
        <header className="topbar">
          <a className="brand" href="/">
            effect-start
          </a>
          <span className="tagline">SSR · Effect Schema · Effect RPC · Effect Atom</span>
          <nav className="nav">
            <Link to="/" activeOptions={{ exact: true }}>
              List
            </Link>
            <Link to="/table">Table</Link>
          </nav>
        </header>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
