import { useEffect, type ReactNode } from "react";
import { HeadContent, Link, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import appCss from "../app.css?url";
import { LOCALE } from "../shared/locale.ts";
import { themeBootScript } from "../web/theme.ts";
import { ThemeToggle } from "../web/ThemeToggle.tsx";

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
    <main className="mx-auto grid max-w-3xl justify-items-center gap-3 px-5 py-24 text-center">
      <p className="font-semibold">Not found</p>
      <Button asChild variant="outline">
        <a href="/">Back to tasks</a>
      </Button>
    </main>
  ),
});

function RootDocument(): ReactNode {
  useEffect(() => {
    void import("../web/telemetry.ts").then((module) => module.initTelemetry());
  }, []);
  return (
    // `data-theme` is rewritten by the boot script before paint; the server
    // cannot know the stored preference, hence the hydration exception.
    <html lang={LOCALE} data-theme="system" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur-md backdrop-saturate-150">
          <div className="mx-auto flex max-w-3xl items-center gap-4 px-5 py-2.5">
            <a
              href="/"
              className="inline-flex items-center gap-2 font-mono text-sm font-semibold whitespace-nowrap no-underline"
            >
              <span
                aria-hidden="true"
                className="size-3.5 rounded-full bg-[conic-gradient(var(--primary)_0_50%,var(--foreground)_50%_100%)]"
              />
              effect-start
            </a>
            <nav aria-label="View" className="flex gap-1">
              {(
                [
                  ["/", "List"],
                  ["/table", "Table"],
                ] as const
              ).map(([to, label]) => (
                <Link
                  key={to}
                  to={to}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-sm text-muted-foreground no-underline hover:bg-muted hover:text-foreground",
                    "aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-xs aria-[current=page]:ring-1 aria-[current=page]:ring-border",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-1">
              <Button asChild variant="ghost" size="sm">
                <a href="/api/export" download>
                  <DownloadIcon />
                  <span className="max-sm:sr-only">Export CSV</span>
                </a>
              </Button>
              <ThemeToggle />
            </div>
          </div>
        </header>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
