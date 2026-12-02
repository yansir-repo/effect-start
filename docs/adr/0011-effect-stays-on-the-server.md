# ADR 0011 — Effect stays on the server; the browser shows only what the server answered

Status: accepted · supersedes the optimistic cache (`effect/reactivity` `Atom.optimistic`, `rowWriteState`, `seededPage`) and React Hook Form
Trigger: Effect was 72 KB gzip of the 251.5 KB first load on `/` (29%: the runtime 32, Schema 19, Atom 9, HTTP 7, RPC 4.5). The browser used it for the RPC transport, a decoding step its own build's server had already done, an optimistic cache and form validation.
Rule: [AGENTS.md › Boundaries, UI](../../AGENTS.md) · code: `src/core/web/rpc-client.ts`, `src/tasks/shared/rules.ts`, `src/app/server/preload.ts`, `src/tasks/web/TaskBoard.tsx` · enforced: the client-bundle check in `vite.config.ts` (`effect`, `@effect/*` are server-only), `src/tasks/shared/rules.test.ts`, `src/app/server/rpc-client.test.ts`, `scripts/bundle-budget.mjs`

## Decision

**The server is the only decoder; the browser's types are compile-time only.** The browser imports the RPC group and the schemas as types (`import type`), never as values; the client-bundle check refuses any Effect module in the browser's module graph. A typed failure is still typed: it crosses the wire as its encoded value (`_tag` and fields), and `RpcResult<A, E>` carries the RPC's encoded error type.

- **Transport.** `rpcClient<typeof Group>(url)` (`src/core/web/rpc-client.ts`) speaks Effect RPC's HTTP JSON protocol by hand: one `Request` message in, one `Exit` back, read as `Success` (the encoded value), `Failure` (the first `Fail`: the typed error) or `Defect` (anything else, a payload the server refused included). It keeps the transport rules: 15 s timeout, `x-rpc-contract` and reload-once on 409 (ADR 0009), reload on 401. No decoding: the server decoded the payload and encoded the result with this build's schemas, and a client of another build is refused before that. `src/app/server/rpc-client.test.ts` drives it against the real RPC server, so an Effect upgrade that changes the wire fails a unit test.
- **No optimistic state.** The page on screen is the server's answer to the URL: the route loader reads it through the RPC on both sides (`loadTasks`: in-process on the server, HTTP in the browser), and the router's match is the browser's only copy. A write marks its row busy (controls disabled, `aria-busy`), and when it returns the route reloads (`router.invalidate({ sync: true })`); the row is writable again once the reloaded page is on screen, so its next write carries the version that page holds. A stale write (`TaskConflict`, `TaskNotFound`) reloads too. Other tabs reload on the `BroadcastChannel` message.
- **Rules in plain code, proven equal to the schemas.** What the browser must decide itself — the URL's filter (`validateSearch`), the search box's normalization, the form's constraints — is `src/tasks/shared/rules.ts`: constants the schemas in `tasks.ts` are built from, and plain functions. `rules.test.ts` proves each function accepts exactly what its schema decodes, with the same output, on arbitrary input (it found that `Schema.isInt` means a safe integer). The same pattern already held `matchesQuery` equal to the SQL (`tasks.test.ts`).
- **The form is validated by the browser.** Its fields carry the `CreateTaskInput` schema as HTML constraints (`TITLE_CONSTRAINTS`, `type="date"`, the priority options); a field's message shows once it was left or submitted and follows every keystroke after. The server decodes the same input with the schema.
- **Platform primitives in one file.** The browser has no `Clock`, `Effect.sleep` or typed failure channel; its debounce timer, wall clock and the router's thrown error are `src/core/web/platform.ts`, the one `allowedAdapters` entry for browser code in `.effect-skill.json`.

First load after: `/` 163.4 KB, `/table` 170.1 KB (budgets lowered to 170 / 177).

## Consequences

- Every write waits one round trip and one reload before the page shows it; the row says so (busy). The optimistic E2E (`optimistic.spec.ts`) became `writes.spec.ts`: busy while held, the server's state after the reload.
- A controlled Ark checkbox whose `checked` does not move on click left its native input toggled (zag syncs it only on a state change); `src/components/ui/checkbox.tsx` puts it back on every render, with its removal condition there.
- The search box follows the address bar's `q`, not the rendered page's: a new URL's page arrives after its loader, and text typed in between must not be reset by it.

## Alternatives rejected

- **Keep Schema in the browser, drop only Atom and the RPC client.** Schema needs the Effect core: about 50 of the 72 KB stay.
- **Validate the form only on the server.** No message until a round trip; a refused payload is a defect, not a field error, unless every payload became raw strings decoded in the handler.
- **Generate standalone validators from the schemas at build time.** A compiler from Schema AST to code for three fields; the plain rules plus the equality property give the same guarantee.
- **TanStack Query as the cache.** A second cache beside the router's match, for one page.

## Removal condition

Effect ships a browser runtime small enough that the budgets hold with it back (`bundle-budget.mjs`), or a view needs state the server cannot answer between writes (real offline or collaborative editing). Then optimistic state comes back with a new ADR, and the client-bundle check's Effect entry goes.
