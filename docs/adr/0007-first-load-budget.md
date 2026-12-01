# ADR 0007 — First-load JavaScript: a page loads only what it renders

Status: accepted
Trigger: `/` shipped TanStack Table + Virtual and every page shipped a popover stack for the theme menu; fingerprinted assets were revalidated on every visit.
Rule: [AGENTS.md › Boundaries, UI](../../AGENTS.md) · code: `src/routes/index.tsx`, `src/routes/table.tsx`, `src/tasks/web/TaskList.tsx`, `src/core/web/ThemeToggle.tsx`, `public/_headers` · enforced: `scripts/bundle-budget.mjs` in `vp run ci` · measured: `scripts/perf-lab.mjs`

## Context

Measured on the client build (gzip -9, Start's route preload manifest): `/` preloaded 279.6 KB of JS. Of that, 22 KB was the table view (`@tanstack/table-core`, `@tanstack/virtual-core`), reachable only from `/table`, because `TaskBoard` chose the view with `view === "table"` and so imported both. The theme control was Ark `Menu`, whose positioner pulls `@zag-js/menu`, `@zag-js/popper` and `@floating-ui/*` (~15 KB) into the root chunk of every page. Workers static assets default to `Cache-Control: public, max-age=0, must-revalidate`, so a returning visitor made one conditional request (through Access) per chunk, though a fingerprinted file never changes.

## Decision

1. **The route chooses the view.** A view is a `TaskView` (`TaskViewProps`: the page, the confirmed rows, `track`). `/` passes `TaskList`, `/table` passes `TaskTable`; `TaskBoard` imports neither. Route code splitting then puts each view's dependencies in its route's chunk, and Start preloads only that chunk (no request waterfall).
2. **The theme control is a radio group, not an overlay**: Ark `SegmentGroup` (native radios, arrow keys). Its chosen segment is styled by `_on` from `<html data-theme>`, which the boot script sets before paint, not from `data-state`, which shows the server's "system" until hydration.
3. **Fingerprinted assets are immutable**: `public/_headers` sets `/assets/*` to `private, max-age=31536000, immutable`. `private` because the app is behind Access. The response middleware still owns everything the Worker answers (HTML, RPC, routes); assets never reach it.

Result: `/` preloads 242.3 KB (−37.3 KB, −13.3%); a repeat visit requests no chunk.

## Enforcement

The three causes above are instances of one class: something every page did not need reached a page's first load. Fixing each instance does not stop the next, so the class is gated. `scripts/bundle-budget.mjs` runs in `vp run ci` after the build: for every page route it sums gzip of what Start preloads for that route and its ancestors (the build's own `tsrStartManifest`, not a re-derived graph) and fails above `BUDGET_KB`. Every page route must have a budget, and every budget a route. The headroom (≈ 7 KB) is below the regressions this ADR removed (22 KB, 15 KB): re-adding the table import to `TaskBoard` fails it (`/` 242.7 → 254.8 KB > 250).

Timings vary by machine, so they are measured, not gated: `scripts/perf-lab.mjs` runs the build under workerd with its assets behind a gzip proxy, in Chrome with applied throttling (Lighthouse's mobile constants), and reports FCP, LCP, pre-hydration blocking time and `hydrated` (`<html data-hydrated>`, from `useHydrated`) per route. Lighthouse's default simulated throttling is not used for decisions here: it counts `modulepreload`s as LCP dependencies, so it reported an SSR page's LCP at 2.4–3.1 s that applied throttling measures at 1.4 s.

## Alternatives rejected

- **`React.lazy` for the table inside `TaskBoard`.** The chunk would load after render, a waterfall; and `TaskBoard` would still name every view.
- **TanStack Redact (React runtime replacement).** −16% client JS here, but synchronous rendering and a 0.x runtime under every interaction; not worth it.
- **Lazy-loading the menu machine.** Keeps the overlay but adds a first-open delay and a second state for "not loaded yet".
- **`public, immutable`.** Lets shared caches keep a private app's code; no benefit over `private` for one user's browser.

## Removal condition

- (1) holds as long as views have disjoint heavy dependencies; if every view needs the same libraries, a plain prop is no longer buying anything (but costs nothing either).
- (2) stops holding if the theme gains options that do not fit a segmented row; then a menu returns, and its machine should be loaded on first open.
- (3) stops holding if asset names stop being content hashes (Vite `build.rollupOptions.output` naming without `[hash]`); then the header must go.
- The budget gate reads Start's route manifest; if Start stops emitting it, read each route's preloads from its rendered HTML instead. The gate itself goes only if pages stop sharing first-load JS through routes.
