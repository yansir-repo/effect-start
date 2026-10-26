# AGENTS.md

Read `README.md` first; this file is the rules for changing the code.

## The one contract

- `src/server/rpc.ts` (`TasksRpcs`) is the API. The browser client (`src/web/api.ts`), the Worker handlers (`src/server/handlers.ts`) and the tests share it. Change a payload/success/error schema here first.
- `src/shared/tasks.ts` is the only schema source. Don't hand-write a parallel type or a second validator.
- **Contract snapshot**: after any intentional payload/success/error change run `pnpm contract:update` and commit `docs/rpc-contract.json` + `.md`. `pnpm check:contract` fails on drift; don't hand-edit the generated files.
- The Worker handlers must stay thin: `src/server/tasks.ts` is the service, and both the RPC handlers and the SSR preload call it.

## Boundaries

- **SSR preload** is `src/server/tasks-run.ts` → `src/server/tasks-fn.ts` (a Start server function). `src/server/export-run.ts` is the CSV route's separate edge; both are declared in `.effect-skill.json`.
- **Every query is owner-scoped.** `src/server/access.ts` verifies the Access JWT and returns a `User`; `src/start.ts` gates requests; `CurrentUser` is provided to RPC handlers. Never add a query that does not filter by `owner` (or explicitly documents why it is global).
- **Pagination total is part of the page query.** `listTasks` uses `COUNT(*) OVER()` with the rows so a non-empty page has one snapshot; don't reintroduce a separate count for non-empty pages. Empty pages may use the fallback count.
- **Cross-tab invalidation** goes through `src/web/tasks-channel.ts`; after a successful mutation call `notifyTasksChanged()`. Don't add a mount-time refetch or a second channel.
- **The URL is the filter state.** `TaskFilter` is both `validateSearch` and the RPC payload; `listTasks` does the `WHERE`/`COUNT`/`LIMIT`. Don't add a client-side filter that bypasses the server contract.
- **Generated Env**: `pnpm typecheck` runs `cf workers types` from `cloudflare.config.ts`. Don't hand-write `Cloudflare.Env`.
- **Local auth is explicit**: `DEV_AUTH` is `"1"` only in development; `requireUser` still checks the hostname. Never set it to `"1"` in production and don't add a hostname-only bypass.
- **Response middleware** owns `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, CSP, CSRF cookie and HTTPS HSTS. The HTTPS CSP is broad because Start's inline boot scripts require `'unsafe-inline'`; don't claim it is a nonce policy. Don't remove the headers; add exceptions at the middleware, not in route handlers.
- **CSRF** is a double-submit cookie (`pk_csrf`) checked only on `/api/rpc` when the cookie exists; the browser client sends `x-csrf-token`. Machine clients with no cookie are intentionally exempt.
- **Network timeout** is a 15s `AbortSignal.timeout` in `src/web/api.ts`; don't add a second per-call timer.
- **CSV export** goes through `src/shared/csv.ts`; never build cells with bare string concatenation. Formula prefixes and CR/LF are part of the test contract.
- **Client data** goes through Effect RPC at `/api/rpc`; don't `fetch` the route directly.
- **Server-only imports** (`cloudflare:workers`, D1) must be inside a module imported from a server-function handler (dynamic import), never at the top of a module the client also imports. `tasks-fn.ts` deliberately imports `tasks-run.ts` inside the handler.
- **Boundary gate**: `pnpm check:boundaries` enforces the allowlists for `cloudflare:workers`, `@tanstack/react-start/server`, `createServerFn`, and `Effect.run*`. Adding a new server-only module or edge means updating `scripts/check-boundaries.mjs` (and `.effect-skill.json` for an executable edge), not weakening the rule.
- **D1** is reached only through `src/server/d1.ts` (`D1Client.layer`) and `SqlSchema` in `src/server/tasks.ts`; keep the per-request binding and typed rows. Do not add a second ORM/schema layer.
- The cache is `tasksState` + `totalState` + `loadTasks(filter)`. After a mutation, call `loadTasks(filter)`; don't add a second loader cache for the same rows.
- `/table` is deliberately `ssr: "data-only"` and read-only; keep row actions on `/` unless you also extract the action hook.
- Optimistic behavior is `Atom.optimistic` + `Atom.optimisticFn` for create/toggle/delete; reducers live in `src/shared/optimistic.ts` and are unit-tested. Create uses a `tmp:` id until `loadTasks()` replaces it; locked rows refuse toggle and delete so the E2E has deterministic rollbacks.
- **Optimistic totals and delete confirmation**: create/delete adjust `totalState` through `TaskBoard`'s `adjustTotal`; delete is a two-step Delete → Confirm. Keep the rollback path mirrored.
- **Writes carry CAS/idempotency.** `CreateTask` takes `{ input, commandId }`; toggle/delete take `{ id, expectedVersion }`. Server writes must use the SQL `version`/`command_id` checks in `src/server/tasks.ts`; do not turn them back into unconditional updates. Domain failures are the `TaskNotFound | TaskLocked | TaskConflict` tagged union; branch on `_tag`, not message text.

## Style (the gate)

- No `async`/`await`, `try`/`catch`, `new Date()`, `Date.now`, `setTimeout`, or `Promise.all` in `src/`; use Effect, `Clock`, `DateTime`, and `.then` at framework boundaries.
- No `Effect.run*` except the declared executable edge.
- `pnpm check:effect` runs the native `effect-scan` in strict mode; warnings fail. If a framework boundary needs an exception, add an `allowedAdapters` entry with an owner, a reason, and the exact rules — not a blanket ignore.
- Before pushing: `pnpm verify`; CI runs `pnpm verify:ci` (no native effect-scan/dry-run) plus a local E2E job in `.github/workflows/verify.yml`.
- **Telemetry** is `src/web/telemetry.ts` → `/api/telemetry` (capped log only). Don't put PII in a beacon; wire a real exporter at the route.
- Deployed E2E/smoke need the Access service token in `.dev.vars`; local `cf dev` uses `dev@local` (enabled by `DEV_AUTH=1` in the development config) and needs neither.
- **401 handling**: an RPC 401 triggers `reloadForAuth()` (a document reload, so Access can redirect) rather than an inline "request failed". Keep the nested `RpcClientError.reason.response.status` detection in `src/web/errors.ts` working.

## Data

- `migrations/*.sql` is the schema; `migrations/seed/` is local demo data only and is never applied by `db:migrate`.
- `seed-locked` is used by E2E for the rollback path; don't remove it without updating `scripts/e2e.mjs`.
