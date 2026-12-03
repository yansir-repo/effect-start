import { useEffect, type ReactNode } from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
  useRouter,
} from "@tanstack/react-router";
import { DownloadIcon, LogOutIcon } from "lucide-react";
import { css } from "styled-system/css";
import { button, toggle } from "styled-system/recipes";
import appCss from "../app.css?url";
import { LOCALE } from "../core/shared/locale.ts";
import { statusPage } from "../core/web/RouteStates.tsx";
import { useHydrated } from "../core/web/hydrated.ts";
import { staleAssetScript } from "../core/web/stale-build.ts";
import { themeBootScript } from "../core/web/theme.ts";
import { ThemeToggle } from "../core/web/ThemeToggle.tsx";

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
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  component: RootDocument,
  notFoundComponent: () => (
    <main className={statusPage}>
      <p className={css({ fontWeight: "semibold" })}>Not found</p>
      <a href="/" className={button({ variant: "outline" })}>
        Back to tasks
      </a>
    </main>
  ),
});

function RootDocument(): ReactNode {
  useEffect(() => {
    // Best effort: a load cut short (the page is left or reloaded) is not an
    // error; telemetry simply does not start in that document.
    void import("../core/web/telemetry.ts").then(
      (module) => module.initTelemetry(),
      () => undefined,
    );
  }, []);
  // The document says when it is interactive (`scripts/perf-lab.mjs` waits
  // for it): the same fact as `useHydrated`, not a second state.
  const hydrated = useHydrated();
  // The request's CSP nonce (server); the root's inline scripts need it.
  const nonce = useRouter().options.ssr?.nonce;
  return (
    // `data-theme` is rewritten by the boot script before paint; the server
    // cannot know the stored preference, hence the hydration exception.
    <html
      lang={LOCALE}
      data-theme="system"
      data-hydrated={hydrated || undefined}
      suppressHydrationWarning
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: staleAssetScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        <header
          className={css({
            position: "sticky",
            top: "0",
            zIndex: "sticky",
            borderBottomWidth: "thin",
            bg: "background/80",
            backdropFilter: "auto",
            backdropBlur: "md",
            backdropSaturate: "1.5",
          })}
        >
          <div
            className={css({
              mx: "auto",
              display: "flex",
              // The row wraps rather than overflows: its width depends on the
              // platform's fonts (Linux's are wider than macOS's at 390px).
              flexWrap: "wrap",
              maxWidth: "3xl",
              alignItems: "center",
              columnGap: { base: "2", sm: "4" },
              rowGap: "2",
              px: { base: "4", sm: "5" },
              py: "2.5",
            })}
          >
            <a
              href="/"
              className={css({
                display: "inline-flex",
                alignItems: "center",
                gap: "2",
                fontFamily: "mono",
                fontSize: "sm",
                fontWeight: "semibold",
                whiteSpace: "nowrap",
                textDecoration: "none",
              })}
            >
              <span
                aria-hidden="true"
                className={css({
                  width: "3.5",
                  height: "3.5",
                  borderRadius: "full",
                  backgroundImage:
                    "conic-gradient({colors.primary} 0 50%, {colors.foreground} 50% 100%)",
                })}
              />
              <span className={css({ smDown: { srOnly: true } })}>effect-start</span>
            </a>
            <nav
              aria-label="View"
              className={css({
                display: "flex",
                gap: "0.5",
                borderRadius: "lg",
                bg: "muted",
                p: "0.5",
              })}
            >
              {(
                [
                  ["/", "List"],
                  ["/table", "Table"],
                  ["/chat", "Chat"],
                ] as const
              ).map(([to, label]) => (
                <Link
                  key={to}
                  to={to}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={toggle({ variant: "segment" })}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <div className={css({ ml: "auto", display: "flex", alignItems: "center", gap: "1" })}>
              <a href="/api/export" download className={button({ variant: "ghost", size: "sm" })}>
                <DownloadIcon />
                <span className={css({ smDown: { srOnly: true } })}>Export CSV</span>
              </a>
              <ThemeToggle />
              {/* A plain form post: signing out works before (or without) hydration. */}
              <form method="post" action="/logout">
                <button
                  type="submit"
                  className={button({ variant: "ghost", size: "iconSm" })}
                  aria-label="Sign out"
                  title="Sign out"
                  data-testid="sign-out"
                >
                  <LogOutIcon />
                </button>
              </form>
            </div>
          </div>
        </header>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
