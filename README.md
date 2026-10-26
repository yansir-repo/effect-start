# effect-start

Live demo: <https://effect-start.yansir.workers.dev> — behind **Cloudflare Access**. Sign in with an allowed email; the E2E uses a service token from `.dev.vars`.

A small, verified boilerplate for **TanStack Start (SSR) + Effect** on **Cloudflare Workers**:

- one Worker: Start's SSR entry plus an **Effect RPC** endpoint at `/api/rpc`
- **Effect Schema** shared by the RPC contract, the form and the tests
- **Effect Atom** as the client cache, seeded from SSR and updated explicitly
- **optimistic create / toggle / delete with rollback** (`Atom.optimistic` + `Atom.optimisticFn`)
- **idempotent create + compare-and-swap writes** (`commandId`, `version`), with typed `TaskConflict` / `TaskLocked` / `TaskNotFound`
- **RPC contract snapshot** (`docs/rpc-contract.json`/`.md`) and a server/client boundary gate
- **window-count pagination**, cross-tab invalidation, optimistic totals, and a two-step delete
- **CSP/CSRF/timeout hardening**, Web Vitals + client-error telemetry, and a CI E2E job
- **Cloudflare Access** authentication and **per-owner rows** (no cross-user reads or writes)
- **URL-driven search/filter/pagination** via TanStack Router + Effect Schema, server-side in D1
- **TanStack Table + Virtual** on a selective-SSR (`ssr: "data-only"`) route
- **React Hook Form** with Effect's `effectTsResolver` (form state is `Encoded`, submit values are `Type`)
- **D1** through `@effect/sql-d1`, **`cf` CLI** for build/deploy, **`effect-scan` strict** as a gate

The domain is deliberately tiny (a task list) so the boundaries are visible; replace `tasks` with your own service, not the wiring.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | `@tanstack/react-start` 1.169.4, React 19.3, Vite 8.3 |
| Runtime | Cloudflare Workers (`@cloudflare/vite-plugin`, `cf` 1.0.0-beta) |
| Contracts | Effect 4.0.5, Effect RPC (`effect/rpc`), Effect Schema |
| Client cache | Effect Atom (`effect/reactivity`) + `@effect/atom-react` 4.0.5 |
| Forms | React Hook Form 7.91 + `@hookform/resolvers` `effectTsResolver` |
| Auth | Cloudflare Access at the edge + JWT verification (`jose`) in the Worker; `CurrentUser` service and `owner` column |
| Data | D1 through `@effect/sql-d1` (`D1Client` → `SqlClient`) with `SqlSchema` typed rows; migrations in `migrations/` applied by `cf` |
| URL state | TanStack Router `validateSearch` with `Schema.toStandardSchemaV1(TaskFilter)`, `loaderDeps`; server LIMIT/OFFSET + count |
| Table | TanStack Table 8 (`useReactTable`, manual pagination) + TanStack Virtual; `/table` is `ssr: "data-only"` |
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
- **Writes are safe to retry and conflict-aware.** `CreateTask` carries a client `commandId`; a retry returns the original row instead of inserting twice. Toggle/delete carry `expectedVersion`; SQL updates use `WHERE version = ?`, and a stale tab gets a typed `TaskConflict` rather than overwriting the other tab. Every successful write increments `version`.
- **Errors are a closed tagged union.** `TaskNotFound`, `TaskLocked`, `TaskConflict` are `Schema.TaggedError` classes in the RPC error channel; the client can branch on `_tag` instead of matching English text.
- **Forms** use the RPC input schema (`CreateTaskInput`) directly: RHF holds `Encoded` values (`due` is a string); `effectTsResolver` hands `handleSubmit` the decoded `Type` (`due` is a `Date`), which the RPC client encodes again for the wire.
- **Auth is a request property.** `src/server/access.ts` verifies the Access JWT against the team JWKS + app AUD, and `src/start.ts` gates every request. Local `cf dev` uses `dev@local`. The RPC route and server functions resolve the same user; every SQL statement is scoped by `owner`.
- **Filters/pagination live in the URL.** `TaskFilter` is both the router search schema and the RPC payload. `SqlSchema` builds `WHERE owner … AND status … AND title LIKE …` plus a `COUNT(*)`; the table route sees one page at a time.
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
pnpm smoke                        # RPC CRUD + idempotent create + stale-version conflict
pnpm e2e                          # real Chrome: 19 checks (SSR, hydration, filters, table, a11y, mobile, multi-tab)
UPDATE_ARIA=1 pnpm e2e            # intentionally update docs/form.aria.yml
# Deployed: BASE_URL=https://effect-start.yansir.workers.dev pnpm e2e
# (reads CF_ACCESS_CLIENT_ID/SECRET from the gitignored .dev.vars)
```

`pnpm e2e` uses `playwright-core` with a local Chrome; set `CHROME_PATH` if it is not at the macOS/Linux default. It expects the dev server at `BASE_URL` (default `http://localhost:5173`).

