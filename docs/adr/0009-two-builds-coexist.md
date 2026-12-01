# ADR 0009 — Two builds coexist; each seam tolerates the other

Status: accepted
Trigger: on the 2026-12-01 deploy, requests for a new asset alternated 200 / 404 for minutes; the 404s were the previous version answering, with a page that referenced the previous CSS.
Rule: [AGENTS.md › Boundaries, Data](../../AGENTS.md) · code: `src/core/shared/contract-version.ts`, `src/routes/api/rpc.ts`, `src/tasks/web/api.ts`, `src/core/web/stale-build.ts`, `scripts/check-skew.mjs`

## Context

A deploy is not an instant swap. Cloudflare propagates a new version over minutes, so for that window an edge may serve either build; and a tab keeps running the client of the build that served it for as long as it is open. Three seams cross builds:

1. **The document's own files.** A page from build N names `/assets/*` of build N. Served by a node still on build N-1 (or the reverse), they 404. Nothing on the page can recover: the entry script never runs.
2. **The RPC contract.** A client encodes payloads and decodes results with its build's schemas. After a contract change, an old tab talking to the new Worker fails to decode, or worse, decodes something it misreads.
3. **The schema.** `deploy.mjs` applies D1 migrations, then deploys. Until propagation ends, the previous code runs on the new schema.

Route chunks loaded after hydration are already handled: TanStack Router's `lazyRouteComponent` reloads once (sessionStorage-guarded) on a missing module, and every split route component goes through it.

## Decision

Each seam tolerates the other build, by construction:

1. **Document files:** `staleAssetScript`, the first inline script in `<head>`, listens (capture phase) for a same-origin `<script>`/`<link>` that fails to load and reloads once. React hoists `modulepreload` links above it, but a load failure is dispatched after a network round trip, long after the inline script ran.
2. **RPC:** every browser request carries `x-rpc-contract`, a hash of `docs/rpc-contract.json` injected at build time (`vite.config.ts`), so only a real contract change counts. The RPC route answers another contract with `409` and its own hash before decoding anything; the client transport reloads once (like a 401) and the call never settles. Requests without the header (scripts, the E2E's machine client, the smoke) are not judged.
3. **Schema:** migrations are **expand/contract**. A migration may add (tables, indexes, nullable or defaulted columns); it may not drop, rename or tighten anything the previous release reads or writes. A contraction ships one release after the code that stopped using it. `scripts/check-skew.mjs` (`vp run check:skew`, in `verify` and the deploy workflow) proves it: when `migrations/` changed, it builds the previous release in a worktree and runs that release's own smoke on this commit's migrations.

Both reloads go through one rule, `reloadOnce(scope, token)` (`src/core/web/errors.ts`): a tab reloads at most once per token, because during propagation a reload can land on the old build again. The inline guard is `reloadOnce` inlined from its source; the smoke runs the minified, rendered guard alone to prove it stays self-contained.

## Alternatives rejected

- **Keep old assets in every upload.** Fixes the old-tab direction only, not a new page served by an old node, and needs the previous upload at deploy time.
- **Reload on any build change (a build id instead of the contract hash).** Every deploy would reload every open tab, though most deploys do not change the wire.
- **Version the RPC (`/api/rpc/v2`, both served).** Correct but doubles the handlers for a single-client app; a reload is enough when the client ships with the server.
- **A lint over migration SQL.** Cannot know what the previous code reads; running the previous code can.

## Removal condition

- (1) and (2) go when the platform routes a client's requests to one version for the life of a page (version affinity for assets and Worker), and a deploy waits for it.
- (3) holds as long as migrations run before code that propagates gradually. If deploys become atomic with the schema (blue/green with a separate database), the contraction rule relaxes to "ships with the code".
