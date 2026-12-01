# ADR 0002 — `/table` is `ssr: "data-only"`

Status: superseded by [ADR 0008](0008-table-full-ssr.md) (its removal condition holds: pages are bounded to 100 rows); accepted since `53412ad`
Trigger: TanStack Virtual renders from a measured viewport, which the server does not have.
Rule: [AGENTS.md › Boundaries](../../AGENTS.md) · code: `src/routes/table.tsx`, `src/tasks/web/TaskTable.tsx`

## Context

The table view virtualizes its rows. The virtualizer decides which rows exist in the DOM from the scroll element's measured size. On the server that size is 0, so a server render emits a different row set than the first client render: a hydration mismatch, or an empty table that flashes full.

The SSR preload contract (`preloadTasks` on the server, no fetch after hydration — see AGENTS.md "SSR preload") must still hold for this route.

## Decision

`/table` uses selective SSR `ssr: "data-only"`: the loader runs on the server, so the first `TaskPage` is in the stream and seeds `pageAtom` exactly as on `/`; the component renders only on the client. The list route (`/`) stays fully server-rendered.

## Alternatives rejected

- **Full SSR with an estimated viewport (`initialRect`).** The guess is wrong on every device that isn't the guess; the mismatch moves, it doesn't go away.
- **`ssr: false`.** The loader would run in the browser and fetch, which is the second read path the SSR preload rule forbids.
- **No virtualization.** Ties the page-size limit to DOM cost instead of to the query.

## Removal condition

Either the table stops virtualizing (page size bounded so the whole page renders), or the virtualizer can produce the same first window on server and client from data alone (a deterministic initial range independent of measurement). Then the route becomes fully SSR like `/`.
