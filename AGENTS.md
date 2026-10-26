# AGENTS.md

Read `README.md` first; this file is the rules for changing the code.

## The one contract

- `src/shared/rpc.ts` (`TasksRpcs`) is the API. The browser client (`src/web/api.ts`), the Worker handlers (`src/server/handlers.ts`) and the tests share it. Change a payload/success/error schema here first.
- `src/shared/tasks.ts` is the only schema source. Don't hand-write a parallel type or a second validator.
- **Contract snapshot**: after any intentional payload/success/error change run `vp run contract:update` and commit `docs/rpc-contract.json` + `.md`. `vp run check:contract` fails on drift; don't hand-edit the generated files.
- The Worker handlers must stay thin: `src/server/tasks.ts` is the service, and both the RPC handlers and the SSR preload call it.

## Boundaries

- **SSR preload** is `preloadTasks` (isomorphic: server → `getTasks` server function → `runGetTasks` in `src/server/runtime.ts`; browser → no-op). After hydration the browser reads only through RPC; don't make the client loader fetch.
- **One executable edge**: `src/server/runtime.ts`. `requestLayer(user)` is a request's environment (D1 + `CurrentUser`), used by the RPC route, the SSR preload and the CSV route; `runRequest` is the only `Effect.runPromise`. Authentication (`requireUser`) is an Effect with a typed `AccessDenied`.
- **Every query is owner-scoped.** `src/server/access.ts` verifies the Access JWT and returns a `User`; `src/start.ts` does that **once** and passes `context.user` downstream (RPC route → `CurrentUser`, server functions, server routes). Don't call `requireUser` again in a route. Service functions in `src/server/tasks.ts` read the owner from `CurrentUser` in their Effect context (never a parameter), so an operation cannot run without a verified user and no caller can pass the wrong owner. Never add a query that does not filter by `owner` (or explicitly documents why it is global); `owner` has no column default.
- **Pagination total is part of the page query.** `listTasks` uses `COUNT(*) OVER()` with the rows so a non-empty page has one snapshot; don't reintroduce a separate count for non-empty pages. Empty pages may use the fallback count. Order is `created_at, id` (a total order); keep the tie-breaker.
- **Cross-tab invalidation** goes through `src/web/tasks-channel.ts`; `TaskBoard`'s `settle` posts after a successful write and the other tabs refresh `pageAtom`. Don't add a mount-time refetch or a second channel.
- **The URL is the filter state.** `TaskFilter` is both `validateSearch` and the RPC payload; `listTasks` does the `WHERE`/`COUNT`/`LIMIT`. `matchesQuery` (`src/shared/query.ts`) and `whereFor` + `ORDER BY` (`src/server/tasks.ts`) are the same relation, and `src/server/tasks.test.ts` proves it: a property test runs the real `listTasks` on node:sqlite (all migrations applied) against arbitrary rows and queries. Change either side and that test decides. The client uses it only to place a provisional row, never to filter server rows.
- **Normalization is the schema's.** `title` and `q` are trimmed by decoding; don't `.trim()` again in a handler, reducer or component.
- **Generated Env**: `vp run check:types` runs `cf workers types` from `cloudflare.config.ts`. Don't hand-write `Cloudflare.Env`.
- **Local auth is explicit**: `DEV_AUTH` is `"1"` only in development; `requireUser` still checks the hostname. Never set it to `"1"` in production and don't add a hostname-only bypass.
- **Response middleware** owns `Cache-Control: private, no-store`, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, CSP and HTTPS HSTS. The HTTPS CSP is broad because Start's inline boot scripts require `'unsafe-inline'`; don't claim it is a nonce policy. Don't remove the headers; add exceptions at the middleware, not in route handlers.
- **CSRF** is request provenance, not a token: `createCsrfMiddleware` in `src/start.ts` refuses every server-function call and every unsafe-method request whose `Sec-Fetch-Site` is not `same-origin` (or, without Fetch Metadata, whose `Origin`/`Referer` is foreign), before auth. Requests with none of those headers are machine clients and go on to the Access check. Don't reintroduce a cookie token; add exceptions in the middleware's `filter`.
- **Network timeout** is a 15s `AbortSignal.timeout` in `src/web/api.ts`; don't add a second per-call timer.
- **CSV export** goes through `src/shared/csv.ts`; never build cells with bare string concatenation. Formula prefixes and CR/LF are part of the test contract.
- **Client data** goes through Effect RPC at `/api/rpc`; don't `fetch` the route directly.
- **Server-only imports** (`cloudflare:workers`, D1) must be inside a module imported from a server-function handler (dynamic import), never at the top of a module the client also imports. `tasks-fn.ts` deliberately imports `runtime.ts` inside the handler. `vp run build` enforces this on the client bundle's module graph (`vite.config.ts`).
- **Boundary gates**: the client-bundle check in `vite.config.ts` (server-only modules) and `vp run check:boundaries` (`createServerFn`, every `Effect.run*` runner). Adding a new server-only module that the client must reference, or a new executable edge, means updating those allowlists (and `.effect-skill.json` for an edge), not weakening the rule.
- **D1** is reached only through `src/server/d1.ts` (`D1Client.layer`) and `SqlSchema` in `src/server/tasks.ts`; keep the per-request binding and typed rows. A row decodes to `Task` through one codec (`TaskFromRow`: `Task.fields` + `BooleanFromBit` + `encodeKeys`); no hand-written row mappers. Do not add a second ORM/schema layer.
- **The cache is `pageAtom`**: a query atom over `filterAtom`, seeded once by `seedAtom`. A `TaskPage` (rows + total) is one value; don't split it into separate atoms or add a second cache for the same rows. Invalidation is `refresh(pageAtom)` — `Atom.optimistic` does it after every successful write.
- `/table` is deliberately `ssr: "data-only"`. Row actions live in `useTaskActions` (`src/web/TaskActions.tsx`) and are shared by the list and the table; don't write a second toggle/lock/delete path in a view.
- Optimistic behavior is `Atom.optimistic` + `Atom.optimisticFn` for create/toggle/delete; reducers over `TaskPage` live in `src/shared/optimistic.ts` and are unit-tested. The optimistic source must be refreshable (refresh = refetch): never put a plain `Atom.make` state under `Atom.optimistic`, its refresh resets it to the initial value. Row writes are `Atom.family` by id and each call gets its own fn atom (`call` in `api.ts`); don't share one mutation atom across rows. Create uses a `tmp:` id until the refreshed page replaces it. Delete is confirmed in an `AlertDialog`. A row ignores clicks while one of its writes is in flight (its next CAS needs the new version); that guard is not shown visually.
- **Writes carry CAS/idempotency.** `CreateTask` takes `{ input, commandId }`; toggle/delete take `{ id, expectedVersion }`; `SetTaskLocked` takes `{ id, expectedVersion, locked }` (the target state, not a flip). Server writes must use the SQL `version`/`command_id` checks in `src/server/tasks.ts`; do not turn them back into unconditional updates. **The server is the only author of versions**: optimistic reducers never touch `version`; a write sends the version of the row as the server last returned it (`confirmed` in `useTaskActions`), and a row whose shown value differs from its server row is unconfirmed and ignores clicks. Domain failures are tagged unions — `TaskError` (`TaskNotFound | TaskLocked | TaskConflict`) for writes guarded by "unlocked", `TaskVersionError` (`TaskNotFound | TaskConflict`) for lock/unlock; a CAS miss is explained by the matching `explain*Miss`. Branch on `_tag`, not message text.
- **Locking is a feature**: a locked task refuses toggle and delete on the server, and the UI disables them. The list dims only when the shown page answers another filter than the URL (`pageAtom` carries its filter); don't dim on a same-page refetch.

