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
      <div className="state">
        <p className="state-title">Not found</p>
        <a className="button" href="/">
          Back to tasks
        </a>
      </div>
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
          <div className="topbar-inner">
            <a className="brand" href="/">
              <span className="brand-mark" aria-hidden="true" />
              effect-start
            </a>
            <nav className="tabs" aria-label="View">
              <Link to="/" activeOptions={{ exact: true, includeSearch: false }}>
                List
              </Link>
              <Link to="/table" activeOptions={{ includeSearch: false }}>
                Table
              </Link>
            </nav>
            <a className="export" href="/api/export" download>
              Export CSV
            </a>
          </div>
        </header>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
