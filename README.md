# effect-start

Live demo: <https://effect-start.yansir.workers.dev> — behind **Cloudflare Access**. Sign in with an allowed email; the E2E uses a service token from `.dev.vars`.

A small, verified boilerplate for **TanStack Start (SSR) + Effect** on **Cloudflare Workers**:

- one Worker: Start's SSR entry plus an **Effect RPC** endpoint at `/api/rpc`
- **Effect Schema** shared by the RPC contract, the form and the tests
- **Effect Atom** as the client cache, seeded from SSR and updated explicitly
- **optimistic create / toggle / delete with rollback** (`Atom.optimistic` + `Atom.optimisticFn`)
- **idempotent create + compare-and-swap writes** (`commandId`, `version`), with typed `TaskConflict` / `TaskLocked` / `TaskNotFound`
- **lock / unlock** per task (`SetTaskLocked`): a locked task refuses toggle and delete, in the UI and on the server
- **RPC contract snapshot** (`docs/rpc-contract.json`/`.md`) and a server/client boundary gate
- **window-count pagination**, cross-tab invalidation, optimistic totals, and a two-step delete
- **CSP, provenance-based CSRF, timeout hardening**, payload-free telemetry (server spans + Web Vitals/client-error beacons, one key list; `docs/observability.md`), and a CI E2E job
- **Cloudflare Access** authentication and **per-owner rows** (no cross-user reads or writes)
- **URL-driven search/filter/pagination** via TanStack Router + Effect Schema, server-side in D1
- **TanStack Table** on a fully server-rendered route (pages are bounded, so no virtualization)
- **React Hook Form** with Effect's `effectTsResolver` (form state is `Encoded`, submit values are `Type`)
- **Panda CSS + Ark UI**: one `light-dark()` token set enforced by `strictTokens`, slot recipes keyed by Ark's anatomy, and a light/dark/system **theme toggle** with no flash
- **D1** through `@effect/sql-d1`, **`cf` CLI** for build/deploy, **`effect-scan` strict** as a gate

The domain is deliberately tiny (a task list) so the boundaries are visible; replace `tasks` with your own service, not the wiring.

## Stack

| Layer        | Choice                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Framework    | `@tanstack/react-start` 1.169.4, React 19.3, Vite 8.3                                                                                     |
| Runtime      | Cloudflare Workers (`@cloudflare/vite-plugin`, `cf` 1.0.0-beta)                                                                           |
| Contracts    | Effect 4.0.5, Effect RPC (`effect/rpc`), Effect Schema                                                                                    |
| Client cache | Effect Atom (`effect/reactivity`) + `@effect/atom-react` 4.0.5                                                                            |
| Forms        | React Hook Form 7.91 + `@hookform/resolvers` `effectTsResolver`                                                                           |
| UI           | Panda CSS 2 (`strictTokens`, config recipes, PostCSS plugin) + Ark UI 5 (zag.js) in `src/components/ui/`, `lucide-react` icons            |
| Auth         | Cloudflare Access at the edge + JWT verification (`jose`) in the Worker; `CurrentUser` service and `owner` column                         |
| Data         | D1 through `@effect/sql-d1` (`D1Client` → `SqlClient`) with `SqlSchema` typed rows; migrations in `migrations/` applied by `cf`           |
| URL state    | TanStack Router `validateSearch` with `Schema.toStandardSchemaV1(TaskFilter)`, `loaderDeps`; server LIMIT/OFFSET + count                  |
| Table        | TanStack Table 8 (`useReactTable`, manual pagination); `/table` is server-rendered like `/`, rows carry the same actions as the list      |
| Gate         | Vite+ (`vp`: Vitest 5, oxlint, oxfmt, tasks, git hooks), TypeScript 7 + `@effect/tsgo`, `effect-scan` strict, Playwright (Chrome, WebKit) |

## How the pieces meet

```
browser ── /api/rpc (Effect RPC, JSON) ──► Worker route ── Effect handlers ── D1
   │                                            ▲
   └── SSR page ◄── Start loader ── server fn ──┘  (same service, in-process)
```