## UI

- **shadcn/ui on Radix + Tailwind v4.** `src/components/ui/` is generated by `pnpm dlx shadcn@latest add <name>` (`components.json`, style `radix-nova`); it is our code and may be edited, but keep its structure so re-adding a component stays a readable diff.
- **No zod.** shadcn's form examples use zod; here forms use RHF + `effectTsResolver` with the schemas in `src/shared/tasks.ts` and the `Field` components. Don't add a second validator.
- **One token set.** Colors are the shadcn variable names in `src/app.css`, each one `light-dark()` pair; don't add parallel color variables or hard-coded colors in components. Theme is `<html data-theme>` (`src/web/theme.ts`); `dark:` follows it.
- **One class merger.** Combine classes only with `cn()` (`src/lib/utils.ts`); variants via `cva` in the component. State styling keys off data/aria attributes (`data-state`, `aria-pressed`, `data-done`), not ad-hoc class toggles.
- A form that needs JavaScript keeps its submit disabled until `useHydrated()`.

## Tests

- **A new write RPC is a manifest entry** in `src/server/contract.test.ts` (call, guards, fulfilled). Don't hand-write its refusals: the runner generates stale version, missing row, foreign owner and (for guarded writes) locked, each asserting the table is unchanged.
- **`vp run ci` ends with `vp build` then `scripts/worker-smoke.mjs`**: the artifact that ships is booted and driven before any deploy. Nothing that loads `vite.config.ts` may run between them; `src/gate.test.ts` enforces that and the other gate properties. Change the task table and that test decides.

