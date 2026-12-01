# ADR 0007 — First-load JavaScript: a page loads only what it renders

Status: accepted
Trigger: `/` shipped TanStack Table + Virtual and every page shipped a popover stack for the theme menu; fingerprinted assets were revalidated on every visit.
Rule: [AGENTS.md › Boundaries, UI](../../AGENTS.md) · code: `src/routes/index.tsx`, `src/routes/table.tsx`, `src/web/TaskList.tsx`, `src/web/ThemeToggle.tsx`, `public/_headers`

## Context

Measured on the client build (gzip -9, Start's route preload manifest): `/` preloaded 279.6 KB of JS. Of that, 22 KB was the table view (`@tanstack/table-core`, `@tanstack/virtual-core`), reachable only from `/table`, because `TaskBoard` chose the view with `view === "table"` and so imported both. The theme control was Ark `Menu`, whose positioner pulls `@zag-js/menu`, `@zag-js/popper` and `@floating-ui/*` (~15 KB) into the root chunk of every page. Workers static assets default to `Cache-Control: public, max-age=0, must-revalidate`, so a returning visitor made one conditional request (through Access) per chunk, though a fingerprinted file never changes.

## Decision

1. **The route chooses the view.** A view is a `TaskView` (`TaskViewProps`: the page, the confirmed rows, `track`). `/` passes `TaskList`, `/table` passes `TaskTable`; `TaskBoard` imports neither. Route code splitting then puts each view's dependencies in its route's chunk, and Start preloads only that chunk (no request waterfall).
2. **The theme control is a radio group, not an overlay**: Ark `SegmentGroup` (native radios, arrow keys). Its chosen segment is styled by `_on` from `<html data-theme>`, which the boot script sets before paint, not from `data-state`, which shows the server's "system" until hydration.
3. **Fingerprinted assets are immutable**: `public/_headers` sets `/assets/*` to `private, max-age=31536000, immutable`. `private` because the app is behind Access. The response middleware still owns everything the Worker answers (HTML, RPC, routes); assets never reach it.

Result: `/` preloads 242.3 KB (−37.3 KB, −13.3%); a repeat visit requests no chunk.

## Alternatives rejected

- **`React.lazy` for the table inside `TaskBoard`.** The chunk would load after render, a waterfall; and `TaskBoard` would still name every view.
- **TanStack Redact (React runtime replacement).** −16% client JS here, but synchronous rendering and a 0.x runtime under every interaction; not worth it.
- **Lazy-loading the menu machine.** Keeps the overlay but adds a first-open delay and a second state for "not loaded yet".
- **`public, immutable`.** Lets shared caches keep a private app's code; no benefit over `private` for one user's browser.

## Removal condition

- (1) holds as long as views have disjoint heavy dependencies; if every view needs the same libraries, a plain prop is no longer buying anything (but costs nothing either).
- (2) stops holding if the theme gains options that do not fit a segmented row; then a menu returns, and its machine should be loaded on first open.
- (3) stops holding if asset names stop being content hashes (Vite `build.rollupOptions.output` naming without `[hash]`); then the header must go.