- **SSR preload is the RPC, called in-process.** A Worker fetching its own URL is a self-subrequest. The route loader is `preloadTasks` (`createIsomorphicFn`): on the server it calls the `ListTasks` RPC in-process (`runRpc`: the RPC server and a client of it in one process, no HTTP or serializer), so SSR runs the same handler, span and typed failure as the browser; in the browser it does nothing, because after hydration every read and write goes through the Effect RPC contract over HTTP. The RPC is the only data endpoint; there are no server functions.
- **The cache is one query atom.** `pageAtom` (in `src/tasks/web/api.ts`) is the answer to `filterAtom` (the URL filter): an `Api.runtime.atom` that calls `ListTasks`. The route seeds it with the SSR page (`seededPage`: `Atom.initialValue` with `skipInitialRun`), so hydration makes **no** request; a new URL filter or a refresh runs it, through RPC. Rows and `total` are one `TaskPage`, so they cannot disagree.
- **Optimistic writes** are `Atom.optimisticFn` over `pageAtom.pipe(Atom.optimistic)`. A reducer from `src/tasks/shared/optimistic.ts` moves rows and `total` together; on success the optimistic layer refreshes `pageAtom` and shows the server's page when it lands (no manual reload); on failure it rolls back. Row writes are an `Atom.family` keyed by id, and each call gets its own fn atom, so writes on different rows never interrupt each other. Reducers never predict `version`: a write carries the version of the newest server row the client has (the page's row or the row the last toggle/lock returned, whichever version is higher), and a row whose shown state differs from that server row is unconfirmed (clicks are ignored). A row is writable again as soon as its write returns; the page refetch does not block it. Create inserts a provisional `tmp:` row only if it belongs on the current page (index `total` in the `created_at, id` order) and clears the form immediately; a failure restores both the row and the typed values.
- **Writes are safe to retry and conflict-aware.** `CreateTask` carries a client `commandId`; a retry returns the original row instead of inserting twice. Toggle/delete carry `expectedVersion`; SQL updates use `WHERE version = ?`, and a stale tab gets a typed `TaskConflict` rather than overwriting the other tab. Every successful write increments `version`.
- **Errors are a closed tagged union.** `TaskNotFound`, `TaskLocked`, `TaskConflict` are `Schema.TaggedError` classes in the RPC error channel; the client branches on `_tag` (a conflict or not-found refetches the page). A CAS write that matches no row is explained by the row's current state, in the order of that write's predicates (exists → unlocked, for guarded writes → version): toggle/delete can fail `TaskLocked`; `SetTaskLocked` is guarded by version only, so its error union is `TaskNotFound | TaskConflict`. An HTTP 401 is handled in the transport: it reloads the document for Access and the call never settles.
- **Forms** use the RPC input schema (`CreateTaskInput`) directly: RHF holds `Encoded` values (`due` is a string); `effectTsResolver` hands `handleSubmit` the decoded `Type` (`due` is a `Date`), which the RPC client encodes again for the wire.
- **Auth is a request property, resolved once.** `src/core/server/access.ts` verifies the Access JWT against the team JWKS + app AUD; `src/start.ts` does it once per request and passes `context.user` to the RPC route, the SSR preload and the CSV route. Local `cf dev` uses `dev@local`. Every SQL statement is scoped by `owner`, which the service reads from `CurrentUser` in its Effect context (not a parameter); `owner` has no column default. `requestLayer(user)` in `src/app/server/runtime.ts` is the one definition of a request's environment, and `runRequest` the one executable edge.
- **Filters/pagination live in the URL.** `TaskFilter` is both the router search schema and the RPC payload; decoding trims `q` and `title`. One `whereFor` builds `WHERE owner … AND done … AND title LIKE … ESCAPE '\'` for the page and the fallback count; `matchesQuery` (`src/tasks/shared/query.ts`) is the same relation for the client (ASCII-only case fold, wildcards literal), and `src/tasks/server/tasks.test.ts` proves the two equal by property-testing the real `listTasks` on SQLite. Pages are `ORDER BY created_at, id`, a total order, so OFFSET pages partition it.
- **No output validator in Start.** The RPC success schema is the output contract, for the browser and the SSR preload alike.

## Run it

```bash
pnpm install                      # postinstall patches TypeScript with @effect/tsgo, runs panda codegen
vp run db:migrate                   # local D1 in ./.cloudflare/state
vp run db:seed                      # two demo tasks, one locked
vp run dev                          # cf dev -> http://localhost:5173
```

Then, in another shell:

