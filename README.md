# effect-start

Live demo: <https://effect-start.yansir.workers.dev> (public, no auth, demo data).

A small, verified boilerplate for **TanStack Start (SSR) + Effect** on **Cloudflare Workers**:

- one Worker: Start's SSR entry plus an **Effect RPC** endpoint at `/api/rpc`
- **Effect Schema** shared by the RPC contract, the form and the tests
- **Effect Atom** as the client cache, seeded from SSR and updated explicitly
- **optimistic create / toggle / delete with rollback** (`Atom.optimistic` + `Atom.optimisticFn`)
- **React Hook Form** with Effect's `effectTsResolver` (form state is `Encoded`, submit values are `Type`)
- **D1** for data, **`cf` CLI** for build/deploy, **`effect-scan` strict** as a gate

The domain is deliberately tiny (a task list) so the boundaries are visible; replace `tasks` with your own service, not the wiring.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | `@tanstack/react-start` 1.169.4, React 19.3, Vite 8.3 |
| Runtime | Cloudflare Workers (`@cloudflare/vite-plugin`, `cf` 1.0.0-beta) |
| Contracts | Effect 4.0.5, Effect RPC (`effect/rpc`), Effect Schema |
| Client cache | Effect Atom (`effect/reactivity`) + `@effect/atom-react` 4.0.5 |
| Forms | React Hook Form 7.91 + `@hookform/resolvers` `effectTsResolver` |
| Data | D1 through `@effect/sql-d1` (`D1Client` → `SqlClient`) with `SqlSchema` typed rows; migrations in `migrations/` applied by `cf` |
| Gate | TypeScript 7 + `@effect/tsgo`, Vitest 5, `effect-scan` strict, Playwright (system Chrome) |

## How the pieces meet

```
browser ── /api/rpc (Effect RPC, JSON) ──► Worker route ── Effect handlers ── D1
   │                                            ▲
   └── SSR page ◄── Start loader ── server fn ──┘  (same service, in-process)
```

