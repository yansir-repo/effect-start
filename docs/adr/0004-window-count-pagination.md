# ADR 0004 — The page total is a window count in the page query

Status: accepted (since `1879790`)
Trigger: rows and total read by two statements can describe two different tables.
Rule: [AGENTS.md › Boundaries › Pagination total](../../AGENTS.md) · code: `pageQuery` / `listTasks` in `src/tasks/server/tasks.ts`; proof: `src/tasks/server/tasks.test.ts` (`total` equals the reference count)

## Failure model

A `TaskPage` is rows plus `total`, and the client treats it as one value (the pager clamps on `total`, optimistic reducers move both). With a `SELECT … LIMIT` and a separate `SELECT COUNT(*)`, a write from another tab between the two statements yields a page whose `total` disagrees with its rows: a pager that offers a page that is empty, or hides one that isn't.

## Decision

The page statement returns `COUNT(*) OVER() AS total` alongside the rows, so a non-empty page carries a total from the same snapshot. Only an empty page (where there is no row to carry it) falls back to a separate count; an empty page has no rows to disagree with. Order is `created_at, id`, a total order, so OFFSET pages partition the filtered set.

## Alternatives rejected

- **Two statements in a D1 `batch`.** Atomic, but two queries and two `WHERE` renderings to keep identical; the window function makes the agreement structural.
- **Keyset (cursor) pagination without a total.** The URL holds `page`, and the pager jumps to numbered pages; a cursor changes the URL contract and the UI, not just the query.
- **Client-side count from cached rows.** The client never filters server rows (AGENTS.md "The URL is the filter state").

## Removal condition

Either the filtered set per owner grows large enough that `COUNT(*) OVER()` (which scans every matching row on every page) shows up in D1 query time, or the UI moves to cursor pagination. Both mean dropping the exact total (or caching it with an explicit staleness rule), which is a new decision, not an edit to this one.