## Verify everything

```bash
pnpm typecheck                    # cf workers types (generated Env) + tsc 7.0.2+effect-tsgo
pnpm test                         # 17 unit tests (schema, reducers, CSV, filters, dates, 401)
pnpm check:effect                 # effect-scan strict: 0 errors, 0 warnings
pnpm check:contract               # RPC wire snapshot matches docs/rpc-contract.json
pnpm check:boundaries             # server-only imports / Effect.run* allowed only at edges
pnpm build                        # Vite/Cloudflare build
cf deploy --dry-run               # validates the Worker + D1 binding, no upload
pnpm verify:ci                    # CI gate: typecheck + tests + contract + boundaries + build
pnpm verify                       # all of the above + effect-scan + deploy dry-run
```

The E2E asserts, in order:

1. **SSR** — a JavaScript-disabled browser receives the task titles in the HTML.
2. **Hydration** — the JS page mounts with **0** `/api/rpc` requests.
3. **ARIA snapshot** — the form's DOM/ARIA structure matches `docs/form.aria.yml`.
4. **Form validation** — an empty title shows the Effect Schema error and sends no RPC.
5. **Optimistic create** — the provisional row and total appear before the delayed `CreateTask`; the server row replaces it and `ListTasks` refetches.
6. **Optimistic toggle** — the checkbox flips before the delayed server response and stays.
7. **Toggle rollback** — a locked task flips immediately, the server refuses it, the checkbox returns and the error shows.
8. **Optimistic delete** — the row disappears before the delayed `DeleteTask`, and `ListTasks` refetches.
9. **Delete rollback** — deleting a locked row removes it immediately, then the server refuses and the row returns.
10. **Search** — Pacer debounces the text box, the URL carries `q`, and the server filter narrows the page.
11. **Pagination** — `?pageSize=1&page=2` renders the second page from D1.
12. **Pagination clamp** — `?page=99` lands on the last page instead of an empty page.
13. **Table** — `/table` renders TanStack Table + Virtual rows.
14. **Selective SSR** — no-JS `/table` does **not** contain the table; the component is client-only, the data is server-loaded.
15. **Server route** — `/api/export` returns the authenticated user's CSV.
16. **Telemetry** — `/api/telemetry` accepts a capped beacon and returns 204.
17. **Axe** — no critical WCAG A/AA violations.
18. **Mobile** — a 390px viewport has no horizontal overflow.
19. **Multi-tab** — a second tab reloads after the first tab's mutation.

`pnpm smoke` additionally covers the write invariants: the same `commandId` returns the same row, a stale `expectedVersion` yields `TaskConflict`, and `seed-locked` yields `TaskLocked`.

## Contract snapshot

`pnpm check:contract` derives the wire shapes from `TasksRpcs` (`Schema.toStandardJSONSchemaV1`) and compares them with committed `docs/rpc-contract.json` and `docs/rpc-contract.md`. A rename, a new field, or an error-union change fails the gate. After an intentional wire change:

```bash
pnpm contract:update
```

