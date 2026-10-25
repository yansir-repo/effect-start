# AGENTS.md

Read `README.md` first; this file is the rules for changing the code.

## The one contract

- `src/server/rpc.ts` (`TasksRpcs`) is the API. The browser client (`src/web/api.ts`), the Worker handlers (`src/server/handlers.ts`) and the tests share it. Change a payload/success/error schema here first.
- `src/shared/tasks.ts` is the only schema source. Don't hand-write a parallel type or a second validator.
- The Worker handlers must stay thin: `src/server/tasks.ts` is the service, and both the RPC handlers and the SSR preload call it.

## Boundaries

- **SSR preload** is `src/server/tasks-run.ts` → `src/server/tasks-fn.ts` (a Start server function). It is the only `Effect.runPromise` in the app; it is declared in `.effect-skill.json`.
- **Client data** goes through Effect RPC at `/api/rpc`; don't `fetch` the route directly.
- **Server-only imports** (`cloudflare:workers`, D1) must be inside a module imported from a server-function handler (dynamic import), never at the top of a module the client also imports. `tasks-fn.ts` deliberately imports `tasks-run.ts` inside the handler.
- **D1** is reached only through `src/server/d1.ts` (`D1Client.layer`) and `SqlSchema` in `src/server/tasks.ts`; keep the per-request binding and typed rows. Do not add a second ORM/schema layer.
- The cache is `tasksState` + `loadTasks`. After a mutation, call `loadTasks()`; don't add a second loader cache for the same rows.
- Optimistic behavior is `Atom.optimistic` + `Atom.optimisticFn` for create/toggle/delete; reducers live in `src/shared/optimistic.ts` and are unit-tested. Create uses a `tmp:` id until `loadTasks()` replaces it; locked rows refuse toggle and delete so the E2E has deterministic rollbacks.

## Style (the gate)

- No `async`/`await`, `try`/`catch`, `new Date()`, `Date.now`, `setTimeout`, or `Promise.all` in `src/`; use Effect, `Clock`, `DateTime`, and `.then` at framework boundaries.
- No `Effect.run*` except the declared executable edge.
- `pnpm check:effect` runs the native `effect-scan` in strict mode; warnings fail. If a framework boundary needs an exception, add an `allowedAdapters` entry with an owner, a reason, and the exact rules — not a blanket ignore.
- Before pushing: `pnpm verify`.

## Data

- `migrations/*.sql` is the schema; `migrations/seed/` is local demo data only and is never applied by `db:migrate`.
- `seed-locked` is used by E2E for the rollback path; don't remove it without updating `scripts/e2e.mjs`.