```bash
vp run e2e                          # Playwright Test, real Chrome: SSR, hydration, lock, rollbacks, filters, search history, table + actions, CSRF, theme, a11y, mobile, multi-tab
UPDATE_ARIA=1 vp run e2e            # intentionally update docs/form.aria.yml
# Deployed: BASE_URL=https://effect-start.yansir.workers.dev vp run e2e
# (reads CF_ACCESS_CLIENT_ID/SECRET from the gitignored .dev.vars)
```

`vp run e2e` runs Playwright Test (`scripts/e2e/`) in Chrome (the system browser, `channel: "chrome"`; `CHROME_PATH` for another binary) and WebKit (install once: `pnpm exec playwright install webkit`); `--project chrome` runs one. It expects the dev server at `BASE_URL` (default `http://localhost:5173`). Every failed attempt keeps its trace (`retain-on-failure`): the first attempt's at `test-results/e2e/<test>/trace.zip`, a failed retry's at `<test>-retry1/trace.zip`; open one with `pnpm exec playwright show-trace <path>`, or open `playwright-report/`. A failure is retried once, and a pass on retry still fails the run.

## Verify everything

The toolchain is **Vite+** (`vp`): dev server, build, Vitest, oxlint, oxfmt and the task runner. Tasks live in `vite.config.ts` (`run.tasks`), not in `package.json`.

```bash
vp run check:types                # cf workers types (generated Env) + tsc 7.0.2+effect-tsgo
vp run check:lint                 # oxlint, type-aware; warnings fail
vp run check:fmt                  # oxfmt --check
vp run test                       # unit tests, incl. the SQL ≡ client-filter property test on SQLite
vp run check:contract             # no Unknown/Any in the RPC schemas; wire snapshot matches docs/rpc-contract.json
vp run check:boundaries           # source policy: Effect.run*, createServerFn, no zod, no literal colors or [raw] styles, cx()/css() only, no Tailwind/Radix
vp run check:effect               # native effect-scan, strict: 0 errors, 0 warnings (local only)
vp run check:skew                 # when migrations changed: the previous release's smoke on the new schema
vp run ci                         # CI gate: every judgment above except check:effect, then the build, its per-route JS budget, then the built Worker's smoke
vp run verify                     # check:effect, then ci, then the deploy dry-run on that build
vp build && node scripts/perf-lab.mjs  # lab timings per route (FCP, LCP, blocking, hydrated), slow 4G + 4× CPU; not a gate
```

**Git hooks** (installed by `postinstall` through `vp config --hooks` into `.vite-hooks/`): `pre-commit` runs `vp staged` (format + lint the staged files, fixing what it can); `pre-push` is `vp run verify`: every CI judgment, the build (with its client-bundle boundary check), **the strict effect-scan** and the deploy dry-run, so a push cannot pass what CI fails, and the scanner CI cannot install still gates every push. `git push --no-verify` skips it; nothing remote catches that. Opt out per clone with `git config vp.hooks.disabled true`.

The E2E never waits for a duration: an RPC gate holds each response until the script releases it, so optimistic states are asserted while a write is in flight and outcomes after it lands. It asserts, in order:

1. **SSR** — a JavaScript-disabled browser receives the task titles in the HTML.
2. **Hydration** — the JS page mounts with **0** `/api/rpc` requests.
3. **ARIA snapshot** — the form's DOM/ARIA structure matches `docs/form.aria.yml`.
4. **Form validation** — an empty title shows the Effect Schema error and sends no RPC.
5. **Optimistic create** — the provisional row and total appear before the delayed `CreateTask`; the list does not dim while the same page refetches; the server row replaces it.
6. **Optimistic toggle** — the checkbox flips before the delayed server response and stays.
7. **Lock / unlock** — the row's lock button persists the lock; a locked row's checkbox and delete are disabled; unlocking re-enables them.
8. **Toggle rollback** — after another client changed the row, the toggle flips immediately, the server answers `TaskConflict`, the checkbox returns and the error shows.
9. **Delete rollback** — the same, for a stale delete: the row disappears, then returns.
10. **Optimistic delete** — the row disappears before the delayed `DeleteTask`, and the `ListTasks` refetch confirms it.
11. **Search** — typing schedules a debounced navigation (`Atom.fn`, each keystroke replaces the pending one), the URL carries `q`, and the server filter narrows the page.
12. **Search history** — Back/Forward after two searches restore each `q` in the URL and the text box; a URL change cancels a pending search and never navigates back.
13. **Pagination** — `?pageSize=1&page=2` renders the second page from D1.
14. **Pagination clamp** — `?page=99` lands on the last page (derived from the live row count) instead of an empty page.
15. **Table** — `/table` renders TanStack Table rows.
16. **Table actions** — a table row's toggle persists, delete is offered, a locked row is frozen.
17. **Table SSR** — no-JS `/table` contains the table and its rows.
18. **Server route** — `/api/export` returns the authenticated user's CSV.
19. **Telemetry** — `/api/telemetry` answers 204 to one well-formed `TelemetryEvent` and 400 to anything else (not JSON, an unknown tag, an extra field).
20. **CSRF** — foreign `Origin`/`Referer` and cross-site/same-site `Sec-Fetch-Site` writes get 403; same-origin and header-less machine clients pass.
21. **Theme** — choosing Dark stores it; after a reload the boot script applies it before paint; no critical a11y violations in dark.
22. **Axe** — no critical WCAG A/AA violations.
23. **Mobile** — a 390px viewport has no horizontal overflow.
24. **Multi-tab** — a second tab reloads after the first tab's mutation.