Do not hand-edit the generated files. `pnpm check:boundaries` is the companion gate: `cloudflare:workers` and `@tanstack/react-start/server` are allowed only in the declared server modules, `createServerFn` only in `tasks-fn.ts`, and `Effect.run*` only in the two executable edges.

## Project layout

```
src/shared/tasks.ts        Effect Schemas: Task, CreateTaskCommand, TaskFilter, TaskPage, tagged errors
src/shared/optimistic.ts   pure reducers (tested)
src/shared/filter.ts       client-side filter predicate for provisional rows
src/shared/csv.ts          CSV cell escaping + formula neutralization (tested)
src/shared/locale.ts       locale/date formatting (UTC contract)
src/server/access.ts       Access JWT -> User (local dev -> dev@local)
src/server/user.ts         CurrentUser service + User type
src/server/d1.ts           the request-scoped D1Client layer (Effect SQL)
src/server/tasks.ts        owner-scoped, filtered/paginated SqlSchema queries + CAS/idempotency
src/server/rpc.ts          the RPC group (the one contract)
src/server/handlers.ts     handlers = the service functions, user-scoped
src/server/tasks-run.ts    the SSR preload's Effect.runPromise (executable edge)
src/server/export-run.ts   the CSV route's Effect.runPromise (executable edge)
src/server/tasks-fn.ts     Start server function (imports the preload inside the handler)
src/start.ts               request middleware: log + Access gate
src/web/api.ts             AtomRpc client, tasksState/totalState, loadTasks(filter), optimistic writes
src/web/TaskFilters.tsx    URL filters, Pacer-debounced search, pager
src/web/TaskTable.tsx      TanStack Table + Virtual
src/web/tasks-channel.ts   BroadcastChannel invalidation
src/web/telemetry.ts       Web Vitals + uncaught error beacons
src/web/TaskBoard.tsx      RHF form, optimistic list/table, explicit reload after mutations
src/routes/index.tsx       SSR list page; search validation + loader
src/routes/table.tsx       ssr: "data-only" table page
src/routes/api/rpc.ts      Effect RPC web handler (per-request D1 + user layers)
src/routes/api/export.ts   CSV server route
src/routes/api/telemetry.ts browser telemetry log boundary
docs/rpc-contract.*        generated RPC snapshot + Markdown
migrations/                D1 schema + owner + CAS migrations + seed
scripts/check-contract.mjs RPC snapshot gate
scripts/check-boundaries.mjs server/client boundary gate
.github/workflows/verify.yml static + local E2E CI
scripts/                   db-local, access-env, RPC smoke, Playwright E2E, effect gate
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

`cf deploy` (or `pnpm deploy:worker`) uploads the Worker and its assets. `pnpm deploy` is **pnpm's built-in** and needs a target directory, so use `pnpm run deploy` or `pnpm deploy:worker`.

### Cloudflare Access

This deployment is protected by the Access app **effect-start** on `nosunthx.cloudflareaccess.com`:

- member policy: `member@example.com`, `member2@example.com` (email OTP);
- `non_identity` policy for the **`effect-start-e2e`** service token (used by the deployed E2E and smoke);
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are plain bindings in `cloudflare.config.ts`;
- `src/start.ts` gates every request, `src/server/access.ts` verifies the JWT (`jose` + the team JWKS) and returns `User`; the RPC route and server functions pass that user into owner-scoped SQL.

Local `cf dev` has no Access and uses `dev@local`. For a fresh account, create the Access app, member policy and service token in the dashboard/API (the `cf` CLI logs in but does not create Access apps), copy the app `aud` into `ACCESS_AUD`, and put the service token in the gitignored `.dev.vars`:

```bash
CF_ACCESS_CLIENT_ID=...
CF_ACCESS_CLIENT_SECRET=...
BASE_URL=https://effect-start.yansir.workers.dev pnpm e2e
```

Demo rows are seeded per identity: `member@example.com` and the service token each have a normal + locked task. A new identity starts with an empty list.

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

- **Generated Env**: `pnpm typecheck` runs `cf workers types` (the config is the source) and writes `.cloudflare/types/index.d.ts`; it is gitignored, so a fresh clone regenerates it on typecheck. Do not hand-write `Cloudflare.Env`.
- **Access identity**: a person is keyed by email, a service token by `service:<client_id>` (its JWT has `common_name`, not `email`). The E2E token's rows are separate from `member@example.com`'s rows by design.
- **Local auth is explicit**: `DEV_AUTH` is `"1"` only in the development config and `"0"` in production; `requireUser` also requires a local hostname. There is no production default bypass.
- **Response hardening**: request middleware sets `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, a framing CSP, and HSTS on HTTPS. RPC POSTs with a cross-origin `Origin` get a 403.
- **CSV export** neutralizes cells starting with `= + - @`, tab or CR and quotes CR/LF, so spreadsheet formula injection cannot ride a task title.
- **Pagination total** comes from `COUNT(*) OVER()` in the same non-empty page query; a truly empty page falls back to one count so the client can clamp.
- **Cross-tab invalidation** uses a singleton `BroadcastChannel`; a tab does not receive its own post. Optimistic create/delete adjust `totalState` immediately and restore it on failure.
- **Delete is two-step** (Delete → Confirm/Cancel). The E2E exercises both the optimistic removal and the locked-row rollback through the confirm button.
- **CSP + CSRF**: HTTPS responses get a broad CSP (Start currently needs `'unsafe-inline'` for its inline boot scripts — not a nonce policy), and cookie-authenticated browser RPC needs the `pk_csrf` double-submit token. Machine clients with a service token and no cookie skip CSRF.
- **Timeout**: the browser RPC fetch aborts after 15 seconds via `AbortSignal.timeout`; offline/slow networks surface as a normal typed failure.
- **Telemetry**: Web Vitals, uncaught errors and unhandled rejections are beacons to `/api/telemetry`, which logs a capped body. It is a hook for APM/Sentry, not durable storage.
- **ARIA snapshot vs pixels**: the E2E gates a platform-stable ARIA snapshot of the form; pixel screenshots are intentionally not used because font/subpixel baselines differ across CI OSes. Full UI translation is also out of scope: locale/date formatting and `lang` are centralized, copy is still English.
- **`cf` beta engine warning**: `cf@1.0.0-beta.21` declares Node `^24.22`; this machine runs 24.14 and the CLI works. Pin/upgrade `cf` when you move Node.
- **Local seed** writes the miniflare SQLite file directly because local D1 has no query endpoint (`sqlite3` required). Remote seeding is your migration/ops concern.
- **Manual cache**: `tasksState` does not revalidate on mount; call `loadTasks(filter)` after a mutation or from your own stale policy. This is deliberate: it makes hydration deterministic and one request path visible. Optimistic create rows use a `tmp:` id and are disabled for further actions until the reload replaces them. The cache holds the current URL page; changing filters replaces it rather than keeping one cache per filter.
- **Table is read-only**: `/table` shows the current page with TanStack Table/Virtual and no row actions; the list page owns toggle/delete. It is `ssr: "data-only"`, so its data is server-loaded but the table renders on the client.
- **SQL failures are defects**: `src/server/tasks.ts` uses `Effect.orDie` for `SqlError`; a broken statement has no meaningful recovery. Domain failures are the typed `TaskNotFound` / `TaskLocked` / `TaskConflict` union. A locked task refuses both toggle and delete, which is what the optimistic rollback tests use; a stale `expectedVersion` is a conflict, not a silent overwrite.
- **Migration 0003**: `version` + `command_id` + the unique `(owner, command_id)` index. Existing rows default to `version = 1`; new creates always supply a command id.
- **Effect style**: no `async`/`await`, `try`/`catch`, `Date.now` or `Promise.all` in `src/`; the scanner enforces it. Framework boundaries (the RPC route's native `Response`, the server function's `Effect.runPromise`) are declared with reasons in `.effect-skill.json`.
- **Effect gate pin**: `scripts/effect/scanner.json` pins the native scanner build `6efefc824702-clean`; `pnpm check:effect` fails (does not skip) if the binary is missing or another build.
