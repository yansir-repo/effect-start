# ADR 0008 — `/table` is fully server-rendered; it does not virtualize

Status: accepted · supersedes [ADR 0002](0002-table-data-only-ssr.md)
Trigger: ADR 0002's removal condition holds. A page is at most 100 rows (`TaskFilter.pageSize`), so the table can render all of them, and the client-only table was the one measured load problem.
Rule: [AGENTS.md › Boundaries](../../AGENTS.md) · code: `src/routes/table.tsx`, `src/tasks/web/TaskTable.tsx` · enforced: `src/tasks/shared/tasks.test.ts` ("page size bound") fails if `TaskFilter.pageSize` admits more rows than this decision was measured at

## Context

ADR 0002 made `/table` `ssr: "data-only"` because TanStack Virtual chooses its rows from a measured viewport the server does not have. The cost: the table appears only after the client bundle downloads, parses and renders. Measured on the production build (local workerd, gzip, Lighthouse 12 mobile with applied throttling, slow 4G and 4× CPU, median of 3): `/` LCP 1.37 s, `/table` LCP 3.65 s, above the 2.5 s "good" bound, while `/` (fully server-rendered) is well inside it. After this change `/table` LCP is 1.37 s (Lighthouse 89 → 100, TBT 91 → 0 ms) and it is interactive at 1.90 s instead of 2.52 s (median of 7).

Virtualization only pays when the row count is unbounded. Here it is bounded by the schema: `TaskFilter.pageSize` is at most 100, `listTasks` applies it as `LIMIT`, and the table receives one page (`manualPagination`).

## Decision

`/table` is server-rendered like `/`: no `ssr` option, same loader, same seeded `pageAtom`. `TaskTable` renders every row of the page in normal flow inside the same scroll box (`maxHeight: tableBody`, focusable for keyboard scrolling); TanStack Table still builds the row model. `@tanstack/react-virtual` is removed.

## Alternatives rejected

- **Keep virtualizing with a server-side `initialRect`.** Rejected in ADR 0002 for the same reason: the guessed viewport is wrong on every other device, so the first client window differs from the server's.
- **Keep data-only and shrink the bundle.** Only shortens the wait; LCP still waits for JS that `/` shows the page without.

## Removal condition

The row count stops being bounded by `TaskFilter.pageSize` (a page above a few hundred rows, or infinite scroll). Then virtualization returns, and with it the problem ADR 0002 solved; prefer a deterministic first window (rendered from data, not measurement) over `ssr: "data-only"`.