- **E2E waits for states, never durations.** `scripts/e2e.mjs` holds RPC responses at a gate (`rpcGate.hold(tag, whileHeld)`): optimistic UI is asserted while a write is held, the outcome after it is released, and the refetch it triggers is held the same way. Conditions are awaited with `eventually`; never add `waitForTimeout` or a fixed delay.
- Errors are keyed by subject (a task id, or `create`): a new write clears only its own subject's error.

## Style (the gate)

- No `async`/`await`, `try`/`catch`, `new Date()`, `Date.now`, `setTimeout`, or `Promise.all` in `src/`; use Effect, `Clock`, `DateTime`, and `.then` at framework boundaries.
- No `Effect.run*` except the declared executable edge.
- `vp run check:effect` runs the native `effect-scan` in strict mode; warnings fail. If a framework boundary needs an exception, add an `allowedAdapters` entry with an owner, a reason, and the exact rules — not a blanket ignore.
- **Push to `main` deploys** (Cloudflare Workers Builds, configured in Cloudflare): build `pnpm exec vp run ci`, deploy `node scripts/deploy-prod.mjs` (remote D1 migrations, then `cf deploy --prebuilt`). The deploy is deliberately not a `vp run` task: loading `vite.config.ts` instantiates the Cloudflare plugin, which clears `.cloudflare/output`; nothing may load the config between the build and the deploy. A new migration ships with the push that needs it; never edit an applied migration.
- The `pre-push` hook is `vp run verify` (installed by `postinstall`); don't push with `--no-verify`.
- Before pushing: `vp run verify`; CI runs `vp run ci` (no native effect-scan/dry-run) plus a local E2E job in `.github/workflows/verify.yml`.
- **Telemetry** is one list: `src/shared/telemetry.ts` (`TelemetryEvent`, `SPAN_ATTRIBUTE_KEYS`, `TELEMETRY_KEYS`) is what the browser may send, what `/api/telemetry` (`src/server/beacon.ts`) decodes (closed; size from `Content-Length` before reading; 400 otherwise), what the span logger keeps and what `scripts/observe.mjs` prints. A new field is a list/schema entry, never a free-form log. Telemetry never carries a payload: no title, owner/email, query text, error message/reason, header or URL. Server spans are Effect spans ended by the `Tracer` in `requestLayer` (`src/server/telemetry.ts`); name a service operation with `traced(name, attributes)` (typed by the list) and don't call `tracing.enterSpan` or `console.log` a payload. Every line is `{ event, effectStart: {…} }`. See `docs/observability.md` for ids and sampling; wire a real exporter at the tracer or the beacon handler.
- The deployed E2E needs the Access service token in `.dev.vars`; local `cf dev` uses `dev@local` (enabled by `DEV_AUTH=1` in the development config) and needs neither.
- **401 handling** lives in the RPC transport (`withAuthRedirect` in `src/web/api.ts`): a 401 reloads the document so Access can redirect, and the call never settles. Components don't inspect status codes.

## Data

- `migrations/*.sql` is the schema; `migrations/seed/` is local demo data only and is never applied by `db:migrate`. Seed rows set `owner` explicitly.
- `seed-locked` is the locked demo row (the E2E's SSR check reads its title). E2E rollbacks use stale-version conflicts (`changeElsewhere` in `scripts/e2e.mjs`), not the lock.