Below the browser, three suites run in every gate (CI, `verify`, pre-push, the deploy job's build):

- **The write contract** (`src/tasks/server/contract.test.ts`): a manifest with one entry per write RPC (how it is called, which guards its SQL carries, what "done" is). The runner generates, through the real RPC handlers and the production SQL on SQLite: fulfilment with `version` moving by exactly one; and the refusals — a stale version (`TaskConflict`), a missing row and **another owner's row** (`TaskNotFound`), a locked row for guarded writes (`TaskLocked`) — each proven to change **nothing** (the whole table, every owner, is identical before and after). `CreateTask` adds the idempotent replay. A new write RPC is one manifest entry.
- **The built Worker** (`scripts/worker-smoke.mjs`, the last step of `vp run ci`): the exact `.cloudflare/output` the deploy uploads, booted in a local workerd (Miniflare) with a fresh D1 and every migration; it checks SSR, that every referenced asset was built, the RPC over the real JSON wire, the CSRF refusal, the CSV and the table routes, then prints `{"ok":true,...}`. No port, no account, no token. Cloudflare Access is not covered: the smoke runs as the development user (`DEV_AUTH` overridden to `"1"`).
- **The gate's shape** (`src/gate.test.ts`): properties of the task table, each a failure this repository had — a push must judge everything CI judges plus the Effect scanner; nothing may load `vite.config.ts` between a build and what reads its output; `verify`'s dry-run must check the build `verify` just made; no task deploys.

## Deploy

**Push to `main` deploys, through staging** ([ADR 0010](docs/adr/0010-staging-gate.md)), in one GitHub Actions job (about two minutes):

| Step             | What runs                                                                                                                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build once       | `pnpm exec vp build`, then the output is snapshotted (`EFFECT_START_OUTPUT`); every deploy reads the snapshot                                                                                                                                                   |
| Checks ∥ staging | side by side: `vp run check:skew` + `vp run ci` (every judgment, the budget, the smoke; its rebuild must equal the snapshot) and `node scripts/deploy.mjs staging` + seed + `verify-deployed.mjs staging` + the Playwright E2E (Chrome, WebKit) against staging |
| Production       | only if both passed: `node scripts/deploy.mjs production`, then `node scripts/verify-deployed.mjs production` (read-only)                                                                                                                                       |

Branches and pull requests get the `static` (`vp run ci`) and `e2e` (local Worker, Chrome + WebKit) jobs instead.

Deploys are plain node scripts, not `vp run` tasks: instantiating the Cloudflare Vite plugin clears `.cloudflare/output`, and every `vp run` loads `vite.config.ts`, so nothing may load the Vite config between the build and the last deploy. Migrations land before the code that needs them and are expand/contract (ADR 0009). The native `effect-scan` is not installable on CI runners, so `vp run check:effect` stays a local pre-push gate (`vp run verify`).

A manual deploy is still possible: `vp run verify && node scripts/deploy.mjs staging` (or `production`), with no `vp run` in between.

## Contract snapshot

`vp run check:contract` derives the wire shapes from `TasksRpcs` (`Schema.toStandardJSONSchemaV1`) and compares them with committed `docs/rpc-contract.json` and `docs/rpc-contract.md`. A rename, a new field, or an error-union change fails the gate. Before comparing, it refuses any `Schema.Unknown`/`Schema.Any` position in a payload, success or error schema (walked over the AST: Record values, elements, union members, encoded sides, recursive schemas; `src/core/shared/opaque.ts`). After an intentional wire change:

```bash
vp run contract:update
```

Do not hand-edit the generated files. Two companion gates:

- `vp run build` fails if a server-only module (`src/{core,tasks,app}/server/*` other than `preload.ts`, whose server branch Start compiles out, `cloudflare:*`, `@effect/sql*`, `jose`, `@tanstack/react-start/server`) is in the **client bundle's module graph** (`vite.config.ts`). It sees re-exports and dynamic imports, which a source grep cannot.
- `vp run check:boundaries` is source policy: no `createServerFn` (the RPC is the only data endpoint), and every `Effect.run*` runner only in the two executable edges.

`title` is "non-blank after trim", enforced at decode with `isPattern(/\S/)`. Effect 4.0.5 does not export `isPattern` to JSON Schema, so the snapshot shows only `maxLength` for it.

## Project layout

```
src/tasks/shared/tasks.ts        Effect Schemas: Task, CreateTaskCommand, TaskFilter, TaskPage, tagged errors
src/tasks/shared/rpc.ts          the RPC group (the one contract; client + server import it)
src/tasks/shared/optimistic.ts   pure page reducers: rows and total together (tested)
src/tasks/shared/query.ts        matchesQuery: the filter relation the SQL also implements (tested)
src/core/shared/csv.ts          CSV cell escaping + formula neutralization, toCsv (tested)
src/tasks/shared/csv.ts         the task export's columns over toCsv (tested)
src/core/shared/versioned.ts    newest: the latest of a row's server snapshots, by version (tested)
src/core/shared/contract-version.ts  the RPC contract hash a request names; 409 on another build's
src/core/shared/locale.ts       locale/date formatting (UTC contract)
src/core/server/access.ts       Access JWT -> User (local dev -> dev@local)
src/core/server/user.ts         CurrentUser service + User type
src/core/server/d1.ts           the request-scoped D1Client layer (Effect SQL)
src/tasks/server/tasks.ts        owner-scoped, filtered/paginated SqlSchema queries + CAS/idempotency
src/tasks/server/handlers.ts     handlers = the service functions, user-scoped
src/app/server/runtime.ts      requestLayer (D1 + user) and runRequest, the one executable edge
src/tasks/server/tasks.test.ts   SQL ≡ client filter, property-tested on node:sqlite with all migrations
src/app/server/preload.ts      preloadTasks (isomorphic loader: the ListTasks RPC in-process)
src/start.ts               request middleware: headers, log, Access gate -> context.user
src/core/web/rpc-transport.ts   browser RPC transport: 15s timeout, 401 and contract reloads
src/core/web/stale-build.ts     first <head> script: a missing document asset reloads once
src/tasks/web/api.ts             AtomRpc client, filterAtom/pageAtom/seededPage, optimistic writes, rowWriteState
src/tasks/web/stale.ts           isStale: which domain failures refetch the page
src/tasks/web/TaskRoute.tsx      route -> registry edge (URL filter + SSR seed)
src/tasks/web/TaskFilters.tsx    toolbar (debounced search commit, status) + pager
src/tasks/web/TaskTable.tsx      TanStack Table, rows share useTaskActions
src/tasks/web/TaskActions.tsx    useTaskActions + checkbox/lock/delete-dialog, shared by list and table
src/core/web/theme.ts           theme preference: data-theme + localStorage + pre-paint boot script
src/core/web/ThemeToggle.tsx    light/dark/system segment group
src/core/web/hydrated.ts        useHydrated (JS-only form stays disabled until hydrated)
panda.config.ts            the one token set (light-dark() colors), conditions, globalCss, keyframes
theme/recipes.ts           recipes; Ark slot recipes take their slots from Ark's anatomy
styled-system/             generated by `panda codegen` (gitignored): css(), cx(), recipes, types
src/components/ui/         Ark UI parts bound to the recipes (Dialog, Checkbox, SegmentGroup, Toggle, …)
src/app.css                Panda's cascade-layer entry (filled by the PostCSS plugin)
src/tasks/web/tasks-channel.ts   BroadcastChannel invalidation
src/core/web/telemetry.ts       Web Vitals + uncaught error beacons
src/tasks/web/TaskBoard.tsx      RHF form, optimistic page, one track() for every write; the route picks the view
src/tasks/web/TaskList.tsx       the list view (`/`)
src/routes/index.tsx       SSR list page; search validation + loader
src/routes/table.tsx       SSR table page
src/routes/api/rpc.ts      Effect RPC route (per-request runtime: D1 + context.user)
src/app/server/rpc-server.ts   the RPC web handler over a request environment (route and tests)
src/core/server/environment.ts  requestEnvironment: D1 + CurrentUser + span logger
src/routes/api/export.ts   CSV server route
src/routes/api/telemetry.ts browser telemetry route -> src/core/server/beacon.ts (schema-decoded log)
src/core/shared/telemetry.ts    beacon schema, span fields, core span keys, telemetryKeys()
src/tasks/server/telemetry.ts   the tasks domain's span keys and its typed traced()
src/app/telemetry.ts            the telemetry list: core + domain span keys, TELEMETRY_KEYS (observe.mjs)
src/core/server/telemetry.ts    Effect Tracer that logs each ended span (outcome, ids, allowlisted attributes)
docs/rpc-contract.*        generated RPC snapshot + Markdown
migrations/                D1 schema + owner + CAS + owner-required migrations + seed
scripts/check-contract.mjs RPC snapshot gate
scripts/check-boundaries.mjs layers (app → tasks → core), createServerFn / Effect.run*, UI source policy
.github/workflows/verify.yml static + local E2E CI
scripts/                   db-local, access-env, built-worker (shared boot) + worker-smoke, bundle-budget, perf-lab, check-skew, deploy (+ seed-remote, verify-deployed), Playwright E2E, effect gate
src/tasks/server/contract.test.ts the write contract: manifest + generated refusals
src/gate.test.ts           the gate's shape, as properties of vite.config.ts
```

## Deploy

This checkout is wired to two targets, `TARGETS` in `cloudflare.config.ts` (the one place their ids live): **production** (`effect-start`, D1 `effect-start-db`, <https://effect-start.yansir.workers.dev>) and **staging** (`effect-start-staging`, D1 `effect-start-staging-db`, <https://effect-start-staging.yansir.workers.dev>), each behind its own Access application with the same policies.

For a fresh account:

```bash
cf d1 create --name effect-start-db           # and effect-start-staging-db
# put both ids, Worker names and Access AUDs in TARGETS (cloudflare.config.ts)
vp run verify                                 # gate + build + production dry-run
node scripts/deploy.mjs staging               # remote migrations, then the build with staging's name/env
node scripts/seed-remote.mjs staging          # demo rows for the E2E identity (staging only)
node scripts/deploy.mjs production
```

`scripts/deploy.mjs` uploads exactly what the last build wrote (`--prebuilt`), so run it right after `vp run verify` (or `vp run ci`), with no `vp run` in between. CI needs the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`.

### Cloudflare Access

This deployment is protected by the Access app **effect-start** on `nosunthx.cloudflareaccess.com`:

- member policy: `member@example.com`, `member2@example.com` (email OTP);
- `non_identity` policy for the **`effect-start-e2e`** service token (used by the deployed E2E);
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are plain bindings in `cloudflare.config.ts`;
- `src/start.ts` gates every request, `src/core/server/access.ts` verifies the JWT (`jose` + the team JWKS) and returns `User`; the RPC route and the SSR preload pass that user into owner-scoped SQL.

Local `cf dev` has no Access and uses `dev@local`. For a fresh account, create the Access app, member policy and service token in the dashboard/API (the `cf` CLI logs in but does not create Access apps), copy the app `aud` into `ACCESS_AUD`, and put the service token in the gitignored `.dev.vars`:

```bash
CF_ACCESS_CLIENT_ID=...
CF_ACCESS_CLIENT_SECRET=...
BASE_URL=https://effect-start.yansir.workers.dev vp run e2e
```

Demo rows are seeded per identity: `member@example.com` and the service token each have a normal + locked task. A new identity starts with an empty list.

## Do you need Drizzle (or another ORM)?

For this boilerplate: **no**. `@effect/sql-d1` + `SqlSchema` already gives the useful part of an ORM — a typed row schema, parameterized queries, and a composable Effect service — without a second schema or a second migration system.

The trade-offs:

|                         | Effect SQL (`@effect/sql-d1`)                 | Drizzle                                                                           |
| ----------------------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| Schema source           | Effect Schema (same as RPC/form)              | Drizzle table definitions                                                         |
| Type safety             | `SqlSchema` encode/decode at the row boundary | inferred from the Drizzle schema                                                  |
| Migrations              | `cf d1 migrations apply` (D1-native SQL)      | Drizzle Kit generates; still needs a D1 apply step                                |
| Effect integration      | native `SqlClient` / typed `SqlError`         | wrap `db` calls manually; `@effect/sql-drizzle` is Effect v3 only as of this repo |
| Complex joins/relations | SQL + row schemas; no query builder           | ergonomic query builder/relations                                                 |
| Weight                  | one adapter                                   | ORM + kit + a second type layer                                                   |

Add Drizzle when the relational query builder or migration generation is worth **one** schema owner: either make Drizzle the schema source and validate at the boundary, or keep Effect Schema and use Drizzle only as a query builder. Do not maintain both schemas independently. For a small CRUD app, the raw-SQL + `SqlSchema` path is smaller and keeps Effect's error/DI model intact.

## Effect SQL D1 vs a hand-written session layer

The two D1 limitations are not equally important:

| Limitation                                                                                       | Hand-written D1 fixes it?                                                                    | What to do                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@effect/sql-d1` cannot take a `D1DatabaseSession` (so no per-request read-replication bookmark) | **Yes**, but only by moving the whole request's DB access onto one `withSession(...)` client | Use Effect SQL by default. If session reads are a hard requirement, hand-write a session-scoped `Db` (reads _and_ writes in the same session, or read-your-writes breaks) |
| No interactive transactions / streaming / `updateValues`                                         | **No** — D1 itself has none of these                                                         | Use a single statement with `RETURNING`, or `D1Client.batch` for atomic multi-statement writes. Both work with Effect SQL                                                 |
| A pure `D1Database` (no session) reads from the primary                                          | —                                                                                            | Fine for same-region/low-traffic apps; it is consistent, just not replica-served                                                                                          |

The important nuance: if a write goes through `D1Client` (the raw `D1Database`) and a read goes through a separate `withSession(...)` client, the session's bookmark does not include that write. Mixing clients is therefore only safe when you do not need read-your-writes. That is why a session-based setup is all-or-nothing per request, and why the board repo in this workspace hand-writes its `Db` for its cross-region reads.

For this boilerplate, all access goes through one `D1Client` per request: no session, primary reads, the simplest consistent default. Revisit only when read-replication latency becomes the measured problem.

## Notes and known edges

- **Generated Env**: `vp run check:types` runs `cf workers types` (the config is the source) and writes `.cloudflare/types/index.d.ts`; it is gitignored, so a fresh clone regenerates it on typecheck. Do not hand-write `Cloudflare.Env`.
- **Access identity**: a person is keyed by email, a service token by `service:<client_id>` (its JWT has `common_name`, not `email`). The E2E token's rows are separate from `member@example.com`'s rows by design.
- **Local auth is explicit**: `DEV_AUTH` is `"1"` only in the development config and `"0"` in production; `requireUser` also requires a local hostname. There is no production default bypass.
- **Response hardening**: request middleware sets `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, a framing CSP, and HSTS on HTTPS. Cross-site writes get a 403 (see CSP + CSRF).
- **CSV export** neutralizes cells starting with `= + - @`, tab or CR and quotes CR/LF, so spreadsheet formula injection cannot ride a task title.
- **Pagination total** comes from `COUNT(*) OVER()` in the same non-empty page query; a truly empty page falls back to one count so the client can clamp.
- **Cross-tab invalidation** uses a singleton `BroadcastChannel`; a tab does not receive its own post. The receiving tab refreshes `pageAtom`.
- **Overlapping writes**: if a write fails while another, successful write is still settling, the failed one does not roll back to a snapshot from before the success (that would resurrect a deleted row); the board shows the refetched server page instead, one round trip later.
- **Delete is confirmed** in an `AlertDialog` (Delete → Delete/Keep). The E2E exercises both the optimistic removal and the stale-version rollback through it.
- **CSP + CSRF**: over HTTPS, scripts run by nonce only (`script-src 'self' 'nonce-…'`, a fresh nonce per request, stamped by the router and the root on every inline script); `style-src` still allows inline style attributes, which Ark/zag render server-side. CSRF is checked by provenance (`createCsrfMiddleware`): server-function calls and unsafe-method requests must be `Sec-Fetch-Site: same-origin` (or carry a same-origin `Origin`/`Referer`), else 403. Requests with none of those headers are machine clients (service token) and still need Access. The residual gap is a legacy browser that sends neither Fetch Metadata nor `Origin` on a cross-site POST; there the Access cookie's SameSite setting is the defence. (The earlier `pk_csrf` double-submit cookie was `SameSite=Strict` and only checked when present, so it was skipped in exactly the cross-site case.)
- **Timeout**: the browser RPC fetch aborts after 15 seconds via `AbortSignal.timeout` (`src/core/web/rpc-transport.ts`); offline/slow networks surface as a normal typed failure.
- **Telemetry**: Web Vitals, uncaught errors (class + script position, never the message) and unhandled rejections are `TelemetryEvent` beacons to `/api/telemetry`, which decodes them and logs the decoded value; every Effect span in a request is one structured log line with its outcome tag. One key list bounds both, and `vp run observe` reads only it. It is a hook for an exporter, not durable storage (`docs/observability.md`).
- **ARIA snapshot vs pixels**: the E2E gates a platform-stable ARIA snapshot of the form; pixel screenshots are intentionally not used because font/subpixel baselines differ across CI OSes. Full UI translation is also out of scope: locale/date formatting and `lang` are centralized, copy is still English.
- **`cf` beta engine warning**: `cf@1.0.0-beta.21` declares Node `^24.22`; this machine runs 24.14 and the CLI works. Pin/upgrade `cf` when you move Node.
- **Local seed** writes the miniflare SQLite file directly because local D1 has no query endpoint (`sqlite3` required). Remote seeding is your migration/ops concern.
- **Cache policy**: `pageAtom` does not revalidate on mount (the SSR seed is spent instead); it refetches on a URL filter change, after a successful write, on a stale-page failure, on another tab's write, and on Refresh. Its value is `{ filter, page }`: the list dims only while the rows on screen answer a different filter/page than the URL (a navigation is loading); a refetch of the same page after a write does not dim, only the Refresh icon spins. Optimistic create rows use a `tmp:` id and are disabled until the refreshed page replaces them. The cache holds the current URL page, not one page per filter.
- **RPC runtime per request**: the RPC server is a forked fiber, and a Worker must not resolve one request's I/O from another's context, so `src/routes/api/rpc.ts` builds and disposes it per request and buffers the (small JSON) body before disposing. A streaming RPC would need disposal tied to stream completion.
- **Table rows have actions**: `/table` shows the current page with TanStack Table; each row computes `useTaskActions` once and hands it to its checkbox and actions cells through context, so list and table share one implementation. It is server-rendered like `/`; a page is at most 100 rows, so it renders every row ([ADR 0008](docs/adr/0008-table-full-ssr.md)).
- **Theme**: one preference (`light | dark | system`) in `localStorage`, mirrored on `<html data-theme>` by a pre-paint inline script; `system` follows the OS in CSS. Every color token is one `light-dark()` pair in `panda.config.ts`; `globalCss` maps `data-theme` to `color-scheme`.
- **Submit before hydration**: the create button stays disabled until React has hydrated (`useHydrated`); a native submit would put the fields in the URL and drop the task.
- **SQL failures are defects**: `src/tasks/server/tasks.ts` uses `Effect.orDie` for `SqlError`; a broken statement has no meaningful recovery. Domain failures are the typed `TaskNotFound` / `TaskLocked` / `TaskConflict` union. A locked task refuses both toggle and delete; a stale `expectedVersion` is a conflict, not a silent overwrite. The E2E rollbacks use that conflict: another client locks and unlocks the row (version +2), so the tab's next write is stale.
- **Migration 0003**: `version` + `command_id` + the unique `(owner, command_id)` index. Existing rows default to `version = 1`; new creates always supply a command id.
- **Migration 0004**: rebuilds `tasks` so `owner` has no default (0002 needed `DEFAULT 'dev@local'` for `ADD COLUMN NOT NULL`), drops the redundant `created_at` index and indexes `(owner, created_at, id)` for the page order.
- **Effect style**: no `async`/`await`, `try`/`catch`, `Date.now` or `Promise.all` in `src/`; the scanner enforces it. Framework boundaries (the RPC route's native `Response`, the executable edge's `Effect.runPromise`) are declared with reasons in `.effect-skill.json`.
- **Effect gate pin**: `scripts/effect/scanner.json` pins the native scanner build `6efefc824702-clean`; `vp run check:effect` fails (does not skip) if the binary is missing or another build.