- **SSR preload is a server function, not the RPC route.** A Worker fetching its own URL is a self-subrequest. `src/server/tasks-run.ts` runs the same Effect service in-process; the browser uses the Effect RPC contract for every read/write after hydration.
- **The cache is explicit.** `src/web/api.ts` defines `tasksState` (a writable, serializable `AsyncResult` atom) and `loadTasks` (an `Api.runtime.fn` that calls `ListTasks` and writes the cache). `useAtomInitialValues` seeds it from the loader data, so mounting does **not** call the RPC. Mutations call `loadTasks()` to invalidate.
- **Optimistic writes** wrap `tasksState` with `Atom.optimistic`; `Atom.optimisticFn` applies a reducer, keeps the optimistic value on success and **rolls back** on failure. Create inserts a provisional `tmp:` row and clears the form immediately (`loadTasks()` later replaces the row with the server's row; a failure restores both the row and the typed values); delete removes the row and restores it on failure. `seed-locked` is the deterministic server-side failure for toggle and delete rollback.
- **Forms** use the RPC input schema (`CreateTaskInput`) directly: RHF holds `Encoded` values (`due` is a string); `effectTsResolver` hands `handleSubmit` the decoded `Type` (`due` is a `Date`), which the RPC client encodes again for the wire.
- **No output validator in Start.** The RPC success schema is the output contract; server functions are only the SSR preload.

## Run it

```bash
pnpm install                      # postinstall patches TypeScript with @effect/tsgo
pnpm db:migrate                   # local D1 in ./.cloudflare/state
pnpm db:seed                      # two demo tasks, one locked
pnpm dev                          # cf dev -> http://localhost:5173
```

Then, in another shell:

```bash
pnpm smoke                        # RPC CRUD over HTTP (create/toggle/locked error/delete)
pnpm e2e                          # real Chrome: SSR, hydration, form, optimistic, rollback
```

`pnpm e2e` uses `playwright-core` with a local Chrome; set `CHROME_PATH` if it is not at the macOS/Linux default. It expects the dev server at `BASE_URL` (default `http://localhost:5173`).

## Verify everything

```bash
pnpm typecheck                    # tsc 7.0.2+effect-tsgo
pnpm test                         # 9 unit tests (schema, reducers, RHF resolver)
pnpm check:effect                 # effect-scan strict: 0 errors, 0 warnings
pnpm build                        # Vite/Cloudflare build
cf deploy --dry-run               # validates the Worker + D1 binding, no upload
pnpm verify                       # all of the above in one command
```

The E2E asserts, in order:

1. **SSR** — a JavaScript-disabled browser receives the task titles in the HTML.
2. **Hydration** — the JS page mounts with **0** `/api/rpc` requests and the seeded count.
3. **Form validation** — an empty title shows the Effect Schema error and sends no RPC.
4. **Optimistic create** — the provisional row appears before the delayed `CreateTask`; the server row replaces it and `ListTasks` refetches.
5. **Optimistic toggle** — the checkbox flips before the delayed server response and stays.
6. **Toggle rollback** — a locked task flips immediately, the server refuses it, the checkbox returns and the error shows.
7. **Optimistic delete** — the row disappears before the delayed `DeleteTask`, and `ListTasks` refetches.
8. **Delete rollback** — deleting a locked row removes it immediately, then the server refuses and the row returns.

## Project layout

```
src/shared/tasks.ts        Effect Schemas: Task, CreateTaskInput, errors
src/shared/optimistic.ts   pure reducers (tested)
src/server/d1.ts           the request-scoped D1Client layer (Effect SQL)
src/server/tasks.ts        list/create/toggle/delete as SqlSchema queries
src/server/rpc.ts          the RPC group (the one contract)
src/server/handlers.ts     handlers = the service functions
src/server/tasks-run.ts    the SSR preload's Effect.runPromise (executable edge)
src/server/tasks-fn.ts     Start server function (imports the preload inside the handler)
src/web/api.ts             AtomRpc client, tasksState cache, loadTasks, optimistic create/toggle/delete
src/web/TaskBoard.tsx      RHF form, optimistic list, explicit reload after mutations
src/routes/index.tsx       loader -> useAtomInitialValues; registry per render
src/routes/api/rpc.ts      Effect RPC web handler (per-request D1 layer)
migrations/                D1 schema + seed
scripts/                   db-local, rpc smoke, Playwright E2E, effect gate
```

## Deploy

This checkout is wired to the deployed D1 database `effect-start-db` (`8b8dca0b-4c6d-4b47-b4b7-be41ff5da3bb`, APAC), used by <https://effect-start.yansir.workers.dev>. The id lives in both `cloudflare.config.ts` (`worker.env.DB.id`) and `scripts/db-local.mjs` (`DB_ID`); keep them equal or local dev and `cf dev` point at different SQLite files.

For a fresh account:

```bash
cf d1 create effect-start-db
# put the returned id in cloudflare.config.ts and scripts/db-local.mjs
cf d1 migrations apply <database-id>          # remote; then seed if you want the demo rows
pnpm deploy:worker                            # builds, then deploys
```

`cf deploy` (or `pnpm deploy:worker`) uploads the Worker and its assets. `pnpm deploy` is **pnpm's built-in** and needs a target directory, so use `pnpm run deploy` or `pnpm deploy:worker`. The Worker has no cron and no auth: put Cloudflare Access in front before exposing real data.

## Do you need Drizzle (or another ORM)?

For this boilerplate: **no**. `@effect/sql-d1` + `SqlSchema` already gives the useful part of an ORM — a typed row schema, parameterized queries, and a composable Effect service — without a second schema or a second migration system.

The trade-offs:

| | Effect SQL (`@effect/sql-d1`) | Drizzle |
| --- | --- | --- |
| Schema source | Effect Schema (same as RPC/form) | Drizzle table definitions |
| Type safety | `SqlSchema` encode/decode at the row boundary | inferred from the Drizzle schema |
| Migrations | `cf d1 migrations apply` (D1-native SQL) | Drizzle Kit generates; still needs a D1 apply step |
| Effect integration | native `SqlClient` / typed `SqlError` | wrap `db` calls manually; `@effect/sql-drizzle` is Effect v3 only as of this repo |
| Complex joins/relations | SQL + row schemas; no query builder | ergonomic query builder/relations |
| Weight | one adapter | ORM + kit + a second type layer |

Add Drizzle when the relational query builder or migration generation is worth **one** schema owner: either make Drizzle the schema source and validate at the boundary, or keep Effect Schema and use Drizzle only as a query builder. Do not maintain both schemas independently. For a small CRUD app, the raw-SQL + `SqlSchema` path is smaller and keeps Effect's error/DI model intact.

## Effect SQL D1 vs a hand-written session layer

The two D1 limitations are not equally important:

| Limitation | Hand-written D1 fixes it? | What to do |
| --- | --- | --- |
| `@effect/sql-d1` cannot take a `D1DatabaseSession` (so no per-request read-replication bookmark) | **Yes**, but only by moving the whole request's DB access onto one `withSession(...)` client | Use Effect SQL by default. If session reads are a hard requirement, hand-write a session-scoped `Db` (reads *and* writes in the same session, or read-your-writes breaks) |
| No interactive transactions / streaming / `updateValues` | **No** — D1 itself has none of these | Use a single statement with `RETURNING`, or `D1Client.batch` for atomic multi-statement writes. Both work with Effect SQL |
| A pure `D1Database` (no session) reads from the primary | — | Fine for same-region/low-traffic apps; it is consistent, just not replica-served |

The important nuance: if a write goes through `D1Client` (the raw `D1Database`) and a read goes through a separate `withSession(...)` client, the session's bookmark does not include that write. Mixing clients is therefore only safe when you do not need read-your-writes. That is why a session-based setup is all-or-nothing per request, and why the board repo in this workspace hand-writes its `Db` for its cross-region reads.

For this boilerplate, all access goes through one `D1Client` per request: no session, primary reads, the simplest consistent default. Revisit only when read-replication latency becomes the measured problem.

## Notes and known edges

- **`cf` beta engine warning**: `cf@1.0.0-beta.21` declares Node `^24.22`; this machine runs 24.14 and the CLI works. Pin/upgrade `cf` when you move Node.
- **Local seed** writes the miniflare SQLite file directly because local D1 has no query endpoint (`sqlite3` required). Remote seeding is your migration/ops concern.
- **Manual cache**: `tasksState` does not revalidate on mount; call `loadTasks()` after a mutation or from your own stale policy. This is deliberate: it makes hydration deterministic and one request path visible. Optimistic create rows use a `tmp:` id and are disabled for further actions until the reload replaces them.
- **SQL failures are defects**: `src/server/tasks.ts` uses `Effect.orDie` for `SqlError`; a broken statement has no meaningful recovery. Domain failures (`Task not found`, `locked`) stay typed and reach the RPC error channel. A locked task refuses both toggle and delete, which is what the optimistic rollback tests use.
- **Effect style**: no `async`/`await`, `try`/`catch`, `Date.now` or `Promise.all` in `src/`; the scanner enforces it. Framework boundaries (the RPC route's native `Response`, the server function's `Effect.runPromise`) are declared with reasons in `.effect-skill.json`.
- **Effect gate pin**: `scripts/effect/scanner.json` pins the native scanner build `6efefc824702-clean`; `pnpm check:effect` fails (does not skip) if the binary is missing or another build.
